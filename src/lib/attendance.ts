// Login-attendance rules (pure). Kept free of store/React so they can move to a server function unchanged.
import { LIMITED_REWARDS, isReady, limitedFor, type LimitedReward } from "./limitedRewards";

/** Consecutive attendance reward tiers (clovers per day). */
export const ATTENDANCE_TIERS = [
  { minDay: 1, maxDay: 7, clovers: 10, label: "연속 1~7일" },
  { minDay: 8, maxDay: 21, clovers: 15, label: "연속 8~21일" },
  { minDay: 22, maxDay: Infinity, clovers: 20, label: "연속 22일 이후" },
] as const;

export function attendanceCloversForStreak(streak: number): number {
  const s = Math.max(1, streak);
  if (s <= 7) return 10;
  if (s <= 21) return 15;
  return 20;
}

export function nextAttendanceTierInfo(streak: number): { nextDay: number; nextClovers: number } | null {
  if (streak < 8) return { nextDay: 8, nextClovers: 15 };
  if (streak < 22) return { nextDay: 22, nextClovers: 20 };
  return null;
}

/** Base day-1 attendance clovers (kept exported for UI references). */
export const ATTENDANCE_BASE_CLOVERS = 10;

export type SpecialKind = "limitedFashion" | "themeTickets" | "fashionTickets" | "limitedFurniture";

export interface SpecialDef { day: number; kind: SpecialKind; emoji: string; label: string; amount?: number }

/**
 * Legacy monthly special days are disabled under the v9 personal-room economy policy
 * (theme tickets come from cumulative diaries; fashion tickets are excluded from rewards).
 * Kept as an empty array for backward compatibility.
 */
export const SPECIAL_DAYS: SpecialDef[] = [];
export const specialFor = (day: number): SpecialDef | undefined => SPECIAL_DAYS.find((s) => s.day === day);

/** @deprecated kept for old imports; the registry now lives in limitedRewards.ts */
export const MONTHLY_LIMITED: Record<string, { fashion?: string; furniture?: string }> = {};

export type GrantedItem =
  | { kind: "themeTickets"; amount: number }
  | { kind: "fashionTickets"; amount: number }
  | { kind: "limitedFashion"; id: string; rewardId?: string; name?: string; late?: boolean }
  | { kind: "limitedFurniture"; id: string; rewardId?: string; name?: string; late?: boolean };

/** One row per paid limited reward; key = `${date}:${rewardId}` — prevents paying twice regardless of item ownership. */
export interface LimitedClaim { rewardId: string; date: string; itemId: string; at: number }
export const claimKey = (date: string, rewardId: string) => `${date}:${rewardId}`;

export interface AttendanceRecord {
  date: string; // KST YYYY-MM-DD
  clovers: number;
  /** Consecutive attendance day count on the day this record was granted (1-based). */
  streak?: number;
  granted: GrantedItem[];
  /** special reward defined for this date but no item assigned yet (nothing was given) */
  pending?: SpecialKind | undefined;
  /** registered reward id that was still "preparing" (eligibility kept for later payment) */
  pendingRewardId?: string | undefined;
  popupSeen: boolean;
  at: number;
}

/** Shifts a YYYY-MM-DD date key by `deltaDays` (UTC calendar arithmetic). */
export function shiftDateKey(dateKeyStr: string, deltaDays: number): string {
  const [y, m, d] = dateKeyStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y!, (m ?? 1) - 1, (d ?? 1) + deltaDays));
  return dt.toISOString().slice(0, 10);
}

/**
 * Computes current consecutive attendance streak as of `today` (KST YYYY-MM-DD).
 * If `today` is not yet attended, counts backward from yesterday; if yesterday is also missing, returns 0.
 */
export function computeAttendanceStreak(existing: Record<string, AttendanceRecord>, today: string): number {
  let cur = existing[today] ? today : shiftDateKey(today, -1);
  let n = 0;
  while (existing[cur]) {
    n++;
    cur = shiftDateKey(cur, -1);
  }
  return n;
}

const grantFor = (r: LimitedReward & { itemId: string }, late = false): GrantedItem =>
  ({ kind: r.type === "fashion" ? "limitedFashion" : "limitedFurniture", id: r.itemId, rewardId: r.id, name: r.name, ...(late ? { late } : {}) });

/**
 * Decide today's reward. Returns null if already attended (dedupe by KST date).
 * Streak increments from yesterday's consecutive attendance (or resets to 1 if yesterday was missed).
 * When `list` is explicitly passed (legacy limited-reward tests), limited items on the 7th/28th are also evaluated.
 */
export function judgeAttendance(
  existing: Record<string, AttendanceRecord>,
  date: string,
  now: number,
  list: LimitedReward[] = [],
  claims: Record<string, LimitedClaim> = {},
): AttendanceRecord | null {
  if (existing[date]) return null;
  const prevStreak = computeAttendanceStreak(existing, shiftDateKey(date, -1));
  const streak = existing[shiftDateKey(date, -1)] ? prevStreak + 1 : 1;
  const clovers = attendanceCloversForStreak(streak);

  const granted: GrantedItem[] = [];
  let pending: SpecialKind | undefined, pendingRewardId: string | undefined;

  if (list.length > 0) {
    const dayNum = Number(date.slice(8, 10));
    if (dayNum === 7 || dayNum === 28) {
      const kind: SpecialKind = dayNum === 7 ? "limitedFashion" : "limitedFurniture";
      const type = dayNum === 7 ? "fashion" : "furniture";
      const r = limitedFor(date, list);
      const match = r && r.type === type ? r : undefined;
      if (isReady(match)) {
        if (!claims[claimKey(date, match.id)]) granted.push(grantFor(match));
      } else {
        pending = kind;
        pendingRewardId = match?.id;
      }
    }
  }

  return { date, clovers, streak, granted, pending, pendingRewardId, popupSeen: false, at: now };
}

/** Pay limited rewards that became ready for dates the user actually attended. No clovers, never twice. */
export function settlePending(existing: Record<string, AttendanceRecord>, claims: Record<string, LimitedClaim>, list: LimitedReward[] = LIMITED_REWARDS): { date: string; grant: GrantedItem }[] {
  const out: { date: string; grant: GrantedItem }[] = [];
  for (const rec of Object.values(existing)) {
    if (!rec.pending) continue;
    const type = rec.pending === "limitedFashion" ? "fashion" : "furniture";
    const r = limitedFor(rec.date, list);
    if (r && r.type === type && isReady(r) && !claims[claimKey(rec.date, r.id)]) out.push({ date: rec.date, grant: grantFor(r, true) });
  }
  return out;
}

export const grantedLabel = (g: GrantedItem) =>
  g.kind === "themeTickets" ? `🎟️ 테마 변경권 +${g.amount}` :
  g.kind === "fashionTickets" ? `🎰 패션 뽑기권 +${g.amount}` :
  g.kind === "limitedFashion" ? `👒 한정 패션 · ${g.name ?? "한정 아이템"}` : `🛋️ 한정 가구 · ${g.name ?? "한정 가구"}`;

