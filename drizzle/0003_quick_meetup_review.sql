ALTER TABLE meetups ADD COLUMN quick_version INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE meetups ADD COLUMN quick_review TEXT;
--> statement-breakpoint
CREATE TRIGGER invalidate_quick_review_after_reply
AFTER UPDATE OF reply ON meetup_guests
WHEN OLD.reply IS NOT NEW.reply
BEGIN
  UPDATE meetups SET quick_version = quick_version + 1
  WHERE id = NEW.meetup_id AND result IS NULL
    AND NOT EXISTS (SELECT 1 FROM meetup_outings WHERE meetup_id = NEW.meetup_id);
END;
