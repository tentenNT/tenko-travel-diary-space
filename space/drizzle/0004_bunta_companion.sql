ALTER TABLE candidates ADD COLUMN pet_friendly integer NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE candidates ADD COLUMN pet_note text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE plans ADD COLUMN with_bunta integer NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE diary_entries ADD COLUMN with_bunta integer NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE diary_entries ADD COLUMN bunta_note text NOT NULL DEFAULT '';
