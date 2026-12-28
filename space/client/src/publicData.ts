import { PUBLIC_DATA_ASSET_URLS } from "./public-data/registry.generated";

// 公開リンク版で使う分割JSONの型、検証、取得。
// 正本はローカルDBであり、ここで読むJSONは同一DBスナップショットから
// 生成された配布用コピーである。外部取得は公開側で遮断されるが、
// 同一オリジンの静的JSON資産へのfetchは成立することを実測済み。

export type Candidate = {
  id: number;
  name: string;
  area: string;
  address: string;
  summary: string;
  food: string;
  characterName: string;
  sermonTheme: string;
  sourceUrl: string;
  imageKey: string;
  petFriendly: boolean;
  petNote: string;
  status: "candidate" | "visited";
};

export type Plan = {
  id: number;
  candidateId: number | null;
  title: string;
  date: string;
  endDate: string;
  transport: string;
  departFrom: string;
  notes: string;
  budgetYen: number;
  withBunta: boolean;
  status: "planned" | "done" | "cancelled";
  prep: { id: number; label: string; done: boolean }[];
};

export type Entry = {
  id: number;
  planId: number | null;
  date: string;
  endDate: string;
  title: string;
  place: string;
  transport: string;
  food: string;
  characterName: string;
  sermon: string;
  body: string;
  rating: number;
  budgetYen: number;
  transportCostYen: number;
  foodCostYen: number;
  souvenirCostYen: number;
  lodgingCostYen: number;
  otherCostYen: number;
  totalCostYen: number;
  expenseNote: string;
  photoUrls: string[];
  photoCaption: string;
  withBunta: boolean;
  buntaNote: string;
  troubleKind: string;
  trouble: string;
  unexpectedName: string;
  unexpectedNote: string;
};

export type PublicSummary = {
  candidateCount: number;
  entryCount: number;
  overseasCount: number;
  planCount: number;
  plannedPlanCount: number;
  remainingBudgetYen: number;
  sermonCount: number;
  totalCostYen: number;
  troubleCount: number;
  unexpectedCount: number;
  withBuntaCount: number;
};

export type EntrySummary = {
  characterName: string;
  date: string;
  endDate: string;
  file: string;
  food: string;
  hasTrouble: boolean;
  hasUnexpected: boolean;
  id: number;
  photoUrl: string;
  place: string;
  rating: number;
  title: string;
  transport: string;
  withBunta: boolean;
};

export type PublicFileMetadata = {
  bytes: number;
  count: number;
  sha256: string;
};

export type ViewerInfo = {
  isPublicCopy: boolean;
  viewerSource: string;
};

export type PublicIndexStatus = "idle" | "pending" | "success" | "error";

export type InitialLoadPlan = {
  route: "viewer" | "public-index" | "public-data" | "public-fallback" | "internal-state";
  fetchPublicIndex: boolean;
  fetchInternalState: boolean;
};

// 初期読み込みの経路を純粋関数で固定する。公開コピーの通常経路では
// 軽量な viewer 判定の後に index.json だけを読み、候補・予定・日記全件を
// 含む getState は呼ばない。内部DB全データを取得するのは、ローカル／
// 接続相手の場合と、公開用 index.json の取得に失敗した場合だけである。
export function initialLoadPlan(
  viewer: ViewerInfo | undefined,
  publicIndexStatus: PublicIndexStatus,
): InitialLoadPlan {
  if (!viewer) {
    return { route: "viewer", fetchPublicIndex: false, fetchInternalState: false };
  }
  if (!viewer.isPublicCopy) {
    return { route: "internal-state", fetchPublicIndex: false, fetchInternalState: true };
  }
  if (publicIndexStatus === "success") {
    return { route: "public-data", fetchPublicIndex: false, fetchInternalState: false };
  }
  if (publicIndexStatus === "error") {
    return { route: "public-fallback", fetchPublicIndex: false, fetchInternalState: true };
  }
  return { route: "public-index", fetchPublicIndex: true, fetchInternalState: false };
}

export type PublicIndex = {
  schemaVersion: 1;
  snapshotId: string;
  generatedAt: string;
  updatedAt: string;
  summary: PublicSummary;
  entries: EntrySummary[];
  files: Record<string, PublicFileMetadata>;
  plannedPlans: { date: string; title: string }[];
};

type Rec = Record<string, unknown>;

