import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const candidates = sqliteTable("candidates", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  area: text("area").notNull().default(""),
  address: text("address").notNull().default(""),
  summary: text("summary").notNull().default(""),
  food: text("food").notNull().default(""),
  characterName: text("character_name").notNull().default(""),
  sermonTheme: text("sermon_theme").notNull().default(""),
  sourceUrl: text("source_url").notNull().default(""),
  imageKey: text("image_key").notNull().default(""),
  petFriendly: integer("pet_friendly").notNull().default(0),
  petNote: text("pet_note").notNull().default(""),
  status: text("status", { enum: ["candidate", "visited"] }).notNull().default("candidate"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const plans = sqliteTable("plans", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  candidateId: integer("candidate_id"),
  title: text("title").notNull(),
  date: text("date").notNull(),
  // 終了日（任意）。海外など宿泊を伴う複数日の旅で使う。空文字＝日帰り。
  endDate: text("end_date").notNull().default(""),
  transport: text("transport").notNull().default("自転車"),
  departFrom: text("depart_from").notNull().default("船橋法典駅"),
  notes: text("notes").notNull().default(""),
  budgetYen: integer("budget_yen").notNull().default(0),
  withBunta: integer("with_bunta").notNull().default(0),
  status: text("status", { enum: ["planned", "done", "cancelled"] }).notNull().default("planned"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const prepItems = sqliteTable("prep_items", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  planId: integer("plan_id").notNull(),
  label: text("label").notNull(),
  done: integer("done").notNull().default(0),
  sort: integer("sort").notNull().default(0),
});

export const diaryEntries = sqliteTable("diary_entries", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  planId: integer("plan_id"),
  date: text("date").notNull(),
  endDate: text("end_date").notNull().default(""),
  title: text("title").notNull(),
  place: text("place").notNull().default(""),
  transport: text("transport").notNull().default("自転車"),
  food: text("food").notNull().default(""),
  characterName: text("character_name").notNull().default(""),
  sermon: text("sermon").notNull().default(""),
  body: text("body").notNull().default(""),
  rating: integer("rating").notNull().default(5),
  budgetYen: integer("budget_yen").notNull().default(0),
  transportCostYen: integer("transport_cost_yen").notNull().default(0),
  foodCostYen: integer("food_cost_yen").notNull().default(0),
  souvenirCostYen: integer("souvenir_cost_yen").notNull().default(0),
  // 宿泊費。海外（1〜2泊）など泊まる旅で使う。日帰りは0。
  lodgingCostYen: integer("lodging_cost_yen").notNull().default(0),
  otherCostYen: integer("other_cost_yen").notNull().default(0),
  expenseNote: text("expense_note").notNull().default(""),
  photoBlobKey: text("photo_blob_key"),
  photo2BlobKey: text("photo2_blob_key"),
  photo3BlobKey: text("photo3_blob_key"),
  photo4BlobKey: text("photo4_blob_key"),
  photo5BlobKey: text("photo5_blob_key"),
  photoCaption: text("photo_caption").notNull().default(""),
  withBunta: integer("with_bunta").notNull().default(0),
  buntaNote: text("bunta_note").notNull().default(""),
  // トラブルも旅の醍醐味。失敗・空振りと、思いがけない相手との出会いを正直に残す。
  troubleKind: text("trouble_kind").notNull().default(""),
  trouble: text("trouble").notNull().default(""),
  unexpectedName: text("unexpected_name").notNull().default(""),
  unexpectedNote: text("unexpected_note").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});
