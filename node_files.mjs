import { boardRecord, requireChannel } from './node_board.mjs';
import { openSync, closeSync, readSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { sql, transaction, requireAccess, requireMember, visible, notFound, ApiError } from './node_store.mjs';

function fileType(data) {
  const head = data.subarray(0, 16);
  if (head.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))) return 'image/png';
  if (head.subarray(0,3).equals(Buffer.from('ffd8ff','hex'))) return 'image/jpeg';
  const text = head.toString('latin1');
  if (text.startsWith('GIF87a') || text.startsWith('GIF89a')) return 'image/gif';
  if (text.startsWith('RIFF') && text.slice(8,12) === 'WEBP') return 'image/webp';
  if (text.slice(4,8) === 'ftyp' && ['isom','iso2','mp41','mp42','avc1','M4V '].includes(text.slice(8,12))) return 'video/mp4';
  if (head.subarray(0,4).equals(Buffer.from('1a45dfa3','hex')) && data.subarray(0,256).includes('webm')) return 'video/webm';
  return 'application/octet-stream';
}

function readFilePart(fd, size) {
  const data = Buffer.allocUnsafe(size);
  let offset = 0;
  while (offset < size) {
    const count = readSync(fd, data, offset, size - offset, null);
    if (!count) throw new ApiError(400,'UPLOAD_INTERRUPTED','파일 전송이 중단되었습니다.');
    offset += count;
  }
  return data;
}

function noteRecord({ wid, uid, note }) {
  requireMember(wid, uid);
  const { recipients, key, body } = note;
  const targets = [...new Set(recipients)];
  const prior = sql('SELECT id,body FROM notes WHERE workspace_id=? AND sender_id=? AND request_key=?').get(wid,uid,key);
  if (prior) {
    const saved = sql('SELECT recipient_id FROM note_recipients WHERE note_id=?').all(prior.id);
    if (prior.body !== body || saved.length !== targets.length || saved.some(r => !targets.some(t => BigInt(t) === r.recipient_id))) {
      throw new ApiError(409,'KEY_CONFLICT','다른 쪽지에 사용된 요청 키입니다.');
    }
    return { id: prior.id, old: sql('SELECT filename,digest FROM note_files WHERE note_id=? ORDER BY id').all(prior.id) };
  }
  for (const target of targets) requireMember(wid, target);
  const { id } = sql('INSERT INTO notes(workspace_id,sender_id,request_key,body) VALUES(?,?,?,?) RETURNING id').get(wid,uid,key,body);
  for (const target of targets) {
    sql('INSERT INTO note_recipients VALUES(?,?)').run(id,target);
    sql('INSERT INTO unread_notes VALUES(?,?)').run(target,id);
  }
  return { id };
}

export function sendTextNote(wid,uid,note) {
  const record = noteRecord({wid,uid,note});
  if (record.old?.length) throw new ApiError(409,'KEY_CONFLICT','다른 쪽지에 사용된 요청 키입니다.');
  return [record.old ? 200 : 201,{id:record.id}];
}

function chatRecord({ wid, cid, uid, key }, files, album) {
  requireAccess({ wid, cid, uid });
  const prior = sql('SELECT id FROM messages WHERE workspace_id=? AND conversation_id=? AND sender_id=? AND client_message_id=?').get(wid,cid,uid,key);
  if (prior) {
    const query = album ? 'SELECT filename,digest FROM album_files WHERE message_id=? ORDER BY position'
      : 'SELECT filename,digest FROM attachments WHERE message_id=?';
    return { id: prior.id, old: sql(query).all(prior.id) };
  }
  const body = album ? '첨부 파일 ' + files.length + '개' : files[0].name;
  return sql('INSERT INTO messages(workspace_id,conversation_id,sender_id,body,client_message_id) VALUES(?,?,?,?,?) RETURNING id').get(wid,cid,uid,body,key);
}

