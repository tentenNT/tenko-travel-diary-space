import { describe, expect, test } from "bun:test";
import { parsePublicData } from "./publicData";
import { PUBLIC_DATA } from "./publicData.generated";

const candidate = {
  id: 1, name: "候補", area: "", address: "", summary: "", food: "",
  characterName: "", sermonTheme: "", sourceUrl: "", imageKey: "",
  petFriendly: false, petNote: "", status: "candidate",
};
const plan = {
  id: 1, candidateId: null, title: "予定", date: "2026-12-22", endDate: "",
  transport: "飛行", departFrom: "船橋法典駅", notes: "", budgetYen: 5000,
  withBunta: false, status: "done", prep: [{ id: 1, label: "準備", done: true }],
};
const entry = {
  id: 1, planId: 1, date: "2026-12-22", endDate: "", title: "日記", place: "",
  transport: "飛行", food: "", characterName: "", sermon: "", body: "",
  rating: 5, budgetYen: 5000, transportCostYen: 0, foodCostYen: 0,
  souvenirCostYen: 0, lodgingCostYen: 0, otherCostYen: 0, totalCostYen: 0,
  expenseNote: "", photoUrls: ["https://example.com/a.webp"], photoCaption: "",
  withBunta: false, buntaNote: "", troubleKind: "", trouble: "",
  unexpectedName: "", unexpectedNote: "",
};
const valid = { version: 1, updatedAt: "2026-12-28", candidates: [candidate], plans: [plan], entries: [entry] };

describe("parsePublicData（公開用JSONの実行時検証）", () => {
  test("正しい形を受け付ける", () => {
    const r = parsePublicData(valid);
    expect(r?.updatedAt).toBe("2026-12-28");
    expect(r?.data).toEqual({ candidates: [candidate], plans: [plan], entries: [entry] });
  });

  test("version が違うと拒否する", () => {
    expect(parsePublicData({ ...valid, version: 2 })).toBeNull();
    expect(parsePublicData({ ...valid, version: "1" })).toBeNull();
  });

  test("配列でない・要素がオブジェクトでないと拒否する", () => {
    expect(parsePublicData({ ...valid, entries: {} })).toBeNull();
    expect(parsePublicData({ ...valid, candidates: ["x"] })).toBeNull();
    expect(parsePublicData(null)).toBeNull();
    expect(parsePublicData("x")).toBeNull();
  });

  test("必須フィールドの欠落・型違いを拒否する", () => {
    const { title: _t, ...noTitle } = entry;
    expect(parsePublicData({ ...valid, entries: [noTitle] })).toBeNull();
    expect(parsePublicData({ ...valid, entries: [{ ...entry, rating: "5" }] })).toBeNull();
    expect(parsePublicData({ ...valid, plans: [{ ...plan, status: "unknown" }] })).toBeNull();
  });

  test("photoUrls が文字列配列でないと拒否する", () => {
    expect(parsePublicData({ ...valid, entries: [{ ...entry, photoUrls: "a.webp" }] })).toBeNull();
    expect(parsePublicData({ ...valid, entries: [{ ...entry, photoUrls: [1] }] })).toBeNull();
  });
});

describe("埋め込み公開データ（publicData.generated.ts）", () => {
  test("PUBLIC_DATA が検証を通り、件数と更新日が期待どおり", () => {
    const parsed = parsePublicData<{
      candidates: unknown[];
      plans: unknown[];
      entries: unknown[];
    }>(PUBLIC_DATA);
    expect(parsed).not.toBeNull();
    expect(parsed?.updatedAt).toBe("2026-12-28");
    expect(parsed?.data.candidates.length).toBe(11);
    expect(parsed?.data.plans.length).toBe(2);
    expect(parsed?.data.entries.length).toBe(2);
  });

  test("public-data/diary.json と PUBLIC_DATA の内容が一致する", async () => {
    const file = Bun.file(
      new URL("../../../public-data/diary.json", import.meta.url),
    );
    // スペース実体にはリポジトリ側の public-data/ が無いため、その場合は
    // 対象外とする。不一致検出はリポジトリ上でテストを回したときに働く。
    if (!(await file.exists())) return;
    const json: unknown = await file.json();
    expect(json).toEqual(PUBLIC_DATA);
  });
});
