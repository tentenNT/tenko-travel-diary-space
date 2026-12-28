import { defineAction, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { asc, desc, eq } from "drizzle-orm";
import * as schema from "./schema";
import {
  checkEndDate,
  dateStr,
  endDateStr,
  isMuseWriteViewer,
  isPublicCopyViewer,
  viewerSource,
  photoKeysOf,
  SEED_FIRST_PLAN,
  stalePhotoKeys,
  uploadedPhotoKeys,
  type PhotoKeys,
} from "./domain";
import { parsePublicData } from "./publicData";

const candidateOut = z.object({
  id: z.number(), name: z.string(), area: z.string(), address: z.string(),
  summary: z.string(), food: z.string(), characterName: z.string(),
  sermonTheme: z.string(), sourceUrl: z.string(), imageKey: z.string(),
  petFriendly: z.boolean(), petNote: z.string(),
  status: z.enum(["candidate", "visited"]),
});
const planOut = z.object({
  id: z.number(), candidateId: z.number().nullable(), title: z.string(),
  date: z.string(), endDate: z.string(), transport: z.string(), departFrom: z.string(),
  notes: z.string(), budgetYen: z.number(), withBunta: z.boolean(),
  status: z.enum(["planned", "done", "cancelled"]),
  prep: z.array(z.object({ id: z.number(), label: z.string(), done: z.boolean() })),
});
const entryOut = z.object({
  id: z.number(), planId: z.number().nullable(), date: z.string(), endDate: z.string(), title: z.string(),
  place: z.string(), transport: z.string(), food: z.string(), characterName: z.string(),
  sermon: z.string(), body: z.string(), rating: z.number(),
  budgetYen: z.number(), transportCostYen: z.number(), foodCostYen: z.number(),
  souvenirCostYen: z.number(), lodgingCostYen: z.number(), otherCostYen: z.number(), totalCostYen: z.number(),
  expenseNote: z.string(), photoUrls: z.array(z.string()), photoCaption: z.string(),
  withBunta: z.boolean(), buntaNote: z.string(),
  troubleKind: z.string(), trouble: z.string(),
  unexpectedName: z.string(), unexpectedNote: z.string(),
});
const ok = z.object({ ok: z.literal(true) });
const idOut = z.object({ id: z.number() });

// 金額（円）。0 は「未設定／使っていない」。
const yen = z.number().int().min(0).max(10000000).default(0);
// 旅先の写真は1回5枚前後（最大5枚）。クライアント／エージェントが base64 で渡し、blob として所有する。
const photoFields = {
  photoBase64: z.string().max(12000000).nullable().default(null),
  photoMimeType: z.string().max(60).default("image/jpeg"),
  photo2Base64: z.string().max(12000000).nullable().default(null),
  photo2MimeType: z.string().max(60).default("image/jpeg"),
  photo3Base64: z.string().max(12000000).nullable().default(null),
  photo3MimeType: z.string().max(60).default("image/jpeg"),
  photo4Base64: z.string().max(12000000).nullable().default(null),
  photo4MimeType: z.string().max(60).default("image/jpeg"),
  photo5Base64: z.string().max(12000000).nullable().default(null),
  photo5MimeType: z.string().max(60).default("image/jpeg"),
  photoCaption: z.string().trim().max(200).default(""),
};
const PHOTO_MIME = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
// トラブル・失敗と思いがけない出会い。順調な回は空欄でよい。
const troubleFields = {
  troubleKind: z.string().trim().max(30).default(""),
  trouble: z.string().trim().max(1000).default(""),
  unexpectedName: z.string().trim().max(60).default(""),
  unexpectedNote: z.string().trim().max(1000).default(""),
};

async function storePhoto(ctx: Ctx, base64: string, mimeType: string): Promise<string> {
  if (!PHOTO_MIME.has(mimeType)) throw new Error("写真は JPEG / PNG / WebP / GIF で渡してください");
  const clean = base64.replace(/^data:[^;]+;base64,/, "");
  let bytes: Uint8Array;
  try {
    bytes = Uint8Array.from(atob(clean), (c) => c.charCodeAt(0));
  } catch {
    throw new Error("写真データを読み取れませんでした");
  }
  if (bytes.length === 0 || bytes.length > 9000000) throw new Error("写真は9MB以下にしてください");
  const ext = mimeType === "image/png" ? "png" : mimeType === "image/webp" ? "webp" : mimeType === "image/gif" ? "gif" : "jpg";
  const key = `entry-photos/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${ext}`;
  await ctx.blobs.put(key, bytes, { contentType: mimeType });
  return key;
}

// Blob の回収はベストエフォートで行う。DB 側の成功を Blob 削除の失敗で巻き戻すと
// 記録と実体の不整合が広がるため、削除失敗は握りつぶす。孤立した Blob は
// ctx.blobs.list("entry-photos/") で後から洗い出して回収できる。
async function deleteBlobsBestEffort(ctx: Ctx, keys: string[]): Promise<void> {
  await Promise.allSettled(keys.map((k) => ctx.blobs.delete(k)));
}

// 旅写真は1回5枚前後（最大5枚）。渡された分だけ順に保存する。
// 途中で失敗したら、保存済みの分を回収してからエラーを伝播させる（孤立 Blob を残さない）。
async function storePhotos(
  ctx: Ctx,
  photos: { base64: string | null; mimeType: string }[],
): Promise<PhotoKeys> {
  const keys: (string | null)[] = [null, null, null, null, null];
  let slot = 0;
  try {
    for (const p of photos) {
      if (!p.base64 || slot >= 5) continue;
      keys[slot] = await storePhoto(ctx, p.base64, p.mimeType);
      slot += 1;
    }
  } catch (e) {
    await deleteBlobsBestEffort(ctx, keys.filter((k): k is string => Boolean(k)));
    throw e;
  }
  return { photoBlobKey: keys[0] ?? null, photo2BlobKey: keys[1] ?? null, photo3BlobKey: keys[2] ?? null, photo4BlobKey: keys[3] ?? null, photo5BlobKey: keys[4] ?? null };
}
// 書き込みアクションの入口ガード（tenの決定、2026-12-23）。画面は完全
// 読み取り専用で、追加・変更・削除はてんこ（所有者のMuse）がチャットや
// 定期仕事から実行した場合だけ許可する。ページからの直接API呼び出し
// （所有者本人を含む）、共有リンク、接続相手からの書き込みはここで拒否する。
// 判定条件は domain.ts の isMuseWriteViewer を参照。getState（読み取り）には付けない。
function requireMuseWrite(ctx: Ctx) {
  if (!isMuseWriteViewer(ctx.viewer)) {
    throw new Error("この操作はてんこ経由でだけできます。画面は読み取り専用です");
  }
}

function checkOverseasBunta(transport: string, withBunta: boolean) {
  if (transport === "飛行機" && withBunta) throw new Error("海外回は文太は留守番です。withBunta=false にしてください");
}

// 公開用JSONの配布先。公開リンク版（公開コピー）のサーバーが表示時に
// 読みに行く。公開側画面からの外部取得は遮断される（2026-12-28 実測）。
const PUBLIC_DATA_URL =
  "https://raw.githubusercontent.com/tentenNT/tenko-travel-diary-space/main/public-data/diary.json";

type PublicState = {
  candidates: z.infer<typeof candidateOut>[];
  plans: z.infer<typeof planOut>[];
  entries: z.infer<typeof entryOut>[];
};

async function fetchPublicState(): Promise<
  | { ok: true; data: PublicState; updatedAt: string }
  | { ok: false; reason: string }
> {
  try {
    const res = await fetch(PUBLIC_DATA_URL, { cache: "no-store" });
    if (!res.ok) return { ok: false, reason: `HTTP ${res.status}` };
    const json: unknown = await res.json();
    const parsed = parsePublicData<PublicState>(json);
    if (!parsed) return { ok: false, reason: "公開JSONの形が不正" };
    return { ok: true, data: parsed.data, updatedAt: parsed.updatedAt };
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : "取得失敗" };
  }
}

