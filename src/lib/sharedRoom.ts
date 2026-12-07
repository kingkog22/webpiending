// Shared-room economy & permission rules as pure functions.
// Store actions call these; a future server function can reuse them 1:1 to validate on the server.
import { FURNITURE, SHARED_SHOP_FURNITURE, furnitureById, themeById, type ThemeId } from "./catalog";
import { arePlacementsEqual } from "./placement";
import type { Placement, SharedRoom } from "./store";

/** Clovers granted for the first shared-room visit of (roomId, userId, KST date). Confirmed v2.1 rule (+5). */
export const SHARED_ATTENDANCE_CLOVERS = 5;

/** Clovers granted for the first shared diary of (roomId, authorId, KST date). Confirmed v2.1 rule (+10). */
export const SHARED_FIRST_DIARY_CLOVERS = 10;

/** Maximum members allowed in a single shared room (including host). Confirmed v2.1 rule (4). */
export const SHARED_MAX_MEMBERS = 4;

/** Room name length limits (trimmed). Confirmed v2.1 rule (1..20 chars). */
export const SHARED_ROOM_NAME_MIN = 1;
export const SHARED_ROOM_NAME_MAX = 20;

export function isValidSharedRoomName(rawName: string): boolean {
  const len = rawName.trim().length;
  return len >= SHARED_ROOM_NAME_MIN && len <= SHARED_ROOM_NAME_MAX;
}

/** One room's own wallet + furniture + themes. Belongs to the room, never to a member. */
export interface SharedRoomState {
  clovers: number;
  tickets: number;
  owned: string[];
  placements: Placement[];
  ownedThemes: ThemeId[];
  theme: ThemeId;
  /** ROOM_COLORS id picked for this room (free). Missing = SHARED_DEFAULT_COLOR. */
  color?: string;
  /** Room expansion level 1..3 (missing = 1). Only ever increases. */
  level?: RoomLevel;
  /** Optimistic concurrency revision for shared layout saves. */
  layoutRevision?: number;
}
export interface MemberPerms {
  decorate: boolean;
  purchase: boolean;
}
/** Reward ledger row — unique key: roomId + userId + date (+ type). */
export interface SharedRewardRecord {
  roomId: string;
  userId: string;
  date: string; // KST
  diaryId: string;
  amount: number;
  at: number;
  type?: "attendance" | "first_diary";
}

/** Core starter free furniture in every shared room (sofa, desk, chair). */
export const SHARED_STARTER_FREE_FURNITURE = ["sofa", "desk", "chair"] as const;

/** Default initial placements for new shared rooms (matches the 3 starter free items). */
export const SHARED_DEFAULT_PLACEMENTS: Placement[] = [
  { uid: "s-sofa", furnitureId: "sofa", x: -1.1, z: -2.3, rot: 0 },
  { uid: "s-desk", furnitureId: "desk", x: 1.5, z: -2.2, rot: 0 },
  { uid: "s-chair", furnitureId: "chair", x: 1.5, z: -1.1, rot: Math.PI },
];
/** Starter owned furniture for new shared rooms (3 free starter items only). */
const BASE_OWNED: string[] = [...SHARED_STARTER_FREE_FURNITURE];

/** Initial shared-room clovers granted once when a new shared room is created. */
export const SHARED_INITIAL_CLOVERS = 100;

/** Starting state for a newly created shared room. */
export const defaultSharedState = (): SharedRoomState => ({
  clovers: SHARED_INITIAL_CLOVERS,
  tickets: 0,
  owned: [...BASE_OWNED],
  placements: SHARED_DEFAULT_PLACEMENTS.map((p) => ({ ...p })),
  ownedThemes: ["basic"],
  theme: "basic",
});

export function permsOf(room: SharedRoom | undefined, perms: Record<string, MemberPerms> | undefined, userId: string): MemberPerms {
  if (!room || !room.members.some((m) => m.id === userId)) return { decorate: false, purchase: false };
  if (room.hostId === userId) return { decorate: true, purchase: true };
  const p = perms?.[userId];
  return { decorate: !!p?.decorate, purchase: !!p?.purchase };
}

export const rewardKey = (
  roomId: string,
  userId: string,
  date: string,
  type: "attendance" | "first_diary" = "first_diary",
) => (type === "first_diary" ? `${roomId}|${userId}|${date}` : `${roomId}|${userId}|${date}|${type}`);

