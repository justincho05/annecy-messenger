CREATE TABLE IF NOT EXISTS notification_preferences (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    mode TEXT NOT NULL DEFAULT 'all' CHECK(mode IN ('all','mentions','off')),
    quiet_until INTEGER NOT NULL DEFAULT 0,
    sound INTEGER NOT NULL DEFAULT 0 CHECK(sound IN (0,1))
);
CREATE TABLE IF NOT EXISTS channel_notifications (
    conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    mode TEXT NOT NULL CHECK(mode IN ('all','mentions','off')),
    PRIMARY KEY(conversation_id,user_id)
);
CREATE TABLE IF NOT EXISTS member_presence (
    workspace_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    client_id TEXT NOT NULL,
    last_seen INTEGER NOT NULL,
    active INTEGER NOT NULL,
    conversation_id INTEGER REFERENCES conversations(id) ON DELETE CASCADE,
    typing_until INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY(workspace_id,user_id,client_id),
    FOREIGN KEY(workspace_id,user_id) REFERENCES workspace_members(workspace_id,user_id)
);
CREATE INDEX IF NOT EXISTS presence_by_room ON member_presence(conversation_id,typing_until);
CREATE TABLE IF NOT EXISTS personal_conversations (
    workspace_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    conversation_id INTEGER NOT NULL UNIQUE REFERENCES conversations(id) ON DELETE CASCADE,
    PRIMARY KEY(workspace_id,user_id),
    FOREIGN KEY(workspace_id,user_id) REFERENCES workspace_members(workspace_id,user_id)
);
CREATE TRIGGER IF NOT EXISTS keep_personal_conversation_private
BEFORE UPDATE OF kind ON conversations
WHEN NEW.kind<>'private_channel' AND EXISTS(SELECT 1 FROM personal_conversations WHERE conversation_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'personal conversation cannot be shared'); END;
CREATE TRIGGER IF NOT EXISTS prevent_personal_invitation
BEFORE INSERT ON channel_invitations
WHEN EXISTS(SELECT 1 FROM personal_conversations WHERE conversation_id=NEW.conversation_id)
BEGIN SELECT RAISE(ABORT,'personal conversation cannot be shared'); END;
CREATE TRIGGER IF NOT EXISTS prevent_personal_member
BEFORE INSERT ON private_channel_members
WHEN EXISTS(SELECT 1 FROM personal_conversations WHERE conversation_id=NEW.conversation_id AND user_id<>NEW.user_id)
BEGIN SELECT RAISE(ABORT,'personal conversation cannot be shared'); END;
CREATE TRIGGER IF NOT EXISTS prevent_personal_editor
BEFORE INSERT ON channel_visibility_editors
WHEN EXISTS(SELECT 1 FROM personal_conversations WHERE conversation_id=NEW.conversation_id AND user_id<>NEW.user_id)
BEGIN SELECT RAISE(ABORT,'personal conversation cannot be shared'); END;
