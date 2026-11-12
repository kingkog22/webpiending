// Login-attendance rules (pure). Kept free of store/React so they can move to a server function unchanged.
export const ATTENDANCE_BASE_CLOVERS = 3;

export type SpecialKind = "limitedFashion" | "themeTickets" | "fashionTickets" | "limitedFurniture";

export interface SpecialDef { day: number; kind: SpecialKind; emoji: string; label: string; amount?: number }

export const SPECIAL_DAYS: SpecialDef[] = [
  { day: 7, kind: "limitedFashion", emoji: "👒", label: "이달의 한정 패션 아이템 1개" },
  { day: 14, kind: "themeTickets", emoji: "🎟️", label: "테마 변경권 2장", amount: 2 },
  { day: 21, kind: "fashionTickets", emoji: "🎰", label: "패션 랜덤 뽑기권 2장", amount: 2 },
  { day: 28, kind: "limitedFurniture", emoji: "🛋️", label: "이달의 한정 가구 1개" },
];
export const specialFor = (day: number) => SPECIAL_DAYS.find((s) => s.day === day);

import { LIMITED_REWARDS, isReady, limitedFor, type LimitedReward } from "./limitedRewards";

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
  granted: GrantedItem[];
  /** special reward defined for this date but no item assigned yet (nothing was given) */
  pending?: SpecialKind | undefined;
  /** registered reward id that was still "preparing" (eligibility kept for later payment) */
  pendingRewardId?: string | undefined;
  popupSeen: boolean;
  at: number;
}

const grantFor = (r: LimitedReward & { itemId: string }, late = false): GrantedItem =>
  ({ kind: r.type === "fashion" ? "limitedFashion" : "limitedFurniture", id: r.itemId, rewardId: r.id, name: r.name, ...(late ? { late } : {}) });

/** Decide today's reward. Returns null if already attended (dedupe by KST date). */
export function judgeAttendance(existing: Record<string, AttendanceRecord>, date: string, now: number, list: LimitedReward[] = LIMITED_REWARDS, claims: Record<string, LimitedClaim> = {}): AttendanceRecord | null {
  if (existing[date]) return null;
  const sp = specialFor(Number(date.slice(8, 10)));
  const granted: GrantedItem[] = [];
  let pending: SpecialKind | undefined, pendingRewardId: string | undefined;
  if (sp?.kind === "themeTickets" || sp?.kind === "fashionTickets") granted.push({ kind: sp.kind, amount: sp.amount! });
  if (sp?.kind === "limitedFashion" || sp?.kind === "limitedFurniture") {
    const type = sp.kind === "limitedFashion" ? "fashion" : "furniture";
    const r = limitedFor(date, list);
    const match = r && r.type === type ? r : undefined;
    if (isReady(match)) { if (!claims[claimKey(date, match.id)]) granted.push(grantFor(match)); }
    else { pending = sp.kind; pendingRewardId = match?.id; }
  }
  return { date, clovers: ATTENDANCE_BASE_CLOVERS, granted, pending, pendingRewardId, popupSeen: false, at: now };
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
