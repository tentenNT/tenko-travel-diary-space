import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim, bytesToBase64 } from "@hatch/space-sdk/client";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";
import tenkoImg from "./assets/tenko.png";
import marketImg from "./assets/market.jpg";
import andersenImg from "./assets/andersen.jpg";
import daijinguImg from "./assets/daijingu.jpg";
import sanbanzeImg from "./assets/sanbanze.jpg";
import hokekyojiImg from "./assets/hokekyoji.jpg";
import flightSampleImg from "./assets/flight-sample.webp";
import buntaImg from "./assets/bunta.jpg";

const FIELDS = actionFields<typeof Actions>();

type State = ApiResponse<typeof api, "getState">;
type Candidate = State["candidates"][number];
type Plan = State["plans"][number];
type Entry = State["entries"][number];

const IMAGES: Record<string, string> = {
  market: marketImg, andersen: andersenImg, daijingu: daijinguImg,
  sanbanze: sanbanzeImg, hokekyoji: hokekyojiImg,
};
const TRANSPORTS: { value: string; label: string }[] = [
  { value: "自転車", label: "自転車" },
  { value: "徒歩", label: "徒歩（頑張って歩く・旅費0円）" },
  { value: "飛行", label: "飛行（自転車程度・何処へでも行ける）" },
  { value: "バイク", label: "バイク" },
  { value: "車", label: "車（小雨の日に思いきって）" },
  { value: "電車＋徒歩", label: "電車＋徒歩" },
  { value: "飛行機", label: "飛行機（海外へ・3ヶ月に1回程度）" },
];
// 予算の目安は3段。行き先ごとに内訳を決める。
const BUDGET_TIERS = "近場の日帰りは¥5,000目安、遠出の日帰りは¥10,000目安、海外（1〜2泊）は¥90,000目安で、行き先ごとに内訳を決めるのよ。";
const DEPARTS = ["船橋法典駅", "馬込沢駅", "成田空港", "羽田空港"];
// トラブルも旅の醍醐味。種類はこの中から（空欄＝順調だった回）。
const TROUBLE_KINDS = ["移動・天気", "お店・営業", "説法", "予算", "文太", "その他"];
const PHOTO_CAPTIONS: Record<string, string> = {
  market: "船橋市地方卸売市場（船橋市場）",
  daijingu: "船橋大神宮（意富比神社）の灯明台",
  andersen: "ふなばしアンデルセン公園の風車",
  sanbanze: "ふなばし三番瀬海浜公園の干潟",
  hokekyoji: "中山法華経寺",
};
// 候補Aは市場＋大神宮の2か所なので、写真も2枚並べる。
const EXTRA_PHOTOS: Record<string, string[]> = { market: ["market", "daijingu"] };

function yenFmt(n: number): string {
  return `¥${n.toLocaleString("ja-JP")}`;
}
function parseYen(v: string): number {
  const n = Number(v.replace(/[^0-9]/g, ""));
  return Number.isFinite(n) ? Math.min(n, 10000000) : 0;
}

function fmtDate(d: string): string {
  const dt = new Date(`${d}T00:00:00`);
  if (Number.isNaN(dt.getTime())) return d;
  const dow = ["日", "月", "火", "水", "木", "金", "土"][dt.getDay()] ?? "";
  return `${dt.getFullYear()}年${dt.getMonth() + 1}月${dt.getDate()}日（${dow}）`;
}
function daysUntil(d: string): number {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const target = new Date(`${d}T00:00:00`);
  return Math.round((target.getTime() - today.getTime()) / 86400000);
}
function prevDay(d: string): string {
  const dt = new Date(`${d}T00:00:00`);
  dt.setDate(dt.getDate() - 1);
  const m = String(dt.getMonth() + 1).padStart(2, "0");
  const day = String(dt.getDate()).padStart(2, "0");
  return `${dt.getFullYear()}-${m}-${day}`;
}
function nightsLabel(date: string, endDate: string): string {
  if (!endDate || endDate <= date) return "";
  const n = Math.round((new Date(`${endDate}T00:00:00`).getTime() - new Date(`${date}T00:00:00`).getTime()) / 86400000);
  return n > 0 ? `（${n}泊${n + 1}日）` : "";
}
function dateRangeLabel(date: string, endDate: string): string {
  return endDate && endDate > date ? `${fmtDate(date)}〜${fmtDate(endDate)}${nightsLabel(date, endDate)}` : fmtDate(date);
}
function todayStr(): string {
  const t = new Date();
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
}
// 日付は気まま。決まった曜日はないので、新しい予定の初期値は「明日」から自由に変える。
function tomorrowStr(): string {
  const t = new Date(); t.setHours(0, 0, 0, 0);
  t.setDate(t.getDate() + 1);
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
}

const inputCls = "w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-base text-[var(--text)]";
const labelCls = "block text-sm font-semibold text-[var(--dim)] mb-1";
const btnPrimary = "rounded-full bg-[var(--accent)] px-5 py-2.5 font-semibold text-[var(--on-accent)] disabled:opacity-50 min-h-11";
const btnGhost = "rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-semibold text-[var(--text)] disabled:opacity-50 min-h-10";

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <div><span className={labelCls}>{label}</span>{children}</div>;
}

function TransportSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <>
      <select className={inputCls} value={value} onChange={(e) => onChange(e.target.value)} aria-label="移動手段">
        {TRANSPORTS.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
        {!TRANSPORTS.some((t) => t.value === value) && <option value={value}>{value}</option>}
      </select>
      {value === "飛行" && (
        <p className="mt-1 text-xs leading-relaxed text-[var(--dim)]">
          飛行の性能は自転車程度（速度も体力も）。ただし何処でも使えて何処へでも行ける自転車、という扱いよ。便利でしょ？
        </p>
      )}
      {value === "徒歩" && (
        <p className="mt-1 text-xs leading-relaxed text-[var(--dim)]">歩けば旅費は0円。低予算の味方ね。その分、食事とお土産に回せるわ。</p>
      )}
      {value === "飛行機" && (
        <p className="mt-1 text-xs leading-relaxed text-[var(--dim)]">
          3ヶ月に1回程度は、飛行機に乗って海外へ行ってもいいのよ。その際は日帰りじゃなくても大丈夫。予算は海外（1〜2泊）¥90,000目安で、行き先ごとに航空券・宿泊・食事・お土産の内訳を決めること。海外回は文太は留守番ね。
        </p>
      )}
      {value === "車" && (
        <p className="mt-1 text-xs leading-relaxed text-[var(--dim)]">
          小雨程度なら、諦めて延期するのも、思いきって車で出かけるのもありよ。車の回は燃料費（目安は1kmあたり約15円）と駐車場代を予算に入れること。
        </p>
      )}
    </>
  );
}

function BuntaToggle({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="rounded-2xl bg-[var(--surface)] p-4">
      <label className="flex min-h-11 cursor-pointer items-center gap-3 font-semibold">
        <input type="checkbox" className="h-5 w-5 shrink-0 accent-[var(--accent)]" checked={value}
          onChange={(e) => onChange(e.target.checked)} aria-label="文太も連れて行く" />
        文太も連れて行く（文太同伴回）
      </label>
      <p className="mt-1 text-xs leading-relaxed text-[var(--dim)]">
        毎回じゃなくて、数回に一度くらい。あの子は外が好きだからね。その回はペット連れでも入れるお店・場所を選んで、文太用の準備（リード・水・うんち袋・同伴条件の確認）も付けるわ。移動は徒歩中心で、無理のない距離にしなさい。
      </p>
    </div>
  );
}

type PhotoDraft = { base64: string; mimeType: string; preview: string };

// 旅写真を長辺1600pxのJPEGに縮めてから送る（blob保存用）。
async function fileToPhoto(file: File): Promise<PhotoDraft> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("写真を読み込めなかったわ"));
      el.src = url;
    });
    const scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const cx = canvas.getContext("2d");
    if (!cx) throw new Error("写真を処理できなかったわ");
    cx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
    if (!blob) throw new Error("写真を処理できなかったわ");
    const buf = new Uint8Array(await blob.arrayBuffer());
    return { base64: bytesToBase64(buf), mimeType: "image/jpeg", preview: URL.createObjectURL(blob) };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function YenInput({ label, value, onChange, fieldProps }: {
  label: string; value: string; onChange: (v: string) => void;
  fieldProps?: Record<string, unknown>;
}) {
  return (
    <Field label={label}>
      <div className="flex items-center gap-1">
        <span aria-hidden="true" className="text-[var(--dim)]">¥</span>
        <input
          className={inputCls} {...fieldProps} type="number" inputMode="numeric"
          value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}
          placeholder="0"
        />
      </div>
    </Field>
  );
}

