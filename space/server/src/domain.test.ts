import { describe, expect, test } from "bun:test";
import {
  checkEndDate,
  dateStr,
  endDateStr,
  isMuseWriteViewer,
  isPublicCopyViewer,
  isRealCalendarDate,
  photoKeysOf,
  SEED_FIRST_PLAN,
  stalePhotoKeys,
  uploadedPhotoKeys,
  viewerSource,
} from "./domain";

describe("isRealCalendarDate（実在する暦日だけを受け付ける）", () => {
  test("実在する日付を受け付ける", () => {
    expect(isRealCalendarDate("2026-12-22")).toBe(true);
    expect(isRealCalendarDate("2024-02-29")).toBe(true); // うるう日
    expect(isRealCalendarDate("2026-01-31")).toBe(true);
    expect(isRealCalendarDate("2026-04-30")).toBe(true);
  });

  test("実在しない日付を拒否する", () => {
    expect(isRealCalendarDate("2025-02-29")).toBe(false); // うるう年でない年の2月29日
    expect(isRealCalendarDate("2026-02-31")).toBe(false);
    expect(isRealCalendarDate("2026-13-01")).toBe(false);
    expect(isRealCalendarDate("2026-04-31")).toBe(false);
    expect(isRealCalendarDate("2026-00-10")).toBe(false);
    expect(isRealCalendarDate("2026-01-00")).toBe(false);
  });

  test("形式が違う文字列を拒否する", () => {
    expect(isRealCalendarDate("2026/12/22")).toBe(false);
    expect(isRealCalendarDate("2026-12-2")).toBe(false);
    expect(isRealCalendarDate("")).toBe(false);
  });
});

describe("dateStr / endDateStr（開始日・終了日の両方に暦日検証が効く）", () => {
  test("dateStr はうるう日を受け付け、実在しない日を拒否する", () => {
    expect(dateStr.safeParse("2024-02-29").success).toBe(true);
    expect(dateStr.safeParse("2025-02-29").success).toBe(false);
    expect(dateStr.safeParse("2026-02-31").success).toBe(false);
    expect(dateStr.safeParse("2026-13-01").success).toBe(false);
  });

  test("endDateStr は空文字を受け付け、実在しない日を拒否する", () => {
    expect(endDateStr.safeParse("").success).toBe(true);
    expect(endDateStr.safeParse("2027-03-03").success).toBe(true);
    expect(endDateStr.safeParse("2025-02-29").success).toBe(false);
  });

  test("checkEndDate は終了日が開始日より前なら拒否する", () => {
    expect(() => checkEndDate("2026-12-22", "2026-12-22")).not.toThrow();
    expect(() => checkEndDate("2026-12-22", "")).not.toThrow();
    expect(() => checkEndDate("2026-12-22", "2026-12-21")).toThrow();
  });
});

describe("stalePhotoKeys（差し替え・削除で回収すべき Blob の特定）", () => {
  const old = ["a", "b", "c", null, null];

  test("全差し替えでは旧キーがすべて回収対象になる", () => {
    expect(stalePhotoKeys(old, ["d", "e", null, null, null])).toEqual(["a", "b", "c"]);
  });

  test("全削除（removePhoto）では旧キーがすべて回収対象になる", () => {
    expect(stalePhotoKeys(old, [null, null, null, null, null])).toEqual(["a", "b", "c"]);
  });

  test("写真を変更しなければ回収対象はない", () => {
    expect(stalePhotoKeys(old, old)).toEqual([]);
  });

  test("一部のキーが残る場合は残らないキーだけが対象になる", () => {
    expect(stalePhotoKeys(old, ["a", "x", null, null, null])).toEqual(["b", "c"]);
  });

  test("旧キーが無ければ回収対象はない", () => {
    expect(stalePhotoKeys([null, null, null, null, null], ["d", null, null, null, null])).toEqual([]);
  });
});

describe("photoKeysOf / uploadedPhotoKeys", () => {
  test("5枠を枠順に取り出し、欠けた枠は null になる", () => {
    expect(photoKeysOf({ photoBlobKey: "a", photo3BlobKey: "c" })).toEqual(["a", null, "c", null, null]);
  });

  test("uploadedPhotoKeys は非 null のキーだけを返す", () => {
    expect(
      uploadedPhotoKeys({ photoBlobKey: "a", photo2BlobKey: null, photo3BlobKey: "c", photo4BlobKey: null, photo5BlobKey: null }),
    ).toEqual(["a", "c"]);
  });
});

