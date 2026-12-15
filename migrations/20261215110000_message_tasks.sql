CREATE TABLE message_tasks (
    id INTEGER PRIMARY KEY,
    workspace_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
    reply_id INTEGER NOT NULL DEFAULT 0,
    title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 160),
    remind_at INTEGER,
    completed INTEGER NOT NULL DEFAULT 0 CHECK (completed IN (0,1)),
    notified INTEGER NOT NULL DEFAULT 0 CHECK (notified IN (0,1)),
    revision TEXT NOT NULL UNIQUE,
    FOREIGN KEY (workspace_id,user_id) REFERENCES workspace_members(workspace_id,user_id) ON DELETE CASCADE,
    UNIQUE (workspace_id,user_id,message_id,reply_id)
);

CREATE INDEX message_tasks_due ON message_tasks(workspace_id,user_id,remind_at)
    WHERE completed=0 AND remind_at IS NOT NULL;
