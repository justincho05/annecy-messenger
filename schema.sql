-- 새 데이터베이스용. 서버도 연결을 열 때마다 foreign_keys를 켠다.
PRAGMA foreign_keys = ON;
BEGIN IMMEDIATE;

CREATE TABLE users (
    id INTEGER PRIMARY KEY,
    login_id TEXT NOT NULL UNIQUE CHECK (length(trim(login_id)) > 0),
    display_name TEXT NOT NULL CHECK (length(trim(display_name)) > 0),
    password_hash TEXT NOT NULL CHECK (length(password_hash) > 0)
);

CREATE TABLE workspaces (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL CHECK (length(trim(name)) > 0)
);

CREATE TABLE workspace_members (
    workspace_id INTEGER NOT NULL REFERENCES workspaces(id),
    user_id INTEGER NOT NULL REFERENCES users(id),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
    PRIMARY KEY (workspace_id, user_id)
);

CREATE TABLE conversations (
    id INTEGER PRIMARY KEY,
    workspace_id INTEGER NOT NULL REFERENCES workspaces(id),
    created_by INTEGER NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('public_channel', 'private_channel', 'direct')),
    name TEXT,
    dm_user_low_id INTEGER,
    dm_user_high_id INTEGER,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (workspace_id, id),
    FOREIGN KEY (workspace_id, created_by) REFERENCES workspace_members(workspace_id, user_id),
    FOREIGN KEY (workspace_id, dm_user_low_id) REFERENCES workspace_members(workspace_id, user_id),
    FOREIGN KEY (workspace_id, dm_user_high_id) REFERENCES workspace_members(workspace_id, user_id),
    CHECK (
        (kind IN ('public_channel', 'private_channel') AND name IS NOT NULL
         AND length(trim(name)) > 0 AND dm_user_low_id IS NULL AND dm_user_high_id IS NULL)
        OR
        (kind = 'direct' AND name IS NULL AND dm_user_low_id IS NOT NULL
         AND dm_user_high_id IS NOT NULL AND dm_user_low_id < dm_user_high_id
         AND created_by IN (dm_user_low_id, dm_user_high_id))
    )
);

CREATE UNIQUE INDEX one_dm_per_pair
ON conversations(workspace_id, dm_user_low_id, dm_user_high_id) WHERE kind = 'direct';

CREATE TABLE channel_aliases (
    conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
    PRIMARY KEY (conversation_id, user_id)
);

CREATE TABLE private_channel_members (
    workspace_id INTEGER NOT NULL,
    conversation_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('manager', 'member')),
    joined_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    invitation_id INTEGER UNIQUE,
    invitation_status TEXT NOT NULL DEFAULT 'accepted' CHECK (invitation_status = 'accepted'),
    FOREIGN KEY (invitation_id, invitation_status) REFERENCES channel_invitations(id, status) DEFERRABLE INITIALLY DEFERRED,
    PRIMARY KEY (conversation_id, user_id),
    FOREIGN KEY (workspace_id, conversation_id) REFERENCES conversations(workspace_id, id),
    FOREIGN KEY (workspace_id, user_id) REFERENCES workspace_members(workspace_id, user_id)
);

CREATE INDEX private_channels_by_user ON private_channel_members(workspace_id, user_id);

CREATE TABLE channel_invitations (
    id INTEGER PRIMARY KEY,
    workspace_id INTEGER NOT NULL,
    conversation_id INTEGER NOT NULL,
    invitee_id INTEGER NOT NULL,
    inviter_id INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'accepted', 'declined', 'revoked')),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    resolved_at TEXT,
    FOREIGN KEY (workspace_id, conversation_id) REFERENCES conversations(workspace_id, id),
    FOREIGN KEY (workspace_id, invitee_id) REFERENCES workspace_members(workspace_id, user_id),
    FOREIGN KEY (workspace_id, inviter_id) REFERENCES workspace_members(workspace_id, user_id),
    UNIQUE (id, status),
    CHECK (inviter_id <> invitee_id),
    CHECK ((status = 'pending') = (resolved_at IS NULL))
);