async function loadState(ctx: Ctx) {
  const db = ctx.db<typeof schema>();
  const [cands, planRows, prepRows, entryRows] = await Promise.all([
    db.select().from(schema.candidates).orderBy(asc(schema.candidates.id)),
    db.select().from(schema.plans).orderBy(asc(schema.plans.date), asc(schema.plans.id)),
    db.select().from(schema.prepItems).orderBy(asc(schema.prepItems.sort), asc(schema.prepItems.id)),
    db.select().from(schema.diaryEntries).orderBy(desc(schema.diaryEntries.date), desc(schema.diaryEntries.id)),
  ]);
  return {
    candidates: cands.map((c) => ({ ...c, createdAt: undefined })),
    plans: planRows.map((p) => ({
      id: p.id, candidateId: p.candidateId, title: p.title, date: p.date, endDate: p.endDate,
      transport: p.transport, departFrom: p.departFrom, notes: p.notes,
      budgetYen: p.budgetYen, withBunta: p.withBunta === 1, status: p.status,
      prep: prepRows.filter((i) => i.planId === p.id).map((i) => ({ id: i.id, label: i.label, done: i.done === 1 })),
    })),
    entries: await Promise.all(entryRows.map(async (e) => ({
      id: e.id, planId: e.planId, date: e.date, endDate: e.endDate, title: e.title, place: e.place,
      transport: e.transport, food: e.food, characterName: e.characterName,
      sermon: e.sermon, body: e.body, rating: e.rating,
      budgetYen: e.budgetYen, transportCostYen: e.transportCostYen,
      foodCostYen: e.foodCostYen, souvenirCostYen: e.souvenirCostYen,
      lodgingCostYen: e.lodgingCostYen, otherCostYen: e.otherCostYen,
      totalCostYen: e.transportCostYen + e.foodCostYen + e.souvenirCostYen + e.lodgingCostYen + e.otherCostYen,
      expenseNote: e.expenseNote,
      photoUrls: (await Promise.all(
        [e.photoBlobKey, e.photo2BlobKey, e.photo3BlobKey, e.photo4BlobKey, e.photo5BlobKey]
          .filter((k): k is string => Boolean(k))
          .map((k) => ctx.blobs.getUrl(k).catch(() => null)),
      )).filter((u): u is string => Boolean(u)),
      photoCaption: e.photoCaption,
      withBunta: e.withBunta === 1, buntaNote: e.buntaNote,
      troubleKind: e.troubleKind, trouble: e.trouble,
      unexpectedName: e.unexpectedName, unexpectedNote: e.unexpectedNote,
    }))),
  };
}