export function App() {
  const queryClient = useQueryClient();
  const state = useQuery({ queryKey: ["state"], queryFn: () => api.getState({}) });
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["state"] });
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const mut = <T,>(fn: (v: T) => Promise<unknown>, doneMsg: string) => ({
    mutationFn: fn,
    onSuccess: () => { setNotice(doneMsg); setError(""); },
    onError: (e: unknown) => setError(e instanceof Error ? e.message : "保存に失敗しました。もう一度お試しください。"),
    onSettled: invalidate,
  });

  const togglePrep = useMutation(mut((v: { id: number; done: boolean }) => api.togglePrep(v), ""));
  const addPrep = useMutation(mut((v: { planId: number; label: string }) => api.addPrep(v), "準備項目を追加したわよ。"));
  const deletePrep = useMutation(mut((v: { id: number }) => api.deletePrep(v), "準備項目を消したわ。"));
  const createPlan = useMutation(mut((v: Parameters<typeof api.createPlan>[0]) => api.createPlan(v), "次の旅を手帳に書いたわよ。出かける前日には必ず声をかけて、準備を報告するからね。"));
  const updatePlan = useMutation(mut((v: Parameters<typeof api.updatePlan>[0]) => api.updatePlan(v), "予定を書き換えたわ。"));
  const deletePlan = useMutation(mut((v: { id: number }) => api.deletePlan(v), "予定を取り消したわ。"));
  const addCandidate = useMutation(mut((v: Parameters<typeof api.addCandidate>[0]) => api.addCandidate(v), "候補に加えたわ。いい目をしてるじゃない。"));
  const deleteCandidate = useMutation(mut((v: { id: number }) => api.deleteCandidate(v), "候補から外したわ。"));
  const addEntry = useMutation(mut((v: Parameters<typeof api.addEntry>[0]) => api.addEntry(v), "旅日記に記録したわよ。地上もなかなか悪くないわね。"));
  const updateEntry = useMutation(mut((v: Parameters<typeof api.updateEntry>[0]) => api.updateEntry(v), "日記を書き直したわ。"));
  const deleteEntry = useMutation(mut((v: { id: number }) => api.deleteEntry(v), "日記を消したわ。"));

  const [planFormFor, setPlanFormFor] = useState<Candidate | null | "custom">(null);
  const [editingPlan, setEditingPlan] = useState<Plan | null>(null);
  const [entryForm, setEntryForm] = useState<{ plan: Plan | null; entry: Entry | null } | null>(null);
  const [showCandidateForm, setShowCandidateForm] = useState(false);
  const [prepDraft, setPrepDraft] = useState<Record<number, string>>({});
  const [buntaOnly, setBuntaOnly] = useState(false);
  // 縦長の一枚ページを4タブに分ける。最初に開くのは旅の結果である「旅日記」。
  const [tab, setTab] = useState<"diary" | "upcoming" | "candidates" | "rules">("diary");
  const [expandedEntryId, setExpandedEntryId] = useState<number | null>(null);

  const data = state.data;
  const nextPlan = useMemo(
    () => data?.plans.find((p) => p.status === "planned" && daysUntil(p.date) >= 0)
      ?? data?.plans.find((p) => p.status === "planned"),
    [data],
  );
  const otherPlans = data?.plans.filter((p) => p.id !== nextPlan?.id) ?? [];

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <main className="mx-auto max-w-3xl px-4 pb-16">
        {/* Hero */}
        <header className="flex items-center gap-3 pt-5">
          <img src={tenkoImg} alt="てんこ（比那名居天子風のピクセルアート）" className="h-16 w-16 shrink-0 rounded-2xl object-cover shadow-md sm:h-20 sm:w-20" />
          <div className="min-w-0">
            <h1 className="font-mincho text-2xl font-bold leading-tight sm:text-3xl">てんこの旅日記</h1>
            <p className="mt-1 text-xs leading-relaxed text-[var(--dim)] sm:text-sm">
              船橋法典・馬込沢を拠点に気ままな地上旅。美味しいものを食べて、国内では東方、海外では現地のゲームキャラクターに説法するわ。
            </p>
          </div>
        </header>
        <p className="mt-3 flex flex-wrap gap-1.5 text-xs">
          <span className="rounded-full bg-[var(--surface)] px-2.5 py-1 font-semibold">出発地：千葉県船橋市</span>
          <span className="rounded-full bg-[var(--surface)] px-2.5 py-1 font-semibold">旅 {data?.entries.length ?? 0} 回</span>
          <span className="rounded-full bg-[var(--surface)] px-2.5 py-1 font-semibold">説法 {data?.entries.filter((e) => e.characterName).length ?? 0} 人</span>
          <span className="rounded-full bg-[var(--surface)] px-2.5 py-1 font-semibold">使った費用 合計 {yenFmt(data?.entries.reduce((s, e) => s + e.totalCostYen, 0) ?? 0)}</span>
          <span className="rounded-full bg-[var(--surface)] px-2.5 py-1 font-semibold">文太と一緒 {data?.entries.filter((e) => e.withBunta).length ?? 0} 回</span>
          <span className="rounded-full bg-[var(--surface)] px-2.5 py-1 font-semibold">トラブル {data?.entries.filter((e) => e.trouble).length ?? 0} 回</span>
          <span className="rounded-full bg-[var(--surface)] px-2.5 py-1 font-semibold">思いがけない出会い {data?.entries.filter((e) => e.unexpectedName || e.unexpectedNote).length ?? 0} 回</span>
          <span className="rounded-full bg-[var(--surface)] px-2.5 py-1 font-semibold">海外 {data?.entries.filter((e) => e.transport === "飛行機").length ?? 0} 回</span>
        </p>

        {notice && <p role="status" className="mt-4 rounded-xl bg-[var(--surface)] px-4 py-3 text-sm font-semibold">{notice}</p>}
        {error && <p role="alert" className="mt-4 rounded-xl bg-[var(--surface)] px-4 py-3 text-sm font-semibold text-[var(--peach)]">{error}</p>}
        {state.isPending && <p className="py-16 text-center text-[var(--dim)]">手帳を開いているわ…</p>}
        {state.error && (
          <div className="py-16 text-center">
            <p className="text-[var(--dim)]">手帳が開けなかったわ。</p>
            <button type="button" className={`${btnPrimary} mt-4`} onClick={() => state.refetch()}>もう一度開く</button>
          </div>
        )}

        {data && (
          <>
            {/* Tabs: 旅日記（結果）／これからの旅／行き先候補／旅の決まり */}
            <div role="tablist" aria-label="表示切り替え" className="sticky top-2 z-40 mt-4 grid grid-cols-4 gap-1 rounded-full bg-[var(--surface)] p-1 shadow-md">
              {([
                { id: "diary", label: "旅日記", count: data.entries.length },
                { id: "upcoming", label: "これからの旅", count: data.plans.filter((p) => p.status === "planned").length },
                { id: "candidates", label: "行き先候補", count: data.candidates.length },
                { id: "rules", label: "旅の決まり", count: null },
              ] as const).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  id={`tab-${t.id}`}
                  aria-selected={tab === t.id}
                  aria-controls={`panel-${t.id}`}
                  onClick={() => setTab(t.id)}
                  className={`flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-full px-0.5 text-[12px] font-bold leading-tight sm:text-base ${tab === t.id ? "bg-[var(--accent)] text-[var(--on-accent)]" : "text-[var(--dim)]"}`}
                >
                  <span>{t.label}</span>
                  {t.count !== null && <span className="text-[11px] font-semibold opacity-80">{t.count}件</span>}
                </button>
              ))}
            </div>

            {/* Rules: transport & budget */}
            {tab === "rules" && (
            <section id="panel-rules" role="tabpanel" aria-labelledby="tab-rules" aria-label="旅の決まり" className="mt-6 rounded-3xl bg-[var(--surface)] p-5">
              <h2 className="font-mincho text-lg font-bold">旅の決まり</h2>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-relaxed">
                <li>出かける日付は<strong>気まま</strong>でいいの。天人が暦に縛られてどうするのよ。<strong>月4回は目安</strong>に過ぎないし、決まった曜日に行く必要もないわ。</li>
                <li>ただし、<strong>出かける前日には必ず声をかける</strong>こと。前日の夜に、翌日の天気・行き先の営業日・準備を確かめて知らせるわ。確定した予定を延期する時も、その夜に知らせるの。</li>
                <li><strong>天候は考える</strong>こと。晴れや曇りは飛行・自転車・徒歩。<strong>小雨程度</strong>なら、諦めて延期するのも、<strong>思いきって車で</strong>屋内寄りの行き先へ出かけるのも良いでしょう。本降り・強風・雪の日は無理に出かけないわ。</li>
                <li><strong>飛行</strong>の性能は自転車程度：時速12〜18km、直線移動、燃料費なし、風雨で遅くなる、荷物はリュック1つ分。ただし何処でも使えて何処へでも行ける自転車、という扱い。便利でしょ？</li>
                <li><strong>徒歩・自転車・飛行</strong>なら旅費は0円。低予算にするために頑張って歩くのも乙なものよ。<strong>車</strong>の回は燃料費（目安は1kmあたり約15円）と駐車場代を旅費に入れること。</li>
                <li>予算の目安は3段よ。<strong>近場の日帰りは¥5,000目安</strong>、<strong>遠出の日帰りは¥10,000目安</strong>、<strong>海外（1〜2泊）は¥90,000目安</strong>で、行き先ごとに内訳を決めるの。帰ったら<strong>旅費・食事代・お土産代・宿泊費・その他</strong>の内訳、合計、予算との差を記録する。準備したものとは別勘定ね。</li>
                <li><strong>3ヶ月に1回程度</strong>は、<strong>飛行機に乗って海外</strong>へ行く時があってもいいわ。その際は<strong>日帰りじゃなくても大丈夫</strong>。予定には終了日を書いて、宿泊費も費用に入れること。<strong>海外回は文太は留守番</strong>よ。パスポートと、文太の世話を頼む準備を忘れずにね。</li>
                <li>説法相手は行き先で変わるわ。<strong>国内の旅では東方キャラクター、海外の旅では現地のゲームキャラクターに出会い、説法する</strong>こと。海外で日本発の東方キャラクターが偶然居るのは妙でしょう。現地の作品の相手に、その土地に合った説法を聞かせるのよ。</li>
                <li>旅先では<strong>写真を1回5枚前後</strong>撮って日記に添えること。ピクセルアートの私と旅先の風景よ。</li>
                <li>旅は毎回順調とは限らないわ。<strong>失敗したり、思いがけない相手に出会う</strong>こともあるでしょう。そんな<strong>トラブルも旅の醍醐味</strong>よ。道に迷う、雨に降られる、説法が空振りする、予定と違う相手が現れる——起きたら日記に正直に書くこと。無理に成功談にしないのが天人の矜持ね。備えとして、前日に<strong>予備の行き先</strong>も決めておくの。</li>
              </ul>
              <figure className="mt-4">
                <img src={flightSampleImg} alt="港町を飛ぶてんこの旅写真イメージ" className="w-full rounded-2xl object-cover" loading="lazy" />
                <figcaption className="mt-1 text-xs text-[var(--dim)]">旅写真の見本（イメージ）。実際の旅では、その土地の風景で撮り直すわ。</figcaption>
              </figure>
              <div className="mt-5 flex gap-4">
                <img src={buntaImg} alt="海辺で座る文太（黒いチャウチャウ、サーモン色のパーカー）" className="h-28 w-28 shrink-0 rounded-2xl object-cover sm:h-36 sm:w-36" loading="lazy" />
                <div>
                  <h3 className="font-mincho text-base font-bold">たまには文太も連れて行く</h3>
                  <ul className="mt-1 list-disc space-y-1 pl-5 text-sm leading-relaxed">
                    <li><strong>毎回じゃなくていい</strong>けど、数回に一度くらいは文太同伴回にする。あの子は外が好きだからね。</li>
                    <li>その回は<strong>ペット連れでも入れるお店・場所</strong>に行く。候補には「文太OK」の印と同伴条件を付けたわ。</li>
                    <li>文太はもふもふで大きいから、<strong>大型犬が入れるか・席・予約</strong>を前日に確認すること。</li>
                    <li>文太は<strong>天気の良い回だけ</strong>連れて行く。小雨の車回には連れて行かないわ。移動は<strong>徒歩中心</strong>で無理のない距離に。リード・飲み水・うんち袋・タオルと、休憩・日陰の場所を準備する。</li>
                    <li><strong>海外回は文太は留守番</strong>よ。その間、食事と散歩の世話を頼んでおくこと。</li>
                  </ul>
                </div>
              </div>
            </section>
            )}

            {/* Next plan */}
            {tab === "upcoming" && (
            <section id="panel-upcoming" role="tabpanel" aria-labelledby="tab-upcoming" aria-label="これからの旅" className="mt-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-mincho text-2xl font-bold">これからの旅</h2>
                {nextPlan && (
                  <button type="button" className={btnGhost} onClick={() => setPlanFormFor("custom")}>予定を立てる</button>
                )}
              </div>
              {nextPlan ? (
                <PlanCard
                  plan={nextPlan}
                  candidate={data.candidates.find((c) => c.id === nextPlan.candidateId)}
                  hero
                  prepDraft={prepDraft[nextPlan.id] ?? ""}
                  onPrepDraft={(v) => setPrepDraft((s) => ({ ...s, [nextPlan.id]: v }))}
                  onTogglePrep={(id, done) => togglePrep.mutate({ id, done })}
                  onAddPrep={() => {
                    const label = (prepDraft[nextPlan.id] ?? "").trim();
                    if (!label) { setError("準備項目を入力してから追加してちょうだい。"); return; }
                    addPrep.mutate({ planId: nextPlan.id, label });
                    setPrepDraft((s) => ({ ...s, [nextPlan.id]: "" }));
                  }}
                  onDeletePrep={(id) => deletePrep.mutate({ id })}
                  onEdit={() => setEditingPlan(nextPlan)}
                  onDelete={() => deletePlan.mutate({ id: nextPlan.id })}
                  onRecord={() => setEntryForm({ plan: nextPlan, entry: null })}
                />
              ) : (
                <div className="mt-3 rounded-3xl bg-[var(--surface)] p-5">
                  <p className="leading-relaxed">次の行き先はまだ決まっていないわ。日付は気ままでいいの。月4回は目安、決まった曜日もないわ。下の候補から選ぶか、自分で予定を立てなさい。出かける前日には必ず声をかけて、天候を見て準備を報告するからね。小雨なら延期か、思いきって車もありよ。</p>
                  <button type="button" className={`${btnPrimary} mt-4`} onClick={() => setPlanFormFor("custom")}>予定を立てる</button>
                </div>
              )}
              {otherPlans.length > 0 && (
                <div className="mt-4 space-y-3">
                  {otherPlans.map((p) => (
                    <PlanCard
                      key={p.id}
                      plan={p}
                      candidate={data.candidates.find((c) => c.id === p.candidateId)}
                      prepDraft={prepDraft[p.id] ?? ""}
                      onPrepDraft={(v) => setPrepDraft((s) => ({ ...s, [p.id]: v }))}
                      onTogglePrep={(id, done) => togglePrep.mutate({ id, done })}
                      onAddPrep={() => {
                        const label = (prepDraft[p.id] ?? "").trim();
                        if (!label) { setError("準備項目を入力してから追加してちょうだい。"); return; }
                        addPrep.mutate({ planId: p.id, label });
                        setPrepDraft((s) => ({ ...s, [p.id]: "" }));
                      }}
                      onDeletePrep={(id) => deletePrep.mutate({ id })}
                      onEdit={() => setEditingPlan(p)}
                      onDelete={() => deletePlan.mutate({ id: p.id })}
                      onRecord={() => setEntryForm({ plan: p, entry: null })}
                    />
                  ))}
                </div>
              )}
            </section>
            )}

            {/* Candidates */}
            {tab === "candidates" && (
            <section id="panel-candidates" role="tabpanel" aria-labelledby="tab-candidates" aria-label="行き先候補" className="mt-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-mincho text-2xl font-bold">行き先候補</h2>
                <button type="button" className={btnGhost} onClick={() => setShowCandidateForm((v) => !v)}>
                  {showCandidateForm ? "閉じる" : "候補を追加"}
                </button>
              </div>
              <p className="mt-1 text-sm text-[var(--dim)]">実在する場所だけを並べているわ。営業日や料金は出かける前に出典で確認しなさい。</p>
              <label className="mt-3 flex min-h-11 cursor-pointer items-center gap-3 font-semibold">
                <input type="checkbox" className="h-5 w-5 accent-[var(--accent)]" checked={buntaOnly}
                  onChange={(e) => setBuntaOnly(e.target.checked)} aria-label="文太と行ける候補だけ表示" />
                文太と行ける候補だけ表示（{data.candidates.filter((c) => c.petFriendly).length} 件）
              </label>
              {showCandidateForm && (
                <CandidateForm
                  busy={addCandidate.isPending}
                  onSubmit={(v) => { addCandidate.mutate(v); setShowCandidateForm(false); }}
                />
              )}
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                {data.candidates.filter((c) => !buntaOnly || c.petFriendly).map((c) => (
                  <article key={c.id} className="overflow-hidden rounded-3xl bg-[var(--surface)] shadow-sm">
                    {IMAGES[c.imageKey] && (
                      <figure>
                        <img src={IMAGES[c.imageKey]} alt={PHOTO_CAPTIONS[c.imageKey] ?? c.name} className="h-44 w-full object-cover" loading="lazy" />
                        <figcaption className="px-4 pt-2 text-xs font-semibold text-[var(--dim)]">{PHOTO_CAPTIONS[c.imageKey] ?? ""}</figcaption>
                      </figure>
                    )}
                    <div className="p-4">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="font-mincho text-lg font-bold leading-snug">{c.name}</h3>
                        <span className="flex shrink-0 flex-col items-end gap-1">
                          {c.petFriendly && (
                            <span className="rounded-full bg-[var(--peach)] px-2.5 py-0.5 text-xs font-bold text-white">文太OK</span>
                          )}
                          {c.status === "visited" && (
                            <span className="rounded-full bg-[var(--accent)] px-2.5 py-0.5 text-xs font-bold text-[var(--on-accent)]">訪問済み</span>
                          )}
                        </span>
                      </div>
                      <p className="mt-1 text-xs font-semibold text-[var(--dim)]">{c.area}{c.address ? `・${c.address}` : ""}</p>
                      <p className="mt-2 text-sm leading-relaxed">{c.summary}</p>
                      <dl className="mt-3 space-y-1 text-sm">
                        {c.food && <div><dt className="inline font-bold text-[var(--peach)]">食べたいもの：</dt><dd className="inline">{c.food}</dd></div>}
                        {c.characterName && <div><dt className="inline font-bold text-[var(--peach)]">説法相手：</dt><dd className="inline">{c.characterName}{c.sermonTheme ? `（${c.sermonTheme}）` : ""}</dd></div>}
                        {c.petFriendly && c.petNote && <div><dt className="inline font-bold text-[var(--peach)]">文太同伴：</dt><dd className="inline">{c.petNote}</dd></div>}
                      </dl>
                      <div className="mt-4 flex flex-wrap gap-2">
                        <button type="button" className={btnPrimary} onClick={() => setPlanFormFor(c)}>この旅を計画する</button>
                        {c.sourceUrl && (
                          <a href={c.sourceUrl} target="_blank" rel="noreferrer" className={`${btnGhost} inline-flex items-center`}>出典を見る</a>
                        )}
                        <button type="button" className={btnGhost} aria-label={`${c.name}を候補から削除`} onClick={() => deleteCandidate.mutate({ id: c.id })}>削除</button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
              {data.candidates.length === 0 && <p className="mt-4 text-[var(--dim)]">候補はまだないわ。「候補を追加」から実在の場所を書き込みなさい。</p>}
            </section>
            )}

            {/* Diary */}
            {tab === "diary" && (
            <section id="panel-diary" role="tabpanel" aria-labelledby="tab-diary" aria-label="旅日記" className="mt-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-mincho text-2xl font-bold">旅日記</h2>
                <button type="button" className={btnGhost} onClick={() => setEntryForm({ plan: null, entry: null })}>日記を書く</button>
              </div>
              {data.entries.length === 0 ? (
                <div className="mt-3 rounded-3xl bg-[var(--surface)] p-5 leading-relaxed">
                  <p>
                    まだ一頁も書かれていないわ。最初の旅から帰ったら、食べたものと説法の顛末をここに刻みなさい。失敗や思いがけない出会いがあったら、それも旅の醍醐味として正直にね。
                  </p>
                  {nextPlan && (
                    <>
                      <p className="mt-3 text-sm text-[var(--dim)]">
                        次回は{fmtDate(nextPlan.date)}「{nextPlan.title}」よ。予定と準備は「これからの旅」タブにあるわ。
                      </p>
                      <button type="button" className={`${btnPrimary} mt-3`} onClick={() => setTab("upcoming")}>これからの旅を見る</button>
                    </>
                  )}
                </div>
              ) : (
                <div className="mt-4 space-y-4">
                  {data.entries.map((e) => (
                    <article key={e.id} className="rounded-3xl bg-[var(--surface)] p-5 shadow-sm">
                      <button
                        type="button"
                        className="flex min-h-11 w-full items-start gap-3 text-left"
                        aria-expanded={expandedEntryId === e.id}
                        aria-label={`${e.title}の詳細を${expandedEntryId === e.id ? "閉じる" : "開く"}`}
                        onClick={() => setExpandedEntryId(expandedEntryId === e.id ? null : e.id)}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block text-xs font-bold text-[var(--accent)]">{dateRangeLabel(e.date, e.endDate)}・{e.transport}で出発{e.transport === "飛行機" && <span className="ml-2 rounded-full bg-[var(--accent)] px-2.5 py-0.5 text-xs font-bold text-[var(--on-accent)]">海外</span>}{e.withBunta && <span className="ml-2 rounded-full bg-[var(--peach)] px-2.5 py-0.5 text-xs font-bold text-white">文太と一緒</span>}{(e.trouble || e.unexpectedName || e.unexpectedNote) && <span className="ml-2 rounded-full bg-[var(--gold)] px-2.5 py-0.5 text-xs font-bold text-white">旅の醍醐味あり</span>}</span>
                          <span className="font-mincho mt-1 block text-xl font-bold">{e.title}</span>
                          <span className="mt-1 block text-sm text-[var(--gold)]" aria-label={`満足度 ${e.rating} / 5`}>{"★".repeat(e.rating)}{"☆".repeat(5 - e.rating)}</span>
                          {[e.place, e.food, e.characterName].filter(Boolean).length > 0 && (
                            <span className="mt-1 block truncate text-sm text-[var(--dim)]">{[e.place, e.food, e.characterName].filter(Boolean).join("・")}</span>
                          )}
                          <span className="mt-2 block text-sm font-bold text-[var(--accent)]">
                            {expandedEntryId === e.id ? "詳細を閉じる ▲" : "本文・費用・写真を開く ▼"}
                          </span>
                        </span>
                        {e.photoUrls[0] && (
                          <img src={e.photoUrls[0]} alt="" className="h-16 w-16 shrink-0 rounded-xl object-cover sm:h-20 sm:w-20" loading="lazy" />
                        )}
                      </button>
                      {expandedEntryId === e.id && (
                      <>
                      {e.photoUrls.length > 0 && (
                        <figure className="mt-3">
                          <div className={`grid gap-2 ${e.photoUrls.length > 1 ? "grid-cols-2" : "grid-cols-1"}`}>
                            {e.photoUrls.map((u, i) => (
                              <img key={u} src={u} alt={e.photoCaption || `${e.title}の旅先写真${i + 1}枚目`}
                                className={`w-full rounded-2xl object-cover ${(e.photoUrls.length === 3 || e.photoUrls.length === 5) && i === 0 ? "col-span-2 h-56" : "h-44"}`} loading="lazy" />
                            ))}
                          </div>
                          {e.photoCaption && <figcaption className="mt-1 text-xs text-[var(--dim)]">{e.photoCaption}</figcaption>}
                        </figure>
                      )}
                      {(e.totalCostYen > 0 || e.budgetYen > 0) && (
                        <div className="mt-3 rounded-2xl bg-[var(--bg)] p-4 text-sm">
                          <h4 className="font-bold">かかった費用</h4>
                          <dl className="mt-2 space-y-1">
                            <div className="flex justify-between"><dt>旅費（交通費）</dt><dd>{e.transportCostYen === 0 ? "¥0（歩いた／自転車／飛行）" : yenFmt(e.transportCostYen)}</dd></div>
                            <div className="flex justify-between"><dt>食事代</dt><dd>{yenFmt(e.foodCostYen)}</dd></div>
                            <div className="flex justify-between"><dt>お土産代</dt><dd>{yenFmt(e.souvenirCostYen)}</dd></div>
                            <div className="flex justify-between"><dt>宿泊費</dt><dd>{e.lodgingCostYen === 0 ? "¥0（日帰り）" : yenFmt(e.lodgingCostYen)}</dd></div>
                            <div className="flex justify-between"><dt>その他（入場料など）</dt><dd>{yenFmt(e.otherCostYen)}</dd></div>
                            <div className="flex justify-between border-t border-[var(--border)] pt-1 font-bold"><dt>合計</dt><dd>{yenFmt(e.totalCostYen)}</dd></div>
                            {e.budgetYen > 0 && (
                              <div className="flex justify-between">
                                <dt>予算 {yenFmt(e.budgetYen)} との差</dt>
                                <dd className="font-bold text-[var(--accent)]">
                                  {e.totalCostYen <= e.budgetYen
                                    ? `${yenFmt(e.budgetYen - e.totalCostYen)} 余らせたわ`
                                    : `${yenFmt(e.totalCostYen - e.budgetYen)} 超過よ`}
                                </dd>
                              </div>
                            )}
                          </dl>
                          {e.expenseNote && <p className="mt-2 whitespace-pre-wrap leading-relaxed">{e.expenseNote}</p>}
                        </div>
                      )}
                      <dl className="mt-3 space-y-2 text-sm leading-relaxed">
                        {e.place && <div><dt className="font-bold text-[var(--peach)]">訪れた場所</dt><dd>{e.place}</dd></div>}
                        {e.food && <div><dt className="font-bold text-[var(--peach)]">食べたもの</dt><dd>{e.food}</dd></div>}
                        {e.characterName && <div><dt className="font-bold text-[var(--peach)]">説法相手</dt><dd>{e.characterName}</dd></div>}
                        {e.sermon && <div><dt className="font-bold text-[var(--peach)]">説法</dt><dd className="whitespace-pre-wrap">{e.sermon}</dd></div>}
                        {e.body && <div><dt className="font-bold text-[var(--peach)]">日記</dt><dd className="whitespace-pre-wrap">{e.body}</dd></div>}
                        {e.withBunta && e.buntaNote && <div><dt className="font-bold text-[var(--peach)]">文太の様子</dt><dd className="whitespace-pre-wrap">{e.buntaNote}</dd></div>}
                      </dl>
                      {(e.trouble || e.unexpectedName || e.unexpectedNote) && (
                        <div className="mt-3 rounded-2xl bg-[var(--bg)] p-4 text-sm leading-relaxed">
                          <h4 className="font-bold">旅の醍醐味</h4>
                          {e.trouble && (
                            <p className="mt-2 whitespace-pre-wrap">
                              <span className="font-bold text-[var(--peach)]">トラブル・失敗{e.troubleKind ? `（${e.troubleKind}）` : ""}：</span>{e.trouble}
                            </p>
                          )}
                          {(e.unexpectedName || e.unexpectedNote) && (
                            <p className="mt-2 whitespace-pre-wrap">
                              <span className="font-bold text-[var(--peach)]">思いがけない出会い{e.unexpectedName ? `（${e.unexpectedName}）` : ""}：</span>{e.unexpectedNote}
                            </p>
                          )}
                        </div>
                      )}
                      <div className="mt-4 flex gap-2">
                        <button type="button" className={btnGhost} onClick={() => setEntryForm({ plan: null, entry: e })}>書き直す</button>
                        <button type="button" className={btnGhost} aria-label={`${e.title}を削除`} onClick={() => deleteEntry.mutate({ id: e.id })}>削除</button>
                      </div>
                      </>
                      )}
                    </article>
                  ))}
                </div>
              )}
            </section>
            )}

            {tab === "rules" && (
            <footer className="mt-10 text-center text-xs leading-relaxed text-[var(--dim)]">
              <p>出発地：千葉県船橋市（船橋法典駅・馬込沢駅）／日付は気まま（月4回は目安・決まった曜日なし）／移動：自転車・徒歩・バイク・車・飛行（自転車程度・何処へでも）・飛行機（海外）</p>
              <p>出かける前日には必ず声をかけ、天候を考える。小雨程度なら延期か車で出かける。予算の目安は近場の日帰り¥5,000、遠出の日帰り¥10,000、海外（1〜2泊）¥90,000で行き先ごとに内訳を決める。3ヶ月に1回程度は飛行機で海外へ、日帰りじゃなくてもよい。その回は文太は留守番。たまには文太も連れて行く、その回は天気の良い日にペット連れでも入れるお店へ。写真は1回5枚前後。失敗や思いがけない出会いも旅の醍醐味として日記に残す。場所と食べ物の情報は出典リンク先で最新を確認してね。説法は、国内の旅では東方キャラクター、海外の旅では現地のゲームキャラクターに出会い、説法する決まりよ。その出会いは天人の遊びね。</p>
            </footer>
            )}
          </>
        )}
      </main>

      {planFormFor !== null && (
        <Modal title="旅の予定を立てる" onClose={() => setPlanFormFor(null)}>
          <PlanForm
            candidate={planFormFor === "custom" ? null : planFormFor}
            busy={createPlan.isPending}
            onSubmit={(v) => { createPlan.mutate(v); setPlanFormFor(null); setTab("upcoming"); }}
          />
        </Modal>
      )}
      {editingPlan && (
        <Modal title="予定を書き換える" onClose={() => setEditingPlan(null)}>
          <PlanEditForm
            plan={editingPlan}
            busy={updatePlan.isPending}
            onSubmit={(v) => { updatePlan.mutate(v); setEditingPlan(null); }}
          />
        </Modal>
      )}
      {entryForm && (
        <Modal title={entryForm.entry ? "日記を書き直す" : "旅日記を書く"} onClose={() => setEntryForm(null)}>
          <EntryForm
            plan={entryForm.plan}
            entry={entryForm.entry}
            busy={addEntry.isPending || updateEntry.isPending}
            onSubmit={(v) => {
              const { removePhoto, planId, ...rest } = v;
              if (entryForm.entry) updateEntry.mutate({ ...rest, removePhoto, id: entryForm.entry.id });
              else addEntry.mutate({ ...rest, planId });
              setEntryForm(null);
              setTab("diary");
            }}
          />
        </Modal>
      )}
    </div>
  );
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center" role="dialog" aria-modal="true" aria-label={title}>
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-[var(--bg)] p-5 pb-safe sm:rounded-3xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-mincho text-xl font-bold">{title}</h2>
          <button type="button" className={btnGhost} onClick={onClose} aria-label="閉じる">閉じる</button>
        </div>
        {children}
      </div>
    </div>
  );
}

