CREATE TABLE conversation_summaries (
 id INTEGER PRIMARY KEY, conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
 owner INTEGER NOT NULL REFERENCES users(id), label TEXT NOT NULL, title TEXT NOT NULL,
 items TEXT NOT NULL, saved_at TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX summaries_by_room ON conversation_summaries(conversation_id,saved_at DESC,id DESC);
CREATE TABLE summary_sources (
 summary_id INTEGER NOT NULL REFERENCES conversation_summaries(id) ON DELETE CASCADE,
 kind TEXT NOT NULL CHECK(kind IN ('m','r')), item_id INTEGER NOT NULL,
 PRIMARY KEY(summary_id,kind,item_id)
);
