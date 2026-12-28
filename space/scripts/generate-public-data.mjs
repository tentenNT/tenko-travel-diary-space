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

function assertSnapshot(input) {
  if (!isRecord(input)) throw new Error("入力スナップショットがオブジェクトではありません");
  if (input.version !== 1) throw new Error("入力スナップショットの version は 1 である必要があります");
  if (typeof input.updatedAt !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(input.updatedAt)) {
    throw new Error("入力スナップショットの updatedAt は YYYY-MM-DD である必要があります");
  }
  for (const key of ["candidates", "plans", "entries"]) {
    if (!Array.isArray(input[key]) || !input[key].every(isRecord)) {
      throw new Error(`入力スナップショットの ${key} はオブジェクト配列である必要があります`);
    }
  }
  const ids = new Set();
  for (const entry of input.entries) {
    if (!Number.isInteger(entry.id)) throw new Error("日記 id は整数である必要があります");
    if (ids.has(entry.id)) throw new Error(`日記 id が重複しています: ${entry.id}`);
    ids.add(entry.id);
    if (typeof entry.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(entry.date)) {
      throw new Error(`日記 ${entry.id} の date は YYYY-MM-DD である必要があります`);
    }
  }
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

export function generatePublicData(input) {
  assertSnapshot(input);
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
    entries: input.entries.map(entrySummary),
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