function isRec(value: unknown): value is Rec {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function isStr(value: unknown): value is string {
  return typeof value === "string";
}
function isNum(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}
function isBool(value: unknown): value is boolean {
  return typeof value === "boolean";
}
function isNumOrNull(value: unknown): value is number | null {
  return value === null || isNum(value);
}
function allStr(record: Rec, keys: string[]): boolean {
  return keys.every((key) => isStr(record[key]));
}
function allNum(record: Rec, keys: string[]): boolean {
  return keys.every((key) => isNum(record[key]));
}
function fail(fileName: string, reason: string): never {
  throw new Error(`${fileName} ${reason}`);
}

function parseMetadata(json: unknown, fileName: string): Rec {
  if (!isRec(json)) fail(fileName, "がオブジェクトではありません");
  if (json.schemaVersion !== 1) fail(fileName, "の schemaVersion が不正です");
  if (!isStr(json.snapshotId) || !/^[0-9a-f]{64}$/.test(json.snapshotId)) {
    fail(fileName, "の snapshotId が不正です");
  }
  if (!isStr(json.generatedAt) || !isStr(json.updatedAt)) {
    fail(fileName, "の生成日または更新日が不正です");
  }
  return json;
}

function validCandidate(value: unknown): value is Candidate {
  return isRec(value)
    && isNum(value.id)
    && allStr(value, ["name", "area", "address", "summary", "food", "characterName", "sermonTheme", "sourceUrl", "imageKey", "petNote"])
    && isBool(value.petFriendly)
    && (value.status === "candidate" || value.status === "visited");
}

function validPlan(value: unknown): value is Plan {
  return isRec(value)
    && Array.isArray(value.prep)
    && value.prep.every((item) => isRec(item) && isNum(item.id) && isStr(item.label) && isBool(item.done))
    && isNum(value.id)
    && isNumOrNull(value.candidateId)
    && allStr(value, ["title", "date", "endDate", "transport", "departFrom", "notes"])
    && isNum(value.budgetYen)
    && isBool(value.withBunta)
    && (value.status === "planned" || value.status === "done" || value.status === "cancelled");
}

function validEntry(value: unknown): value is Entry {
  return isRec(value)
    && Array.isArray(value.photoUrls)
    && value.photoUrls.every(isStr)
    && isNum(value.id)
    && isNumOrNull(value.planId)
    && allStr(value, [
      "date", "endDate", "title", "place", "transport", "food", "characterName",
      "sermon", "body", "expenseNote", "photoCaption", "buntaNote",
      "troubleKind", "trouble", "unexpectedName", "unexpectedNote",
    ])
    && allNum(value, [
      "rating", "budgetYen", "transportCostYen", "foodCostYen",
      "souvenirCostYen", "lodgingCostYen", "otherCostYen", "totalCostYen",
    ])
    && isBool(value.withBunta);
}

function validSummary(value: unknown): value is PublicSummary {
  return isRec(value) && allNum(value, [
    "candidateCount", "entryCount", "overseasCount", "planCount",
    "plannedPlanCount", "remainingBudgetYen", "sermonCount", "totalCostYen",
    "troubleCount", "unexpectedCount", "withBuntaCount",
  ]);
}

function validEntrySummary(value: unknown): value is EntrySummary {
  return isRec(value)
    && isNum(value.id)
    && isNum(value.rating)
    && allStr(value, [
      "characterName", "date", "endDate", "file", "food", "photoUrl",
      "place", "title", "transport",
    ])
    && isBool(value.hasTrouble)
    && isBool(value.hasUnexpected)
    && isBool(value.withBunta);
}

function validFileMetadata(value: unknown): value is PublicFileMetadata {
  return isRec(value)
    && isNum(value.bytes)
    && isNum(value.count)
    && isStr(value.sha256)
    && /^[0-9a-f]{64}$/.test(value.sha256);
}

export function parsePublicIndex(json: unknown): PublicIndex {
  const record = parseMetadata(json, "index.json");
  if (!validSummary(record.summary)) fail("index.json", "の集計が不正です");
  if (!Array.isArray(record.entries) || !record.entries.every(validEntrySummary)) {
    fail("index.json", "の日記要約が不正です");
  }
  if (!isRec(record.files) || !Object.values(record.files).every(validFileMetadata)) {
    fail("index.json", "のファイル情報が不正です");
  }
  const files = record.files as Record<string, PublicFileMetadata>;
  for (const entry of record.entries) {
    if (!files[entry.file]) fail("index.json", `に ${entry.file} のファイル情報がありません`);
  }
  if (!Array.isArray(record.plannedPlans)
    || !record.plannedPlans.every((plan) => isRec(plan) && isStr(plan.date) && isStr(plan.title))) {
    fail("index.json", "の未完了予定要約が不正です");
  }
  if (!files["candidates.json"] || !files["plans.json"]) {
    fail("index.json", "に候補または予定のファイル情報がありません");
  }
  return record as unknown as PublicIndex;
}

function parsePayload<T>(
  json: unknown,
  fileName: string,
  expectedSnapshotId: string,
  pick: (record: Rec) => T | null,
): T {
  const record = parseMetadata(json, fileName);
  if (record.snapshotId !== expectedSnapshotId) {
    fail(fileName, "の snapshotId が index.json と一致しません");
  }
  const value = pick(record);
  if (value === null) fail(fileName, "のデータ形が不正です");
  return value;
}

export function parsePublicCandidates(json: unknown, expectedSnapshotId: string): Candidate[] {
  return parsePayload(json, "candidates.json", expectedSnapshotId, (record) =>
    Array.isArray(record.candidates) && record.candidates.every(validCandidate)
      ? record.candidates
      : null);
}

export function parsePublicPlans(json: unknown, expectedSnapshotId: string): Plan[] {
  return parsePayload(json, "plans.json", expectedSnapshotId, (record) =>
    Array.isArray(record.plans) && record.plans.every(validPlan)
      ? record.plans
      : null);
}

export function parsePublicEntry(
  json: unknown,
  fileName: string,
  expectedSnapshotId: string,
  expectedEntryId: number,
): Entry {
  const entry = parsePayload(json, fileName, expectedSnapshotId, (record) =>
    validEntry(record.entry) ? record.entry : null);
  if (entry.id !== expectedEntryId) {
    fail(fileName, "の日記IDが索引と一致しません");
  }
  return entry;
}

async function sha256Hex(bytes: ArrayBuffer): Promise<string | null> {
  // Web Crypto は安全な文脈でだけ使える。使えない環境では全体を落とさず、
  // バイト数、snapshotId、データ形の検証で表示可否を決める。
  if (!globalThis.crypto?.subtle) return null;
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export async function fetchPublicJson(
  fileName: string,
  metadata?: PublicFileMetadata,
): Promise<unknown> {
  const url = PUBLIC_DATA_ASSET_URLS[fileName];
  if (!url) throw new Error(`${fileName} の静的資産URLが登録されていません`);
  const response = await fetch(url, { headers: { Accept: "application/json" } });
  if (!response.ok) {
    throw new Error(`${fileName} の取得に失敗しました（HTTP ${response.status}）`);
  }
  const bytes = await response.arrayBuffer();
  if (metadata && bytes.byteLength !== metadata.bytes) {
    throw new Error(`${fileName} のバイト数が index.json と一致しません`);
  }
  if (metadata) {
    const actualHash = await sha256Hex(bytes);
    if (actualHash !== null && actualHash !== metadata.sha256) {
      throw new Error(`${fileName} のSHA-256が index.json と一致しません`);
    }
  }
  try {
    return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
  } catch {
    throw new Error(`${fileName} のJSONを読み取れませんでした`);
  }
}

export async function fetchPublicIndex(): Promise<PublicIndex> {
  return parsePublicIndex(await fetchPublicJson("index.json"));
}

export async function fetchPublicCandidates(index: PublicIndex): Promise<Candidate[]> {
  const json = await fetchPublicJson("candidates.json", index.files["candidates.json"]);
  return parsePublicCandidates(json, index.snapshotId);
}

export async function fetchPublicPlans(index: PublicIndex): Promise<Plan[]> {
  const json = await fetchPublicJson("plans.json", index.files["plans.json"]);
  return parsePublicPlans(json, index.snapshotId);
}

export async function fetchPublicEntry(
  index: PublicIndex,
  summary: EntrySummary,
): Promise<Entry> {
  const json = await fetchPublicJson(summary.file, index.files[summary.file]);
  return parsePublicEntry(json, summary.file, index.snapshotId, summary.id);
}

export function summarizeState(state: {
  candidates: Candidate[];
  plans: Plan[];
  entries: Entry[];
}): PublicSummary {
  return {
    candidateCount: state.candidates.length,
    entryCount: state.entries.length,
    overseasCount: state.entries.filter((entry) => entry.transport === "飛行機").length,
    planCount: state.plans.length,
    plannedPlanCount: state.plans.filter((plan) => plan.status === "planned").length,
    remainingBudgetYen: state.entries.reduce(
      (sum, entry) => sum + (entry.budgetYen - entry.totalCostYen),
      0,
    ),
    sermonCount: state.entries.filter((entry) => entry.characterName).length,
    totalCostYen: state.entries.reduce((sum, entry) => sum + entry.totalCostYen, 0),
    troubleCount: state.entries.filter((entry) => entry.trouble).length,
    unexpectedCount: state.entries.filter(
      (entry) => entry.unexpectedName || entry.unexpectedNote,
    ).length,
    withBuntaCount: state.entries.filter((entry) => entry.withBunta).length,
  };
}

export function entryToSummary(entry: Entry): EntrySummary {
  return {
    characterName: entry.characterName,
    date: entry.date,
    endDate: entry.endDate,
    file: "",
    food: entry.food,
    hasTrouble: Boolean(entry.trouble),
    hasUnexpected: Boolean(entry.unexpectedName || entry.unexpectedNote),
    id: entry.id,
    photoUrl: entry.photoUrls[0] ?? "",
    place: entry.place,
    rating: entry.rating,
    title: entry.title,
    transport: entry.transport,
    withBunta: entry.withBunta,
  };
}
