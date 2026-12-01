// Character customization data. Kept separate from room data: a look belongs to a
// user (keyed by user id), never to a room. Browser-safe (no three.js imports).
import type { BackId, BagId, BangsId, CharacterLook, ExpressionId, EyeShapeId, GlassesId, HairId, HandId, HatId, HeadbandId, NeckId, PigtailPos } from "@/components/room/Character";

export type { CharacterLook };

export const SKINS = [
  { id: "#ffe6d5", name: "밝은 피부" },
  { id: "#f3cfae", name: "중간 피부" },
  { id: "#d9a57c", name: "구릿빛 피부" },
  { id: "#a8714f", name: "어두운 피부" },
];
export const EYE_SHAPES: { id: EyeShapeId; name: string }[] = [
  { id: "dot", name: "기본 눈" },
  { id: "round", name: "동그란 눈" },
];
export const EYE_COLORS = [
  { id: "#3d2c24", name: "진갈색" },
  { id: "#6b4a3a", name: "갈색" },
  { id: "#3f5f8a", name: "푸른색" },
  { id: "#4f7a5a", name: "초록색" },
];
export const DEFAULT_BLUSH = "#ffb3bd";
export const BLUSH_COLORS = [
  { id: "#ffb3bd", name: "연핑크" },
  { id: "#ffbfa3", name: "피치" },
  { id: "#ff9e9e", name: "코랄" },
  { id: "#f2a7c6", name: "딸기우유" },
  { id: "#e5a3b3", name: "로즈" },
];
export const HAIRS: { id: HairId; name: string }[] = [
  { id: "short", name: "기본 짧은 머리" },
  { id: "bob", name: "단발머리" },
  { id: "long", name: "긴 생머리" },
  { id: "ponytail", name: "묶은 머리" },
  { id: "pigtails", name: "양갈래 머리" },
  { id: "bun", name: "똥머리" },
  { id: "doublebun", name: "만두머리" },
  { id: "apple", name: "사과머리" },
  { id: "spiky", name: "뾰족머리" },
];
export const HAIR_COLORS = ["#7a5644", "#3d2c24", "#c99a6b", "#f2d38a", "#e9a6b8", "#9fb7e0",
  "#e57f7f", "#8fcf9a", "#b39ddb", "#6f9fe0", "rainbow", "#f5ae6b", "#cfd3da"];
export const TIE_HAIRS: HairId[] = ["ponytail", "pigtails", "bun", "doublebun", "apple"];
export const BANGS_STYLES: { id: BangsId; name: string }[] = [
  { id: "v", name: "V자" },
  { id: "straight", name: "일자" },
];
export const PIGTAIL_POSITIONS: { id: PigtailPos; name: string }[] = [
  { id: "high", name: "위" },
  { id: "low", name: "아래" },
];
export const DEFAULT_HAIR_TIE = "#ff9fb8";
export const HAIR_TIE_COLORS = [
  { id: "#3d2c24", name: "다크브라운" },
  { id: "#fff8f0", name: "화이트" },
  { id: "#ff9fb8", name: "파스텔 핑크" },
  { id: "#9ec9f5", name: "스카이블루" },
  { id: "#ffe38f", name: "옐로우" },
  { id: "#c7b3f0", name: "연보라" },
  { id: "#e87878", name: "레드" },
  { id: "#9fd8b5", name: "민트" },
];
export const RAINBOW_CSS = "linear-gradient(180deg, #ff9aa2, #ffc58f, #ffe89a, #b5ead7, #9ec9f5, #c7b3f0)";
export const HAIR_COLOR_NAMES: Record<string, string> = {
  "#e57f7f": "빨간색", "#8fcf9a": "초록색", "#b39ddb": "보라색", "#6f9fe0": "파란색",
  rainbow: "무지개색", "#f5ae6b": "주황색", "#cfd3da": "은색",
};
export const OUTFIT_COLORS = ["#ffb7c5", "#c6d8fb", "#b9e4d0", "#ffe39a", "#d9cdf3", "#fff6e0", "#bfe8f5", "#ffcba4"];
export const EXPRESSIONS: { id: ExpressionId; name: string }[] = [
  { id: "default", name: "기본 표정" },
  { id: "smile", name: "웃는 표정" },
  { id: "heart", name: "하트 눈" },
  { id: "cry", name: "우는 표정" },
  { id: "angry", name: "화난 표정" },
  { id: "blank", name: "무표정" },
  { id: "excited", name: "신난 표정" },
  { id: "hungry", name: "배고픈 표정" },
  { id: "sleepy", name: "졸린 표정" },
  { id: "surprised", name: "놀란 표정" },
  { id: "blep", name: "메롱 표정" },
];

/**
 * Fashion catalog (data only). Every item keeps its id forever.
 *  - acquisition "default": given to everyone, always wearable
 *  - "gacha" / "attendance_exclusive" / "streak_exclusive": locked until the id is in ownedFashion
 *  - has3D=false: info only (no model yet) — never shown in the customization UI or worn.
 * Planned slots: glasses(얼굴), headband(머리 장식), hat(모자), back(등 장식 — not implemented yet).
 */
