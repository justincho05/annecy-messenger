CREATE TABLE display_languages (
 user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 language TEXT NOT NULL CHECK(language IN ('ko','fr','en'))
);