function PlanCard(props: {
  plan: Plan; candidate?: Candidate; hero?: boolean;
  prepDraft: string; onPrepDraft: (v: string) => void;
  onTogglePrep: (id: number, done: boolean) => void;
  onAddPrep: () => void; onDeletePrep: (id: number) => void;
  onEdit: () => void; onDelete: () => void; onRecord: () => void;
}) {
  const { plan, candidate } = props;
  const days = daysUntil(plan.date);
  const doneCount = plan.prep.filter((i) => i.done).length;
  const photoKeys = candidate ? (EXTRA_PHOTOS[candidate.imageKey] ?? [candidate.imageKey]) : [];
  const photos = photoKeys.filter((k) => IMAGES[k]);
  return (
    <article className="mt-3 overflow-hidden rounded-3xl bg-[var(--surface)] shadow-sm">
      {props.hero && photos.length > 0 && (
        <div className={`grid ${photos.length > 1 ? "grid-cols-2" : "grid-cols-1"}`}>
          {photos.map((k) => (
            <figure key={k}>
              <img src={IMAGES[k]} alt={PHOTO_CAPTIONS[k] ?? candidate?.name ?? plan.title} className="h-44 w-full object-cover sm:h-60" />
              <figcaption className="px-3 py-1.5 text-xs font-semibold text-[var(--dim)]">{PHOTO_CAPTIONS[k] ?? ""}</figcaption>
            </figure>
          ))}
        </div>
      )}
      <div className="p-5">
        <p className="text-sm font-bold text-[var(--accent)]">
          {dateRangeLabel(plan.date, plan.endDate)}
          {plan.status === "planned" && (days === 0 ? "・今日よ！" : days === 1 ? "・明日よ。前日の準備を報告するわ" : days > 1 ? `・あと${days}日` : "・日付が過ぎているわ。書き換えなさい")}
          {plan.status === "done" && "・完了"}
          {plan.status === "cancelled" && "・中止"}
        </p>
        <h3 className="font-mincho mt-1 text-xl font-bold leading-snug sm:text-2xl">
          {plan.title}
          {plan.status === "planned" && (
            <span className="ml-2 align-middle rounded-full bg-[var(--accent)] px-2.5 py-0.5 text-xs font-bold text-[var(--on-accent)]">確定</span>
          )}
          {plan.withBunta && (
            <span className="ml-2 align-middle rounded-full bg-[var(--peach)] px-2.5 py-0.5 text-xs font-bold text-white">文太と一緒</span>
          )}
          {plan.transport === "飛行機" && (
            <span className="ml-2 align-middle rounded-full bg-[var(--gold)] px-2.5 py-0.5 text-xs font-bold text-white">海外・飛行機</span>
          )}
        </h3>
        <p className="mt-2 text-sm text-[var(--dim)]">
          {plan.departFrom}から{plan.transport}で出発
          {plan.transport === "飛行" && "（自転車程度の速度・何処へでも行ける）"}
          {plan.transport === "徒歩" && "（旅費0円の節約旅）"}
          {plan.transport === "車" && "（燃料費と駐車場代を予算に入れる）"}
          {plan.transport === "飛行機" && "（海外回。文太は留守番よ）"}
        </p>
        <p className="mt-2 text-sm">
          <span className="font-bold text-[var(--peach)]">予算：</span>
          {plan.budgetYen > 0
            ? <>{yenFmt(plan.budgetYen)}<span className="text-[var(--dim)]">（旅費・宿泊・食事・お土産込み。{BUDGET_TIERS}）</span></>
            : <span className="text-[var(--dim)]">未設定よ。「予定を変更」から決めなさい（{BUDGET_TIERS}）</span>}
        </p>
        {plan.withBunta && (
          <p className="mt-2 text-sm leading-relaxed">
            文太同伴回よ。ペット連れでも入れるお店・場所で、文太の大きさで入れるか前日に確認すること。リード・水・うんち袋を忘れずにね。
            {candidate?.petNote ? <>同伴条件：{candidate.petNote}</> : null}
          </p>
        )}
        {candidate && (
          <p className="mt-2 text-sm leading-relaxed">
            {candidate.food && <>食べたいもの：{candidate.food}　</>}
            {candidate.characterName && <>説法相手：{candidate.characterName}</>}
          </p>
        )}
        {plan.notes && <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed">{plan.notes}</p>}

        <div className="mt-5 rounded-2xl bg-[var(--bg)] p-4">
          <h4 className="font-bold">前日の準備（{fmtDate(prevDay(plan.date))}に報告） <span className="text-sm text-[var(--dim)]">{doneCount}/{plan.prep.length} 済み</span></h4>
          <ul className="mt-3 space-y-1">
            {plan.prep.map((item) => (
              <li key={item.id} className="flex items-center gap-2">
                <label className="flex min-h-10 flex-1 cursor-pointer items-center gap-3 rounded-lg px-2 py-1">
                  <input
                    type="checkbox"
                    className="h-5 w-5 shrink-0 accent-[var(--accent)]"
                    checked={item.done}
                    onChange={(e) => props.onTogglePrep(item.id, e.target.checked)}
                    aria-label={item.label}
                  />
                  <span className={item.done ? "text-[var(--dim)] line-through" : ""}>{item.label}</span>
                </label>
                <button type="button" className="min-h-10 px-2 text-sm text-[var(--dim)]" aria-label={`${item.label}を削除`} onClick={() => props.onDeletePrep(item.id)}>削除</button>
              </li>
            ))}
          </ul>
          <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); props.onAddPrep(); }}>
            <input
              className={inputCls}
              {...FIELDS.addPrep.label} value={props.prepDraft}
              onChange={(e) => props.onPrepDraft(e.target.value)}
              placeholder="準備するものを追加"
              aria-label="準備項目を追加"
            />
            <button type="submit" className={`${btnGhost} shrink-0`}>追加</button>
          </form>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          {plan.status === "planned" && <button type="button" className={btnPrimary} onClick={props.onRecord}>帰ったら日記を書く</button>}
          <button type="button" className={btnGhost} onClick={props.onEdit}>予定を変更</button>
          <button type="button" className={btnGhost} aria-label={`${plan.title}を削除`} onClick={props.onDelete}>予定を削除</button>
        </div>
      </div>
    </article>
  );
}

