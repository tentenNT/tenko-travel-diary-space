import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import { api } from "./api";
import { parseMarkdown, type MdInline } from "./markdown";
import tenkoImg from "./assets/tenko.png";
import marketImg from "./assets/market.jpg";
import andersenImg from "./assets/andersen.jpg";
import daijinguImg from "./assets/daijingu.jpg";
import sanbanzeImg from "./assets/sanbanze.jpg";
import hokekyojiImg from "./assets/hokekyoji.jpg";
import flightSampleImg from "./assets/flight-sample.webp";
import buntaImg from "./assets/bunta.jpg";
import {
  entryToSummary,
  fetchPublicCandidates,
  fetchPublicEntry,
  fetchPublicIndex,
  fetchPublicPlans,
  initialLoadPlan,
  summarizeState,
  type Candidate,
  type Plan,
} from "./publicData";


// 公開リンク版は公開時点のデータのコピーを保持し、コードを同期しても
// データは同期されない。外部取得は公開側で遮断されるが、同一オリジンの
// 静的JSON資産へのfetchは成立するため、公開用データを用途別＋日付別JSON
// として同梱する。正本はあくまでローカルのDBで、公開用JSONは同一DB
// スナップショットから生成した配布用コピーである（SPEC.md参照）。

const IMAGES: Record<string, string> = {
  market: marketImg, andersen: andersenImg, daijingu: daijinguImg,
  sanbanze: sanbanzeImg, hokekyoji: hokekyojiImg,
};
// 予算の目安は3段。行き先ごとに内訳を決める。
const BUDGET_TIERS = "近場の日帰りは¥5,000目安、遠出の日帰りは¥10,000目安、海外（1〜2泊）は¥90,000目安で、行き先ごとに内訳を決めるのよ。";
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

const btnPrimary = "rounded-full bg-[var(--accent)] px-5 py-2.5 font-semibold text-[var(--on-accent)] disabled:opacity-50 min-h-11";
const btnGhost = "rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-semibold text-[var(--text)] disabled:opacity-50 min-h-10";

// Markdown サブセットの描画（所有者の決定、2026-12-23）。HTML は解釈せず、
// すべて React のテキストノードとして描く。記法のない文章は段落としてそのまま出る。
function MdInlineView({ nodes }: { nodes: MdInline[] }) {
  return (
    <>
      {nodes.map((n, i) => {
        switch (n.type) {
          case "text": return <span key={i}>{n.text}</span>;
          case "break": return <br key={i} />;
          case "strong": return <strong key={i} className="font-bold"><MdInlineView nodes={n.children} /></strong>;
          case "em": return <em key={i}><MdInlineView nodes={n.children} /></em>;
          case "code": return <code key={i} className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-1 font-mono text-[0.9em]">{n.text}</code>;
          case "link": return (
            <a key={i} href={n.href} target="_blank" rel="noreferrer" className="font-semibold text-[var(--accent)] underline">
              <MdInlineView nodes={n.children} />
            </a>
          );
        }
      })}
    </>
  );
}

function Md({ text, className }: { text: string; className?: string }) {
  const blocks = parseMarkdown(text);
  return (
    <div className={className}>
      {blocks.map((b, i) => {
        switch (b.type) {
          case "heading":
            return b.level === 2
              ? <h4 key={i} className="mt-4 text-lg font-bold leading-snug first:mt-0"><MdInlineView nodes={b.children} /></h4>
              : <h5 key={i} className="mt-3 text-base font-bold leading-snug text-[var(--peach)] first:mt-0"><MdInlineView nodes={b.children} /></h5>;
          case "paragraph":
            return <p key={i} className="mt-2 first:mt-0"><MdInlineView nodes={b.children} /></p>;
          case "list":
            return b.ordered
              ? <ol key={i} className="mt-2 list-decimal space-y-1 pl-5 first:mt-0">{b.items.map((item, j) => <li key={j}><MdInlineView nodes={item} /></li>)}</ol>
              : <ul key={i} className="mt-2 list-disc space-y-1 pl-5 first:mt-0">{b.items.map((item, j) => <li key={j}><MdInlineView nodes={item} /></li>)}</ul>;
          case "quote":
            return <blockquote key={i} className="mt-2 border-l-4 border-[var(--peach)] pl-3 first:mt-0"><MdInlineView nodes={b.children} /></blockquote>;
          case "hr":
            return <hr key={i} className="my-4 border-[var(--border)]" />;
        }
      })}
    </div>
  );
}

