DROP TABLE entry_details;
--> statement-breakpoint
DROP TABLE entries;
--> statement-breakpoint
CREATE TABLE candidates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  area TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  summary TEXT NOT NULL DEFAULT '',
  food TEXT NOT NULL DEFAULT '',
  character_name TEXT NOT NULL DEFAULT '',
  sermon_theme TEXT NOT NULL DEFAULT '',
  source_url TEXT NOT NULL DEFAULT '',
  image_key TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'candidate',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE plans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  candidate_id INTEGER,
  title TEXT NOT NULL,
  date TEXT NOT NULL,
  transport TEXT NOT NULL DEFAULT '自転車',
  depart_from TEXT NOT NULL DEFAULT '船橋法典駅',
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'planned',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE prep_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  plan_id INTEGER NOT NULL,
  label TEXT NOT NULL,
  done INTEGER NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE TABLE diary_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  plan_id INTEGER,
  date TEXT NOT NULL,
  title TEXT NOT NULL,
  place TEXT NOT NULL DEFAULT '',
  transport TEXT NOT NULL DEFAULT '自転車',
  food TEXT NOT NULL DEFAULT '',
  character_name TEXT NOT NULL DEFAULT '',
  sermon TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  rating INTEGER NOT NULL DEFAULT 5,
  created_at INTEGER NOT NULL
);