function PlanForm({ candidate, busy, onSubmit }: {
  candidate: Candidate | null; busy: boolean;
  onSubmit: (v: Parameters<typeof api.createPlan>[0]) => void;
}) {
  const [title, setTitle] = useState(candidate ? `${candidate.name}へ` : "");
  const [date, setDate] = useState(tomorrowStr());
  const [endDate, setEndDate] = useState("");
  const [transport, setTransport] = useState("自転車");
  const [departFrom, setDepartFrom] = useState("船橋法典駅");
  const [notes, setNotes] = useState(candidate?.sermonTheme ? `説法の主題：${candidate.sermonTheme}` : "");
  const [budget, setBudget] = useState("5000");
  const [withBunta, setWithBunta] = useState(candidate?.petFriendly ?? false);
  const [err, setErr] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) { setErr("旅の題名を入れてちょうだい。"); return; }
    if (endDate && endDate < date) { setErr("終了日は出かける日以降にしてちょうだい。"); return; }
    if (transport === "飛行機" && withBunta) { setErr("海外回は文太は留守番よ。文太同伴を外してちょうだい。"); return; }
    onSubmit({ candidateId: candidate?.id ?? null, title: title.trim(), date, endDate, transport, departFrom, notes: notes.trim(), budgetYen: parseYen(budget), withBunta });
  };
  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label="旅の題名"><input className={inputCls} {...FIELDS.createPlan.title} value={title} onChange={(e) => setTitle(e.target.value)} aria-label="旅の題名" /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="出かける日"><input type="date" className={inputCls} value={date} onChange={(e) => setDate(e.target.value)} aria-label="出かける日" /></Field>
        <Field label="終了日（任意・泊まる場合）"><input type="date" className={inputCls} value={endDate} min={date} onChange={(e) => setEndDate(e.target.value)} aria-label="終了日" /></Field>
        <Field label="移動手段">
          <TransportSelect value={transport} onChange={(v) => { setTransport(v); if (v === "飛行機") { setWithBunta(false); if (budget === "5000" || budget === "") setBudget("90000"); } }} />
        </Field>
        <Field label="出発地">
          <select className={inputCls} value={departFrom} onChange={(e) => setDepartFrom(e.target.value)} aria-label="出発地">
            {DEPARTS.map((t) => <option key={t} value={t}>{t}</option>)}
            {!DEPARTS.includes(departFrom) && <option value={departFrom}>{departFrom}</option>}
          </select>
        </Field>
      </div>
      {endDate && endDate > date && <p className="-mt-2 text-xs text-[var(--dim)]">{dateRangeLabel(date, endDate)}の旅ね。宿泊費も予算の内訳に入れること。</p>}
      <BuntaToggle value={withBunta} onChange={(v) => { setWithBunta(v); if (v) setTransport("徒歩"); }} />
      {transport === "飛行機" && <p className="-mt-2 text-xs font-semibold text-[var(--peach)]">海外回は文太は留守番よ。世話を頼む準備も自動で付くわ。</p>}
      <YenInput label="予算（旅費・宿泊・食事・お土産込み）" value={budget} onChange={setBudget} fieldProps={FIELDS.createPlan.budgetYen} />
      <p className="-mt-2 text-xs text-[var(--dim)]">{BUDGET_TIERS}歩いたり自転車・飛行なら旅費は0円、車なら燃料費（1kmあたり約15円が目安）と駐車場代も入れるのよ。</p>
      <Field label="メモ"><textarea className={inputCls} {...FIELDS.createPlan.notes} rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} aria-label="メモ" /></Field>
      <p className="text-sm text-[var(--dim)]">日付は気ままでいいわ。出かける前日（{fmtDate(prevDay(date))}）には必ず声をかけて、天候を見て準備を報告するわ。小雨なら延期か車も考えなさい。準備リストは自動で付くからね。</p>
      {err && <p role="alert" className="text-sm font-semibold text-[var(--peach)]">{err}</p>}
      <button type="submit" className={`${btnPrimary} w-full`} disabled={busy}>この予定で決める</button>
    </form>
  );
}

