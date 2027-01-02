#!/usr/bin/env node
// ローカルDBから取得した公開用スナップショットJSONを、用途別＋日付別の
// 静的JSONへ決定的に分割する。正本はローカルDBであり、このスクリプトの
// 生成物は手で編集しない。
//
// 使い方:
//   bun space/scripts/generate-public-data.mjs <snapshot.json>
//   node space/scripts/generate-public-data.mjs <snapshot.json>
//
// 入力は {version, updatedAt, candidates, plans, entries} の形。
// 出力先は space/client/src/public-data/ で、古い entries/*.json は掃除する。

import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const PUBLIC_DATA_SCHEMA_VERSION = 1;

const spaceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const defaultOutputDir = path.join(spaceRoot, "client/src/public-data");

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function fail(message) {
  throw new Error(`入力スナップショットが不正です: ${message}`);
}

function assertExactKeys(record, keys, label) {
  const actual = Object.keys(record).sort();
  const expected = [...keys].sort();
  if (actual.length !== expected.length || actual.some((key, i) => key !== expected[i])) {
    fail(`${label} の項目は ${expected.join(", ")} である必要があります`);
  }
}

function assertString(record, key, label) {
  if (typeof record[key] !== "string") fail(`${label}.${key} は文字列である必要があります`);
}

function assertBoolean(record, key, label) {
  if (typeof record[key] !== "boolean") fail(`${label}.${key} は真偽値である必要があります`);
}

function assertInteger(record, key, label, { min = null, max = null } = {}) {
  const value = record[key];
  if (!Number.isInteger(value)) fail(`${label}.${key} は整数である必要があります`);
  if (min !== null && value < min) fail(`${label}.${key} は ${min} 以上である必要があります`);
  if (max !== null && value > max) fail(`${label}.${key} は ${max} 以下である必要があります`);
}

function assertId(record, label) {
  assertInteger(record, "id", label, { min: 1 });
}

function assertNullableId(record, key, label) {
  if (record[key] !== null) assertInteger(record, key, label, { min: 1 });
}

function isRealDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day;
}

function assertDateRange(record, label) {
  if (!isRealDate(record.date)) fail(`${label}.date は実在する YYYY-MM-DD である必要があります`);
  if (record.endDate !== "" && !isRealDate(record.endDate)) {
    fail(`${label}.endDate は空文字または実在する YYYY-MM-DD である必要があります`);
  }
  if (record.endDate !== "" && record.endDate < record.date) {
    fail(`${label}.endDate は date 以後である必要があります`);
  }
}

function assertUniqueIds(items, label) {
  const ids = new Set();
  for (const item of items) {
    if (ids.has(item.id)) fail(`${label} id が重複しています: ${item.id}`);
    ids.add(item.id);
  }
  return ids;
}

function assertCandidate(candidate, index) {
  const label = `candidates[${index}]`;
  if (!isRecord(candidate)) fail(`${label} はオブジェクトである必要があります`);
  assertExactKeys(candidate, [
    "id", "name", "area", "address", "summary", "food", "characterName",
    "sermonTheme", "sourceUrl", "imageKey", "petFriendly", "petNote", "status",
  ], label);
  assertId(candidate, label);
  for (const key of [
    "name", "area", "address", "summary", "food", "characterName",
    "sermonTheme", "sourceUrl", "imageKey", "petNote",
  ]) assertString(candidate, key, label);
  assertBoolean(candidate, "petFriendly", label);
  if (candidate.status !== "candidate" && candidate.status !== "visited") {
    fail(`${label}.status は candidate または visited である必要があります`);
  }
}

function assertPlan(plan, index, candidateIds, prepIds) {
  const label = `plans[${index}]`;
  if (!isRecord(plan)) fail(`${label} はオブジェクトである必要があります`);
  assertExactKeys(plan, [
    "id", "candidateId", "title", "date", "endDate", "transport",
    "departFrom", "notes", "budgetYen", "withBunta", "status", "prep",
  ], label);
  assertId(plan, label);
  assertNullableId(plan, "candidateId", label);
  if (plan.candidateId !== null && !candidateIds.has(plan.candidateId)) {
    fail(`${label}.candidateId が候補を参照していません: ${plan.candidateId}`);
  }
  for (const key of ["title", "date", "endDate", "transport", "departFrom", "notes"]) {
    assertString(plan, key, label);
  }
  assertDateRange(plan, label);
  assertInteger(plan, "budgetYen", label, { min: 0 });
  assertBoolean(plan, "withBunta", label);
  if (!["planned", "done", "cancelled"].includes(plan.status)) {
    fail(`${label}.status は planned、done、cancelled のいずれかである必要があります`);
  }
  if (!Array.isArray(plan.prep)) fail(`${label}.prep は配列である必要があります`);
  plan.prep.forEach((item, prepIndex) => {
    const prepLabel = `${label}.prep[${prepIndex}]`;
    if (!isRecord(item)) fail(`${prepLabel} はオブジェクトである必要があります`);
    assertExactKeys(item, ["id", "label", "done"], prepLabel);
    assertId(item, prepLabel);
    if (prepIds.has(item.id)) fail(`prep id が重複しています: ${item.id}`);
    prepIds.add(item.id);
    assertString(item, "label", prepLabel);
    assertBoolean(item, "done", prepLabel);
  });
}

