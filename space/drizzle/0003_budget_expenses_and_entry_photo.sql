ALTER TABLE plans ADD COLUMN budget_yen INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE diary_entries ADD COLUMN budget_yen INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE diary_entries ADD COLUMN transport_cost_yen INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE diary_entries ADD COLUMN food_cost_yen INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE diary_entries ADD COLUMN souvenir_cost_yen INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE diary_entries ADD COLUMN other_cost_yen INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE diary_entries ADD COLUMN expense_note TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE diary_entries ADD COLUMN photo_blob_key TEXT;
--> statement-breakpoint
ALTER TABLE diary_entries ADD COLUMN photo_caption TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE diary_entries ADD COLUMN photo2_blob_key TEXT;
--> statement-breakpoint
ALTER TABLE diary_entries ADD COLUMN photo3_blob_key TEXT;