function PlanEditForm({ plan, busy, onSubmit }: {
  plan: Plan; busy: boolean;
  onSubmit: (v: Parameters<typeof api.updatePlan>[0]) => void;
}) {
  const [title, setTitle] = useState(plan.title);
  const [date, setDate] = useState(plan.date);
  const [endDate, setEndDate] = useState(plan.endDate);
  const [transport, setTransport] = useState(plan.transport);
  const [departFrom, setDepartFrom] = useState(plan.departFrom);
  const [notes, setNotes] = useState(plan.notes);
  const [budget, setBudget] = useState(plan.budgetYen > 0 ? String(plan.budgetYen) : "");
  const [status, setStatus] = useState<Plan["status"]>(plan.status);
  const [withBunta, setWithBunta] = useState(plan.withBunta);
  const [err, setErr] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) { setErr("旅の題名を入れてちょうだい。"); return; }
    if (endDate && endDate < date) { setErr("終了日は出かける日以降にしてちょうだい。"); return; }
    if (transport === "飛行機" && withBunta) { setErr("海外回は文太は留守番よ。文太同伴を外してちょうだい。"); return; }
    onSubmit({ id: plan.id, title: title.trim(), date, endDate, transport, departFrom, notes: notes.trim(), budgetYen: parseYen(budget), withBunta, status });
  };
  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label="旅の題名"><input className={inputCls} {...FIELDS.updatePlan.title} value={title} onChange={(e) => setTitle(e.target.value)} aria-label="旅の題名" /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="出かける日"><input type="date" className={inputCls} value={date} onChange={(e) => setDate(e.target.value)} aria-label="出かける日" /></Field>
        <Field label="終了日（任意・泊まる場合）"><input type="date" className={inputCls} value={endDate} min={date} onChange={(e) => setEndDate(e.target.value)} aria-label="終了日" /></Field>
        <Field label="状態">
          <select className={inputCls} value={status} onChange={(e) => setStatus(e.target.value as Plan["status"])} aria-label="状態">
            <option value="planned">予定</option><option value="done">完了</option><option value="cancelled">中止</option>
          </select>
        </Field>
        <Field label="移動手段">
          <TransportSelect value={transport} onChange={(v) => { setTransport(v); if (v === "飛行機") setWithBunta(false); }} />
        </Field>
        <Field label="出発地">
          <select className={inputCls} value={departFrom} onChange={(e) => setDepartFrom(e.target.value)} aria-label="出発地">
            {DEPARTS.map((t) => <option key={t} value={t}>{t}</option>)}
            {!DEPARTS.includes(departFrom) && <option value={departFrom}>{departFrom}</option>}
          </select>
        </Field>
      </div>
      {endDate && endDate > date && <p className="-mt-2 text-xs text-[var(--dim)]">{dateRangeLabel(date, endDate)}の旅ね。宿泊費も予算の内訳に入れること。</p>}
      <BuntaToggle value={withBunta} onChange={setWithBunta} />
      {transport === "飛行機" && <p className="-mt-2 text-xs font-semibold text-[var(--peach)]">海外回は文太は留守番よ。世話を頼む準備も自動で付くわ。</p>}
      <YenInput label="予算（旅費・宿泊・食事・お土産込み）" value={budget} onChange={setBudget} fieldProps={FIELDS.updatePlan.budgetYen} />
      <p className="-mt-2 text-xs text-[var(--dim)]">{BUDGET_TIERS}節約版と贅沢版で迷ったら、ここに上限を書いておきなさい。</p>
      <Field label="メモ"><textarea className={inputCls} {...FIELDS.updatePlan.notes} rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} aria-label="メモ" /></Field>
      {err && <p role="alert" className="text-sm font-semibold text-[var(--peach)]">{err}</p>}
      <button type="submit" className={`${btnPrimary} w-full`} disabled={busy}>書き換える</button>
    </form>
  );
}

