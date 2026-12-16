CREATE TABLE board_posts (
    id INTEGER PRIMARY KEY,
    conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    author_id INTEGER NOT NULL REFERENCES users(id),
    request_key TEXT NOT NULL,
    title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 120),
    body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 10000),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    UNIQUE(conversation_id,author_id,request_key)
);
CREATE INDEX board_feed ON board_posts(conversation_id,id);

CREATE TABLE board_comments (
    id INTEGER PRIMARY KEY,
    post_id INTEGER NOT NULL REFERENCES board_posts(id) ON DELETE CASCADE,
    author_id INTEGER NOT NULL REFERENCES users(id),
    request_key TEXT NOT NULL,
    body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 4000),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    UNIQUE(post_id,author_id,request_key)
);
CREATE INDEX board_thread ON board_comments(post_id,id);

CREATE TABLE board_files (
    id INTEGER PRIMARY KEY,
    post_id INTEGER NOT NULL REFERENCES board_posts(id) ON DELETE CASCADE,
    filename TEXT NOT NULL,
    media_type TEXT NOT NULL,
    size INTEGER NOT NULL CHECK(size BETWEEN 0 AND 31457280),
    digest TEXT NOT NULL,
    content BLOB NOT NULL CHECK(length(content)=size)
);
CREATE INDEX board_attachments ON board_files(post_id,id);
