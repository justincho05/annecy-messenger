CREATE TABLE IF NOT EXISTS channel_aliases(
    conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 80),
    PRIMARY KEY(conversation_id,user_id));
CREATE TABLE IF NOT EXISTS content_changes(
    kind TEXT NOT NULL, item_id INTEGER NOT NULL, body TEXT, PRIMARY KEY(kind,item_id));
CREATE TABLE IF NOT EXISTS hidden_content(
    user_id INTEGER NOT NULL REFERENCES users(id),kind TEXT NOT NULL,item_id INTEGER NOT NULL,
    PRIMARY KEY(user_id,kind,item_id));
CREATE TABLE IF NOT EXISTS attachments(
    message_id INTEGER PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
    filename TEXT NOT NULL, media_type TEXT NOT NULL, size INTEGER NOT NULL,
    digest TEXT NOT NULL, content BLOB NOT NULL);
CREATE TABLE IF NOT EXISTS album_files(
    message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
    position INTEGER NOT NULL, filename TEXT NOT NULL, media_type TEXT NOT NULL,
    size INTEGER NOT NULL, digest TEXT NOT NULL, content BLOB NOT NULL,
    PRIMARY KEY(message_id,position));
CREATE TABLE IF NOT EXISTS notes(
    id INTEGER PRIMARY KEY, workspace_id INTEGER NOT NULL, sender_id INTEGER NOT NULL,
    request_key TEXT NOT NULL, body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 4000),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(workspace_id,sender_id) REFERENCES workspace_members(workspace_id,user_id),
    UNIQUE(workspace_id,sender_id,request_key));
CREATE TABLE IF NOT EXISTS note_files(
    id INTEGER PRIMARY KEY, note_id INTEGER NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
    filename TEXT NOT NULL,digest TEXT NOT NULL,content BLOB NOT NULL);
CREATE INDEX IF NOT EXISTS note_files_note ON note_files(note_id,id);
CREATE TABLE IF NOT EXISTS note_recipients(
    note_id INTEGER NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
    recipient_id INTEGER NOT NULL REFERENCES users(id), PRIMARY KEY(note_id,recipient_id));
CREATE TABLE IF NOT EXISTS unread_notes(
    recipient_id INTEGER NOT NULL, note_id INTEGER NOT NULL,
    PRIMARY KEY(recipient_id,note_id),
    FOREIGN KEY(note_id,recipient_id) REFERENCES note_recipients(note_id,recipient_id) ON DELETE CASCADE);
CREATE INDEX IF NOT EXISTS notes_inbox ON note_recipients(recipient_id,note_id);
CREATE INDEX IF NOT EXISTS notes_sent ON notes(workspace_id,sender_id,id);
CREATE TABLE IF NOT EXISTS employee_profiles (
    user_id INTEGER PRIMARY KEY REFERENCES users(id),
    phone TEXT NOT NULL, email TEXT NOT NULL, job TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS conversation_reads (
    conversation_id INTEGER NOT NULL REFERENCES conversations(id),
    user_id INTEGER NOT NULL REFERENCES users(id),
    last_read_id INTEGER NOT NULL REFERENCES messages(id),
    PRIMARY KEY (conversation_id, user_id)
);
CREATE TABLE IF NOT EXISTS saved_messages(
    user_id INTEGER NOT NULL REFERENCES users(id),
    message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
    PRIMARY KEY(user_id,message_id));
CREATE TABLE IF NOT EXISTS pinned_messages(
    message_id INTEGER PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS thread_replies(
    id INTEGER PRIMARY KEY, parent_id INTEGER NOT NULL REFERENCES messages(id),
    author_id INTEGER NOT NULL REFERENCES users(id), request_key TEXT NOT NULL,
    body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 4000),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(parent_id,author_id,request_key));
CREATE TABLE IF NOT EXISTS reply_reactions(
    reply_id INTEGER NOT NULL REFERENCES thread_replies(id) ON DELETE CASCADE,
    emoji TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id),
    PRIMARY KEY(reply_id,emoji,user_id));
CREATE TABLE IF NOT EXISTS mentions(
    id INTEGER PRIMARY KEY AUTOINCREMENT, parent_id INTEGER NOT NULL REFERENCES messages(id),
    reply_id INTEGER NOT NULL DEFAULT 0, recipient INTEGER NOT NULL REFERENCES users(id),
    seen INTEGER NOT NULL DEFAULT 0, UNIQUE(parent_id,reply_id,recipient));
CREATE INDEX IF NOT EXISTS mention_inbox ON mentions(recipient,seen,id);
CREATE TABLE IF NOT EXISTS thread_reads(
    user_id INTEGER NOT NULL REFERENCES users(id),
    parent_id INTEGER NOT NULL REFERENCES messages(id),
    last_reply_id INTEGER NOT NULL REFERENCES thread_replies(id),
    PRIMARY KEY(user_id,parent_id));
CREATE INDEX IF NOT EXISTS reply_order ON thread_replies(parent_id,id);
CREATE TABLE IF NOT EXISTS message_reactions(
    parent_id INTEGER NOT NULL REFERENCES messages(id), emoji TEXT NOT NULL,
    user_id INTEGER NOT NULL REFERENCES users(id), PRIMARY KEY(parent_id,emoji,user_id));
CREATE TABLE IF NOT EXISTS sessions(
    token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id),
    csrf TEXT NOT NULL, expires INTEGER NOT NULL);
INSERT OR IGNORE INTO workspaces(id,name) VALUES(1,'팀 워크스페이스');