// 画面は完全読み取り専用（所有者の決定、2026-12-23）。候補・予定・日記・
// 準備チェックの投入と変更は、てんことの直接のやり取りで決め、てんこが
// サーバーアクション経由で行う。サーバー側でも、てんこ経由でない書き込みは
// 拒否する（actions.ts の requireMuseWrite）。画面に残す操作は、タブ切り替え、
// 日記カードの開閉、候補の「出典を見る」、文太フィルターだけ。
export function App() {
  const viewer = useQuery({ queryKey: ["viewer"], queryFn: () => api.getViewer({}) });
  const [buntaOnly, setBuntaOnly] = useState(false);
  // 縦長の一枚ページを4タブに分ける。最初に開くのは旅の結果である「旅日記」。
  const [tab, setTab] = useState<"diary" | "upcoming" | "candidates" | "rules">("diary");
  const [expandedEntryId, setExpandedEntryId] = useState<number | null>(null);

  const isPublicCopy = viewer.data?.isPublicCopy === true;
  // 公開コピーの通常経路では、軽量な viewer 判定の後に index.json だけを
  // 読み、候補・予定・日記全件を含む getState は呼ばない。内部DB全データは
  // ローカル／接続相手と、index.json 取得失敗時のフォールバックだけで読む。
  const publicIndex = useQuery({
    queryKey: ["public-data", "index"],
    queryFn: fetchPublicIndex,
    enabled: initialLoadPlan(viewer.data, "idle").fetchPublicIndex,
    retry: false,
  });
  const loadPlan = initialLoadPlan(
    viewer.data,
    publicIndex.isSuccess
      ? "success"
      : publicIndex.isError
        ? "error"
        : publicIndex.isPending
          ? "pending"
          : "idle",
  );
  const state = useQuery({
    queryKey: ["state"],
    queryFn: () => api.getState({}),
    enabled: loadPlan.fetchInternalState,
  });
  const usePublicData = isPublicCopy && publicIndex.isSuccess;
  const publicCandidates = useQuery({
    queryKey: ["public-data", "candidates", publicIndex.data?.snapshotId],
    queryFn: () => fetchPublicCandidates(publicIndex.data!),
    enabled: usePublicData && (tab === "candidates" || tab === "upcoming"),
    retry: false,
  });
  const publicPlans = useQuery({
    queryKey: ["public-data", "plans", publicIndex.data?.snapshotId],
    queryFn: () => fetchPublicPlans(publicIndex.data!),
    enabled: usePublicData && tab === "upcoming",
    retry: false,
  });
  const expandedSummary = usePublicData
    ? publicIndex.data.entries.find((entry) => entry.id === expandedEntryId)
    : undefined;
  const publicEntry = useQuery({
    queryKey: ["public-data", "entry", publicIndex.data?.snapshotId, expandedSummary?.file],
    queryFn: () => fetchPublicEntry(publicIndex.data!, expandedSummary!),
    enabled: usePublicData && expandedSummary !== undefined,
    retry: false,
  });

  // ローカル／接続相手では正本DBの全データを使う。公開コピーでは
  // index.json の集計と日記要約を先に表示し、候補・予定・日記詳細は
  // 必要になった時点で遅延取得する。index取得失敗時だけ内部データへ戻る。
  const summary = usePublicData
    ? publicIndex.data.summary
    : state.data
      ? summarizeState(state.data)
      : undefined;
  const entrySummaries = usePublicData
    ? publicIndex.data.entries
    : state.data?.entries.map(entryToSummary) ?? [];
  const candidates = usePublicData ? publicCandidates.data : state.data?.candidates;
  const plans = usePublicData ? publicPlans.data : state.data?.plans;
  const dataReady = usePublicData
    || (loadPlan.fetchInternalState && Boolean(state.data));
  const nextPlan = useMemo(
    () => plans?.find((p) => p.status === "planned" && daysUntil(p.date) >= 0)
      ?? plans?.find((p) => p.status === "planned"),
    [plans],
  );
  // これからの旅タブには未完了の予定だけを出す。完了した旅は旅日記タブで見る（所有者の希望、2026-12-23）
  const otherPlans = plans?.filter((p) => p.status === "planned" && p.id !== nextPlan?.id) ?? [];
  const diaryNextPlan = usePublicData
    ? publicIndex.data.plannedPlans.find((p) => daysUntil(p.date) >= 0)
      ?? publicIndex.data.plannedPlans[0]
    : nextPlan;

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
          <span className="rounded-full bg-[var(--surface)] px-2.5 py-1 font-semibold">旅 {summary?.entryCount ?? 0} 回</span>
          <span className="rounded-full bg-[var(--surface)] px-2.5 py-1 font-semibold">説法 {summary?.sermonCount ?? 0} 人</span>
          <span className="rounded-full bg-[var(--surface)] px-2.5 py-1 font-semibold">使った費用 合計 {yenFmt(summary?.totalCostYen ?? 0)}</span>
          <span className="rounded-full bg-[var(--surface)] px-2.5 py-1 font-semibold">文太と一緒 {summary?.withBuntaCount ?? 0} 回</span>
          <span className="rounded-full bg-[var(--surface)] px-2.5 py-1 font-semibold">余り予算 {yenFmt(summary?.remainingBudgetYen ?? 0)}</span>
          <span className="rounded-full bg-[var(--surface)] px-2.5 py-1 font-semibold">トラブル {summary?.troubleCount ?? 0} 回</span>
          <span className="rounded-full bg-[var(--surface)] px-2.5 py-1 font-semibold">思いがけない出会い {summary?.unexpectedCount ?? 0} 回</span>
          <span className="rounded-full bg-[var(--surface)] px-2.5 py-1 font-semibold">海外 {summary?.overseasCount ?? 0} 回</span>
        </p>

        {!dataReady && (viewer.isFetching || publicIndex.isFetching || state.isFetching) && <p className="py-16 text-center text-[var(--dim)]">手帳を開いているわ…</p>}
        {!dataReady && viewer.error && (
          <div className="py-16 text-center">
            <p className="text-[var(--dim)]">手帳が開けなかったわ。</p>
            <button type="button" className={`${btnPrimary} mt-4`} onClick={() => { void viewer.refetch(); }}>もう一度開く</button>
          </div>
        )}
        {!dataReady && !viewer.error && state.error && (
          <div className="py-16 text-center">
            <p className="text-[var(--dim)]">手帳が開けなかったわ。</p>
            <button type="button" className={`${btnPrimary} mt-4`} onClick={() => { void state.refetch(); }}>もう一度開く</button>
          </div>
        )}

        {dataReady && (
          <>
            {/* Tabs: 旅日記（結果）／これからの旅／行き先候補／旅の決まり */}
            <div role="tablist" aria-label="表示切り替え" className="sticky top-2 z-40 mt-4 grid grid-cols-4 gap-1 rounded-full bg-[var(--surface)] p-1 shadow-md">
              {([
                { id: "diary", label: "旅日記", count: summary?.entryCount ?? 0 },
                { id: "upcoming", label: "これからの旅", count: summary?.plannedPlanCount ?? 0 },
                { id: "candidates", label: "行き先候補", count: summary?.candidateCount ?? 0 },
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
              <h3 className="font-mincho mt-4 text-base font-bold text-[var(--peach)]">日程と天気</h3>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-sm leading-relaxed">
                <li>出かける日付は<strong>気まま</strong>でいいの。天人が暦に縛られてどうするのよ。<strong>月4回は目安</strong>に過ぎないし、決まった曜日に行く必要もないわ。</li>
                <li>ただし、<strong>出かける前日には必ず声をかける</strong>こと。前日の夜に、翌日の天気・行き先の営業日・準備を確かめて知らせるわ。確定した予定を延期する時も、その夜に知らせるの。</li>
                <li><strong>天候は考える</strong>こと。晴れや曇りは飛行・自転車・徒歩。<strong>小雨程度</strong>なら、諦めて延期するのも、<strong>思いきって車で</strong>屋内寄りの行き先へ出かけるのも良いでしょう。本降り・強風・雪の日は無理に出かけないわ。</li>
              </ul>
              <h3 className="font-mincho mt-4 text-base font-bold text-[var(--peach)]">移動と予算</h3>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-sm leading-relaxed">
                <li><strong>飛行</strong>の性能は自転車程度：時速12〜18km、直線移動、燃料費なし、風雨で遅くなる、荷物はリュック1つ分。ただし何処でも使えて何処へでも行ける自転車、という扱い。便利でしょ？</li>
                <li><strong>徒歩・自転車・飛行</strong>なら旅費は0円。低予算にするために頑張って歩くのも乙なものよ。<strong>車</strong>の回は燃料費（目安は1kmあたり約15円）と駐車場代を旅費に入れること。</li>
                <li>予算の目安は3段よ。<strong>近場の日帰りは¥5,000目安</strong>、<strong>遠出の日帰りは¥10,000目安</strong>、<strong>海外（1〜2泊）は¥90,000目安</strong>で、行き先ごとに内訳を決めるの。帰ったら<strong>旅費・食事代・お土産代・宿泊費・その他</strong>の内訳、合計、予算との差を記録する。準備したものとは別勘定ね。<strong>余った予算は計上して貯めておき、予算を超えた回に好きに使ってよい</strong>の。余り予算は画面上部に表示されるわ。</li>
              </ul>
              <h3 className="font-mincho mt-4 text-base font-bold text-[var(--peach)]">海外と説法</h3>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-sm leading-relaxed">
                <li><strong>3ヶ月に1回程度</strong>は、<strong>飛行機に乗って海外</strong>へ行く時があってもいいわ。その際は<strong>日帰りじゃなくても大丈夫</strong>。予定には終了日を書いて、宿泊費も費用に入れること。<strong>海外回は文太は留守番</strong>よ。パスポートと、文太の世話を頼む準備を忘れずにね。</li>
                <li>説法相手は行き先で変わるわ。<strong>国内の旅では東方キャラクター、海外の旅では現地のゲームキャラクターに出会い、説法する</strong>こと。海外で日本発の東方キャラクターが偶然居るのは妙でしょう。現地の作品の相手に、その土地に合った説法を聞かせるのよ。</li>
              </ul>
              <h3 className="font-mincho mt-4 text-base font-bold text-[var(--peach)]">写真とトラブル</h3>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-sm leading-relaxed">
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
              <h2 className="font-mincho text-2xl font-bold">これからの旅</h2>
              {usePublicData && (publicPlans.isPending || publicCandidates.isPending) && (
                <p className="py-10 text-center text-[var(--dim)]">予定を読み込んでいるわ…</p>
              )}
              {usePublicData && (publicPlans.isError || publicCandidates.isError) && (
                <div className="mt-3 rounded-3xl bg-[var(--surface)] p-5 text-center">
                  <p>予定を取得できなかったわ（{publicPlans.error?.message ?? publicCandidates.error?.message}）。</p>
                  <button type="button" className={`${btnPrimary} mt-4`} onClick={() => { void publicPlans.refetch(); void publicCandidates.refetch(); }}>もう一度取得する</button>
                </div>
              )}
              {plans && candidates && nextPlan ? (
                <PlanCard
                  plan={nextPlan}
                  candidate={candidates?.find((c) => c.id === nextPlan.candidateId)}
                  hero
                />
              ) : plans && candidates ? (
                <div className="mt-3 rounded-3xl bg-[var(--surface)] p-5">
                  <p className="leading-relaxed">次の行き先はまだ決まっていないわ。日付は気ままでいいの。月4回は目安、決まった曜日もないわ。行き先候補から選ぶか、行き先は私に任せなさい。出かける前日には必ず声をかけて、天候を見て準備を報告するからね。小雨なら延期か、思いきって車もありよ。</p>
                </div>
              ) : null}
              {plans && candidates && otherPlans.length > 0 && (
                <div className="mt-4 space-y-3">
                  {otherPlans.map((p) => (
                    <PlanCard
                      key={p.id}
                      plan={p}
                      candidate={candidates?.find((c) => c.id === p.candidateId)}
                        />
                  ))}
                </div>
              )}
            </section>
            )}

            {/* Candidates */}
            {tab === "candidates" && (
            <section id="panel-candidates" role="tabpanel" aria-labelledby="tab-candidates" aria-label="行き先候補" className="mt-6">
              <h2 className="font-mincho text-2xl font-bold">行き先候補</h2>
              <p className="mt-1 text-sm text-[var(--dim)]">実在する場所だけを並べているわ。営業日や料金は出かける前に出典で確認しなさい。</p>
              {usePublicData && publicCandidates.isPending && (
                <p className="py-10 text-center text-[var(--dim)]">行き先候補を読み込んでいるわ…</p>
              )}
              {usePublicData && publicCandidates.isError && (
                <div className="mt-3 rounded-3xl bg-[var(--surface)] p-5 text-center">
                  <p>行き先候補を取得できなかったわ（{publicCandidates.error.message}）。</p>
                  <button type="button" className={`${btnPrimary} mt-4`} onClick={() => { void publicCandidates.refetch(); }}>もう一度取得する</button>
                </div>
              )}
              <label className="mt-3 flex min-h-11 cursor-pointer items-center gap-3 font-semibold">
                <input type="checkbox" className="h-5 w-5 accent-[var(--accent)]" checked={buntaOnly}
                  onChange={(e) => setBuntaOnly(e.target.checked)} aria-label="文太と行ける候補だけ表示" />
                文太と行ける候補だけ表示（{candidates?.filter((c) => c.petFriendly).length ?? 0} 件）
              </label>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                {(candidates ?? []).filter((c) => !buntaOnly || c.petFriendly).map((c) => (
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
                      <Md text={c.summary} className="mt-2 text-sm leading-relaxed" />
                      <dl className="mt-3 space-y-1 text-sm">
                        {c.food && <div><dt className="inline font-bold text-[var(--peach)]">食べたいもの：</dt><dd className="inline">{c.food}</dd></div>}
                        {c.characterName && <div><dt className="inline font-bold text-[var(--peach)]">説法相手：</dt><dd className="inline">{c.characterName}{c.sermonTheme ? `（${c.sermonTheme}）` : ""}</dd></div>}
                        {c.petFriendly && c.petNote && <div><dt className="inline font-bold text-[var(--peach)]">文太同伴：</dt><dd className="inline">{c.petNote}</dd></div>}
                      </dl>
                      {c.sourceUrl && (
                        <div className="mt-4 flex flex-wrap gap-2">
                          <a href={c.sourceUrl} target="_blank" rel="noreferrer" className={`${btnGhost} inline-flex items-center`}>出典を見る</a>
                        </div>
                      )}
                    </div>
                  </article>
                ))}
              </div>
              {candidates?.length === 0 && <p className="mt-4 text-[var(--dim)]">候補はまだないわ。実在の場所を私が見つけて並べるから、待っていなさい。</p>}
            </section>
            )}

            {/* Diary */}
            {tab === "diary" && (
            <section id="panel-diary" role="tabpanel" aria-labelledby="tab-diary" aria-label="旅日記" className="mt-6">
              <h2 className="font-mincho text-2xl font-bold">旅日記</h2>
              {entrySummaries.length === 0 ? (
                <div className="mt-3 rounded-3xl bg-[var(--surface)] p-5 leading-relaxed">
                  <p>
                    まだ一頁も書かれていないわ。最初の旅から帰ったら、食べたものと説法の顛末をここに刻みなさい。失敗や思いがけない出会いがあったら、それも旅の醍醐味として正直にね。
                  </p>
                  {diaryNextPlan && (
                    <>
                      <p className="mt-3 text-sm text-[var(--dim)]">
                        次回は{fmtDate(diaryNextPlan.date)}「{diaryNextPlan.title}」よ。予定と準備は「これからの旅」タブにあるわ。
                      </p>
                      <button type="button" className={`${btnPrimary} mt-3`} onClick={() => setTab("upcoming")}>これからの旅を見る</button>
                    </>
                  )}
                </div>
              ) : (
                <div className="mt-4 space-y-4">
                  {entrySummaries.map((e) => {
                    const detail = usePublicData
                      ? (expandedEntryId === e.id ? publicEntry.data : undefined)
                      : state.data?.entries.find((entry) => entry.id === e.id);
                    return (
                    <article key={e.id} className="rounded-3xl bg-[var(--surface)] p-5 shadow-sm">
                      <button
                        type="button"
                        className="flex min-h-11 w-full items-start gap-3 text-left"
                        aria-expanded={expandedEntryId === e.id}
                        aria-label={`${e.title}の詳細を${expandedEntryId === e.id ? "閉じる" : "開く"}`}
                        onClick={() => setExpandedEntryId(expandedEntryId === e.id ? null : e.id)}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block text-xs font-bold text-[var(--accent)]">{dateRangeLabel(e.date, e.endDate)}・{e.transport}で出発{e.transport === "飛行機" && <span className="ml-2 rounded-full bg-[var(--accent)] px-2.5 py-0.5 text-xs font-bold text-[var(--on-accent)]">海外</span>}{e.withBunta && <span className="ml-2 rounded-full bg-[var(--peach)] px-2.5 py-0.5 text-xs font-bold text-white">文太と一緒</span>}{(e.hasTrouble || e.hasUnexpected) && <span className="ml-2 rounded-full bg-[var(--gold)] px-2.5 py-0.5 text-xs font-bold text-white">旅の醍醐味あり</span>}</span>
                          <span className="font-mincho mt-1 block text-xl font-bold">{e.title}</span>
                          <span className="mt-1 block text-sm text-[var(--gold)]" aria-label={`満足度 ${e.rating} / 5`}>{"★".repeat(e.rating)}{"☆".repeat(5 - e.rating)}</span>
                          {[e.place, e.food, e.characterName].filter(Boolean).length > 0 && (
                            <span className="mt-1 block truncate text-sm text-[var(--dim)]">{[e.place, e.food, e.characterName].filter(Boolean).join("・")}</span>
                          )}
                          <span className="mt-2 block text-sm font-bold text-[var(--accent)]">
                            {expandedEntryId === e.id ? "詳細を閉じる ▲" : "本文・費用・写真を開く ▼"}
                          </span>
                        </span>
                        {e.photoUrl && (
                          <img src={e.photoUrl} alt="" className="h-16 w-16 shrink-0 rounded-xl object-cover sm:h-20 sm:w-20" loading="lazy" />
                        )}
                      </button>
                      {expandedEntryId === e.id && usePublicData && publicEntry.isPending && (
                        <p className="mt-3 text-center text-[var(--dim)]">日記の詳細を読み込んでいるわ…</p>
                      )}
                      {expandedEntryId === e.id && usePublicData && publicEntry.isError && (
                        <div className="mt-3 rounded-2xl bg-[var(--bg)] p-4 text-center">
                          <p>日記の詳細を取得できなかったわ（{publicEntry.error.message}）。</p>
                          <button type="button" className={`${btnPrimary} mt-4`} onClick={() => { void publicEntry.refetch(); }}>もう一度取得する</button>
                        </div>
                      )}
                      {expandedEntryId === e.id && detail && (
                      <>
                      {detail.photoUrls.length > 0 && (
                        <figure className="mt-3">
                          <div className={`grid gap-2 ${detail.photoUrls.length > 1 ? "grid-cols-2" : "grid-cols-1"}`}>
                            {detail.photoUrls.map((u, i) => (
                              <img key={u} src={u} alt={detail.photoCaption || `${detail.title}の旅先写真${i + 1}枚目`}
                                className={`w-full rounded-2xl object-cover ${(detail.photoUrls.length === 3 || detail.photoUrls.length === 5) && i === 0 ? "col-span-2 h-56" : "h-44"}`} loading="lazy" />
                            ))}
                          </div>
                          {detail.photoCaption && <figcaption className="mt-1 text-xs text-[var(--dim)]">{detail.photoCaption}</figcaption>}
                        </figure>
                      )}
                      {(detail.totalCostYen > 0 || detail.budgetYen > 0) && (
                        <div className="mt-3 rounded-2xl bg-[var(--bg)] p-4 text-sm">
                          <h4 className="font-bold">かかった費用</h4>
                          <dl className="mt-2 space-y-1">
                            <div className="flex justify-between"><dt>旅費（交通費）</dt><dd>{detail.transportCostYen === 0 ? "¥0（歩いた／自転車／飛行）" : yenFmt(detail.transportCostYen)}</dd></div>
                            <div className="flex justify-between"><dt>食事代</dt><dd>{yenFmt(detail.foodCostYen)}</dd></div>
                            <div className="flex justify-between"><dt>お土産代</dt><dd>{yenFmt(detail.souvenirCostYen)}</dd></div>
                            <div className="flex justify-between"><dt>宿泊費</dt><dd>{detail.lodgingCostYen === 0 ? "¥0（日帰り）" : yenFmt(detail.lodgingCostYen)}</dd></div>
                            <div className="flex justify-between"><dt>その他（入場料など）</dt><dd>{yenFmt(detail.otherCostYen)}</dd></div>
                            <div className="flex justify-between border-t border-[var(--border)] pt-1 font-bold"><dt>合計</dt><dd>{yenFmt(detail.totalCostYen)}</dd></div>
                            {detail.budgetYen > 0 && (
                              <div className="flex justify-between">
                                <dt>予算 {yenFmt(detail.budgetYen)} との差</dt>
                                <dd className="font-bold text-[var(--accent)]">
                                  {detail.totalCostYen <= detail.budgetYen
                                    ? `${yenFmt(detail.budgetYen - detail.totalCostYen)} 余らせたわ`
                                    : `${yenFmt(detail.totalCostYen - detail.budgetYen)} 超過よ`}
                                </dd>
                              </div>
                            )}
                          </dl>
                          {detail.expenseNote && <Md text={detail.expenseNote} className="mt-2 leading-relaxed" />}
                        </div>
                      )}
                      <dl className="mt-3 space-y-2 text-sm leading-relaxed">
                        {detail.place && <div><dt className="font-bold text-[var(--peach)]">訪れた場所</dt><dd>{detail.place}</dd></div>}
                        {detail.food && <div><dt className="font-bold text-[var(--peach)]">食べたもの</dt><dd>{detail.food}</dd></div>}
                        {detail.characterName && <div><dt className="font-bold text-[var(--peach)]">説法相手</dt><dd>{detail.characterName}</dd></div>}
                        {detail.sermon && <div><dt className="font-bold text-[var(--peach)]">説法</dt><dd className="font-sermon text-base leading-loose"><Md text={detail.sermon} /></dd></div>}
                        {detail.body && <div><dt className="font-bold text-[var(--peach)]">日記</dt><dd className="font-diary text-base leading-loose"><Md text={detail.body} /></dd></div>}
                        {detail.withBunta && detail.buntaNote && <div><dt className="font-bold text-[var(--peach)]">文太の様子</dt><dd><Md text={detail.buntaNote} /></dd></div>}
                      </dl>
                      {(detail.trouble || detail.unexpectedName || detail.unexpectedNote) && (
                        <div className="mt-3 rounded-2xl bg-[var(--bg)] p-4 text-sm leading-relaxed">
                          <h4 className="font-bold">旅の醍醐味</h4>
                          {detail.trouble && (
                            <div className="mt-2">
                              <span className="font-bold text-[var(--peach)]">トラブル・失敗{detail.troubleKind ? `（${detail.troubleKind}）` : ""}：</span>
                              <Md text={detail.trouble} />
                            </div>
                          )}
                          {(detail.unexpectedName || detail.unexpectedNote) && (
                            <div className="mt-2">
                              <span className="font-bold text-[var(--peach)]">思いがけない出会い{detail.unexpectedName ? `（${detail.unexpectedName}）` : ""}：</span>
                              {detail.unexpectedNote && <Md text={detail.unexpectedNote} />}
                            </div>
                          )}
                        </div>
                      )}
                      </>
                      )}
                    </article>
                    );
                  })}
                </div>
              )}
            </section>
            )}

            {tab === "rules" && (
            <footer className="mt-10 text-center text-xs leading-relaxed text-[var(--dim)]">
              <p>出発地：千葉県船橋市（船橋法典駅・馬込沢駅）／日付は気まま（月4回は目安・決まった曜日なし）／移動：自転車・徒歩・バイク・車・飛行（自転車程度・何処へでも）・飛行機（海外）</p>
            </footer>
            )}
          </>
        )}
        {viewer.data && (usePublicData || state.data) && (
          <div className="mt-10 text-center text-xs text-[var(--dim)]">
            {usePublicData ? (
              <p>公開データ更新日: {publicIndex.data.updatedAt}</p>
            ) : isPublicCopy && publicIndex.isError ? (
              <>
                <p>公開データを取得できませんでした（{publicIndex.error.message}）。内部データを表示しています（viewer: {viewer.data.viewerSource}）</p>
                <button type="button" className={`${btnGhost} mt-3`} onClick={() => { void publicIndex.refetch(); }}>公開データをもう一度取得する</button>
              </>
            ) : (
              <p>データソース: 内部データ（viewer: {viewer.data.viewerSource}）</p>
            )}
          </div>
        )}
      </main>

    </div>
  );
}

