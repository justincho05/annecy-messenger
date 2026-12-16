"""Stream binary HTTP payloads through private temporary files, outside the JSON pipe."""
import json
import re
import shutil
import tempfile
from pathlib import Path
from urllib.parse import quote, unquote

from messenger_api import ApiError, validate_note
from node_bridge import NodeUnavailable


def upload(handler, uid, *, cid=None, max_file):
    headers = handler.headers
    note = cid is None
    try:
        if not re.fullmatch(r"[0-9]{1,18}", headers.get("Content-Length", "")):
            return handler.reply(411, "파일 크기가 필요합니다.")
        length = int(headers["Content-Length"])
        album = not note and "X-Album-Metadata-Length" in headers
        key = headers.get("X-File-Key", "")
        note_data = None
        if note or album:
            field = "X-Note-Metadata-Length" if note else "X-Album-Metadata-Length"
            n = int(headers.get(field, "0"))
            if not 0 < n <= min(length, 65536 if note else 1024**2):
                raise ValueError()
            if note and length-n > 100*1024**2:
                return handler.reply(413, "쪽지 첨부 합계는 100MB까지입니다.")
            meta = json.loads(handler.rfile.read(n))
            if note:
                raw_files = meta.pop("files")
                if not isinstance(raw_files, list) or not 1 <= len(raw_files) <= 100 or set(meta) != {"body","key","recipients"}:
                    raise ValueError()
                body, note_key, targets = validate_note(meta, uid, True)
                note_data = {"body": body, "key": note_key, "recipients": sorted(targets)}
                files = [(f["name"], f["size"]) for f in raw_files]
            else:
                if not isinstance(meta, list) or len(meta) < 2 or not re.fullmatch(r"bundle-[0-9a-f]{32}", key):
                    raise ValueError()
                files = meta
            length -= n
        else:
            if not re.fullmatch(r"[A-Za-z0-9-]{1,128}", key):
                raise ValueError()
            files = [(unquote(headers.get("X-Filename", "")).strip(), length)]
        manifest = []
        for name, size in files:
            if not isinstance(name, str) or not name.strip() or len(name)>255 or any(ord(c)<32 or c in "/\\" for c in name):
                raise ValueError()
            if type(size) is not int or size < 0:
                raise ValueError()
            if size > max_file:
                return handler.reply(422 if album else 413, "파일 한 개당 최대 30MB까지 보낼 수 있습니다.")
            manifest.append({"name": name, "size": size})
        if sum(f["size"] for f in manifest) != length:
            raise ValueError()
        with tempfile.TemporaryDirectory() as directory:
            spool = Path(directory) / "bytes"
            with spool.open("wb") as stream:
                remaining = length
                while remaining:
                    chunk = handler.rfile.read(min(262144, remaining))
                    if not chunk:
                        return handler.reply(400, "파일 전송이 중단되었습니다.")
                    stream.write(chunk)
                    remaining -= len(chunk)
            status, result = handler.server.node_backend.call("upload", wid=1, cid=cid, uid=uid,
                key=key, album=album, note=note_data, files=manifest, spool=str(spool))
        return handler.reply(status, result if status < 400 else result["error"]["message"])
    except (ValueError, TypeError, KeyError, AttributeError):
        return handler.reply(400 if note else 422, "첨부 파일 정보를 확인하세요.")
    except ApiError as error:
        return handler.reply(error.status, str(error))
    except NodeUnavailable:
        return handler.reply(503, "잠시 후 다시 시도해 주세요.")


def download(handler, uid, *, cid=None, mid=None, position=None, note_file=None, attachment=False):
    with tempfile.TemporaryDirectory() as directory:
        spool = Path(directory) / "bytes"
        try:
            status, file = handler.server.node_backend.call("download", wid=1, uid=uid, cid=cid, mid=mid,
                position=position, noteFile=note_file, range=handler.headers.get("Range") if note_file is None else None,
                spool=str(spool))
        except NodeUnavailable:
            return handler.reply(503, "잠시 후 다시 시도해 주세요.")
        if status == 416:
            handler.send_response(416)
            handler.send_header("Content-Range", "bytes */" + str(file["size"]))
            handler.end_headers()
            return
        if status >= 400:
            return handler.reply(status, file["error"]["message"])
        handler.send_response(status)
        handler.send_header("Content-Type", file["media_type"])
        handler.send_header("X-Content-Type-Options", "nosniff")
        handler.send_header("Content-Security-Policy", "sandbox; default-src 'none'")
        handler.send_header("Cache-Control", "private, no-store")
        disposition = "attachment" if attachment or file["media_type"] == "application/octet-stream" else "inline"
        handler.send_header("Content-Disposition", disposition + "; filename*=UTF-8''" + quote(file["filename"], safe=""))
        if note_file is None:
            handler.send_header("Accept-Ranges", "bytes")
        if status == 206:
            handler.send_header("Content-Range", "bytes {start}-{end}/{size}".format(**file))
        handler.send_header("Content-Length", str(file["length"]))
        handler.end_headers()
        with spool.open("rb") as stream:
            shutil.copyfileobj(stream, handler.wfile, 262144)