CREATE UNIQUE INDEX one_pending_invite ON channel_invitations(conversation_id, invitee_id)
WHERE status = 'pending';
CREATE INDEX incoming_invites ON channel_invitations(workspace_id, invitee_id) WHERE status = 'pending';

CREATE TABLE messages (
    id INTEGER PRIMARY KEY,
    workspace_id INTEGER NOT NULL,
    conversation_id INTEGER NOT NULL,
    sender_id INTEGER NOT NULL,
    body TEXT NOT NULL CHECK (length(trim(body)) > 0 AND length(body) <= 4000),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    client_message_id TEXT NOT NULL CHECK (length(trim(client_message_id)) > 0),
    FOREIGN KEY (workspace_id, conversation_id) REFERENCES conversations(workspace_id, id),
    FOREIGN KEY (workspace_id, sender_id) REFERENCES workspace_members(workspace_id, user_id),
    UNIQUE (conversation_id, sender_id, client_message_id)
);
CREATE INDEX messages_by_conversation ON messages(conversation_id, id);

-- 로그인 사용자 ID로 필터링해 목록, 기록, 검색, 전송에 공통 사용한다.
CREATE TABLE channel_visibility_editors (
    conversation_id INTEGER NOT NULL REFERENCES conversations(id),
    user_id INTEGER NOT NULL REFERENCES users(id),
    PRIMARY KEY(conversation_id,user_id)
);
CREATE VIEW conversation_access AS
SELECT c.workspace_id, c.id AS conversation_id, w.user_id
FROM conversations AS c
JOIN workspace_members AS w ON w.workspace_id = c.workspace_id AND w.status = 'active'
WHERE c.kind = 'public_channel'
   OR (c.kind = 'direct' AND w.user_id IN (c.dm_user_low_id, c.dm_user_high_id))
   OR (c.kind='private_channel' AND EXISTS (SELECT 1 FROM channel_visibility_editors e
       WHERE e.conversation_id=c.id AND e.user_id=w.user_id))
   OR EXISTS (SELECT 1 FROM private_channel_members AS m
              WHERE m.conversation_id = c.id AND m.user_id = w.user_id);

CREATE TRIGGER check_conversation_creator BEFORE INSERT ON conversations
WHEN NOT EXISTS (SELECT 1 FROM workspace_members WHERE workspace_id = NEW.workspace_id
                 AND user_id = NEW.created_by AND status = 'active')
  OR (NEW.kind = 'direct' AND 2 <> (SELECT count(*) FROM workspace_members
      WHERE workspace_id = NEW.workspace_id AND status = 'active'
        AND user_id IN (NEW.dm_user_low_id, NEW.dm_user_high_id)))
BEGIN
    SELECT RAISE(ABORT, 'inactive conversation participant');
END;

CREATE TRIGGER preserve_conversation_identity
BEFORE UPDATE OF id, workspace_id, created_by, dm_user_low_id, dm_user_high_id ON conversations
BEGIN
    SELECT RAISE(ABORT, 'conversation identity is immutable');
END;

CREATE TRIGGER preserve_dm_kind BEFORE UPDATE OF kind ON conversations
WHEN NEW.kind <> OLD.kind AND (NEW.kind='direct' OR OLD.kind='direct')
BEGIN
    SELECT RAISE(ABORT, 'direct conversation kind is immutable');
END;

CREATE TRIGGER add_private_channel_creator AFTER INSERT ON conversations
WHEN NEW.kind = 'private_channel'
BEGIN
    INSERT INTO private_channel_members(workspace_id, conversation_id, user_id, role)
    VALUES (NEW.workspace_id, NEW.id, NEW.created_by, 'manager');
END;

CREATE TABLE workspace_admins (
    workspace_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    PRIMARY KEY(workspace_id,user_id),
    FOREIGN KEY(workspace_id,user_id) REFERENCES workspace_members(workspace_id,user_id) ON DELETE CASCADE
);