const SEED_CANDIDATES = [
  {
    name: "船橋市地方卸売市場（船橋市場）＋船橋大神宮",
    area: "船橋駅周辺",
    address: "千葉県船橋市市場1-8-1／宮本5-2-1",
    summary: "市場の関連店舗棟で朝の市場メシを味わい、その足で1900年以上の歴史を持つ意富比神社（船橋大神宮）と灯明台へ。市場は水曜・日曜・祝日が休市日のことが多く、食堂は昼前後で閉まる店が多いので午前勝負。",
    food: "海鮮丼・刺身定食など市場食堂の朝ごはん",
    characterName: "博麗霊夢",
    sermonTheme: "賽銭と信仰、働く者の朝について",
    sourceUrl: "https://www.timesclub.jp/sp/tanomachi_ex/chiba/funabashi/005.html",
    imageKey: "market",
  },
  {
    name: "ふなばしアンデルセン公園",
    area: "船橋市金堀町",
    address: "千葉県船橋市金堀町525",
    summary: "デンマーク・オーデンセの街並みをイメージしたメルヘンの丘と風車、花の城など5ゾーンの公園。開園9:30〜16:00（時期により延長）、月曜休園のことが多い。一般900円。",
    food: "園内レストランや近隣のパン・スイーツ",
    characterName: "アリス・マーガトロイド",
    sermonTheme: "人形と童話、作る者の孤独について",
    sourceUrl: "https://tsplus.asahi.co.jp/spot/Chiba/city-12204",
    imageKey: "andersen",
  },
  {
    name: "中山法華経寺",
    area: "市川市中山（船橋の隣）",
    address: "千葉県市川市中山2-10-1",
    summary: "日蓮宗の大本山。五重塔と参道の店々が続く、説法の本場のような場所。船橋法典からも近い。",
    food: "参道の名物・甘味",
    characterName: "聖白蓮",
    sermonTheme: "仏法と妖怪の救済、説法合戦",
    sourceUrl: "https://shimousanakayama.jp/",
    imageKey: "hokekyoji",
  },
  {
    name: "ふなばし三番瀬海浜公園",
    area: "船橋市潮見町",
    address: "千葉県船橋市潮見町40",
    summary: "東京湾の干潟を望む海浜公園。潮の満ち引きで景色が変わる。環境学習館も併設。空を飛んで行くのにふさわしい海辺。",
    food: "近隣の海鮮・貝料理",
    characterName: "村紗水蜜",
    sermonTheme: "海と沈没、潮の満ち引きに学ぶ無常",
    sourceUrl: "https://www.sambanze.jp/",
    imageKey: "sanbanze",
  },
  {
    name: "意富比神社（船橋大神宮）",
    area: "船橋駅から徒歩圏",
    address: "千葉県船橋市宮本5-2-1",
    summary: "天照皇大御神を祀る古社。境内の灯明台は明治13年に漁民が浄財を集めて建てた私設灯台で、県指定有形民俗文化財。授与所9:00〜16:00。",
    food: "船橋駅周辺のランチ",
    characterName: "東風谷早苗",
    sermonTheme: "神を祀る者同士の信仰談義",
    sourceUrl: "https://newt.net/jpn/chiba/mag-1173466309",
    imageKey: "daijingu",
  },
];


// 文太（黒いチャウチャウ、外が好き）と一緒に行ける実在の店・場所。
// 毎回ではなく、数回に一度くらいの「文太同伴回」用。条件は変わるので出典で再確認すること。
const BUNTA_CANDIDATES = [
  {
    name: "ドッグカフェolu'olu（オルオル）",
    area: "船橋市丸山",
    address: "千葉県船橋市丸山1-25-1",
    summary: "自家製パンと手作りスイーツのハワイアンなドッグカフェ。店内同伴OKで、カフェ利用で併設ドッグランが無料と紹介されている。営業は水・木・金・土9:30〜17:00（12時開店の日もある）ため事前確認を。看板犬はゴールデンレトリバーのブルー。",
    food: "自家製パンランチ（700円と紹介）・ケーキ・コーヒー",
    characterName: "犬走椛",
    sermonTheme: "犬同士の礼儀と、群れで分け合う食卓について",
    sourceUrl: "https://wantriplog.com/spots/dogcafe-oluolu-funabashi/",
    imageKey: "",
    petFriendly: 1,
    petNote: "店内同伴OK・ドッグラン併設。同伴は躾ができていてワクチン接種済みの犬に限ると紹介。文太の大きさで入れるか、来店前に確認すること。",
  },
  {
    name: "Pizzeria347 船橋",
    area: "船橋駅周辺",
    address: "千葉県船橋市本町7-10-2 ユニマットガーデンスクエア2F",
    summary: "南伊リゾート調の窯焼き本格イタリアン。広いテラス席があり、テラス席のみペット同伴可と掲載されている。文太と外の風に吹かれながらピッツァを食べる回に。",
    food: "窯焼きピッツァとイタリアン（テラス席）",
    characterName: "レミリア・スカーレット",
    sermonTheme: "食卓の礼儀と、美味しいものを分け合う喜びについて",
    sourceUrl: "https://www.hotpepper.jp/strJ001116992/",
    imageKey: "",
    petFriendly: 1,
    petNote: "テラス席のみペット同伴可と掲載。大型の文太が入れるか、席の予約とあわせて事前確認すること。",
  },
  {
    name: "カフェ＆ダイニング 入母屋珈琲 津田沼店",
    area: "船橋市滝台（津田沼）",
    address: "千葉県船橋市滝台1-7-2-1",
    summary: "屋根付きドッグランとテラス席があるカフェ＆ダイニング。テラス席でわんちゃんと一緒に過ごせ、雨の日でもドッグランが使えると紹介されている。テラス席の予約は当日のみ・電話確認と掲載。",
    food: "カフェ＆ダイニングのランチと珈琲",
    characterName: "射命丸文",
    sermonTheme: "走り回る者と、休む場所の大切さについて",
    sourceUrl: "https://www.hotpepper.jp/strJ003581571/party/",
    imageKey: "",
    petFriendly: 1,
    petNote: "ペット同伴可・屋根付きドッグランありと掲載。利用できる日と文太の大きさの可否は店舗に確認すること。",
  },
  {
    name: "Ann's Cafe＋Bar（アンズカフェプラスバー）",
    area: "北習志野駅徒歩2分",
    address: "千葉県船橋市西習志野3-26-8 1F",
    summary: "北習志野駅すぐのカフェ＆バー。人気のテラス席はペットOKで、小型犬・中型犬・大型犬ともテラスOKと掲載されている。もふもふの文太でも迎えてもらえそうな一軒。日曜定休と掲載。",
    food: "ランチセット（1,200円〜と紹介）・カフェメニュー",
    characterName: "小野塚小町",
    sermonTheme: "働く者と休む者、のんびりする時間の値打ちについて",
    sourceUrl: "https://r.gnavi.co.jp/jra0x8rs0000/",
    imageKey: "",
    petFriendly: 1,
    petNote: "テラス席ペットOK、大型犬もテラスOKと掲載。出かける前に営業日と席を確認すること。",
  },
];

