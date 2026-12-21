ALTER TABLE diary_entries ADD COLUMN trouble_kind TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE diary_entries ADD COLUMN trouble TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE diary_entries ADD COLUMN unexpected_name TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE diary_entries ADD COLUMN unexpected_note TEXT NOT NULL DEFAULT '';
