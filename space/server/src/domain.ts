import { z } from "zod";

// 画面は完全読み取り専用（tenの決定、2026-12-23）。書き込みは、所有者の
// Muse（てんこ）がチャットや定期仕事からアクションを実行した場合だけ許可する。
// space-sdk の Viewer 型では、その場合だけ LocalViewer に delegate
// （"agent" | "schedule"）が付き、isOwner が true になる。人がページから
// 直接 API を呼んだ場合は delegate が付かず、共有リンク（CloudflareViewer）と
// 接続相手（PeerViewer）にも delegate は無い。接続相手のために Muse が
// 実行する場合は onBehalfOf が付き isOwner は false になるため、それも拒否する。
// viewer 自体が無い実行（ページ起点のタスクなど）も拒否する。
export type ViewerLike =
  | {
      source: string;
      isOwner?: boolean;
      delegate?: string;
      onBehalfOf?: unknown;
    }
  | null
  | undefined;

// 公開リンク版（公開コピー）かどうか。space-sdk の Viewer 型では、
// 公開コピーの閲覧者だけが CloudflareViewer（source: "cloudflare"）になる。
// ローカル（LocalViewer）と接続相手（PeerViewer）はローカルDBが正本で
// 最新のため、公開用JSONではなく内部データを表示する。
export function isPublicCopyViewer(viewer: ViewerLike): boolean {
  return viewer != null && viewer.source === "cloudflare";
}

// 診断用：閲覧者の種類をそのまま返す。公開リンク版で isPublicCopy が
// true にならない場合に、実際の viewer が何かを表示で切り分けるため。
export function viewerSource(viewer: ViewerLike): string {
  return viewer?.source ?? "none";
}

export function isMuseWriteViewer(viewer: ViewerLike): boolean {
  return (
    viewer != null &&
    viewer.source === "local" &&
    (viewer.delegate === "agent" || viewer.delegate === "schedule") &&
    viewer.isOwner === true &&
    !viewer.onBehalfOf
  );
}

// 日付は YYYY-MM-DD の文字列で持ち、実在する暦日だけを受け付ける。
// 検証は Date.UTC の往復照合で行う（ローカルタイムゾーンに依存しない）。
// Date.UTC は年 0〜99 を 1900 年代に寄せるため、setUTCFullYear で年を確定させる。
export function isRealCalendarDate(value: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const d = new Date(Date.UTC(2000, month - 1, day));
  d.setUTCFullYear(year);
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

export const dateStr = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "日付は YYYY-MM-DD で入力してください")
  .refine(isRealCalendarDate, "実在する日付で入力してください");

// 終了日は任意（空文字＝日帰り）。入れるなら開始日以降。暦日の検証は dateStr と共通。
export const endDateStr = z.union([dateStr, z.literal("")]).default("");

export function checkEndDate(date: string, endDate: string) {
  if (endDate && endDate < date) throw new Error("終了日は出かける日以降にしてください");
}

// 旅先の写真は1回5枚前後（最大5枚）。DB の5枠のカラム名。
export const PHOTO_KEY_FIELDS = [
  "photoBlobKey",
  "photo2BlobKey",
  "photo3BlobKey",
  "photo4BlobKey",
  "photo5BlobKey",
] as const;
export type PhotoKeyField = (typeof PHOTO_KEY_FIELDS)[number];
export type PhotoKeys = Record<PhotoKeyField, string | null>;

// エントリ行（または同形のオブジェクト）から5枠の Blob キーを枠順に取り出す。
export function photoKeysOf(entry: Partial<Record<PhotoKeyField, string | null>>): (string | null)[] {
  return PHOTO_KEY_FIELDS.map((f) => entry[f] ?? null);
}

// 更新後の枠に残らない古いキー（＝回収すべき Blob）を返す。
// newKeys は更新後の5枠そのもの（差し替え時は新しい集合、削除時は全て null、変更なしは旧キー）。
export function stalePhotoKeys(oldKeys: (string | null)[], newKeys: (string | null)[]): string[] {
  const keep = new Set(newKeys.filter((k): k is string => Boolean(k)));
  return [...new Set(oldKeys.filter((k): k is string => k !== null && !keep.has(k)))];
}

// アップロード済みの非 null キーを返す（失敗時の後始末に使う）。
export function uploadedPhotoKeys(keys: PhotoKeys): string[] {
  return PHOTO_KEY_FIELDS.map((f) => keys[f]).filter((k): k is string => Boolean(k));
}

// 第1回の確定計画（2026-12-19 に ten が候補A・贅沢版で確定）。seedInitial はこれを投入する。
export const SEED_FIRST_PLAN = {
  title: "第1回：船橋市場で朝ごはん、大神宮で霊夢に説法",
  date: "2026-12-22",
  transport: "飛行＋徒歩",
  departFrom: "船橋法典駅",
  budgetYen: 5000,
  notes:
    "冬至の旅。予算は贅沢版で確定（上限5,000円）。8:30出発、飛行（時速15km想定）で市場へ約15分。9:00朝ごはんは田久保食堂のこぼれ海鮮丼（参考価格2,750円、2026-12-19確認）、9:40お土産、10:10市場から大神宮まで徒歩（節約区間）、10:30参拝と霊夢への説法、12:00ごろ帰宅。予算内訳の見込み：旅費0円、食事2,750円、お賽銭100円、御朱印500円（参考価格、現地で確認）、お土産850円、予備500円、合計4,700円。市場は午前が勝負。休市日と価格は前日に再確認する。",
} as const;