export type FashionSlot = "glasses" | "headband" | "hat" | "neck" | "back" | "bag" | "hand";
export type CatalogSlot = FashionSlot;
export type FashionRarity = "common" | "rare" | "very_rare";
export type FashionAcquisition = "default" | "gacha" | "attendance_exclusive" | "streak_exclusive" | "limited";
export interface FashionCatalogItem {
  id: string;
  slot: CatalogSlot;
  value: string;
  name: string;
  emoji: string;
  /** gacha tier; null for default items */
  rarity: FashionRarity | null;
  acquisition: FashionAcquisition;
  has3D: boolean;
  /** retired: kept so saved ownership never breaks, but never drawn or shown */
  retired?: boolean;
}
const c = (slot: CatalogSlot, value: string, name: string, emoji: string, acquisition: FashionAcquisition, rarity: FashionRarity | null, has3D: boolean): FashionCatalogItem =>
  ({ id: `${slot}:${value}`, slot, value, name, emoji, rarity, acquisition, has3D });

export const FASHION_CATALOG: FashionCatalogItem[] = [
  // default (3)
  c("glasses", "round", "동그란 안경", "👓", "default", null, true),
  c("glasses", "square", "네모 안경", "🤓", "default", null, true),
  c("neck", "scarf", "포근한 목도리", "🧣", "default", null, true),
  // common (18)
  c("hat", "beanie", "털모자", "🧶", "gacha", "common", true),
  c("glasses", "sun", "선글라스", "🕶️", "gacha", "common", true),
  c("hat", "beret", "베레모", "🎨", "gacha", "common", true),
  c("headband", "flowerpin", "꽃 머리핀", "🌼", "gacha", "common", true),
  c("headband", "starpin", "별 머리핀", "⭐", "gacha", "common", true),
  { ...c("glasses", "eyepatch", "왼쪽 눈 안대", "🩹", "gacha", "common", true), retired: true },
  c("hat", "straw", "밀짚모자", "👒", "gacha", "common", true),
  c("hat", "partycone", "파티용 고깔 모자", "🥳", "gacha", "common", true),
  c("neck", "pastelscarf", "파스텔 스카프", "🧣", "gacha", "common", true),
  c("bag", "crossbag", "미니 크로스백", "👜", "gacha", "common", true),
  c("bag", "schoolbag", "책가방", "🎒", "gacha", "common", true),
  c("hand", "balloon", "풍선", "🎈", "gacha", "common", true),
  c("hand", "clover", "네잎클로버", "🍀", "gacha", "common", true),
  c("hand", "icecream", "아이스크림", "🍦", "gacha", "common", true),
  // rare (19)
  c("headband", "bunny", "토끼귀 머리띠", "🐰", "gacha", "rare", true),
  c("headband", "cat", "고양이 머리띠", "🐱", "gacha", "rare", true),
  c("glasses", "heartsun", "하트 선글라스", "💖", "gacha", "rare", true),
  c("glasses", "starsun", "별 선글라스", "⭐", "gacha", "rare", true),
  c("glasses", "monocle", "모노클", "🧐", "gacha", "rare", true),
  c("headband", "bigribbon", "왕리본 머리띠", "🎀", "gacha", "rare", true),
  c("headband", "flowercrown", "꽃 화관", "🌸", "gacha", "rare", true),
  c("headband", "devilhorns", "악마 뿔", "😈", "gacha", "rare", true),
  c("headband", "halo", "천사 링", "😇", "gacha", "rare", true),
  c("hat", "frog", "개구리 모자", "🐸", "gacha", "rare", true),
  c("hat", "chick", "병아리 모자", "🐥", "gacha", "rare", true),
  c("hat", "headset", "헤드셋", "🎧", "gacha", "rare", true),
  c("neck", "starnecklace", "별 펜던트 목걸이", "⭐", "gacha", "rare", true),
  c("back", "cloudcape", "구름 망토", "☁️", "gacha", "rare", true),
  c("back", "redcape", "빨간 망토", "🧣", "gacha", "rare", true),
  c("back", "cattail", "고양이 꼬리", "🐱", "gacha", "rare", true),
  c("back", "rabbittail", "토끼 꼬리", "🐰", "gacha", "rare", true),
  c("bag", "bearpack", "곰돌이 백팩", "🧸", "gacha", "rare", true),
  c("bag", "rabbitpack", "토끼 백팩", "🐰", "gacha", "rare", true),
  // very rare (6)
  c("hat", "starcrown", "반짝이는 별 왕관", "🌟", "gacha", "very_rare", true),
  c("hat", "witch", "마녀 모자", "🧙", "gacha", "very_rare", true),
  c("back", "angelwings", "천사 날개", "🪽", "gacha", "very_rare", true),
  c("back", "devilwings", "악마 날개", "🦇", "gacha", "very_rare", true),
  c("back", "fairywings", "요정 날개", "🧚", "gacha", "very_rare", true),
  c("hand", "starwand", "별 마법봉", "🪄", "gacha", "very_rare", true),
  c("hand", "royalwand", "로열 마법봉", "👑", "gacha", "very_rare", true),
  // limited (owner-only; never drawn, never shown locked)
  c("headband", "mapleleaf", "단풍낙엽 머리핀", "🍁", "limited", null, true),
];

