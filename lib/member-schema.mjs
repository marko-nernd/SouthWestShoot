export const memberSchema = `
 CREATE TABLE IF NOT EXISTS account_email_changes (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  current_email TEXT NOT NULL,
  new_email TEXT NOT NULL,
  expires BIGINT NOT NULL
 );
 CREATE INDEX IF NOT EXISTS account_email_changes_expiry ON account_email_changes(expires);
 CREATE TABLE IF NOT EXISTS shoot_ratings (
  request_id TEXT PRIMARY KEY REFERENCES requests(id) ON DELETE CASCADE,
  half_stars INTEGER NOT NULL CHECK(half_stars BETWEEN 1 AND 10),
  created TEXT NOT NULL
 );
`;
