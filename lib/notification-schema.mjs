export const notificationSchema = `
 CREATE TABLE IF NOT EXISTS member_notifications(
  id TEXT PRIMARY KEY,
  recipient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject TEXT NOT NULL,
  message TEXT NOT NULL,
  created TEXT NOT NULL,
  read_at TEXT
 );
 CREATE INDEX IF NOT EXISTS member_notifications_inbox ON member_notifications(recipient_id,created DESC,id DESC);
 CREATE INDEX IF NOT EXISTS member_notifications_unread ON member_notifications(recipient_id) WHERE read_at IS NULL;
 CREATE INDEX IF NOT EXISTS member_notifications_sent ON member_notifications(created DESC,id DESC);
 CREATE TABLE IF NOT EXISTS notification_replies(
  id TEXT PRIMARY KEY,
  notification_id TEXT NOT NULL REFERENCES member_notifications(id) ON DELETE CASCADE,
  author_role TEXT NOT NULL CHECK(author_role IN ('admin','member')),
  message TEXT NOT NULL,
  created TEXT NOT NULL,
  read_at TEXT
 );
 CREATE INDEX IF NOT EXISTS notification_replies_by_thread ON notification_replies(notification_id,created,id);
 CREATE INDEX IF NOT EXISTS notification_replies_unread ON notification_replies(author_role,notification_id) WHERE read_at IS NULL;
`;