function assertEntry(entry, index, planIds) {
  const label = `entries[${index}]`;
  if (!isRecord(entry)) fail(`${label} はオブジェクトである必要があります`);
  assertExactKeys(entry, [
    "id", "planId", "date", "endDate", "title", "place", "transport", "food",
    "characterName", "sermon", "body", "rating", "budgetYen",
    "transportCostYen", "foodCostYen", "souvenirCostYen", "lodgingCostYen",
    "otherCostYen", "totalCostYen", "expenseNote", "photoUrls", "photoCaption",
    "withBunta", "buntaNote", "troubleKind", "trouble", "unexpectedName",
    "unexpectedNote",
  ], label);
  assertId(entry, label);
  assertNullableId(entry, "planId", label);
  if (entry.planId !== null && !planIds.has(entry.planId)) {
    fail(`${label}.planId が予定を参照していません: ${entry.planId}`);
  }
  for (const key of [
    "date", "endDate", "title", "place", "transport", "food", "characterName",
    "sermon", "body", "expenseNote", "photoCaption", "buntaNote",
    "troubleKind", "trouble", "unexpectedName", "unexpectedNote",
  ]) assertString(entry, key, label);
  assertDateRange(entry, label);
  assertInteger(entry, "rating", label, { min: 1, max: 5 });
  for (const key of [
    "budgetYen", "transportCostYen", "foodCostYen", "souvenirCostYen",
    "lodgingCostYen", "otherCostYen", "totalCostYen",
  ]) assertInteger(entry, key, label, { min: 0 });
  if (!Array.isArray(entry.photoUrls)
    || entry.photoUrls.length > 5
    || !entry.photoUrls.every((url) => {
      if (typeof url !== "string" || url.length === 0) return false;
      try {
        return new URL(url).protocol === "https:";
      } catch {
        return false;
      }
    })) {
    fail(`${label}.photoUrls は5件以下のHTTPS絶対URL配列である必要があります`);
  }
  assertBoolean(entry, "withBunta", label);
}

export function assertSnapshot(input) {
  if (!isRecord(input)) fail("オブジェクトではありません");
  assertExactKeys(input, ["version", "updatedAt", "candidates", "plans", "entries"], "入力スナップショット");
  if (input.version !== 1) fail("version は 1 である必要があります");
  if (!isRealDate(input.updatedAt)) {
    fail("updatedAt は実在する YYYY-MM-DD である必要があります");
  }
  for (const key of ["candidates", "plans", "entries"]) {
    if (!Array.isArray(input[key])) fail(`${key} は配列である必要があります`);
  }

  input.candidates.forEach(assertCandidate);
  const candidateIds = assertUniqueIds(input.candidates, "候補");

  const prepIds = new Set();
  input.plans.forEach((plan, index) => assertPlan(plan, index, candidateIds, prepIds));
  const planIds = assertUniqueIds(input.plans, "予定");

  input.entries.forEach((entry, index) => assertEntry(entry, index, planIds));
  assertUniqueIds(input.entries, "日記");
}

function sortValue(value) {
  if (Array.isArray(value)) return value.map(sortValue);
  if (!isRecord(value)) return value;
  return Object.fromEntries(
    Object.keys(value).sort().map((key) => [key, sortValue(value[key])]),
  );
}

export function canonicalJson(value) {
  return JSON.stringify(sortValue(value));
}

export function prettyJson(value) {
  return `${JSON.stringify(sortValue(value), null, 2)}\n`;
}

