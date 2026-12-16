CREATE TABLE ai_preferences (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    language TEXT NOT NULL DEFAULT 'ko',
    auto_translate INTEGER NOT NULL DEFAULT 0 CHECK(auto_translate IN (0,1))
);
CREATE TABLE ai_cache (
    cache_key TEXT PRIMARY KEY,
    payload TEXT NOT NULL,
    created_at INTEGER NOT NULL
);
CREATE TABLE ai_usage (
    day TEXT NOT NULL,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    requests INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY(day,user_id)
);
