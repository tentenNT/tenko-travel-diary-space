ALTER TABLE plans ADD COLUMN end_date text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE diary_entries ADD COLUMN end_date text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE diary_entries ADD COLUMN lodging_cost_yen integer NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE diary_entries ADD COLUMN photo4_blob_key text;
--> statement-breakpoint
ALTER TABLE diary_entries ADD COLUMN photo5_blob_key text;