export function shouldGrantAttendanceReward(
  ledger: SharedRewardRecord[],
  roomId: string,
  userId: string,
  date: string,
): boolean {
  const k = rewardKey(roomId, userId, date, "attendance");
  return !ledger.some(
    (r) =>
      r.type === "attendance" &&
      rewardKey(r.roomId, r.userId, r.date, "attendance") === k,
  );
}

export function shouldGrantDiaryReward(
  ledger: SharedRewardRecord[],
  priorDiaries: { roomId: string; authorId: string; date: string }[],
  roomId: string,
  userId: string,
  date: string,
): boolean {
  const k = rewardKey(roomId, userId, date, "first_diary");
  if (
    ledger.some(
      (r) =>
        (r.type ?? "first_diary") === "first_diary" &&
        rewardKey(r.roomId, r.userId, r.date, "first_diary") === k,
    )
  ) {
    return false;
  }
  // a diary written that day before the ledger existed also counts as "already first" — no retroactive grant
  return !priorDiaries.some((d) => d.roomId === roomId && d.authorId === userId && d.date === date);
}

export type BuyResult = { ok: true; state: SharedRoomState } | { ok: false; reason: "perm" | "owned" | "funds" | "invalid" };

export function buyFurnitureFor(st: SharedRoomState, p: MemberPerms, furnitureId: string): BuyResult {
  const f = furnitureById(furnitureId);
  if (!p.purchase) return { ok: false, reason: "perm" };
  if (!f || !f.sharedShop || f.price <= 0 || f.retired) return { ok: false, reason: "invalid" };
  if (st.owned.includes(furnitureId)) return { ok: false, reason: "owned" };
  if (st.clovers < f.price) return { ok: false, reason: "funds" };
  return { ok: true, state: { ...st, clovers: st.clovers - f.price, owned: [...st.owned, furnitureId] } };
}

export function buyThemeFor(st: SharedRoomState, p: MemberPerms, theme: ThemeId): BuyResult {
  if (!p.purchase) return { ok: false, reason: "perm" };
  if (st.ownedThemes.includes(theme)) return { ok: false, reason: "owned" };
  const cost = themeById(theme).ticketCost;
  if (st.tickets < cost) return { ok: false, reason: "funds" };
  return { ok: true, state: { ...st, tickets: st.tickets - cost, ownedThemes: [...st.ownedThemes, theme] } };
}

// ---- Shared-room economy & furniture rules ----

/** Shared-room clover economy is active (attendance +5, first diary +10, 21-item shared furniture shop). */
export const SHARED_ECONOMY_ENABLED = true;

/** Free in every shared room: the 3 starter free items only (sofa, desk, chair). */
export const SHARED_FREE_FURNITURE: string[] = [...SHARED_STARTER_FREE_FURNITURE];

const SHARED_SHOP_FURNITURE_IDS = new Set(SHARED_SHOP_FURNITURE.map((f) => f.id));

export { SHARED_SHOP_FURNITURE };

/** Max placed count per furniture kind (config — future room levels can raise these). Unlisted owned items: 1. */
export const SHARED_FURNITURE_LIMITS: Record<string, number> = {
  bed: 1, desk: 1, chair: 2, bookshelf: 1, wardrobe: 1, rug: 1, sofa: 1,
  beanbag: 2, vase: 2, lamp: 2, plant: 2,
};
/** Per-level caps (Lv.1 = SHARED_FURNITURE_LIMITS, unchanged). Unlisted items stay at 1 at every level. */
export const SHARED_FURNITURE_LIMITS_BY_LEVEL: Record<RoomLevel, Record<string, number>> = {
  1: SHARED_FURNITURE_LIMITS,
  2: { bed: 2, desk: 2, chair: 3, bookshelf: 2, wardrobe: 1, rug: 2, sofa: 2, beanbag: 3, vase: 3, lamp: 3, plant: 3 },
  3: { bed: 3, desk: 2, chair: 4, bookshelf: 2, wardrobe: 2, rug: 2, sofa: 2, beanbag: 4, vase: 4, lamp: 4, plant: 4 },
};
export const sharedLimitOf = (id: string, level: RoomLevel = 1) => SHARED_FURNITURE_LIMITS_BY_LEVEL[level][id] ?? 1;