const BUNTA_PREP = [
  "文太のリード・首輪を確認する",
  "文太の飲み水と器を用意する",
  "うんち袋・マナー袋とウェットティッシュを用意する",
  "文太用タオルと、休憩・日陰の場所を決める",
  "お店のペット同伴条件（文太の大きさ・席・予約）を確認する",
  "暑さ・寒さと文太の体調を見て、無理のない距離にする",
];

// 海外回（3ヶ月に1回程度、飛行機で、日帰りでなくてよい）の追加準備。文太は留守番。
const OVERSEAS_PREP = [
  "パスポートの有効期限を確認する",
  "飛行機と宿を予約し、予算の内訳（航空券・宿泊・食事・お土産）を決める",
  "現地通貨・カード・通信手段を用意する",
  "海外旅行保険と、現地の天気・治安・入国条件を確認する",
  "文太の留守番の世話（食事・散歩）を頼んでおく",
];

const DEFAULT_PREP = [
  "行き先の営業日・開園時間を確認する",
  "天気予報を見て、行くか・延期か・車にするか決める（小雨なら延期か車）",
  "財布（現金も少し）・交通系ICを用意する",
  "説法相手と主題をひとつ決めておく（国内は東方キャラクター、海外は現地のゲームキャラクター）",
  "食べたいもの候補を1〜2つ決めておく",
  "予算を決める（近場の日帰り¥5,000目安・遠出の日帰り¥10,000目安・海外1〜2泊¥90,000目安。旅費・宿泊・食事・お土産の内訳）",
  "旅先の写真を撮る準備（1回5枚前後・スマホの充電）",
  "帰りの時刻の目安を決める",
  // トラブルも旅の醍醐味だが、備えはしておく。店が休み・雨・道迷いの代替案。
  "トラブル時の予備を決める（予備の行き先・雨具・小銭）",
];

