// 埋め込み公開データの実行時検証（サーバー側）。形が不正なら null を返し、
// 呼び出し側は内部データへフォールバックする。公開側からの外部取得は
// 画面・サーバーとも遮断されるため（2026-12-28〜29 実測）、公開用データは
// 生成ファイル（publicData.generated.ts）へ埋め込んで検証して使う。
// 検証項目は getState の応答スキーマ（server/src/actions.ts の
// candidateOut / planOut / entryOut）と対応させる。

type Rec = Record<string, unknown>;

function isRec(v: unknown): v is Rec {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
function isStr(v: unknown): v is string {
  return typeof v === "string";
}
function isNum(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}
function isBool(v: unknown): v is boolean {
  return typeof v === "boolean";
}
function isNumOrNull(v: unknown): boolean {
  return v === null || isNum(v);
}
function allStr(r: Rec, keys: string[]): boolean {
  return keys.every((k) => isStr(r[k]));
}
function allNum(r: Rec, keys: string[]): boolean {
  return keys.every((k) => isNum(r[k]));
}

function validCandidate(v: unknown): boolean {
  if (!isRec(v)) return false;
  return (
    isNum(v.id) &&
    allStr(v, ["name", "area", "address", "summary", "food", "characterName", "sermonTheme", "sourceUrl", "imageKey", "petNote"]) &&
    isBool(v.petFriendly) &&
    (v.status === "candidate" || v.status === "visited")
  );
}

function validPlan(v: unknown): boolean {
  if (!isRec(v)) return false;
  if (!Array.isArray(v.prep)) return false;
  const prepOk = v.prep.every(
    (p) => isRec(p) && isNum(p.id) && isStr(p.label) && isBool(p.done),
  );
  return (
    prepOk &&
    isNum(v.id) &&
    isNumOrNull(v.candidateId) &&
    allStr(v, ["title", "date", "endDate", "transport", "departFrom", "notes"]) &&
    isNum(v.budgetYen) &&
    isBool(v.withBunta) &&
    (v.status === "planned" || v.status === "done" || v.status === "cancelled")
  );
}

function validEntry(v: unknown): boolean {
  if (!isRec(v)) return false;
  if (!Array.isArray(v.photoUrls) || !v.photoUrls.every(isStr)) return false;
  return (
    isNum(v.id) &&
    isNumOrNull(v.planId) &&
    allStr(v, [
      "date", "endDate", "title", "place", "transport", "food", "characterName",
      "sermon", "body", "expenseNote", "photoCaption", "buntaNote",
      "troubleKind", "trouble", "unexpectedName", "unexpectedNote",
    ]) &&
    allNum(v, [
      "rating", "budgetYen", "transportCostYen", "foodCostYen",
      "souvenirCostYen", "lodgingCostYen", "otherCostYen", "totalCostYen",
    ]) &&
    isBool(v.withBunta)
  );
}

export function parsePublicData<T>(
  json: unknown,
): { data: T; updatedAt: string } | null {
  if (!isRec(json)) return null;
  if (json.version !== 1) return null;
  const { candidates, plans, entries, updatedAt } = json;
  if (!Array.isArray(candidates) || !candidates.every(validCandidate)) return null;
  if (!Array.isArray(plans) || !plans.every(validPlan)) return null;
  if (!Array.isArray(entries) || !entries.every(validEntry)) return null;
  return {
    data: { candidates, plans, entries } as T,
    updatedAt: isStr(updatedAt) ? updatedAt : "",
  };
}