export function upload(args) {
  const { files, spool, note, album } = args;
  const fd = openSync(spool, 'r');
  try {
    return transaction(true, () => {
      const record = args.boardUpload ? boardRecord(args) : note ? noteRecord(args) : chatRecord(args, files, album);
      const conflict = () => { throw new ApiError(409,'KEY_CONFLICT','다른 첨부에 사용된 요청 키입니다.'); };
      if (record.old && record.old.length !== files.length) conflict();
      // Some node:sqlite builds bind zero-length buffers as NULL. Keep empty files as BLOBs.
      for (const [position, { name, size }] of files.entries()) {
        const bytes = readFilePart(fd, size);
        const digest = createHash('sha256').update(bytes).digest('hex');
        const mime = fileType(bytes);
        if (album && mime.startsWith('video/')) throw new ApiError(422,'VALIDATION_ERROR','동영상은 한 개씩 보내 주세요.');
        if (record.old) {
          if (record.old[position].filename !== name || record.old[position].digest !== digest) conflict();
        } else if (args.boardUpload) {
          sql('INSERT INTO board_files(post_id,filename,media_type,size,digest,content) VALUES(?,?,?,?,?,coalesce(?,zeroblob(0)))')
            .run(record.id,name,mime,size,digest,bytes);
        } else if (note) {
          sql('INSERT INTO note_files(note_id,filename,digest,content) VALUES(?,?,?,coalesce(?,zeroblob(0)))').run(record.id,name,digest,bytes);
        } else if (album) {
          sql('INSERT INTO album_files VALUES(?,?,?,?,?,?,coalesce(?,zeroblob(0)))').run(record.id,position,name,mime,size,digest,bytes);
        } else {
          sql('INSERT INTO attachments VALUES(?,?,?,?,?,coalesce(?,zeroblob(0)))').run(record.id,name,mime,size,digest,bytes);
        }
      }
      return [record.old ? 200 : 201, { id: record.id }];
    });
  } finally {
    closeSync(fd);
  }
}

export function download({ wid, cid, uid, mid, position, noteFile, boardFile, range, spool }) {
  return transaction(false, () => {
    let query, params;
    if (boardFile != null) {
      requireChannel({wid,cid,uid});
      query = `SELECT f.filename,f.media_type,f.size,f.content FROM board_files f
        JOIN board_posts p ON p.id=f.post_id WHERE f.id=$id AND p.conversation_id=$cid`;
      params = {cid,id:boardFile};
    } else if (noteFile != null) {
      query = `SELECT f.filename, 'application/octet-stream' AS media_type,length(f.content) AS size,f.content
        FROM note_files f JOIN notes n ON n.id=f.note_id WHERE f.id=$id AND n.workspace_id=$wid
        AND (n.sender_id=$uid OR EXISTS(SELECT 1 FROM note_recipients r WHERE r.note_id=n.id AND r.recipient_id=$uid))`;
      params = { wid, uid, id: noteFile };
    } else {
      requireAccess({ wid, cid, uid });
      const album = position !== null;
      const table = album ? 'album_files' : 'attachments';
      query = visible + `SELECT f.filename,f.media_type,f.size,f.content FROM ${table} f
        JOIN visible m ON m.id=f.message_id AND NOT m.removed WHERE m.id=$mid` + (album ? ' AND f.position=$position' : '');
      params = { wid, cid, uid, mid, ...(album ? { position } : {}) };
    }
    const file = sql('SELECT filename,media_type,size FROM (' + query + ')').get(params);
    if (!file) notFound();
    const size = Number(file.size);
    let start = 0, end = size - 1;
    if (range) {
      const match = /^bytes=(\d{0,18})-(\d{0,18})$/.exec(range);
      if (!match || (!match[1] && !match[2])) return [416, { size }];
      start = match[1] ? Number(match[1]) : Math.max(0,size-Number(match[2]));
      if (match[1] && match[2]) end = Math.min(end, Number(match[2]));
      if (start > end) return [416, { size }];
    }
    const length = end-start+1;
    const row = sql('SELECT substr(content,$offset,$amount) AS bytes FROM (' + query + ')')
      .get({ ...params, offset: start+1, amount: length });
    writeFileSync(spool, row.bytes ?? Buffer.alloc(0), { mode: 0o600 });
    return [range ? 206 : 200, { ...file, start, end, length }];
  });
}

export function media({ wid, cid, uid, kind, mid, position }) {
  return transaction(false, () => {
    requireAccess({ wid, cid, uid });
    const rows = sql(visible + `, files AS (
      SELECT message_id,-1 AS position,filename,media_type,size FROM attachments
      UNION ALL SELECT message_id,position,filename,media_type,size FROM album_files)
      SELECT f.*,m.created_at,u.display_name AS sender FROM files f JOIN visible m ON m.id=f.message_id
      JOIN users u ON u.id=m.sender_id WHERE NOT m.removed AND (f.message_id,f.position)<($mid,$position)
      AND ($kind='all' OR ($kind='image' AND f.media_type LIKE 'image/%') OR ($kind='file' AND f.media_type NOT LIKE 'image/%'))
      ORDER BY f.message_id DESC,f.position DESC LIMIT 31`).all({ wid, cid, uid, kind, mid, position });
    const items = rows.slice(0,30);
    for (const item of items) {
      item.url = '/api/workspaces/'+wid+'/conversations/'+cid+'/files/'+item.message_id;
      if (item.position >= 0) item.url += '/'+item.position;
    }
    const last = items.at(-1);
    return [200, { items, next: rows.length>30 ? last.message_id+':'+last.position : null }];
  });
}
