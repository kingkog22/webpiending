// Seasonal monthly limited rewards (7th: fashion, 28th: furniture). Pure data + rules — no store/React.
// Add a row per year+month. Only set status "ready" once itemId points to an item that really exists.

export type Season = "spring" | "summer" | "autumn" | "winter";
export const SEASON_NAMES: Record<Season, string> = { spring: "봄", summer: "여름", autumn: "가을", winter: "겨울" };
export const seasonOf = (month: number): Season =>
  month >= 3 && month <= 5 ? "spring" : month >= 6 && month <= 8 ? "summer" : month >= 9 && month <= 11 ? "autumn" : "winter";

export type LimitedType = "fashion" | "furniture";
export const LIMITED_DAY: Record<LimitedType, 7 | 28> = { fashion: 7, furniture: 28 };

/** Concept of the item. Optional and independent of the pay date (a Dec 28 furniture need not be winter-themed). */
export type LimitedCategory = "seasonal" | "anniversary" | "event" | "special" | "streak";
export const CATEGORY_NAMES: Record<LimitedCategory, string> = { seasonal: "계절 한정", anniversary: "기념일 한정", event: "이벤트 한정", special: "특별 선물", streak: "일기 스트릭 한정" };

/** How the reward is delivered. Only "monthlyAttendance" (7th/28th) is paid today; others are registry-only for later. */
export type LimitedSource = "monthlyAttendance" | "event" | "special" | "streak";
export const ACTIVE_SOURCES: LimitedSource[] = ["monthlyAttendance"];

export interface LimitedReward {
  id: string; // unique reward id, e.g. "2027-03-fashion"
  type: LimitedType;
  itemId?: string | undefined; // real fashion id ("hat:xxx") or furniture id; unset until the item is made
  name: string; // shown to the user
  status: "preparing" | "ready";
  limited: true;
  /** delivery channel; unset = "monthlyAttendance" (older rows) */
  source?: LimitedSource;
  /** item concept; unset = no category */
  category?: LimitedCategory;
  /** optional season tag (only meaningful for seasonal items) */
  season?: Season;
  // monthly attendance schedule (required when source is monthlyAttendance)
  year?: number;
  month?: number; // 1-12
  day?: 7 | 28;
}

/** Registry. Empty on purpose: no seasonal items have been made yet. Example row:
 *  { id: "2027-03-fashion", year: 2027, month: 3, day: 7, category: "seasonal", season: "spring", type: "fashion", itemId: "hat:xxx", name: "벚꽃 머리띠", status: "ready", limited: true } */
export const LIMITED_REWARDS: LimitedReward[] = [
  { id: "2026-10-fashion", source: "monthlyAttendance", year: 2026, month: 10, day: 7, category: "seasonal", season: "autumn", type: "fashion", itemId: "headband:mapleleaf", name: "단풍낙엽 머리핀", status: "ready", limited: true },
  { id: "2026-10-furniture", source: "monthlyAttendance", year: 2026, month: 10, day: 28, category: "seasonal", season: "autumn", type: "furniture", itemId: "acornsquirrel", name: "도토리 다람쥐 피규어", status: "ready", limited: true },
];

/** Registered limited reward for a KST date key (YYYY-MM-DD), if any. */
export function limitedFor(date: string, list: LimitedReward[] = LIMITED_REWARDS): LimitedReward | undefined {
  const y = Number(date.slice(0, 4)), m = Number(date.slice(5, 7)), d = Number(date.slice(8, 10));
  return list.find((r) => (r.source ?? "monthlyAttendance") === "monthlyAttendance" && r.year === y && r.month === m && r.day === d);
}

/** True only when the reward can actually be handed out. */
export const isReady = (r: LimitedReward | undefined): r is LimitedReward & { itemId: string } => !!r && r.status === "ready" && !!r.itemId;

export const limitedIds = (list: LimitedReward[] = LIMITED_REWARDS) => list.map((r) => r.itemId).filter(Boolean) as string[];