// ---- Stage 2-A: room expansion ----
export type RoomLevel = 1 | 2 | 3;
export interface RoomLevelDef { level: RoomLevel; name: string; minMembers: number; side: number }
/** side = floor edge length. Lv.1 is the original 6x6 room; larger rooms grow toward +x/+z from the back-left corner. */
export const ROOM_LEVELS: RoomLevelDef[] = [
  { level: 1, name: "아늑한 우리 방", minMembers: 1, side: 6 },
  { level: 2, name: "함께하는 방", minMembers: 3, side: 7.1 }, // 50.41 / 36 ≈ 1.40x
  { level: 3, name: "우리의 아지트", minMembers: 4, side: 8.05 }, // 64.8 / 36 ≈ 1.80x
];
export const levelOf = (st: SharedRoomState): RoomLevel => st.level ?? 1;
export const levelDef = (l: RoomLevel) => ROOM_LEVELS[l - 1]!;
export const boundsForLevel = (l: RoomLevel) => {
  const s = levelDef(l).side;
  return { minX: -3, maxX: -3 + s, minZ: -3, maxZ: -3 + s };
};
export type ExpandCheck = { ok: true; next: RoomLevel } | { ok: false; reason: "host" | "max" | "members"; need?: number };
/** Host-only, one level at a time, by current joined member count. Free — never touches wallets. */
export function canExpand(room: SharedRoom | undefined, st: SharedRoomState, userId: string): ExpandCheck {
  const cur = levelOf(st);
  if (cur >= 3) return { ok: false, reason: "max" };
  const next = (cur + 1) as RoomLevel;
  const need = levelDef(next).minMembers;
  if (!room || room.hostId !== userId) return { ok: false, reason: "host", need };
  if (room.members.length < need) return { ok: false, reason: "members", need };
  return { ok: true, next };
}

/**
 * Furniture shown in a shared room's decorate palette:
 * 1) 3 shared-room starter free items (sofa, desk, chair)
 * 2) Shared-room shop items (21-item catalog) or retired legacy shared-shop items actually owned by this room.
 *
 * Legacy personal-room IDs that may still exist in older rooms' `st.owned` are excluded from the palette
 * without deleting or mutating stored data; existing legacy placements remain movable/removable via `validateSharedPlacements`.
 */
export const sharedAvailableFurniture = (st: SharedRoomState) => {
  const ownedSharedShop = st.owned.filter((id) => {
    const def = furnitureById(id);
    if (!def || def.limited) return false;
    return SHARED_SHOP_FURNITURE_IDS.has(id) || Boolean(def.retired);
  });
  return Array.from(new Set([...SHARED_STARTER_FREE_FURNITURE, ...ownedSharedShop]));
};

export const countPlaced = (placements: Placement[], id: string) => placements.filter((p) => p.furnitureId === id).length;

/** Validates a placement change: existing rows (even over the cap) are kept; only ADDING beyond the cap or unavailable items fails. */
export function validateSharedPlacements(st: SharedRoomState, next: Placement[]): boolean {
  const avail = new Set(sharedAvailableFurniture(st));
  const ids = new Set(next.map((p) => p.furnitureId));
  for (const id of ids) {
    const before = countPlaced(st.placements, id);
    const after = countPlaced(next, id);
    if (after <= before) continue;
    if (!avail.has(id) || after > sharedLimitOf(id, levelOf(st))) return false;
  }
  return true;
}

/** Shared rooms always looked mint; a room with no saved color keeps that. */
export const SHARED_DEFAULT_COLOR = "mint";

export type SharedRoomEditChangeType = "none" | "color" | "placements" | "both";

/**
 * Compares the decorating-session baseline against the final draft to classify what actually changed.
 * Moving/rotating furniture or switching color and reverting back to the original state resolves to `"none"`.
 */
export function classifySharedEditChange(
  initialPlacements: Placement[],
  nextPlacements: Placement[],
  initialColor?: string | null,
  nextColor?: string | null,
): SharedRoomEditChangeType {
  const placementsChanged = !arePlacementsEqual(initialPlacements, nextPlacements);
  const colorChanged = (initialColor ?? SHARED_DEFAULT_COLOR) !== (nextColor ?? SHARED_DEFAULT_COLOR);
  if (placementsChanged && colorChanged) return "both";
  if (colorChanged) return "color";
  if (placementsChanged) return "placements";
  return "none";
}