function CandidateForm({ busy, onSubmit }: {
  busy: boolean;
  onSubmit: (v: Parameters<typeof api.addCandidate>[0]) => void;
}) {
  const [f, setF] = useState({ name: "", area: "", address: "", summary: "", food: "", characterName: "", sermonTheme: "", sourceUrl: "", petNote: "" });
  const [petFriendly, setPetFriendly] = useState(false);
  const [err, setErr] = useState("");
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!f.name.trim()) { setErr("場所の名前を入れてちょうだい。実在する場所よ。"); return; }
    onSubmit({ ...f, name: f.name.trim(), petFriendly });
  };
  return (
    <form onSubmit={submit} className="mt-4 space-y-3 rounded-3xl bg-[var(--surface)] p-5">
      <Field label="場所の名前（実在する場所）"><input className={inputCls} {...FIELDS.addCandidate.name} value={f.name} onChange={set("name")} aria-label="場所の名前" /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="エリア"><input className={inputCls} {...FIELDS.addCandidate.area} value={f.area} onChange={set("area")} aria-label="エリア" /></Field>
        <Field label="住所"><input className={inputCls} {...FIELDS.addCandidate.address} value={f.address} onChange={set("address")} aria-label="住所" /></Field>
        <Field label="食べたいもの"><input className={inputCls} {...FIELDS.addCandidate.food} value={f.food} onChange={set("food")} aria-label="食べたいもの" /></Field>
        <div className="col-span-2"><Field label="説法相手"><input className={inputCls} {...FIELDS.addCandidate.characterName} value={f.characterName} onChange={set("characterName")} aria-label="説法相手" placeholder="国内は東方、海外は現地のゲームキャラクター" /></Field></div>
      </div>
      <Field label="説法の主題"><input className={inputCls} {...FIELDS.addCandidate.sermonTheme} value={f.sermonTheme} onChange={set("sermonTheme")} aria-label="説法の主題" /></Field>
      <Field label="概要"><textarea className={inputCls} {...FIELDS.addCandidate.summary} rows={3} value={f.summary} onChange={set("summary")} aria-label="概要" /></Field>
      <Field label="出典URL"><input className={inputCls} {...FIELDS.addCandidate.sourceUrl} value={f.sourceUrl} onChange={set("sourceUrl")} aria-label="出典URL" placeholder="https://…" /></Field>
      <label className="flex min-h-11 cursor-pointer items-center gap-3 font-semibold">
        <input type="checkbox" className="h-5 w-5 accent-[var(--accent)]" checked={petFriendly}
          onChange={(e) => setPetFriendly(e.target.checked)} aria-label="文太と一緒に行ける" />
        文太と一緒に行ける（ペット同伴可）
      </label>
      {petFriendly && (
        <Field label="文太同伴の条件"><input className={inputCls} {...FIELDS.addCandidate.petNote} value={f.petNote} onChange={set("petNote")} aria-label="文太同伴の条件" placeholder="例：テラス席のみ可。大型犬は事前確認" /></Field>
      )}
      {err && <p role="alert" className="text-sm font-semibold text-[var(--peach)]">{err}</p>}
      <button type="submit" className={`${btnPrimary} w-full`} disabled={busy}>候補に加える</button>
    </form>
  );
}