describe("SEED_FIRST_PLAN（第1回の確定計画）", () => {
  test("移動手段と予算上限が確定内容と一致する", () => {
    expect(SEED_FIRST_PLAN.transport).toBe("飛行＋徒歩");
    expect(SEED_FIRST_PLAN.budgetYen).toBe(5000);
  });

  test("日付と備考が企画書の行程に沿っている", () => {
    expect(SEED_FIRST_PLAN.date).toBe("2026-12-22");
    expect(SEED_FIRST_PLAN.notes).toContain("8:30出発");
    expect(SEED_FIRST_PLAN.notes).toContain("9:00朝ごはん");
    expect(SEED_FIRST_PLAN.notes).toContain("10:30参拝");
    expect(SEED_FIRST_PLAN.notes).toContain("12:00ごろ帰宅");
    expect(SEED_FIRST_PLAN.notes).toContain("合計4,700円");
  });
});

describe("isMuseWriteViewer（書き込みはてんこ経由だけ許可する）", () => {
  test("Museがチャットから実行した場合（delegate=agent）は許可する", () => {
    expect(isMuseWriteViewer({ source: "local", delegate: "agent", isOwner: true })).toBe(true);
  });

  test("定期仕事から実行した場合（delegate=schedule）は許可する", () => {
    expect(isMuseWriteViewer({ source: "local", delegate: "schedule", isOwner: true })).toBe(true);
  });

  test("人がページから直接呼んだ場合（delegateなし）は所有者でも拒否する", () => {
    expect(isMuseWriteViewer({ source: "local", isOwner: true })).toBe(false);
  });

  test("共有リンク経由（cloudflare）は拒否する", () => {
    expect(isMuseWriteViewer({ source: "cloudflare", isOwner: true })).toBe(false);
    expect(isMuseWriteViewer({ source: "cloudflare", isOwner: false })).toBe(false);
  });

  test("接続相手（peer）は拒否する", () => {
    expect(isMuseWriteViewer({ source: "peer", isOwner: false })).toBe(false);
  });

  test("接続相手のためにMuseが実行する場合（onBehalfOf付き）は拒否する", () => {
    expect(
      isMuseWriteViewer({
        source: "local",
        delegate: "agent",
        isOwner: false,
        onBehalfOf: { source: "peer", museId: "x", role: "use" },
      }),
    ).toBe(false);
    // isOwner が true でも onBehalfOf が付いていれば拒否する
    expect(
      isMuseWriteViewer({
        source: "local",
        delegate: "agent",
        isOwner: true,
        onBehalfOf: { source: "peer", museId: "x", role: "use" },
      }),
    ).toBe(false);
  });

  test("viewerが無い実行は拒否する", () => {
    expect(isMuseWriteViewer(undefined)).toBe(false);
    expect(isMuseWriteViewer(null)).toBe(false);
  });

  test("想定外のdelegate値は拒否する", () => {
    expect(isMuseWriteViewer({ source: "local", delegate: "page", isOwner: true })).toBe(false);
  });
});

describe("isPublicCopyViewer（公開リンク版だけ公開用JSONを使う）", () => {
  test("公開コピー（cloudflare）だけ true", () => {
    expect(isPublicCopyViewer({ source: "cloudflare" })).toBe(true);
  });
  test("ローカル・接続相手・viewer無しは false（ローカルDBを表示）", () => {
    expect(isPublicCopyViewer({ source: "local", isOwner: true })).toBe(false);
    expect(isPublicCopyViewer({ source: "peer" })).toBe(false);
    expect(isPublicCopyViewer(null)).toBe(false);
    expect(isPublicCopyViewer(undefined)).toBe(false);
  });
});

describe("viewerSource（診断用）", () => {
  test("viewer の種類をそのまま返し、無ければ none", () => {
    expect(viewerSource({ source: "cloudflare" })).toBe("cloudflare");
    expect(viewerSource({ source: "local" })).toBe("local");
    expect(viewerSource(null)).toBe("none");
    expect(viewerSource(undefined)).toBe("none");
  });
});
