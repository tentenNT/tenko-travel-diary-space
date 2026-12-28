import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  parsePublicCandidates,
  parsePublicEntry,
  parsePublicIndex,
  parsePublicPlans,
} from "./publicData";
import { PUBLIC_DATA_ASSET_URLS } from "./public-data/registry.generated";

const publicDataDir = fileURLToPath(new URL("./public-data/", import.meta.url));

async function readJson(fileName: string): Promise<unknown> {
  return JSON.parse(await readFile(path.join(publicDataDir, fileName), "utf8")) as unknown;
}

function sha256(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

describe("分割公開JSON", () => {
  test("snapshotId、集計、要約、詳細、ハッシュが一致する", async () => {
    const index = parsePublicIndex(await readJson("index.json"));
    expect(index.summary).toEqual({
      candidateCount: 11,
      entryCount: 2,
      overseasCount: 0,
      planCount: 2,
      plannedPlanCount: 0,
      remainingBudgetYen: 3636,
      sermonCount: 2,
      totalCostYen: 4864,
      troubleCount: 2,
      unexpectedCount: 2,
      withBuntaCount: 1,
    });
    expect(index.entries.map((entry) => entry.id)).toEqual([2, 1]);
    expect(index.plannedPlans).toEqual([]);

    const candidates = parsePublicCandidates(
      await readJson("candidates.json"),
      index.snapshotId,
    );
    const plans = parsePublicPlans(await readJson("plans.json"), index.snapshotId);
    expect(candidates).toHaveLength(index.summary.candidateCount);
    expect(plans).toHaveLength(index.summary.planCount);

    for (const summary of index.entries) {
      const detail = parsePublicEntry(
        await readJson(summary.file),
        summary.file,
        index.snapshotId,
        summary.id,
      );
      expect(detail.title).toBe(summary.title);
      expect(detail.date).toBe(summary.date);
      expect(detail.photoUrls[0] ?? "").toBe(summary.photoUrl);
    }

    for (const [fileName, metadata] of Object.entries(index.files)) {
      const content = await readFile(path.join(publicDataDir, fileName), "utf8");
      expect(Buffer.byteLength(content, "utf8")).toBe(metadata.bytes);
      expect(sha256(content)).toBe(metadata.sha256);
    }
  });

  test("registryの対象ファイルがすべて存在する", async () => {
    expect(Object.keys(PUBLIC_DATA_ASSET_URLS).sort()).toEqual([
      "candidates.json",
      "entries/2026-12-22-entry-1.json",
      "entries/2026-12-28-entry-2.json",
      "index.json",
      "plans.json",
    ]);
    for (const [fileName, url] of Object.entries(PUBLIC_DATA_ASSET_URLS)) {
      expect(typeof url).toBe("string");
      expect(url.length).toBeGreaterThan(0);
      await expect(readFile(path.join(publicDataDir, fileName), "utf8")).resolves.toContain(
        '"snapshotId"',
      );
    }
  });

  test("生成は同一入力でバイト同一になる", async () => {
    // 生成スクリプトはリポジトリ直下のJavaScriptで、型宣言を持たない。
    const generatorSpecifier = "../../scripts/generate-public-data.mjs";
    const generator = await import(generatorSpecifier) as {
      generatePublicData: (input: unknown) => {
        files: Map<string, string>;
        registry: string;
        snapshotId: string;
      };
    };
    const candidates = parsePublicCandidates(
      await readJson("candidates.json"),
      parsePublicIndex(await readJson("index.json")).snapshotId,
    );
    const index = parsePublicIndex(await readJson("index.json"));
    const plans = parsePublicPlans(await readJson("plans.json"), index.snapshotId);
    const entries = await Promise.all(index.entries.map(async (summary) =>
      parsePublicEntry(
        await readJson(summary.file),
        summary.file,
        index.snapshotId,
        summary.id,
      )));
    const input = {
      version: 1,
      updatedAt: index.updatedAt,
      candidates,
      plans,
      entries,
    };
    const first = generator.generatePublicData(input);
    const second = generator.generatePublicData(structuredClone(input));
    expect(first.snapshotId).toBe(index.snapshotId);
    expect([...first.files.entries()]).toEqual([...second.files.entries()]);
    expect(first.registry).toBe(second.registry);
    for (const [fileName, content] of first.files) {
      expect(await readFile(path.join(publicDataDir, fileName), "utf8")).toBe(content);
    }
    expect(await readFile(path.join(publicDataDir, "registry.generated.ts"), "utf8"))
      .toBe(first.registry);
  });
});

describe("公開JSON検証", () => {
  const snapshotId = "a".repeat(64);
  const metadata = {
    schemaVersion: 1,
    snapshotId,
    generatedAt: "2026-12-28",
    updatedAt: "2026-12-28",
  };

  test("snapshotId不一致を拒否する", () => {
    expect(() => parsePublicCandidates(
      { ...metadata, candidates: [] },
      "b".repeat(64),
    )).toThrow("snapshotId");
  });

  test("候補・予定・日記の形不正を拒否する", () => {
    expect(() => parsePublicCandidates(
      { ...metadata, candidates: [{ id: 1 }] },
      snapshotId,
    )).toThrow("データ形");
    expect(() => parsePublicPlans(
      { ...metadata, plans: [{ id: 1, prep: "x" }] },
      snapshotId,
    )).toThrow("データ形");
    expect(() => parsePublicEntry(
      { ...metadata, entry: { id: 1, photoUrls: [1] } },
      "entries/test.json",
      snapshotId,
      1,
    )).toThrow("データ形");
  });

  test("索引の集計・要約・ファイル情報不正を拒否する", () => {
    expect(() => parsePublicIndex({
      ...metadata,
      summary: {},
      entries: [],
      files: {},
    })).toThrow("集計");
    expect(() => parsePublicIndex({
      ...metadata,
      summary: {
        candidateCount: 0,
        entryCount: 0,
        overseasCount: 0,
        planCount: 0,
        plannedPlanCount: 0,
        remainingBudgetYen: 0,
        sermonCount: 0,
        totalCostYen: 0,
        troubleCount: 0,
        unexpectedCount: 0,
        withBuntaCount: 0,
      },
      entries: [{ id: 1 }],
      files: {},
      plannedPlans: [],
    })).toThrow("日記要約");
  });
});
