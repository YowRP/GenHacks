CREATE TABLE meetup_map_origins (
  meetup_id TEXT NOT NULL REFERENCES meetups(id) ON DELETE CASCADE,
  member_id TEXT NOT NULL,
  starting_area TEXT NOT NULL,
  PRIMARY KEY (meetup_id, member_id)
);