function EntryForm({ plan, entry, busy, onSubmit }: {
  plan: Plan | null; entry: Entry | null; busy: boolean;
  onSubmit: (v: Parameters<typeof api.addEntry>[0] & { removePhoto: boolean }) => void;
}) {
  const [date, setDate] = useState(entry?.date ?? plan?.date ?? todayStr());
  const [endDate, setEndDate] = useState(entry?.endDate ?? plan?.endDate ?? "");
  const [title, setTitle] = useState(entry?.title ?? plan?.title ?? "");
  const [place, setPlace] = useState(entry?.place ?? "");
  const [transport, setTransport] = useState(entry?.transport ?? plan?.transport ?? "自転車");
  const [food, setFood] = useState(entry?.food ?? "");
  const [characterName, setCharacterName] = useState(entry?.characterName ?? "");
  const [sermon, setSermon] = useState(entry?.sermon ?? "");
  const [body, setBody] = useState(entry?.body ?? "");
  const [rating, setRating] = useState(entry?.rating ?? 5);
  const yenStr = (n: number | undefined) => (n && n > 0 ? String(n) : "");
  const [budget, setBudget] = useState(yenStr(entry?.budgetYen ?? plan?.budgetYen));
  const [transportCost, setTransportCost] = useState(yenStr(entry?.transportCostYen));
  const [foodCost, setFoodCost] = useState(yenStr(entry?.foodCostYen));
  const [souvenirCost, setSouvenirCost] = useState(yenStr(entry?.souvenirCostYen));
  const [lodgingCost, setLodgingCost] = useState(yenStr(entry?.lodgingCostYen));
  const [otherCost, setOtherCost] = useState(yenStr(entry?.otherCostYen));
  const [expenseNote, setExpenseNote] = useState(entry?.expenseNote ?? "");
  const [withBunta, setWithBunta] = useState(entry?.withBunta ?? plan?.withBunta ?? false);
  const [buntaNote, setBuntaNote] = useState(entry?.buntaNote ?? "");
  const [troubleKind, setTroubleKind] = useState(entry?.troubleKind ?? "");
  const [trouble, setTrouble] = useState(entry?.trouble ?? "");
  const [unexpectedName, setUnexpectedName] = useState(entry?.unexpectedName ?? "");
  const [unexpectedNote, setUnexpectedNote] = useState(entry?.unexpectedNote ?? "");
  const [photos, setPhotos] = useState<PhotoDraft[]>([]);
  const [photoCaption, setPhotoCaption] = useState(entry?.photoCaption ?? "");
  const [removePhoto, setRemovePhoto] = useState(false);
  const [err, setErr] = useState("");
  const total = parseYen(transportCost) + parseYen(foodCost) + parseYen(souvenirCost) + parseYen(lodgingCost) + parseYen(otherCost);
  const budgetN = parseYen(budget);

  const pickPhotos = async (files: FileList | null) => {
    if (!files) return;
    setErr("");
    try {
      const picked = await Promise.all(Array.from(files).slice(0, 5).map(fileToPhoto));
      setPhotos(picked);
      setRemovePhoto(false);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "写真を読み込めなかったわ");
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) { setErr("日記の題名を入れてちょうだい。"); return; }
    if (endDate && endDate < date) { setErr("終了日は旅の日以降にしてちょうだい。"); return; }
    if (transport === "飛行機" && withBunta) { setErr("海外回は文太は留守番よ。文太同伴を外してちょうだい。"); return; }
    onSubmit({
      planId: plan?.id ?? entry?.planId ?? null, date, endDate, title: title.trim(), place: place.trim(),
      transport, food: food.trim(), characterName: characterName.trim(),
      sermon: sermon.trim(), body: body.trim(), rating,
      budgetYen: budgetN,
      transportCostYen: parseYen(transportCost), foodCostYen: parseYen(foodCost),
      souvenirCostYen: parseYen(souvenirCost), lodgingCostYen: parseYen(lodgingCost), otherCostYen: parseYen(otherCost),
      expenseNote: expenseNote.trim(),
      withBunta, buntaNote: buntaNote.trim(),
      troubleKind: trouble.trim() ? troubleKind : "", trouble: trouble.trim(),
      unexpectedName: unexpectedName.trim(), unexpectedNote: unexpectedNote.trim(),
      photoBase64: photos[0]?.base64 ?? null, photoMimeType: photos[0]?.mimeType ?? "image/jpeg",
      photo2Base64: photos[1]?.base64 ?? null, photo2MimeType: photos[1]?.mimeType ?? "image/jpeg",
      photo3Base64: photos[2]?.base64 ?? null, photo3MimeType: photos[2]?.mimeType ?? "image/jpeg",
      photo4Base64: photos[3]?.base64 ?? null, photo4MimeType: photos[3]?.mimeType ?? "image/jpeg",
      photo5Base64: photos[4]?.base64 ?? null, photo5MimeType: photos[4]?.mimeType ?? "image/jpeg",
      photoCaption: photoCaption.trim(),
      removePhoto,
    });
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      <Field label="題名"><input className={inputCls} {...FIELDS.addEntry.title} value={title} onChange={(e) => setTitle(e.target.value)} aria-label="題名" /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="旅の日（出発日）"><input type="date" className={inputCls} value={date} onChange={(e) => setDate(e.target.value)} aria-label="旅の日" /></Field>
        <Field label="終了日（任意・泊まった場合）"><input type="date" className={inputCls} value={endDate} min={date} onChange={(e) => setEndDate(e.target.value)} aria-label="終了日" /></Field>
        <Field label="移動手段">
          <TransportSelect value={transport} onChange={(v) => { setTransport(v); if (v === "飛行機") setWithBunta(false); }} />
        </Field>
      </div>
      <Field label="訪れた場所"><input className={inputCls} {...FIELDS.addEntry.place} value={place} onChange={(e) => setPlace(e.target.value)} aria-label="訪れた場所" /></Field>
      <Field label="食べたもの"><input className={inputCls} {...FIELDS.addEntry.food} value={food} onChange={(e) => setFood(e.target.value)} aria-label="食べたもの" /></Field>
      <Field label="説法相手"><input className={inputCls} {...FIELDS.addEntry.characterName} value={characterName} onChange={(e) => setCharacterName(e.target.value)} aria-label="説法相手" placeholder={transport === "飛行機" ? "海外は現地のゲームキャラクター" : "国内は東方キャラクター"} /></Field>
      <Field label="説法の内容"><textarea className={inputCls} {...FIELDS.addEntry.sermon} rows={3} value={sermon} onChange={(e) => setSermon(e.target.value)} aria-label="説法の内容" /></Field>
      <Field label="日記本文"><textarea className={inputCls} {...FIELDS.addEntry.body} rows={5} value={body} onChange={(e) => setBody(e.target.value)} aria-label="日記本文" /></Field>
      <BuntaToggle value={withBunta} onChange={setWithBunta} />
      {withBunta && (
        <Field label="文太の様子"><textarea className={inputCls} {...FIELDS.addEntry.buntaNote} rows={3} value={buntaNote} onChange={(e) => setBuntaNote(e.target.value)} aria-label="文太の様子" placeholder="例：テラス席で大人しくしていた。帰り道はご機嫌で歩いた" /></Field>
      )}

      <fieldset className="rounded-2xl bg-[var(--surface)] p-4">
        <legend className="px-1 font-bold">トラブルと、思いがけない出会い</legend>
        <p className="text-xs leading-relaxed text-[var(--dim)]">旅は毎回順調とは限らないわ。失敗や空振り、予定と違う相手との出会いも旅の醍醐味よ。起きたら正直に書くこと。順調だった回は空欄でいいの。</p>
        <div className="mt-3 space-y-3">
          <Field label="トラブルの種類">
            <select className={inputCls} value={troubleKind} onChange={(e) => setTroubleKind(e.target.value)} aria-label="トラブルの種類">
              <option value="">なし（順調だった）</option>
              {TROUBLE_KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
              {troubleKind && !TROUBLE_KINDS.includes(troubleKind) && <option value={troubleKind}>{troubleKind}</option>}
            </select>
          </Field>
          <Field label="トラブル・失敗（何が起きて、どう切り抜けたか）">
            <textarea className={inputCls} {...FIELDS.addEntry.trouble} rows={3} value={trouble} onChange={(e) => setTrouble(e.target.value)} aria-label="トラブル・失敗" placeholder="例：道に迷って30分遠回りした。雨に降られて軒先で雨宿り。説法が空振りして相手に逃げられた" />
          </Field>
          <Field label="思いがけない相手">
            <input className={inputCls} {...FIELDS.addEntry.unexpectedName} value={unexpectedName} onChange={(e) => setUnexpectedName(e.target.value)} aria-label="思いがけない相手" placeholder="例：予定にない相手、地元の人" />
          </Field>
          <Field label="その出会いの顛末">
            <textarea className={inputCls} {...FIELDS.addEntry.unexpectedNote} rows={3} value={unexpectedNote} onChange={(e) => setUnexpectedNote(e.target.value)} aria-label="思いがけない出会いの顛末" placeholder="例：説法相手を探していたら、別の相手に逆に説法された" />
          </Field>
        </div>
      </fieldset>

      <fieldset className="rounded-2xl bg-[var(--surface)] p-4">
        <legend className="px-1 font-bold">予算と費用（準備したものとは別勘定）</legend>
        <div className="grid grid-cols-2 gap-3">
          <YenInput label="予算" value={budget} onChange={setBudget} fieldProps={FIELDS.addEntry.budgetYen} />
          <YenInput label="旅費（交通費）" value={transportCost} onChange={setTransportCost} fieldProps={FIELDS.addEntry.transportCostYen} />
          <YenInput label="食事代" value={foodCost} onChange={setFoodCost} fieldProps={FIELDS.addEntry.foodCostYen} />
          <YenInput label="お土産代" value={souvenirCost} onChange={setSouvenirCost} fieldProps={FIELDS.addEntry.souvenirCostYen} />
          <YenInput label="宿泊費" value={lodgingCost} onChange={setLodgingCost} fieldProps={FIELDS.addEntry.lodgingCostYen} />
          <YenInput label="その他（入場料など）" value={otherCost} onChange={setOtherCost} fieldProps={FIELDS.addEntry.otherCostYen} />
        </div>
        <p className="mt-2 text-sm">
          合計 <strong>{yenFmt(total)}</strong>
          {budgetN > 0 && (total <= budgetN
            ? <>／予算より <strong className="text-[var(--accent)]">{yenFmt(budgetN - total)} 余らせたわ</strong></>
            : <>／予算を <strong className="text-[var(--peach)]">{yenFmt(total - budgetN)} 超過よ</strong></>)}
        </p>
        <p className="mt-1 text-xs text-[var(--dim)]">歩いた・自転車・飛行なら旅費は¥0。車の回は燃料費（1kmあたり約15円が目安）と駐車場代、飛行機の回は航空券を旅費に入れること。泊まった回は宿泊費も合計に入るわ。{BUDGET_TIERS}</p>
        <div className="mt-3">
          <Field label="費用メモ（節約の工夫・お土産の内訳）">
            <textarea className={inputCls} {...FIELDS.addEntry.expenseNote} rows={2} value={expenseNote} onChange={(e) => setExpenseNote(e.target.value)} aria-label="費用メモ" placeholder="例：市場まで歩いて旅費0円。お土産は○○を△△円で" />
          </Field>
        </div>
      </fieldset>

      <fieldset className="rounded-2xl bg-[var(--surface)] p-4">
        <legend className="px-1 font-bold">旅先の写真（1回5枚前後・最大5枚）</legend>
        {entry && entry.photoUrls.length > 0 && photos.length === 0 && !removePhoto && (
          <div className="mb-3 grid grid-cols-3 gap-2 sm:grid-cols-5">
            {entry.photoUrls.map((u, i) => (
              <img key={u} src={u} alt={`現在の旅先写真${i + 1}枚目`} className="h-20 w-full rounded-xl object-cover" />
            ))}
          </div>
        )}
        {photos.length > 0 && (
          <div className="mb-3 grid grid-cols-3 gap-2 sm:grid-cols-5">
            {photos.map((p, i) => (
              <img key={p.preview} src={p.preview} alt={`選んだ旅先写真${i + 1}枚目`} className="h-20 w-full rounded-xl object-cover" />
            ))}
          </div>
        )}
        <Field label={entry && entry.photoUrls.length > 0 ? "写真を差し替える（最大5枚）" : "写真を選ぶ（最大5枚）"}>
          <input
            type="file" accept="image/*" multiple className={inputCls}
            aria-label="旅先の写真を選ぶ"
            onChange={(e) => { void pickPhotos(e.target.files); }}
          />
        </Field>
        <div className="mt-3">
          <Field label="写真の説明">
            <input className={inputCls} {...FIELDS.addEntry.photoCaption} value={photoCaption} onChange={(e) => setPhotoCaption(e.target.value)} aria-label="写真の説明" placeholder="例：船橋大神宮の灯明台の前で" />
          </Field>
        </div>
        {entry && entry.photoUrls.length > 0 && (
          <label className="mt-3 flex min-h-10 cursor-pointer items-center gap-3 text-sm">
            <input type="checkbox" className="h-5 w-5 accent-[var(--accent)]" checked={removePhoto}
              onChange={(e) => { setRemovePhoto(e.target.checked); if (e.target.checked) setPhotos([]); }}
              aria-label="現在の写真を削除する" />
            現在の写真を削除する
          </label>
        )}
      </fieldset>

      <Field label="満足度">
        <div className="flex gap-1" role="radiogroup" aria-label="満足度">
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`満足度 ${n}`}
              className="min-h-11 min-w-11 text-2xl text-[var(--gold)]" onClick={() => setRating(n)}>
              {n <= rating ? "★" : "☆"}
            </button>
          ))}
        </div>
      </Field>
      {err && <p role="alert" className="text-sm font-semibold text-[var(--peach)]">{err}</p>}
      <button type="submit" className={`${btnPrimary} w-full`} disabled={busy}>手帳に刻む</button>
    </form>
  );
}
