CREATE TABLE meetup_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  meetup_id TEXT NOT NULL REFERENCES meetups(id) ON DELETE CASCADE,
  sender INTEGER NOT NULL,
  message TEXT NOT NULL CHECK (length(message) BETWEEN 1 AND 360),
  sent_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX meetup_messages_recent ON meetup_messages(meetup_id, id);
