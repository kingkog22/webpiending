// Character customization data. Kept separate from room data: a look belongs to a
// user (keyed by user id), never to a room. Browser-safe (no three.js imports).
import type { BackId, CharacterLook, ExpressionId, EyeShapeId, GlassesId, HairId, HatId, HeadbandId } from "@/components/room/Character";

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
  { id: "crescent", name: "반달 눈" },
];
export const EYE_COLORS = [
  { id: "#3d2c24", name: "진갈색" },
  { id: "#6b4a3a", name: "갈색" },
  { id: "#3f5f8a", name: "푸른색" },
  { id: "#4f7a5a", name: "초록색" },
];
export const HAIRS: { id: HairId; name: string }[] = [
  { id: "short", name: "기본 짧은 머리" },
  { id: "bob", name: "단발머리" },
  { id: "long", name: "긴 생머리" },
  { id: "ponytail", name: "묶은 머리" },
  { id: "pigtails", name: "양갈래 머리" },
  { id: "bun", name: "똥머리" },
  { id: "curly", name: "뽀글머리" },
  { id: "spiky", name: "뾰족머리" },
];
export const HAIR_COLORS = ["#7a5644", "#3d2c24", "#c99a6b", "#f2d38a", "#e9a6b8", "#9fb7e0",
  "#e57f7f", "#8fcf9a", "#b39ddb", "#6f9fe0", "rainbow", "#f5ae6b", "#cfd3da"];
export const RAINBOW_CSS = "linear-gradient(180deg, #ff9aa2, #ffc58f, #ffe89a, #b5ead7, #9ec9f5, #c7b3f0)";
export const HAIR_COLOR_NAMES: Record<string, string> = {
  "#e57f7f": "빨간색", "#8fcf9a": "초록색", "#b39ddb": "보라색", "#6f9fe0": "파란색",
  rainbow: "무지개색", "#f5ae6b": "주황색", "#cfd3da": "은색",
};
export const OUTFIT_COLORS = ["#ffb7c5", "#c6d8fb", "#b9e4d0", "#ffe39a", "#d9cdf3", "#fff6e0", "#bfe8f5", "#ffcba4"];
export const EXPRESSIONS: { id: ExpressionId; name: string }[] = [
  { id: "default", name: "기본 표정" },
  { id: "smile", name: "웃는 표정" },
  { id: "cry", name: "우는 표정" },
  { id: "angry", name: "화난 표정" },
  { id: "blank", name: "무표정" },
  { id: "excited", name: "신난 표정" },
  { id: "hungry", name: "배고픈 표정" },
  { id: "sleepy", name: "졸린 표정" },
];

/**
 * Fashion catalog (data only). Every item keeps its id forever.
 *  - acquisition "default": given to everyone, always wearable
 *  - "gacha" / "attendance_exclusive" / "streak_exclusive": locked until the id is in ownedFashion
 *  - has3D=false: info only (no model yet) — never shown in the customization UI or worn.
 * Planned slots: glasses(얼굴), headband(머리 장식), hat(모자), back(등 장식 — not implemented yet).
 */
export type FashionSlot = "glasses" | "headband" | "hat" | "back";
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
  c("headband", "ribbon", "리본 머리띠", "🎀", "default", null, true),
  // common (10)
  c("hat", "beanie", "털모자", "🧶", "gacha", "common", true),
  c("glasses", "sun", "선글라스", "🕶️", "gacha", "common", true),
  c("hat", "beret", "베레모", "🎨", "gacha", "common", true),
  c("hat", "cap", "민트 캡모자", "🧢", "gacha", "common", true),
  c("headband", "flowerpin", "꽃 머리핀", "🌼", "gacha", "common", true),
  c("headband", "starpin", "별 머리핀", "⭐", "gacha", "common", true),
  { ...c("glasses", "eyepatch", "왼쪽 눈 안대", "🩹", "gacha", "common", true), retired: true },
  c("hat", "straw", "밀짚모자", "👒", "gacha", "common", true),
  c("hat", "minicrown", "작은 왕관", "👑", "gacha", "common", true),
  c("hat", "partycone", "파티용 고깔 모자", "🥳", "gacha", "common", true),
  // rare (7)
  c("headband", "bunny", "토끼귀 머리띠", "🐰", "gacha", "rare", true),
  c("headband", "cat", "고양이 머리띠", "🐱", "gacha", "rare", true),
  c("glasses", "heartsun", "하트 선글라스", "💖", "gacha", "rare", true),
  c("headband", "bigribbon", "왕리본 머리띠", "🎀", "gacha", "rare", true),
  c("headband", "flowercrown", "꽃 화관", "🌸", "gacha", "rare", true),
  c("headband", "devilhorns", "악마 뿔", "😈", "gacha", "rare", true),
  c("headband", "halo", "천사 링", "😇", "gacha", "rare", true),
  // very rare (3)
  c("hat", "starcrown", "반짝이는 별 왕관", "🌟", "gacha", "very_rare", true),
  c("back", "angelwings", "천사 날개", "🪽", "gacha", "very_rare", true),
  c("back", "devilwings", "악마 날개", "🦇", "gacha", "very_rare", true),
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
  value: GlassesId | HeadbandId | HatId | BackId;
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
export const SLOT_NAMES: Record<FashionSlot, string> = { glasses: "안경", headband: "머리띠", hat: "모자", back: "등 장식" };

export const DEFAULT_FASHION = FASHION_CATALOG.filter((f) => f.acquisition === "default").map((f) => f.id);

export const FASHION_SLOTS: FashionSlot[] = ["glasses", "headband", "hat", "back"];

export const canWear = (owned: string[], slot: FashionSlot, value: string) =>
  value === "none" || DEFAULT_FASHION.includes(`${slot}:${value}`) || owned.includes(`${slot}:${value}`);

/** first locked item the look wears, if any (used to block saving) */
export const lockedInLook = (look: CharacterLook, owned: string[]) =>
  FASHION_SLOTS
    .filter((s) => !canWear(owned, s, look[s]))
    .map((s) => FASHION.find((f) => f.id === `${s}:${look[s]}`))
    .filter((f): f is FashionItem => !!f);

/** drop retired/unknown fashion values (e.g. old 하늘 머리띠) so saved looks never break */
export const sanitizeLook = (look: CharacterLook): CharacterLook => {
  const out = { ...look };
  if ((out.expression as string) === "surprised") out.expression = "default";
  // retired hairstyles (e.g. 원뿔형 솟은 머리) fall back to 기본 짧은 머리
  if (!HAIRS.some((h) => h.id === out.hair)) out.hair = "short";
  if (!out.back) out.back = "none";
  FASHION_SLOTS.forEach((s) => {
    if (out[s] !== "none" && !FASHION.some((f) => f.id === `${s}:${out[s]}`)) (out as Record<string, string>)[s] = "none";
  });
  return out;
};
