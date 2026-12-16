CREATE TABLE board_polls (
    post_id INTEGER PRIMARY KEY REFERENCES board_posts(id) ON DELETE CASCADE,
    choices TEXT NOT NULL CHECK(json_array_length(choices) BETWEEN 2 AND 10),
    multiple INTEGER NOT NULL CHECK(multiple IN (0,1)),
    anonymous INTEGER NOT NULL CHECK(anonymous IN (0,1)),
    ends_at INTEGER,
    closed_at INTEGER,
    revision INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE board_votes (
    post_id INTEGER NOT NULL REFERENCES board_polls(post_id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id),
    choice INTEGER NOT NULL CHECK(choice BETWEEN 0 AND 9),
    PRIMARY KEY(post_id,user_id,choice)
);