export const Actions = {
  getState: defineAction({
    description: "旅の候補・予定・準備・日記をまとめて取得します。説法相手は、国内の旅では東方キャラクター、海外の旅では現地のゲームキャラクターに出会い、説法する決まりです。",
    request: z.object({}),
    response: z.object({
      candidates: z.array(candidateOut),
      plans: z.array(planOut),
      entries: z.array(entryOut),
      // 公開リンク版（公開コピー）で開かれているか。クライアントは
      // これが true のときだけ公開用JSONを読みに行く。ローカルでは
      // 正本であるローカルDBのデータを表示する。
      isPublicCopy: z.boolean(),
      viewerSource: z.string(),
      publicUpdatedAt: z.string(),
      publicError: z.string(),
    }),
    async handler(ctx): Promise<{ candidates: z.infer<typeof candidateOut>[]; plans: z.infer<typeof planOut>[]; entries: z.infer<typeof entryOut>[]; isPublicCopy: boolean; viewerSource: string; publicUpdatedAt: string; publicError: string }> {
      const isPublicCopy = isPublicCopyViewer(ctx.viewer);
      const base = {
        isPublicCopy,
        viewerSource: viewerSource(ctx.viewer),
        publicUpdatedAt: "",
        publicError: "",
      };
      // 公開リンク版では公開用JSONを優先し、取れなければ内部データへ戻る。
      // ローカルでは正本であるローカルDBを表示する。
      if (isPublicCopy) {
        const pub = await fetchPublicState();
        if (pub.ok) {
          return { ...pub.data, ...base, publicUpdatedAt: pub.updatedAt };
        }
        const s = await loadState(ctx);
        return {
          candidates: s.candidates.map((c) => ({
            id: c.id, name: c.name, area: c.area, address: c.address, summary: c.summary,
            food: c.food, characterName: c.characterName, sermonTheme: c.sermonTheme,
            sourceUrl: c.sourceUrl, imageKey: c.imageKey,
            petFriendly: c.petFriendly === 1, petNote: c.petNote, status: c.status,
          })),
          plans: s.plans,
          entries: s.entries,
          ...base,
          publicError: pub.reason,
        };
      }
      const s = await loadState(ctx);
      return {
        candidates: s.candidates.map((c) => ({
          id: c.id, name: c.name, area: c.area, address: c.address, summary: c.summary,
          food: c.food, characterName: c.characterName, sermonTheme: c.sermonTheme,
          sourceUrl: c.sourceUrl, imageKey: c.imageKey,
          petFriendly: c.petFriendly === 1, petNote: c.petNote, status: c.status,
        })),
        plans: s.plans,
        entries: s.entries,
        ...base,
      };
    },
  }),

  seedInitial: defineAction({
    description: "初回だけ、実在スポットの候補と最初の旅の予定・準備リストを用意します（既にあれば何もしません）。",
    request: z.object({}),
    response: ok,
    async handler(ctx): Promise<z.infer<typeof ok>> {
      requireMuseWrite(ctx);
      const db = ctx.db<typeof schema>();
      const existing = await db.select().from(schema.candidates).limit(1);
      if (existing.length > 0) return { ok: true };
      const inserted = await db.insert(schema.candidates).values(SEED_CANDIDATES).returning();
      await db.insert(schema.candidates).values(BUNTA_CANDIDATES);
      const first = inserted[0];
      const [plan] = await db.insert(schema.plans).values({
        candidateId: first?.id ?? null,
        ...SEED_FIRST_PLAN,
        status: "planned",
      }).returning();
      if (plan) {
        await db.insert(schema.prepItems).values(
          DEFAULT_PREP.map((label, i) => ({ planId: plan.id, label, done: 0, sort: i })),
        );
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),


  seedBuntaCandidates: defineAction({
    description: "文太と一緒に行けるペット同伴可の候補（実在の店）を用意し、三番瀬にも文太同伴の可否を書き添えます（既にあれば重複させません）。",
    request: z.object({}),
    response: ok,
    async handler(ctx): Promise<z.infer<typeof ok>> {
      requireMuseWrite(ctx);
      const db = ctx.db<typeof schema>();
      const existing = await db.select().from(schema.candidates);
      const names = new Set(existing.map((c) => c.name));
      const missing = BUNTA_CANDIDATES.filter((c) => !names.has(c.name));
      if (missing.length > 0) await db.insert(schema.candidates).values(missing);
      const sanbanze = existing.find((c) => c.name.includes("三番瀬"));
      if (sanbanze && sanbanze.petFriendly !== 1) {
        await db.update(schema.candidates).set({
          petFriendly: 1,
          petNote: "リードを付けての犬の散歩は可能（屋内施設・展望デッキへの立ち入りと放し飼いは禁止、フンは持ち帰り）。犬と一緒の食事は屋外ベンチや芝生広場で。公式FAQで確認すること。",
        }).where(eq(schema.candidates.id, sanbanze.id));
      }
      const doudoudo = existing.find((c) => c.name.includes("DouDouDo"));
      if (doudoudo && doudoudo.petFriendly !== 1) {
        await db.update(schema.candidates).set({
          petFriendly: 1,
          petNote: "犬と一緒に店内で過ごせるドッグカフェ。営業時間は情報源で差があるため、前日に公式で再確認すること。",
        }).where(eq(schema.candidates.id, doudoudo.id));
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  ensureTroublePrep: defineAction({
    description: "予定中の旅の準備リストに、トラブル時の予備（予備の行き先・雨具・小銭）の項目を足します（既にあれば重複させません）。トラブルも旅の醍醐味ですが、備えはしておきます。",
    request: z.object({}),
    response: ok,
    async handler(ctx): Promise<z.infer<typeof ok>> {
      requireMuseWrite(ctx);
      const db = ctx.db<typeof schema>();
      const label = "トラブル時の予備を決める（予備の行き先・雨具・小銭）";
      const planned = (await db.select().from(schema.plans)).filter((p) => p.status === "planned");
      for (const plan of planned) {
        const items = await db.select().from(schema.prepItems).where(eq(schema.prepItems.planId, plan.id));
        if (!items.some((i) => i.label === label)) {
          await db.insert(schema.prepItems).values({ planId: plan.id, label, done: 0, sort: items.length });
        }
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  addCandidate: defineAction({
    description: "行き先候補を1件追加します。characterName（説法相手）は、国内の旅では東方キャラクター、海外の旅では現地のゲームキャラクターに出会い、説法する決まりで選びます（海外候補に日本発の東方キャラクターを偶然居合わせたことにしない）。文太と一緒に行ける場所なら petFriendly=true と petNote（同伴条件）を付けます。",
    request: z.object({
      name: z.string().trim().min(1).max(120),
      area: z.string().trim().max(60).default(""),
      address: z.string().trim().max(120).default(""),
      summary: z.string().trim().max(600).default(""),
      food: z.string().trim().max(120).default(""),
      characterName: z.string().trim().max(60).default(""),
      sermonTheme: z.string().trim().max(120).default(""),
      sourceUrl: z.string().trim().max(500).default(""),
      petFriendly: z.boolean().default(false),
      petNote: z.string().trim().max(300).default(""),
    }),
    response: idOut,
    async handler(ctx, args) {
      requireMuseWrite(ctx);
      const db = ctx.db<typeof schema>();
      const { petFriendly, ...rest } = args;
      const [row] = await db.insert(schema.candidates).values({ ...rest, petFriendly: petFriendly ? 1 : 0, imageKey: "", status: "candidate" }).returning();
      if (!row) throw new Error("候補を追加できませんでした");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  deleteCandidate: defineAction({
    description: "行き先候補を削除します。その候補を参照していた予定は、参照を外して予定自体は残します。",
    request: z.object({ id: z.number().int() }),
    response: ok,
    async handler(ctx, args): Promise<z.infer<typeof ok>> {
      requireMuseWrite(ctx);
      const db = ctx.db<typeof schema>();
      // 参照の孤立を防ぐため、削除前に plans.candidateId を null に戻す。
      // DB 側の外部キー制約は、SQLite のテーブル再構築と PRAGMA foreign_keys の
      // 有効化可否が実行環境依存のため導入せず、アプリ側で参照を整理する。
      await db.batch([
        db.update(schema.plans).set({ candidateId: null }).where(eq(schema.plans.candidateId, args.id)),
        db.delete(schema.candidates).where(eq(schema.candidates.id, args.id)),
      ]);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  createPlan: defineAction({
    description: "旅の予定を作成し、標準の準備リストを付けます。出かける日付は気ままで、月4回は目安に過ぎず決まった曜日はありません。ただし出かける前日には必ず ten に声をかけ、天候を考えます。晴れや曇りは飛行・自転車・徒歩、小雨程度なら延期するか思いきって車で屋内寄りの行き先へ、本降り・強風・雪は見送ります。budgetYen はその旅の予算（円、0=未設定）。予算の目安は3段：近場の日帰りは¥5,000目安、遠出の日帰りは¥10,000目安、海外（1〜2泊）は¥90,000目安で行き先ごとに内訳を決める。移動手段は自転車・徒歩・バイク・車・電車＋徒歩・飛行・飛行機（飛行は自転車程度：時速12〜18km、直線移動、燃料費なし、風雨で遅くなる、荷物はリュック1つ分。ただし何処でも使えて何処へでも行ける）。3ヶ月に1回程度は飛行機に乗って海外へ行ってもよく、その際は日帰りでなくてよい（endDate に終了日を入れ、宿泊費込みの内訳を notes に書く）。海外回は文太は留守番（withBunta=false）で、パスポート・予約・文太の世話などの準備項目が自動で付きます。車の回は燃料費（目安は1kmあたり約15円）と駐車場代を予算に入れます。withBunta=true は文太（黒いチャウチャウ）同伴回で、毎回ではなく数回に一度くらい、天気の良い回だけ（小雨の車回には連れて行かない）。その回はペット同伴可の店・場所を選び、文太用の準備項目（リード・水・うんち袋・同伴条件の確認など）が自動で付きます。文太回は徒歩中心で無理のない距離に。説法相手は、国内の旅では東方キャラクター、海外の旅では現地のゲームキャラクターに出会い、説法する決まりで、候補の characterName と notes の主題もそれに合わせます。",
    request: z.object({
      candidateId: z.number().int().nullable().default(null),
      title: z.string().trim().min(1).max(160),
      date: dateStr,
      endDate: endDateStr,
      transport: z.string().trim().min(1).max(30),
      departFrom: z.string().trim().min(1).max(60),
      notes: z.string().trim().max(600).default(""),
      budgetYen: yen,
      withBunta: z.boolean().default(false),
    }),
    response: idOut,
    async handler(ctx, args) {
      requireMuseWrite(ctx);
      const db = ctx.db<typeof schema>();
      checkEndDate(args.date, args.endDate);
      checkOverseasBunta(args.transport, args.withBunta);
      const { withBunta, ...rest } = args;
      const [plan] = await db.insert(schema.plans).values({ ...rest, withBunta: withBunta ? 1 : 0, status: "planned" }).returning();
      if (!plan) throw new Error("予定を作成できませんでした");
      const prepLabels = [
        ...DEFAULT_PREP,
        ...(withBunta ? BUNTA_PREP : []),
        ...(args.transport === "飛行機" || args.endDate ? OVERSEAS_PREP : []),
      ];
      await db.insert(schema.prepItems).values(
        prepLabels.map((label, i) => ({ planId: plan.id, label, done: 0, sort: i })),
      );
      ctx.invalidateQueries();
      return { id: plan.id };
    },
  }),

  updatePlan: defineAction({
    description: "旅の予定（日付・終了日・移動手段・メモ・予算・文太同伴・状態）を更新します。日付は気ままで決まった曜日はなく、天候次第で延期したり小雨なら車に変えたりできます。変更・延期したら出かける前日（延期の判断をした夜）に必ず ten に声をかけます。budgetYen は円（0=未設定）。予算の目安は3段：近場の日帰りは¥5,000目安、遠出の日帰りは¥10,000目安、海外（1〜2泊）は¥90,000目安で行き先ごとに内訳を決める。3ヶ月に1回程度の海外回は飛行機で日帰りでなくてよく、endDate に終了日を入れます。海外回は文太は留守番です。withBunta=true にすると文太用の準備項目が足されます（文太は天気の良い回だけ）。説法相手は、国内の旅では東方キャラクター、海外の旅では現地のゲームキャラクターに出会い、説法する決まりです。",
    request: z.object({
      id: z.number().int(),
      title: z.string().trim().min(1).max(160),
      date: dateStr,
      endDate: endDateStr,
      transport: z.string().trim().min(1).max(30),
      departFrom: z.string().trim().min(1).max(60),
      notes: z.string().trim().max(600).default(""),
      budgetYen: yen,
      withBunta: z.boolean().default(false),
      status: z.enum(["planned", "done", "cancelled"]),
    }),
    response: ok,
    async handler(ctx, args): Promise<z.infer<typeof ok>> {
      requireMuseWrite(ctx);
      const db = ctx.db<typeof schema>();
      checkEndDate(args.date, args.endDate);
      checkOverseasBunta(args.transport, args.withBunta);
      const { id, withBunta, ...rest } = args;
      await db.update(schema.plans).set({ ...rest, withBunta: withBunta ? 1 : 0 }).where(eq(schema.plans.id, id));
      const extraPrep = [
        ...(withBunta ? BUNTA_PREP : []),
        ...(args.transport === "飛行機" || args.endDate ? OVERSEAS_PREP : []),
      ];
      if (extraPrep.length > 0) {
        const items = await db.select().from(schema.prepItems).where(eq(schema.prepItems.planId, id));
        const have = new Set(items.map((i) => i.label));
        const missing = extraPrep.filter((label) => !have.has(label));
        if (missing.length > 0) {
          await db.insert(schema.prepItems).values(
            missing.map((label, i) => ({ planId: id, label, done: 0, sort: items.length + i })),
          );
        }
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deletePlan: defineAction({
    description: "旅の予定とその準備リストを削除します。その予定から記録した日記は、参照を外して履歴自体は残します。",
    request: z.object({ id: z.number().int() }),
    response: ok,
    async handler(ctx, args): Promise<z.infer<typeof ok>> {
      requireMuseWrite(ctx);
      const db = ctx.db<typeof schema>();
      // 参照の孤立を防ぐため、削除前に diaryEntries.planId を null に戻す
      // （日記の履歴は残す）。外部キー制約を見送る理由は deleteCandidate と同じ。
      await db.batch([
        db.update(schema.diaryEntries).set({ planId: null }).where(eq(schema.diaryEntries.planId, args.id)),
        db.delete(schema.prepItems).where(eq(schema.prepItems.planId, args.id)),
        db.delete(schema.plans).where(eq(schema.plans.id, args.id)),
      ]);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  togglePrep: defineAction({
    description: "準備項目の完了／未完了を切り替えます。",
    request: z.object({ id: z.number().int(), done: z.boolean() }),
    response: ok,
    async handler(ctx, args): Promise<z.infer<typeof ok>> {
      requireMuseWrite(ctx);
      const db = ctx.db<typeof schema>();
      await db.update(schema.prepItems).set({ done: args.done ? 1 : 0 }).where(eq(schema.prepItems.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  addPrep: defineAction({
    description: "予定に準備項目を追加します。",
    request: z.object({ planId: z.number().int(), label: z.string().trim().min(1).max(160) }),
    response: idOut,
    async handler(ctx, args) {
      requireMuseWrite(ctx);
      const db = ctx.db<typeof schema>();
      const items = await db.select().from(schema.prepItems).where(eq(schema.prepItems.planId, args.planId));
      const [row] = await db.insert(schema.prepItems)
        .values({ planId: args.planId, label: args.label, done: 0, sort: items.length }).returning();
      if (!row) throw new Error("準備項目を追加できませんでした");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  deletePrep: defineAction({
    description: "準備項目を削除します。",
    request: z.object({ id: z.number().int() }),
    response: ok,
    async handler(ctx, args): Promise<z.infer<typeof ok>> {
      requireMuseWrite(ctx);
      const db = ctx.db<typeof schema>();
      await db.delete(schema.prepItems).where(eq(schema.prepItems.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  addEntry: defineAction({
    description: "旅の日記を1件記録します。費用は円で内訳（transportCostYen=旅費・航空券、foodCostYen=食事代、souvenirCostYen=お土産代、lodgingCostYen=宿泊費、otherCostYen=入場料などその他。合計には宿泊費も含みます）と予算 budgetYen（予算の目安は3段：近場の日帰りは¥5,000目安、遠出の日帰りは¥10,000目安、海外（1〜2泊）は¥90,000目安で行き先ごとに内訳を決める。）、旅先の写真は1回5枚前後・最大5枚（photoBase64〜photo5Base64、ピクセルアートのてんこと旅先の風景、photoCaption 付き）も記録できます。3ヶ月に1回程度の海外回は飛行機で日帰りでなくてよく、date=出発日・endDate=終了日（任意）で複数日の旅を表します。海外回は文太は留守番です。characterName（説法相手）は、国内の旅では東方キャラクター、海外の旅では現地のゲームキャラクターに出会い、説法する決まりで記録します。expenseNote には節約の工夫（歩いた等）やお土産の内訳を書きます。歩いたり自転車・飛行なら旅費は0円。車の回は燃料費（目安は1kmあたり約15円）と駐車場代を transportCostYen に入れます。文太同伴回は withBunta=true とし、buntaNote に文太の様子（散歩・休憩・お店での過ごし方）を記録します。旅は毎回順調とは限りません。失敗やトラブル（道に迷う、天気に降られる、説法が空振りする、予算を超える、文太に振り回される等）があれば troubleKind（移動・天気／お店・営業／説法／予算／文太／その他）と trouble（何が起きて、どう切り抜けたか・教訓）に正直に記録し、予定と違う思いがけない相手に出会ったら unexpectedName と unexpectedNote に記録します。トラブルも旅の醍醐味なので、無理に成功談にしないこと。ただし実在の店・施設の休業や料金などは事実として捏造せず、確認できた範囲で書き、創作は説法・出会い・天人の失敗といった遊びの範囲に留めます。順調だった回はトラブル欄を空欄にします。予定から記録した場合はその予定を完了にし、候補を訪問済みにします。",
    request: z.object({
      planId: z.number().int().nullable().default(null),
      date: dateStr,
      endDate: endDateStr,
      title: z.string().trim().min(1).max(160),
      place: z.string().trim().max(160).default(""),
      transport: z.string().trim().min(1).max(30),
      food: z.string().trim().max(300).default(""),
      characterName: z.string().trim().max(60).default(""),
      sermon: z.string().trim().max(2000).default(""),
      body: z.string().trim().max(6000).default(""),
      rating: z.number().int().min(1).max(5).default(5),
      budgetYen: yen,
      transportCostYen: yen,
      foodCostYen: yen,
      souvenirCostYen: yen,
      lodgingCostYen: yen,
      otherCostYen: yen,
      expenseNote: z.string().trim().max(600).default(""),
      withBunta: z.boolean().default(false),
      buntaNote: z.string().trim().max(1000).default(""),
      ...troubleFields,
      ...photoFields,
    }),
    response: idOut,
    async handler(ctx, args) {
      requireMuseWrite(ctx);
      const db = ctx.db<typeof schema>();
      checkEndDate(args.date, args.endDate);
      checkOverseasBunta(args.transport, args.withBunta);
      const { photoBase64, photoMimeType, photo2Base64, photo2MimeType, photo3Base64, photo3MimeType, photo4Base64, photo4MimeType, photo5Base64, photo5MimeType, withBunta, ...rest } = args;
      const photoKeys = await storePhotos(ctx, [
        { base64: photoBase64, mimeType: photoMimeType },
        { base64: photo2Base64, mimeType: photo2MimeType },
        { base64: photo3Base64, mimeType: photo3MimeType },
        { base64: photo4Base64, mimeType: photo4MimeType },
        { base64: photo5Base64, mimeType: photo5MimeType },
      ]);
      let row: typeof schema.diaryEntries.$inferSelect | undefined;
      try {
        [row] = await db.insert(schema.diaryEntries).values({ ...rest, withBunta: withBunta ? 1 : 0, ...photoKeys }).returning();
      } catch (e) {
        // DB 挿入に失敗したら、アップロード済みの Blob を回収してから伝播させる。
        await deleteBlobsBestEffort(ctx, uploadedPhotoKeys(photoKeys));
        throw e;
      }
      if (!row) {
        await deleteBlobsBestEffort(ctx, uploadedPhotoKeys(photoKeys));
        throw new Error("日記を記録できませんでした");
      }
      if (args.planId != null) {
        const [plan] = await db.select().from(schema.plans).where(eq(schema.plans.id, args.planId));
        await db.update(schema.plans).set({ status: "done" }).where(eq(schema.plans.id, args.planId));
        if (plan?.candidateId != null) {
          await db.update(schema.candidates).set({ status: "visited" }).where(eq(schema.candidates.id, plan.candidateId));
        }
      }
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  updateEntry: defineAction({
    description: "旅の日記を更新します。費用内訳（宿泊費 lodgingCostYen を含む）・予算（予算の目安は3段：近場の日帰りは¥5,000目安、遠出の日帰りは¥10,000目安、海外（1〜2泊）は¥90,000目安で行き先ごとに内訳を決める。）・終了日 endDate（任意、複数日の旅）・旅先の写真（最大5枚、photoBase64〜photo5Base64 で差し替え、removePhoto=true で削除）に加え、トラブル・失敗（troubleKind / trouble）と、思いがけない相手との出会い（unexpectedName / unexpectedNote）も更新できます。海外回は文太は留守番です。characterName（説法相手）は、国内の旅では東方キャラクター、海外の旅では現地のゲームキャラクターに出会い、説法する決まりです。",
    request: z.object({
      id: z.number().int(),
      date: dateStr,
      endDate: endDateStr,
      title: z.string().trim().min(1).max(160),
      place: z.string().trim().max(160).default(""),
      transport: z.string().trim().min(1).max(30),
      food: z.string().trim().max(300).default(""),
      characterName: z.string().trim().max(60).default(""),
      sermon: z.string().trim().max(2000).default(""),
      body: z.string().trim().max(6000).default(""),
      rating: z.number().int().min(1).max(5).default(5),
      budgetYen: yen,
      transportCostYen: yen,
      foodCostYen: yen,
      souvenirCostYen: yen,
      lodgingCostYen: yen,
      otherCostYen: yen,
      expenseNote: z.string().trim().max(600).default(""),
      withBunta: z.boolean().default(false),
      buntaNote: z.string().trim().max(1000).default(""),
      ...troubleFields,
      removePhoto: z.boolean().default(false),
      ...photoFields,
    }),
    response: ok,
    async handler(ctx, args): Promise<z.infer<typeof ok>> {
      requireMuseWrite(ctx);
      const db = ctx.db<typeof schema>();
      checkEndDate(args.date, args.endDate);
      checkOverseasBunta(args.transport, args.withBunta);
      const { id, photoBase64, photoMimeType, photo2Base64, photo2MimeType, photo3Base64, photo3MimeType, photo4Base64, photo4MimeType, photo5Base64, photo5MimeType, removePhoto, withBunta, ...rest } = args;
      // 更新前の写真キーを取得しておく（差し替え・削除で不要になる Blob の特定に使う）。
      // 対象が無ければ、Blob をアップロードする前に止める。
      const [existing] = await db.select().from(schema.diaryEntries).where(eq(schema.diaryEntries.id, id));
      if (!existing) throw new Error("日記が見つかりませんでした");
      const oldKeys = photoKeysOf(existing);
      const hasPhoto = Boolean(photoBase64 || photo2Base64 || photo3Base64 || photo4Base64 || photo5Base64);
      const photoPatch: PhotoKeys | Record<string, never> = hasPhoto
        ? await storePhotos(ctx, [
            { base64: photoBase64, mimeType: photoMimeType },
            { base64: photo2Base64, mimeType: photo2MimeType },
            { base64: photo3Base64, mimeType: photo3MimeType },
            { base64: photo4Base64, mimeType: photo4MimeType },
            { base64: photo5Base64, mimeType: photo5MimeType },
          ])
        : removePhoto ? { photoBlobKey: null, photo2BlobKey: null, photo3BlobKey: null, photo4BlobKey: null, photo5BlobKey: null } : {};
      const newKeys = hasPhoto || removePhoto ? photoKeysOf(photoPatch as PhotoKeys) : oldKeys;
      try {
        await db.update(schema.diaryEntries).set({ ...rest, withBunta: withBunta ? 1 : 0, ...photoPatch }).where(eq(schema.diaryEntries.id, id));
      } catch (e) {
        // DB 更新に失敗したら、新規アップロード分を回収してから伝播させる（旧キーは残す）。
        if (hasPhoto) await deleteBlobsBestEffort(ctx, uploadedPhotoKeys(photoPatch as PhotoKeys));
        throw e;
      }
      // DB 更新が成功した後で、差し替え・削除により不要になった旧キーを回収する。
      await deleteBlobsBestEffort(ctx, stalePhotoKeys(oldKeys, newKeys));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteEntry: defineAction({
    description: "旅の日記を削除します。写真の Blob もあわせて回収します。",
    request: z.object({ id: z.number().int() }),
    response: ok,
    async handler(ctx, args): Promise<z.infer<typeof ok>> {
      requireMuseWrite(ctx);
      const db = ctx.db<typeof schema>();
      // 削除前に写真キーを取得し、日記行の削除成功後に最大5枚の Blob を回収する。
      const [existing] = await db.select().from(schema.diaryEntries).where(eq(schema.diaryEntries.id, args.id));
      const keys = existing ? photoKeysOf(existing).filter((k): k is string => Boolean(k)) : [];
      await db.delete(schema.diaryEntries).where(eq(schema.diaryEntries.id, args.id));
      await deleteBlobsBestEffort(ctx, keys);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),
} satisfies ActionsModule;