export function sha256Hex(text) {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

function entryFileName(entry) {
  return `entries/${entry.date}-entry-${entry.id}.json`;
}

function summarize(input) {
  const entries = input.entries;
  return {
    candidateCount: input.candidates.length,
    entryCount: entries.length,
    overseasCount: entries.filter((entry) => entry.transport === "飛行機").length,
    planCount: input.plans.length,
    plannedPlanCount: input.plans.filter((plan) => plan.status === "planned").length,
    remainingBudgetYen: entries.reduce(
      (sum, entry) => sum + (Number(entry.budgetYen) - Number(entry.totalCostYen)),
      0,
    ),
    sermonCount: entries.filter((entry) => entry.characterName).length,
    totalCostYen: entries.reduce((sum, entry) => sum + Number(entry.totalCostYen), 0),
    troubleCount: entries.filter((entry) => entry.trouble).length,
    unexpectedCount: entries.filter((entry) => entry.unexpectedName || entry.unexpectedNote).length,
    withBuntaCount: entries.filter((entry) => entry.withBunta).length,
  };
}

function entrySummary(entry) {
  return {
    characterName: entry.characterName,
    date: entry.date,
    endDate: entry.endDate,
    file: entryFileName(entry),
    food: entry.food,
    hasTrouble: Boolean(entry.trouble),
    hasUnexpected: Boolean(entry.unexpectedName || entry.unexpectedNote),
    id: entry.id,
    photoUrl: Array.isArray(entry.photoUrls) ? (entry.photoUrls[0] ?? "") : "",
    place: entry.place,
    rating: entry.rating,
    title: entry.title,
    transport: entry.transport,
    withBunta: entry.withBunta,
  };
}

function registrySource(fileNames) {
  const imports = [];
  const entries = [];
  fileNames.forEach((fileName, index) => {
    const variable = `publicDataAsset${index}`;
    imports.push(`import ${variable} from "./${fileName}" with { type: "file" };`);
    entries.push(`  ${JSON.stringify(fileName)}: ${variable} as unknown as string,`);
  });
  return `// このファイルは space/scripts/generate-public-data.mjs が生成する。手で編集しない。
// TypeScriptはJSON importをオブジェクトとして扱うが、Bunのfileローダーは
// 独立出力された静的ファイルのURL文字列を返すため、狭いcastで受ける。
// ここにはデータ本体を含めず、相対ファイル名から静的資産URLへの対応だけを置く。
${imports.join("\n")}

export const PUBLIC_DATA_ASSET_URLS: Readonly<Record<string, string>> = {
${entries.join("\n")}
};
`;
}

export function generatePublicData(rawInput) {
  assertSnapshot(rawInput);
  // 入力配列の並びに依らず同じ出力になるよう、IDの昇順へ正規化する。
  const byId = (a, b) => a.id - b.id;
  const input = {
    ...rawInput,
    candidates: [...rawInput.candidates].sort(byId),
    plans: [...rawInput.plans].sort(byId),
    entries: [...rawInput.entries].sort(byId),
  };
  const snapshotId = sha256Hex(canonicalJson(input));
  const metadata = {
    generatedAt: input.updatedAt,
    schemaVersion: PUBLIC_DATA_SCHEMA_VERSION,
    snapshotId,
    updatedAt: input.updatedAt,
  };

  const payloads = new Map();
  payloads.set("candidates.json", {
    ...metadata,
    candidates: input.candidates,
  });
  payloads.set("plans.json", {
    ...metadata,
    plans: input.plans,
  });
  for (const entry of input.entries) {
    payloads.set(entryFileName(entry), {
      ...metadata,
      entry,
    });
  }

  const files = new Map();
  const fileMetadata = {};
  for (const [fileName, payload] of payloads) {
    const content = prettyJson(payload);
    files.set(fileName, content);
    fileMetadata[fileName] = {
      bytes: Buffer.byteLength(content, "utf8"),
      count: fileName === "candidates.json"
        ? input.candidates.length
        : fileName === "plans.json"
          ? input.plans.length
          : 1,
      sha256: sha256Hex(content),
    };
  }

  const index = {
    ...metadata,
    // 日記一覧は新しい日記が先（日付の降順、同日はIDの降順）。
    entries: [...input.entries]
      .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)
      .map(entrySummary),
    // index.json 自身のハッシュは自己参照になるため含めない。
    // index.json は registry.generated.ts のハッシュ付き資産URLで取得し、
    // 候補・予定・日記詳細はここに記録したバイト数とSHA-256で検証する。
    files: fileMetadata,
    plannedPlans: input.plans
      .filter((plan) => plan.status === "planned")
      .map((plan) => ({ date: plan.date, title: plan.title })),
    summary: summarize(input),
  };
  files.set("index.json", prettyJson(index));

  const registryFileNames = [...files.keys()].sort();
  return {
    files,
    registry: registrySource(registryFileNames),
    snapshotId,
  };
}

export async function writePublicData(input, outputDir = defaultOutputDir) {
  const generated = generatePublicData(input);
  const entriesDir = path.join(outputDir, "entries");
  await mkdir(entriesDir, { recursive: true });

  const expectedEntryFiles = new Set(
    [...generated.files.keys()]
      .filter((fileName) => fileName.startsWith("entries/"))
      .map((fileName) => path.basename(fileName)),
  );
  for (const existing of await readdir(entriesDir)) {
    if (existing.endsWith(".json") && !expectedEntryFiles.has(existing)) {
      await rm(path.join(entriesDir, existing));
    }
  }

  for (const [fileName, content] of generated.files) {
    const destination = path.join(outputDir, fileName);
    await mkdir(path.dirname(destination), { recursive: true });
    await writeFile(destination, content, "utf8");
  }
  await writeFile(path.join(outputDir, "registry.generated.ts"), generated.registry, "utf8");
  return generated;
}

async function main(argv) {
  const inputPath = argv[2];
  if (!inputPath) {
    throw new Error("使い方: bun space/scripts/generate-public-data.mjs <snapshot.json>");
  }
  const input = JSON.parse(await readFile(path.resolve(inputPath), "utf8"));
  const generated = await writePublicData(input);
  console.log(`公開用JSONを生成しました: ${generated.files.size}ファイル / snapshotId=${generated.snapshotId}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv).catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
