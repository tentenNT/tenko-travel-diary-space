import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  initialLoadPlan,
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

async function loadSnapshotInput() {
  const index = parsePublicIndex(await readJson("index.json"));
  const candidates = parsePublicCandidates(
    await readJson("candidates.json"),
    index.snapshotId,
  );
  const plans = parsePublicPlans(await readJson("plans.json"), index.snapshotId);
  const entries = await Promise.all(index.entries.map(async (summary) =>
    parsePublicEntry(
      await readJson(summary.file),
      summary.file,
      index.snapshotId,
      summary.id,
    )));
  return {
    version: 1,
    updatedAt: index.updatedAt,
    candidates,
    plans,
    entries,
  };
}

async function loadGenerator() {
  // 生成スクリプトはJavaScriptで、型宣言を持たない。
  const generatorSpecifier = "../../scripts/generate-public-data.mjs";
  return await import(generatorSpecifier) as {
    generatePublicData: (input: unknown) => {
      files: Map<string, string>;
      registry: string;
      snapshotId: string;
    };
  };
}

describe("初期読み込み経路", () => {
  test("公開コピー通常経路では全データ取得を有効化しない", () => {
    const viewer = { isPublicCopy: true, viewerSource: "cloudflare" };
    expect(initialLoadPlan(undefined, "idle")).toEqual({
      route: "viewer",
      fetchPublicIndex: false,
      fetchInternalState: false,
    });
    expect(initialLoadPlan(viewer, "idle")).toEqual({
      route: "public-index",
      fetchPublicIndex: true,
      fetchInternalState: false,
    });
    expect(initialLoadPlan(viewer, "pending").fetchInternalState).toBe(false);
    expect(initialLoadPlan(viewer, "success")).toEqual({
      route: "public-data",
      fetchPublicIndex: false,
      fetchInternalState: false,
    });
  });

  test("内部全データはローカル／接続相手と公開索引失敗時だけ取得する", () => {
    expect(initialLoadPlan(
      { isPublicCopy: false, viewerSource: "local" },
      "idle",
    ).fetchInternalState).toBe(true);
    expect(initialLoadPlan(
      { isPublicCopy: false, viewerSource: "peer" },
      "idle",
    ).fetchInternalState).toBe(true);
    expect(initialLoadPlan(
      { isPublicCopy: true, viewerSource: "cloudflare" },
      "error",
    )).toEqual({
      route: "public-fallback",
      fetchPublicIndex: false,
      fetchInternalState: true,
    });
  });
});

describe("分割公開JSON", () => {
  test("snapshotId、集計、要約、詳細、ハッシュが一致する", async () => {
    const index = parsePublicIndex(await readJson("index.json"));
    expect(index.summary).toEqual({
      candidateCount: 11,
      entryCount: 3,
      overseasCount: 0,
      planCount: 3,
      plannedPlanCount: 0,
      remainingBudgetYen: 6256,
      sermonCount: 3,
      totalCostYen: 7244,
      troubleCount: 3,
      unexpectedCount: 3,
      withBuntaCount: 1,
    });
    expect(index.entries.map((entry) => entry.id)).toEqual([1, 2, 3]);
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
      "entries/2027-01-02-entry-3.json",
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
    const generator = await loadGenerator();
    const index = parsePublicIndex(await readJson("index.json"));
    const input = await loadSnapshotInput();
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

  test("生成スクリプトは不正な入力スナップショットを拒否する", async () => {
    const generator = await loadGenerator();
    const valid = await loadSnapshotInput();
    const cases: [string, (input: typeof valid) => void][] = [
      ["候補の必須項目不足", (input) => { delete (input.candidates[0] as Partial<typeof input.candidates[0]>).summary; }],
      ["候補status不正", (input) => { (input.candidates[0] as { status: string }).status = "unknown"; }],
      ["候補ID重複", (input) => { input.candidates[1]!.id = input.candidates[0]!.id; }],
      ["予定の候補参照切れ", (input) => { input.plans[0]!.candidateId = 999999; }],
      ["予定prep型不正", (input) => { (input.plans[0] as { prep: unknown }).prep = "x"; }],
      ["予定prep項目不足", (input) => { delete (input.plans[0]!.prep[0] as Partial<typeof input.plans[0]["prep"][0]>).label; }],
      ["予定ID重複", (input) => { input.plans[1]!.id = input.plans[0]!.id; }],
      ["日記の予定参照切れ", (input) => { input.entries[0]!.planId = 999999; }],
      ["日記rating範囲外", (input) => { input.entries[0]!.rating = 0; }],
      ["日記photoUrls型不正", (input) => { (input.entries[0] as { photoUrls: unknown[] }).photoUrls = [1]; }],
      ["日記photoUrls空文字", (input) => { input.entries[0]!.photoUrls = [""]; }],
      ["日記photoUrls相対URL", (input) => { input.entries[0]!.photoUrls = ["/photos/example.webp"]; }],
      ["日記photoUrls非HTTPS", (input) => { input.entries[0]!.photoUrls = ["http://example.com/photo.webp"]; }],
      ["日記ID重複", (input) => { input.entries[1]!.id = input.entries[0]!.id; }],
      ["実在しない日付", (input) => { input.entries[0]!.date = "2026-02-31"; }],
      ["余分な項目", (input) => { (input.candidates[0] as Record<string, unknown>).extra = true; }],
    ];
    for (const [name, mutate] of cases) {
      const input = structuredClone(valid);
      expect(name.length).toBeGreaterThan(0);
      mutate(input);
      expect(() => generator.generatePublicData(input)).toThrow("入力スナップショットが不正です");
    }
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
