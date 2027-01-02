// このファイルは space/scripts/generate-public-data.mjs が生成する。手で編集しない。
// TypeScriptはJSON importをオブジェクトとして扱うが、Bunのfileローダーは
// 独立出力された静的ファイルのURL文字列を返すため、狭いcastで受ける。
// ここにはデータ本体を含めず、相対ファイル名から静的資産URLへの対応だけを置く。
import publicDataAsset0 from "./candidates.json" with { type: "file" };
import publicDataAsset1 from "./entries/2026-12-22-entry-1.json" with { type: "file" };
import publicDataAsset2 from "./entries/2026-12-28-entry-2.json" with { type: "file" };
import publicDataAsset3 from "./entries/2027-01-02-entry-3.json" with { type: "file" };
import publicDataAsset4 from "./index.json" with { type: "file" };
import publicDataAsset5 from "./plans.json" with { type: "file" };

export const PUBLIC_DATA_ASSET_URLS: Readonly<Record<string, string>> = {
  "candidates.json": publicDataAsset0 as unknown as string,
  "entries/2026-12-22-entry-1.json": publicDataAsset1 as unknown as string,
  "entries/2026-12-28-entry-2.json": publicDataAsset2 as unknown as string,
  "entries/2027-01-02-entry-3.json": publicDataAsset3 as unknown as string,
  "index.json": publicDataAsset4 as unknown as string,
  "plans.json": publicDataAsset5 as unknown as string,
};
