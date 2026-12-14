import { DatabaseSync } from 'node:sqlite';
import { pbkdf2, randomBytes, timingSafeEqual } from 'node:crypto';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';

const deriveKey = promisify(pbkdf2);
const db = new DatabaseSync(process.argv[2]);
db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000');
function sql(query) {
  const statement = db.prepare(query);
  statement.setReadBigInts(true);
  return statement;
}

class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
function notFound() {
  throw new ApiError(404, 'RESOURCE_NOT_FOUND', '요청한 항목을 찾을 수 없습니다.');
}
function transaction(write, work) {
  db.exec(write ? 'BEGIN IMMEDIATE' : 'BEGIN');
  try {
    const value = work();
    db.exec('COMMIT');
    return value;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

const activeLogin = sql(`
  SELECT u.id, u.password_hash FROM users u JOIN workspace_members w ON w.user_id=u.id
  WHERE u.login_id=? AND w.workspace_id=1 AND w.status='active'`);
async function login({ name, password }) {
  const denied = [403, '이름과 비밀번호를 확인하세요.'];
  const user = activeLogin.get(name);
  if (!user) return denied;
  const [salt, hash] = user.password_hash.split(':');
  const digest = await deriveKey(password, Buffer.from(salt, 'hex'), 600000, 32, 'sha256');
  const expected = Buffer.from(hash, 'hex');
  if (expected.length !== digest.length || !timingSafeEqual(expected, digest)) return denied;
  return transaction(true, () => {
    const current = activeLogin.get(name);
    if (current?.id !== user.id || current.password_hash !== user.password_hash) return denied;
    const token = randomBytes(32).toString('base64url');
    sql('INSERT INTO sessions(token,user_id,csrf,expires) VALUES(?,?,?,?)')
      .run(token, user.id, randomBytes(32).toString('base64url'), Math.floor(Date.now()/1000) + 86400);
    return [200, token];
  });
}

function openDirect({ wid, uid, peer }) {
  const member = sql(`SELECT u.id,u.display_name FROM users u JOIN workspace_members w ON w.user_id=u.id
    WHERE w.workspace_id=? AND u.id=? AND w.status='active'`);
  if (!member.get(wid, uid)) notFound();
  if (uid === peer) throw new ApiError(422, 'SELF_DM_NOT_ALLOWED', '자기 자신과의 DM은 열 수 없습니다.');
  const recipient = member.get(wid, peer);
  if (!recipient) notFound();
  const [low, high] = uid < peer ? [uid, peer] : [peer, uid];
  const existing = sql(`SELECT id FROM conversations WHERE workspace_id=? AND kind='direct'
    AND dm_user_low_id=? AND dm_user_high_id=?`).get(wid, low, high);
  const id = existing?.id ?? sql(`INSERT INTO conversations(workspace_id,created_by,kind,dm_user_low_id,dm_user_high_id)
    VALUES(?,?,'direct',?,?) RETURNING id`).get(wid, uid, low, high).id;
  return [existing ? 200 : 201, { id, kind: 'direct', peer: recipient }];
}

// Bind the viewer on each query so edits and private deletions match the existing history.
const visible = `WITH visible AS (
  SELECT m.id,m.created_at,m.sender_id,m.client_message_id,
    CASE WHEN h.item_id IS NOT NULL THEN '나에게서 삭제한 메시지입니다.'
         WHEN c.item_id IS NOT NULL AND c.body IS NULL THEN '삭제된 메시지입니다.'
         ELSE coalesce(c.body,m.body) END AS body,
    (h.item_id IS NOT NULL OR (c.item_id IS NOT NULL AND c.body IS NULL)) AS removed
  FROM messages m LEFT JOIN content_changes c ON c.kind='messages' AND c.item_id=m.id
  LEFT JOIN hidden_content h ON h.kind='messages' AND h.item_id=m.id AND h.user_id=$uid
  WHERE m.workspace_id=$wid AND m.conversation_id=$cid
) `;
function message(row, cid) {
  return { id: row.id, conversation_id: cid, sender: { id: row.sender_id, display_name: row.display_name },
    body: row.body, created_at: row.created_at.replace(' ', 'T') + 'Z' };
}
function history({ wid, cid, uid, limit, before_id, after_id }) {
  const params = { wid, cid, uid };
  const ascending = after_id !== undefined;
  const cursor = ascending ? after_id : before_id;
  const window = cursor === undefined ? '' : ascending ? 'WHERE m.id > $cursor' : 'WHERE m.id < $cursor';
  const rows = sql(visible + `SELECT m.*,u.display_name,f.filename,f.media_type,f.size FROM visible m
    JOIN users u ON u.id=m.sender_id LEFT JOIN attachments f ON f.message_id=m.id AND NOT m.removed
    ${window} ORDER BY m.id ${ascending ? 'ASC' : 'DESC'} LIMIT $amount`)
    .all({ ...params, amount: limit + 1, ...(cursor === undefined ? {} : { cursor }) });
  const hasMore = rows.length > limit;
  const page = rows.slice(0, limit);
  if (!ascending) page.reverse();
  const bundles = new Map();
  const items = page.map(row => {
    const item = message(row, cid);
    if (row.filename !== null) {
      const { filename, media_type, size } = row;
      item.attachment = { filename, media_type, size };
      const album = /^album-([0-9a-f]{32})-[0-9]+$/.exec(row.client_message_id);
      if (album) item.attachment.batch_id = album[1];
    }
    if (!row.removed && row.client_message_id.startsWith('bundle-')) bundles.set(row.id, item);
    return item;
  });
  if (bundles.size) {
    const placeholders = [...bundles.keys()].map(() => '?').join(',');
    const files = sql(`SELECT message_id,position,filename,media_type,size FROM album_files
      WHERE message_id IN (${placeholders}) ORDER BY message_id,position`).all(...bundles.keys());
    for (const { message_id, ...file } of files) {
      const item = bundles.get(message_id);
      item.attachment ??= {};
      (item.attachment.files ??= []).push(file);
    }
  }
  const pageResult = { items, has_more: hasMore };
  if (after_id === 0) {
    const after = sql('SELECT last_read_id FROM conversation_reads WHERE conversation_id=? AND user_id=?')
      .get(cid, uid)?.last_read_id ?? 0n;
    const through = sql('SELECT max(?, coalesce(max(id),0)) AS id FROM messages WHERE conversation_id=?').get(after,cid).id;
    const { count } = sql(visible + `SELECT count(*) AS count FROM visible
      WHERE id>$after AND id<=$through AND sender_id<>$uid AND NOT removed`).get({ ...params, after, through });
    pageResult.snapshot_bounds = { after, through, count };
  }
  return [200, pageResult];
}

function mentions(cid, uid, id, body) {
  if (!body.includes('@')) return;
  const rows = sql(`SELECT u.display_name,u.id FROM users u JOIN conversation_access a
    ON u.id=a.user_id WHERE a.conversation_id=? ORDER BY length(u.display_name) DESC`).all(cid);
  const people = new Map(rows.map(row => [row.display_name, row.id]));
  const names = [...people.keys()].map(name => RegExp.escape(name)).join('|');
  const pattern = new RegExp('(?<![\\p{L}\\p{N}_@])@(' + names + ')(?![\\p{L}\\p{N}_])', 'gu');
  for (const match of body.matchAll(pattern)) {
    const recipient = people.get(match[1]);
    if (recipient !== BigInt(uid)) {
      sql('INSERT OR IGNORE INTO mentions(parent_id,reply_id,recipient) VALUES(?,0,?)').run(id, recipient);
    }
  }
}

function send({ wid, uid, cid, key, body }) {
  const old = sql('SELECT id,body FROM messages WHERE workspace_id=? AND conversation_id=? AND sender_id=? AND client_message_id=?')
    .get(wid, cid, uid, key);
  if (old && old.body !== body) {
    throw new ApiError(409, 'CLIENT_MESSAGE_ID_CONFLICT', '같은 요청 키에 다른 본문이 있습니다.');
  }
  const id = old?.id ?? sql(`INSERT INTO messages(workspace_id,conversation_id,sender_id,client_message_id,body)
    VALUES(?,?,?,?,?) RETURNING id`).get(wid,cid,uid,key,body).id;
  if (!old) mentions(cid, uid, id, body);
  const row = sql(visible + 'SELECT m.*,u.display_name FROM visible m JOIN users u ON u.id=m.sender_id WHERE m.id=$id')
    .get({ wid, uid, cid, id });
  return [old ? 200 : 201, { ...message(row, cid), client_message_id: key }];
}

function markRead({ wid, uid, cid, mid }) {
  if (!sql('SELECT 1 FROM messages WHERE workspace_id=? AND conversation_id=? AND id=?').get(wid,cid,mid)) notFound();
  return [200, sql(`INSERT INTO conversation_reads(conversation_id,user_id,last_read_id) VALUES(?,?,?)
    ON CONFLICT(conversation_id,user_id) DO UPDATE SET last_read_id=max(last_read_id,excluded.last_read_id)
    RETURNING last_read_id`).get(cid,uid,mid)];
}

const handlers = { history, send, markRead };
function dispatch(op, args) {
  if (op === 'ready') return [200, {}];
  if (op === 'login') return login(args);
  if (op === 'openDirect') return transaction(true, () => openDirect(args));
  const { wid, cid, uid } = args;
  const room = sql('SELECT kind FROM conversations WHERE workspace_id=? AND id=?').get(wid, cid);
  if (room?.kind !== 'direct') return null;  // Channels keep using the Python handler.
  return transaction(op !== 'history', () => {
    if (!sql('SELECT 1 FROM conversation_access WHERE workspace_id=? AND conversation_id=? AND user_id=?')
      .get(wid,cid,uid)) notFound();
    return handlers[op](args);
  });
}

const requests = createInterface({ input: process.stdin, crlfDelay: Infinity });
requests.on('line', async line => {
  const [id, operation, args] = JSON.parse(line, (_key, value, context) =>
    typeof value === 'number' && !Number.isSafeInteger(value) ? BigInt(context.source) : value);
  let result;
  try {
    result = await dispatch(operation, args);
  } catch (error) {
    let { status = 500, code = 'NODE_BACKEND_ERROR', message } = error instanceof ApiError ? error : {};
    if ([5, 6].includes(error.errcode & 255)) {
      status = 503;
      code = 'DATABASE_BUSY';
    }
    result = [status, { error: { code, message: message ?? '잠시 후 다시 시도해 주세요.' } }];
  }
  process.stdout.write(JSON.stringify({ id, result }, (_key, value) =>
    typeof value === 'bigint' ? JSON.rawJSON(value.toString()) : value) + '\n');
});
