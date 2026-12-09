CREATE TABLE meetup_area_crowd_reports (
  meetup_id TEXT NOT NULL REFERENCES meetups(id) ON DELETE CASCADE,
  area TEXT NOT NULL,
  member_id TEXT NOT NULL,
  level TEXT NOT NULL CHECK (level IN ('quiet', 'moderate', 'busy')),
  observed_at INTEGER NOT NULL,
  PRIMARY KEY (meetup_id, area, member_id)
);