/** gacha rules (info only — drawing is not implemented yet) */
export const GACHA_RULES = {
  rates: { common: 0.7, rare: 0.25, very_rare: 0.05 } as Record<FashionRarity, number>,
  cloverCost: 30,
  ticketCost: 1,
};
export const GACHA_POOL = FASHION_CATALOG.filter((f) => f.acquisition === "gacha" && !f.retired);

/** wearable items (have a 3D model) — the shape the customization UI already uses */
export interface FashionItem {
  id: string;
  slot: FashionSlot;
  value: GlassesId | HeadbandId | HatId | NeckId | BackId | BagId | HandId;
  name: string;
  emoji: string;
  source: "default" | "reward";
  /** limited: listed only for owners */
  limited: boolean;
}
export const FASHION: FashionItem[] = FASHION_CATALOG
  .filter((f) => f.has3D && !f.retired)
  .map((f) => ({ id: f.id, slot: f.slot as FashionSlot, value: f.value as FashionItem["value"], name: f.name, emoji: f.emoji, source: f.acquisition === "default" ? "default" : "reward", limited: f.acquisition === "limited" }));
/** customization list: limited items appear only when owned; normal items keep their lock display */
export const visibleFashion = (owned: string[]) => FASHION.filter((f) => !f.limited || owned.includes(f.id));
export const SLOT_NAMES: Record<FashionSlot, string> = { glasses: "안경", headband: "머리띠", hat: "모자", neck: "목 장식", back: "등 장식", bag: "가방", hand: "손 아이템" };

export const DEFAULT_FASHION = FASHION_CATALOG.filter((f) => f.acquisition === "default").map((f) => f.id);

export const FASHION_SLOTS: FashionSlot[] = ["glasses", "headband", "hat", "neck", "back", "bag", "hand"];

export const canWear = (owned: string[], slot: FashionSlot, value: string) =>
  value === "none" || DEFAULT_FASHION.includes(`${slot}:${value}`) || owned.includes(`${slot}:${value}`);

/** first locked item the look wears, if any (used to block saving) */
export const lockedInLook = (look: CharacterLook, owned: string[]) =>
  FASHION_SLOTS
    .filter((s) => !canWear(owned, s, look[s]))
    .map((s) => FASHION.find((f) => f.id === `${s}:${look[s]}`))
    .filter((f): f is FashionItem => !!f);

export const BASE_DEFAULT_LOOK: CharacterLook = {
  skin: "#ffe6d5",
  hair: "bob",
  hairColor: "#7a5644",
  eyeShape: "dot",
  eyeColor: "#3d2c24",
  expression: "default",
  top: "#ffb7c5",
  bottom: "#c6d8fb",
  shoes: "#fff6e0",
  hat: "none",
  glasses: "none",
  headband: "none",
  neck: "none",
  back: "none",
  bag: "none",
  hand: "none",
};

/** drop retired/unknown fashion values (e.g. old 하늘 머리띠) so saved looks never break */
export const sanitizeLook = (look: CharacterLook): CharacterLook => {
  const out = { ...BASE_DEFAULT_LOOK, ...look };
  if (!EXPRESSIONS.some((e) => e.id === out.expression)) out.expression = "default";
  if ((out.eyeShape as string) === "wink" || (out.eyeShape as string) === "ddiyong") out.eyeShape = "dot";
  // retired hairstyles (e.g. 원뿔형 솟은 머리) fall back to 기본 짧은 머리
  if (!HAIRS.some((h) => h.id === out.hair)) out.hair = "short";
  if (!out.neck) out.neck = "none";
  if (!out.back) out.back = "none";
  if (!out.bag) out.bag = "none";
  if (!out.hand) out.hand = "none";
  FASHION_SLOTS.forEach((s) => {
    if (out[s] !== "none" && !FASHION.some((f) => f.id === `${s}:${out[s]}`)) (out as Record<string, string>)[s] = "none";
  });
  return out;
};

/** Safely parses an untrusted JSON object (from DB, Presence, or Broadcast) into a sanitized CharacterLook. */
export const parseCharacterLook = (raw: unknown, fallbackTopColor?: string): CharacterLook | undefined => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const r = raw as Partial<CharacterLook>;
  return sanitizeLook({
    ...BASE_DEFAULT_LOOK,
    ...(typeof fallbackTopColor === "string" && fallbackTopColor ? { top: fallbackTopColor } : {}),
    ...r,
  });
};
