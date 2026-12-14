import { DatabaseSync } from 'node:sqlite';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';

process.umask(0o077);
const filename = basename(process.argv[1] ?? '') === 'node_worker.mjs' ? process.argv[2] : process.env.CHAT_DB;
export const db = new DatabaseSync(filename || fileURLToPath(new URL('./workspace.sqlite3', import.meta.url)));
db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000');
export function sql(query) {
  const statement = db.prepare(query);
  statement.setReadBigInts(true);
  return statement;
}

export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
export function notFound() {
  throw new ApiError(404, 'RESOURCE_NOT_FOUND', '요청한 항목을 찾을 수 없습니다.');
}
export function transaction(write, work) {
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

// Bind the viewer on each query so edits and private deletions match the existing history.
export const visible = `WITH visible AS (
  SELECT m.id,m.created_at,m.sender_id,m.client_message_id,
    CASE WHEN h.item_id IS NOT NULL THEN '나에게서 삭제한 메시지입니다.'
         WHEN c.item_id IS NOT NULL AND c.body IS NULL THEN '삭제된 메시지입니다.'
         ELSE coalesce(c.body,m.body) END AS body,
    (h.item_id IS NOT NULL OR (c.item_id IS NOT NULL AND c.body IS NULL)) AS removed,
    (h.item_id IS NOT NULL OR c.item_id IS NOT NULL) AS changed
  FROM messages m LEFT JOIN content_changes c ON c.kind='messages' AND c.item_id=m.id
  LEFT JOIN hidden_content h ON h.kind='messages' AND h.item_id=m.id AND h.user_id=$uid
  WHERE m.workspace_id=$wid AND m.conversation_id=$cid
) `;

export function requireAccess({ wid, cid, uid }) {
  if (!sql('SELECT 1 FROM conversation_access WHERE workspace_id=? AND conversation_id=? AND user_id=?')
    .get(wid, cid, uid)) notFound();
}
export function requireMember(wid, uid) {
  if (!sql("SELECT 1 FROM workspace_members WHERE workspace_id=? AND user_id=? AND status='active'")
    .get(wid, uid)) notFound();
}

export const withReplies = visible + `, replies AS (
  SELECT r.id,r.parent_id,r.created_at,r.author_id,
     CASE WHEN h.item_id IS NOT NULL THEN '나에게서 삭제한 메시지입니다.'
       WHEN c.item_id IS NOT NULL AND c.body IS NULL THEN '삭제된 메시지입니다.'
       ELSE coalesce(c.body,r.body) END AS body, m.removed AS parent_removed,
     (h.item_id IS NOT NULL OR (c.item_id IS NOT NULL AND c.body IS NULL)) AS removed
  FROM thread_replies r JOIN visible m ON m.id=r.parent_id
  LEFT JOIN content_changes c ON c.kind='thread_replies' AND c.item_id=r.id
  LEFT JOIN hidden_content h ON h.kind='thread_replies' AND h.item_id=r.id AND h.user_id=$uid
) `;