CREATE TRIGGER check_invitation BEFORE INSERT ON channel_invitations
WHEN NEW.status <> 'pending'
  OR (NOT EXISTS (SELECT 1 FROM private_channel_members AS m JOIN workspace_members AS w
                 ON w.workspace_id = m.workspace_id AND w.user_id = m.user_id
                 WHERE m.conversation_id = NEW.conversation_id AND m.user_id = NEW.inviter_id
                   AND m.role = 'manager' AND w.status = 'active')
      AND NOT EXISTS (SELECT 1 FROM workspace_admins a JOIN conversation_access ca
                      ON ca.workspace_id=a.workspace_id AND ca.user_id=a.user_id
                      JOIN conversations c ON c.id=ca.conversation_id
                      WHERE a.workspace_id=NEW.workspace_id AND a.user_id=NEW.inviter_id
                        AND c.id=NEW.conversation_id AND c.kind='private_channel'))
  OR NOT EXISTS (SELECT 1 FROM workspace_members WHERE workspace_id = NEW.workspace_id
                 AND user_id = NEW.invitee_id AND status = 'active')
  OR EXISTS (SELECT 1 FROM private_channel_members WHERE conversation_id = NEW.conversation_id
             AND user_id = NEW.invitee_id)
BEGIN
    SELECT RAISE(ABORT, 'invalid channel invitation');
END;

CREATE TRIGGER resolve_invitation_once BEFORE UPDATE ON channel_invitations
WHEN OLD.status <> 'pending' OR NEW.status = 'pending' OR NEW.id <> OLD.id
  OR NEW.workspace_id <> OLD.workspace_id OR NEW.conversation_id <> OLD.conversation_id
  OR NEW.invitee_id <> OLD.invitee_id OR NEW.inviter_id <> OLD.inviter_id
  OR NEW.created_at <> OLD.created_at
BEGIN
    SELECT RAISE(ABORT, 'invalid invitation transition');
END;

CREATE TRIGGER join_on_accept BEFORE UPDATE OF status ON channel_invitations
WHEN NEW.status = 'accepted'
BEGIN
    INSERT INTO private_channel_members(workspace_id, conversation_id, user_id, role, invitation_id)
    VALUES (NEW.workspace_id, NEW.conversation_id, NEW.invitee_id, 'member', NEW.id);
END;

CREATE TRIGGER check_private_member BEFORE INSERT ON private_channel_members
WHEN NOT EXISTS (
    SELECT 1 FROM conversations AS c JOIN workspace_members AS w ON w.workspace_id = c.workspace_id
    WHERE c.id = NEW.conversation_id AND c.kind = 'private_channel'
      AND w.user_id = NEW.user_id AND w.status = 'active'
      AND ((NEW.role = 'manager' AND NEW.invitation_id IS NULL AND c.created_by = NEW.user_id)
           OR (NEW.role = 'member' AND EXISTS (
               SELECT 1 FROM channel_invitations AS i WHERE i.conversation_id = c.id
                 AND i.invitee_id = NEW.user_id AND i.status = 'pending'
                 AND i.id = NEW.invitation_id))))
BEGIN
    SELECT RAISE(ABORT, 'invalid private channel membership');
END;

CREATE TRIGGER preserve_membership_identity
BEFORE UPDATE OF workspace_id, conversation_id, user_id, invitation_id ON private_channel_members
BEGIN
    SELECT RAISE(ABORT, 'membership identity is immutable');
END;

CREATE TRIGGER check_message_access BEFORE INSERT ON messages
WHEN NOT EXISTS (SELECT 1 FROM conversation_access WHERE workspace_id = NEW.workspace_id
                 AND conversation_id = NEW.conversation_id AND user_id = NEW.sender_id)
BEGIN
    SELECT RAISE(ABORT, 'message access denied');
END;

CREATE TRIGGER preserve_message_identity
BEFORE UPDATE OF id, workspace_id, conversation_id, sender_id, client_message_id ON messages
BEGIN
    SELECT RAISE(ABORT, 'message identity is immutable');
END;

CREATE TABLE IF NOT EXISTS conversation_reads (
    conversation_id INTEGER NOT NULL REFERENCES conversations(id),
    user_id INTEGER NOT NULL REFERENCES users(id),
    last_read_id INTEGER NOT NULL REFERENCES messages(id),
    PRIMARY KEY (conversation_id, user_id)
);

COMMIT;