function PlanCard(props: {
  plan: Plan; candidate?: Candidate; hero?: boolean;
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
          {plan.status === "planned" && (days === 0 ? "・今日よ！" : days === 1 ? "・明日よ。前日の準備を報告するわ" : days > 1 ? `・あと${days}日` : "・日付が過ぎているわ")}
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
            : <span className="text-[var(--dim)]">未設定よ。予算は私が決めるわ（{BUDGET_TIERS}）</span>}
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
        {plan.notes && <Md text={plan.notes} className="mt-2 text-sm leading-relaxed" />}

        <div className="mt-5 rounded-2xl bg-[var(--bg)] p-4">
          <h4 className="font-bold">前日の準備（{fmtDate(prevDay(plan.date))}に報告） <span className="text-sm text-[var(--dim)]">{doneCount}/{plan.prep.length} 済み</span></h4>
          <ul className="mt-3 space-y-1">
            {plan.prep.map((item) => (
              <li key={item.id} className="flex min-h-10 items-center gap-3 rounded-lg px-2 py-1">
                <span aria-hidden="true" className={`w-5 shrink-0 text-center font-bold ${item.done ? "text-[var(--accent)]" : "text-[var(--dim)]"}`}>
                  {item.done ? "✓" : "○"}
                </span>
                <span className={item.done ? "text-[var(--dim)] line-through" : ""}>
                  <span className="sr-only">{item.done ? "済み：" : "未了："}</span>{item.label}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </article>
  );
}

