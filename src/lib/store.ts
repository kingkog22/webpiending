import { performDraw, type DrawResult, type GachaPayment, type GachaRecord } from "./gacha";
import {
  claimKey, computeAttendanceStreak, judgeAttendance, settlePending, shiftDateKey,
  type AttendanceRecord, type GrantedItem, type LimitedClaim,
} from "./attendance";
import { LIMITED_REWARDS } from "./limitedRewards";
import { newlyEarned, questProgress, type BadgeId, type BadgeRecord, type MemberDays } from "./quests";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { AnalysisResult, EmotionId } from "./ai/analyzer";
import { DEFAULT_LOOK, type CharacterLook } from "@/components/room/Character";
import {
  SHARED_ATTENDANCE_CLOVERS,
  SHARED_ECONOMY_ENABLED,
  SHARED_FIRST_DIARY_CLOVERS,
  SHARED_MAX_MEMBERS,
  buyFurnitureFor,
  buyThemeFor,
  canExpand,
  defaultSharedState,
  isValidSharedRoomName,
  permsOf,
  shouldGrantAttendanceReward,
  shouldGrantDiaryReward,
  validateSharedPlacements,
  type MemberPerms,
  type SharedRewardRecord,
  type SharedRoomState,
} from "./sharedRoom";
import {
  ECONOMY, ROOM_COLORS, STREAK_REWARDS, TICKET_MILESTONES, diaryCloversForStreak,
  furnitureById, isAvailableTheme, themeById, type Reward, type ThemeId,
} from "./catalog";
import type { RedeemCouponRpcResponse, ServerPersonalDiaryRewardPayload } from "./database.types";

/** Korea Standard Time date key (UTC+9, no DST) — all personal/shared diaries, attendance, and snapshots are dated in KST. */
export const kstDateKey = (d: Date = new Date()) => new Date(d.getTime() + 9 * 3600_000).toISOString().slice(0, 10);
export const dateKey = (d: Date = new Date()) => kstDateKey(d);
const daysAgo = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d;
};
const uid = () => {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
};

export interface Diary {
  id: string;
  date: string; // YYYY-MM-DD (KST)
  createdAt: number;
  updatedAt?: number | null | undefined;
  score: number;
  text: string;
  emotion: EmotionId;
  keywords: string[]; // all suggested
  selectedKeywords: string[];
  summary: string;
  analysisSource: AnalysisResult["source"];
}

/**
 * Returns the single representative keyword for a diary (first element of selectedKeywords).
 * Backward-compatible with legacy diaries that have 0 keywords (returns null) or 2+ keywords (returns the first).
 */
export const getRepresentativeKeyword = (
  diary: Pick<Diary, "selectedKeywords"> | null | undefined,
): string | null => {
  if (!diary || !Array.isArray(diary.selectedKeywords)) return null;
  const first = diary.selectedKeywords.find((k) => typeof k === "string" && k.trim().length > 0);
  return first ? first.trim() : null;
};

/**
 * Returns up to 3 representative keywords for a calendar date cell, ordered from the 3 most recently
 * created diaries on that date (createdAt DESC). Duplicate representative keywords are preserved.
 */
export const getCalendarKeywordsForDate = (diariesOnDate: readonly Diary[]): string[] =>
  [...diariesOnDate]
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 3)
    .map((d) => getRepresentativeKeyword(d))
    .filter((k): k is string => k !== null);

export interface Placement {
  uid: string;
  furnitureId: string;
  x: number;
  z: number;
  rot: number;
  /** height of the surface it rests on (0 = floor) */
  y?: number;
  /** uid of the furniture it rests on, if any */
  on?: string;
}

export interface RoomSnapshot {
  date: string;
  theme: ThemeId;
  placements: Placement[];
  /** Basic room wall/floor color ID saved with this snapshot (optional for legacy snapshot compatibility). */
  basicRoomColor?: string | undefined;
}

export type MemberActivity = "idle" | "walk" | "sit" | "ride" | "jump";

export type SharedRoomSubPage = "room" | "diary" | "shop" | "memories";

export interface Member {
  id: string;
  name: string;
  color: string;
  x: number;
  y?: number;
  z: number;
  rot?: number;
  rotationY?: number;
  pose?: "idle" | "walk" | "sit" | "lie";
  activity?: MemberActivity;
  seatUid?: string | null;
  furnitureId?: string | null;
  seatIndex?: number | null;
  look?: CharacterLook | undefined;
  subPage?: SharedRoomSubPage | undefined;
  isDemo: boolean;
}
export interface SharedRoom {
  id: string;
  name: string;
  code: string;
  hostId: string;
  members: Member[];
  /** creation time — only known for rooms created after quests existed (never guessed) */
  createdAt?: number;
}

export const ME = { id: "me", name: "나", color: "#ffb7c5" };

/** A diary written inside one shared room. Flat, row-like shape so it maps 1:1 to a future DB table. */
export interface SharedDiary {
  id: string;
  roomId: string;
  authorId: string;
  /** display-name snapshot only; identity is always authorId */
  authorName: string;
  date: string; // KST YYYY-MM-DD
  createdAt: number;
  updatedAt: number | null;
  text: string;
  /** first diary of (roomId, authorId, date) — basis for the future 3-clover shared reward; NOT granted yet */
  firstOfDay: boolean;
}
export interface SharedComment {
  id: string;
  diaryId: string;
  roomId: string;
  authorId: string;
  authorName: string;
  createdAt: number;
  updatedAt: number | null;
  text: string;
}

const demoShared = () => {
  const now = Date.now();
  const y = kstDateKey(new Date(now - 86400_000));
  const t = kstDateKey(new Date(now));
  const sharedDiaries: SharedDiary[] = [
    { id: "sd-demo-1", roomId: "r-a", authorId: "u-hana", authorName: "하나", date: y, createdAt: now - 86400_000, updatedAt: null, text: "비밀기지에 쿠션 하나 더 놓고 싶다! 다들 어떤 색이 좋아?", firstOfDay: true },
    { id: "sd-demo-2", roomId: "r-a", authorId: "u-jiho", authorName: "지호", date: t, createdAt: now - 3600_000, updatedAt: null, text: "오늘 급식에 떡볶이 나와서 행복했음 🍢", firstOfDay: true },
    { id: "sd-demo-3", roomId: "r-b", authorId: "u-min", authorName: "민서", date: y, createdAt: now - 80000_000, updatedAt: null, text: "수학 단원평가 끝! 다음 주는 영어 같이 하자.", firstOfDay: true },
  ];
  const sharedComments: SharedComment[] = [
    { id: "sc-demo-1", diaryId: "sd-demo-1", roomId: "r-a", authorId: "u-jiho", authorName: "지호", createdAt: now - 80000_000, updatedAt: null, text: "민트색 어때?" },
  ];
  return { sharedDiaries, sharedComments };
};

const genCode = () => {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from({ length: 6 }, () => chars[Math.floor(Math.random() * chars.length)]).join("");
};

export const FIXED_FURNITURE_IDS = ["bed", "desk", "chair"] as const;
export const isFixedFurniture = (id: string): boolean => (FIXED_FURNITURE_IDS as readonly string[]).includes(id);

export const basePlacements = (): Placement[] => [
  { uid: "p-bed", furnitureId: "bed", x: -2.12, z: -1.7, rot: 0 },
  { uid: "p-desk", furnitureId: "desk", x: 1.6, z: -2.35, rot: 0 },
  { uid: "p-chair", furnitureId: "chair", x: 1.6, z: -1.35, rot: Math.PI },
];
/** desk chair in front of a desk, facing it */
export const chairFor = (desk: Placement): Placement => ({
  uid: "p-chair", furnitureId: "chair", rot: desk.rot + Math.PI,
  x: desk.x + Math.sin(desk.rot) * 1.0, z: desk.z + Math.cos(desk.rot) * 1.0,
});

const SEED_DIARY_TEXTS = new Set([
  "오랜만에 비가 와서 창문 열고 음악을 들었다.",
  "시험 공부 때문에 너무 피곤하다. 졸려…",
  "엄마랑 산책하고 맛있는 국수를 먹었다.",
  "오늘 친구랑 카페에 갔는데 생각보다 너무 재미있었다.",
  "저녁엔 영화 한 편 보고 하루 마무리.",
]);

export const isSeedDiary = (d: Diary): boolean =>
  d.analysisSource === "sample" && SEED_DIARY_TEXTS.has(d.text.trim());

/** Filters diaries eligible for the v9 reward policy (excludes pre-epoch diaries preserved from before the reset). */
export const eligibleDiaries = (diaries: Diary[], rewardEpochAt?: number): Diary[] =>
  rewardEpochAt ? diaries.filter((d) => d.createdAt >= rewardEpochAt && !isSeedDiary(d)) : diaries.filter((d) => !isSeedDiary(d));

export interface LocalDiaryUpdatePatch {
  text: string;
  score: number;
  emotion?: EmotionId | undefined;
  keywords?: string[] | undefined;
  selectedKeywords?: string[] | undefined;
  summary?: string | undefined;
  analysisSource?: AnalysisResult["source"] | undefined;
}

export interface AddDiaryResult {
  diary: Diary;
  earned: number;
  rewards: { days: number; rewards: Reward[] }[];
  ticketRewards?: { count: number; tickets: number }[];
  streak?: number;
  totalDiaryDays?: number;
}

export interface PersonalRoomRemoteState {
  theme: ThemeId;
  ownedThemes: ThemeId[];
  basicRoomColor: string;
  owned: string[];
  placements: Placement[];
  snapshots: Record<string, RoomSnapshot>;
  clovers: number;
  tickets: number;
  fashionTickets: number;
  initialGrantClaimed: boolean;
  diaryRewardDates: string[];
  claimedStreaks: number[];
  claimedTicketMilestones: number[];
  pendingStreakFashion: number[];
  streakTicketPaid: number[];
  redeemedCoupons?: string[];
  attendance: Record<string, AttendanceRecord>;
  limitedClaims: Record<string, LimitedClaim>;
  characterLook: CharacterLook;
  ownedFashion: string[];
  gachaHistory: GachaRecord[];
}

export interface SharedRoomsRemotePayload {
  myDisplayName?: string;
  sharedRooms: SharedRoom[];
  sharedRoomStates: Record<string, SharedRoomState>;
  sharedPerms: Record<string, Record<string, MemberPerms>>;
  sharedDiaries: SharedDiary[];
  sharedComments: SharedComment[];
  sharedBadges: Record<string, Partial<Record<BadgeId, BadgeRecord>>>;
  sharedMemberDays: Record<string, MemberDays>;
}

export interface SharedRoomSyncHandlers {
  onRoomCreated?: (room: SharedRoom, state: SharedRoomState) => void;
  onRoomLeft?: (roomId: string, wasHost: boolean, remainingMembers: number) => void;
  onRoomRenamed?: (roomId: string, name: string) => void;
  onRoomDeleted?: (roomId: string, confirmName: string) => void;
  onHostTransferred?: (roomId: string, newHostId: string) => void;
  onRoomExpanded?: (roomId: string) => void;
  onSharedAttendanceClaimed?: (roomId: string) => void;
  onSharedFurniturePurchased?: (roomId: string, furnitureId: string) => void;
  onRoomStateUpdated?: (
    roomId: string,
    state: SharedRoomState,
    badges?: Partial<Record<BadgeId, BadgeRecord>>,
    memberDays?: MemberDays,
  ) => void;
  onMemberMoved?: (roomId: string, memberId: string, x: number, z: number) => void;
  onMemberPermsUpdated?: (roomId: string, userId: string, perms: MemberPerms) => void;
  onSharedDiaryAdded?: (diary: SharedDiary) => void;
  onSharedDiaryUpdated?: (diary: SharedDiary) => void;
  onSharedDiaryDeleted?: (diaryId: string) => void;
  onSharedCommentAdded?: (comment: SharedComment) => void;
  onSharedCommentUpdated?: (comment: SharedComment) => void;
  onSharedCommentDeleted?: (commentId: string) => void;
}

/** Structured result for personal-room theme purchase (designed to map 1:1 to a future Supabase RPC). */
export type ThemePurchaseResult =
  | { ok: true; themeId: ThemeId; spentTickets: number }
  | {
      ok: false;
      reason: "invalid" | "already_owned" | "insufficient_tickets";
      required: number;
      owned: number;
    };

/** Pure ownership helper for personal themes ("basic" is always owned). */
export const isPersonalThemeOwned = (themeId: ThemeId, ownedThemes: readonly ThemeId[]): boolean =>
  themeId === "basic" || ownedThemes.includes(themeId);

export const COUPON_REWARDS: Record<string, { clovers: number; tickets: number }> = {
  webpiending: { clovers: 10000, tickets: 4 },
};

export const normalizeCouponCode = (rawCode: string): string => rawCode.trim().toLowerCase();

export const COUPON_SUCCESS_MESSAGE =
  "🎉 쿠폰이 적용되었어요! 클로버 10,000개와 테마 선택권 4개를 받았어요.";
export const COUPON_INVALID_MESSAGE = "유효하지 않은 쿠폰 코드예요.";
export const COUPON_ALREADY_REDEEMED_MESSAGE = "이미 사용한 쿠폰이에요.";

export type RedeemCouponResult =
  | {
      ok: true;
      code: string;
      addedClovers: number;
      addedTickets: number;
      clovers: number;
      tickets: number;
      redeemedCoupons: string[];
      message: string;
    }
  | {
      ok: false;
      reason: "invalid_code" | "already_redeemed" | "unauthorized" | "error";
      message: string;
    };

interface State {
  clovers: number;
  tickets: number;
  /** True once the one-time initial 150 clovers + 1 theme ticket have been granted for this account. */
  initialGrantClaimed: boolean;
  /** Timestamp marking when the v9 personal reward policy started; diaries created before this are kept for reading only. */
  rewardEpochAt?: number | undefined;
  /** True once the one-time v14 dev/test personal economy initialization has run. */
  personalEconomyV14Initialized?: boolean | undefined;
  /** Authenticated user ID that owns the currently cached diaries (null when signed out / unlinked). */
  diaryOwnerId?: string | null | undefined;
  /** Authenticated user ID that owns the currently cached personal room & reward state (null when signed out / unlinked). */
  roomOwnerId?: string | null | undefined;
  /** Authenticated user ID that owns the currently cached shared rooms (null when signed out / unlinked). */
  sharedRoomOwnerId?: string | null | undefined;
  diaries: Diary[];
  owned: string[];
  placements: Placement[];
  theme: ThemeId;
  /** themes owned by the personal room (shared rooms will keep their own list) */
  ownedThemes: ThemeId[];
  basicRoomColor: string;
  snapshots: Record<string, RoomSnapshot>;
  claimedStreaks: number[];
  /** Cumulative diary day milestones (7, 14, 21, 28) whose theme ticket was already granted. */
  claimedTicketMilestones: number[];
  /** Dates whose first-diary reward was paid under the active policy (survives diary deletion) */
  diaryRewardDates: string[];
  /** streak achievements whose fashion item is still owed (item not decided yet) — paid exactly once later */
  pendingStreakFashion: number[];
  /** streak tiers whose fashion-ticket reward was paid (incl. converted old pending fashion) — prevents double pay */
  streakTicketPaid: number[];
  /** redeemed promo coupon codes (normalized lowercase, e.g. 'webpiending') — prevents duplicate redemption */
  redeemedCoupons: string[];
  sharedRooms: SharedRoom[];
  pin: string | null;
  /** character looks keyed by user id — one look per user, shared by every room */
  characterLooks: Record<string, CharacterLook>;
  /** fashion item ids the user owns beyond the default ones (future streak rewards) */
  ownedFashion: string[];
  /** shared-room diaries/comments, each row tagged with roomId (never mixed with personal diaries) */
  sharedDiaries: SharedDiary[];
  sharedComments: SharedComment[];
  /** per-room wallet/furniture/themes, keyed by roomId (missing = defaultSharedState) */
  sharedRoomStates: Record<string, SharedRoomState>;
  /** per-room member permissions: roomId -> userId -> perms (host always has both) */
  sharedPerms: Record<string, Record<string, MemberPerms>>;
  /** shared diary reward ledger (dedupe key roomId+userId+KST date) */
  sharedRewards: SharedRewardRecord[];
  /** personal login-attendance records keyed by KST date (independent of diaries) */
  attendance: Record<string, AttendanceRecord>;
  /** personal fashion random-draw tickets (preserved for character gacha) */
  fashionTickets: number;
  /** fashion random-draw history (one row per draw) */
  gachaHistory: GachaRecord[];
  /** shared-room memory badges: roomId -> badgeId -> record (permanent, never removed) */
  sharedBadges: Record<string, Partial<Record<BadgeId, BadgeRecord>>>;
  /** observed member ids per KST date: roomId -> date -> ids (only dates actually seen here) */
  sharedMemberDays: Record<string, MemberDays>;
  // session only
  unlocked: boolean;
  introSeen: boolean;
  hydrated: boolean;
  /** One-time session-only furniture install request from the shop (never persisted to localStorage). */
  pendingInstallId: string | null;

  addDiary: (d: Omit<Diary, "id" | "createdAt"> & { id?: string; createdAt?: number }) => AddDiaryResult;
  /** applies a diary and reward state already committed atomically by the server RPC without double-paying. */
  applyServerDiaryCreation: (diary: Diary, serverReward: ServerPersonalDiaryRewardPayload) => AddDiaryResult;
  /** redeems a coupon code locally (case-insensitive, trimmed) and grants its reward once. */
  redeemCoupon: (rawCode: string) => RedeemCouponResult;
  /** applies a coupon redemption already committed atomically by the server RPC without double-paying. */
  applyServerCouponRedemption: (payload: RedeemCouponRpcResponse) => RedeemCouponResult;
  updateDiaryKeywords: (id: string, kws: string[], allKeywords?: string[]) => void;
  /** edits a diary written today (KST); returns false if the date is not today or validation fails. Never grants rewards or alters createdAt. */
  updateDiary: (id: string, patch: LocalDiaryUpdatePatch) => boolean;
  /** deletes a diary written today (KST) by id (reward ledger diaryRewardDates is preserved to prevent double rewards). */
  deleteDiary: (id: string) => boolean;
  /** replaces cached diaries for the given authenticated user (or clears when switching accounts). */
  setDiariesForUser: (userId: string | null, diaries: Diary[]) => void;
  /** clears cached diaries on logout so previous account's diaries never remain on screen. */
  clearUserDiaries: () => void;
  /** hydrates personal room, theme, furniture placements, streak, and reward state from Supabase for the given user. */
  applyRemotePersonalRoom: (userId: string, remote: PersonalRoomRemoteState) => void;
  /** resets personal room, theme, furniture, streak, and reward cache to initial defaults on logout or account switch. */
  resetPersonalStateForGuest: () => void;
  /** hydrates shared rooms, members, room states, perms, shared diaries/comments, and badges from Supabase. */
  applyRemoteSharedRooms: (userId: string, remote: SharedRoomsRemotePayload) => void;
  /** clears shared-room cache on logout or account switch so previous user's shared rooms never remain on screen. */
  resetSharedStateForGuest: () => void;
  setPlacements: (p: Placement[]) => void;
  buy: (furnitureId: string) => boolean;
  /** Requests a one-time furniture installation transition to the personal room without deducting clovers or mutating placements yet. */
  requestInstallFurniture: (furnitureId: string) => boolean;
  /** Consumes and clears the one-time furniture installation request so refresh or re-entry never duplicates installation. */
  consumePendingInstall: () => string | null;
  /** Purchases an unowned personal theme with theme tickets and applies it atomically (never uses clovers, blocks duplicates/negative balance). */
  purchasePersonalTheme: (t: ThemeId) => ThemePurchaseResult;
  /** Applies an already-owned personal theme at 0 cost (strictly blocks unowned or unavailable themes). */
  applyPersonalTheme: (t: ThemeId) => boolean;
  changeTheme: (t: ThemeId) => boolean;
  setBasicRoomColor: (c: string) => void;
  createSharedRoom: (name: string) => SharedRoom;
  previewRoomByCode: (code: string) => { roomId: string; name: string; code: string; memberCount: number; maxMembers: number; alreadyMember: boolean } | null;
  joinByCode: (code: string) => SharedRoom | null;
  moveMember: (roomId: string, memberId: string, x: number, z: number) => void;
  leaveRoom: (roomId: string) => boolean;
  transferSharedRoomHost: (roomId: string, newHostId: string) => boolean;
  renameSharedRoom: (roomId: string, nextName: string) => boolean;
  deleteSharedRoom: (roomId: string, confirmName: string) => boolean;
  claimSharedRoomAttendance: (roomId: string, dateOverride?: string) => number;
  setMyLook: (look: CharacterLook) => void;
  addSharedDiary: (roomId: string, text: string) => SharedDiary | null;
  updateSharedDiary: (id: string, text: string) => boolean;
  deleteSharedDiary: (id: string) => boolean;
  addSharedComment: (diaryId: string, text: string) => SharedComment | null;
  updateSharedComment: (id: string, text: string) => boolean;
  deleteSharedComment: (id: string) => boolean;
  sharedBuyFurniture: (roomId: string, furnitureId: string) => "ok" | "perm" | "owned" | "funds" | "invalid";
  sharedBuyTheme: (roomId: string, theme: ThemeId) => "ok" | "perm" | "owned" | "funds" | "invalid";
  sharedApplyTheme: (roomId: string, theme: ThemeId) => boolean;
  sharedSetPlacements: (roomId: string, p: Placement[]) => boolean;
  /** free room color for one shared room (decorate perm) */
  sharedSetColor: (roomId: string, colorId: string) => boolean;
  sharedExpand: (roomId: string) => boolean;
  /** host-only (or the local-test toggle for my own perms, flagged localTest) */
  setMemberPerms: (roomId: string, userId: string, perms: Partial<MemberPerms>, localTest?: boolean) => boolean;
  setPin: (pin: string | null) => void;
  unlock: () => void;
  setIntroSeen: () => void;
  resetDemo: () => void;
  /** grants today's (KST) attendance once into the personal wallet; returns the new record or null */
  checkInToday: (dateOverride?: string) => AttendanceRecord | null;
  limitedClaims: Record<string, LimitedClaim>;
  markAttendancePopupSeen: (date: string) => void;
  /** one atomic draw paid with the chosen personal currency only */
  drawFashion: (payment: GachaPayment) => DrawResult;
  /** records today's member list + grants newly completed quest badges; returns new badge ids */
  syncRoomBadges: (roomId: string) => BadgeId[];
  markBadgesNotified: (roomId: string, ids: BadgeId[]) => void;
}

// "Directory" of rooms that exist elsewhere (demo stand-in for a server lookup).
const DEMO_DIRECTORY: SharedRoom[] = [
  {
    id: "dir-1", name: "주말 뜨개 모임", code: "KNIT77", hostId: "u-yuna",
    members: [
      { id: "u-yuna", name: "유나", color: "#b9e4d0", x: -1, z: 0.5, isDemo: true },
      { id: "u-seo", name: "서준", color: "#c6d8fb", x: 1.2, z: 1, isDemo: true },
    ],
  },
];

const initial = () => {
  const placements = basePlacements();
  return {
    clovers: ECONOMY.startClovers,
    tickets: ECONOMY.startTickets,
    initialGrantClaimed: true,
    rewardEpochAt: undefined as number | undefined,
    personalEconomyV14Initialized: true,
    diaryOwnerId: null as string | null,
    roomOwnerId: null as string | null,
    sharedRoomOwnerId: null as string | null,
    diaries: [] as Diary[],
    owned: [...FIXED_FURNITURE_IDS] as string[],
    placements,
    theme: "basic" as ThemeId,
    ownedThemes: ["basic"] as ThemeId[],
    characterLooks: { [ME.id]: DEFAULT_LOOK } as Record<string, CharacterLook>,
    ownedFashion: [] as string[],
    basicRoomColor: "white",
    snapshots: {} as Record<string, RoomSnapshot>,
    claimedStreaks: [] as number[],
    claimedTicketMilestones: [] as number[],
    diaryRewardDates: [] as string[],
    pendingStreakFashion: [] as number[],
    streakTicketPaid: [] as number[],
    redeemedCoupons: [] as string[],
    sharedRooms: [
      {
        id: "r-a", name: "우리 셋 비밀기지", code: "A7K29P", hostId: "me",
        members: [
          { ...ME, x: 0, z: 1, isDemo: false },
          { id: "u-hana", name: "하나", color: "#d9cdf3", x: -1.5, z: -0.5, isDemo: true },
          { id: "u-jiho", name: "지호", color: "#ffe39a", x: 1.6, z: 0, isDemo: true },
        ],
      },
      {
        id: "r-b", name: "스터디 메이트", code: "STDY24", hostId: "u-min",
        members: [
          { ...ME, x: 0.5, z: 1.2, isDemo: false },
          { id: "u-min", name: "민서", color: "#bfe8f5", x: -1, z: 0, isDemo: true },
        ],
      },
    ] as SharedRoom[],
    pin: null as string | null,
    ...demoShared(),
    sharedRoomStates: {} as Record<string, SharedRoomState>,
    sharedPerms: {} as Record<string, Record<string, MemberPerms>>,
    sharedRewards: [] as SharedRewardRecord[],
    attendance: {} as Record<string, AttendanceRecord>,
    fashionTickets: 0,
    gachaHistory: [] as GachaRecord[],
    limitedClaims: {} as Record<string, LimitedClaim>,
    sharedBadges: {} as State["sharedBadges"],
    sharedMemberDays: {} as State["sharedMemberDays"],
  };
};

const defaultStateCache: Record<string, SharedRoomState> = {};
/** stable reference (safe inside zustand selectors); defaults are never mutated, only replaced */
export const sharedStateOf = (s: Pick<State, "sharedRoomStates">, roomId: string): SharedRoomState =>
  s.sharedRoomStates?.[roomId] ?? (defaultStateCache[roomId] ??= defaultSharedState());

export type PersonalSyncScope =
  | "layout"
  | "appearance"
  | "furniture_purchase"
  | "theme_purchase"
  | "attendance"
  | "gacha"
  | "diary_local"
  | "full";

let personalStateSyncListener: ((state: State, scope: PersonalSyncScope) => void) | null = null;
export function registerPersonalStateSync(
  fn: ((state: State, scope: PersonalSyncScope) => void) | null,
): void {
  personalStateSyncListener = fn;
}
function notifyPersonalStateMutated(state: State, scope: PersonalSyncScope = "full"): void {
  if (state.roomOwnerId && personalStateSyncListener) {
    personalStateSyncListener(state, scope);
  }
}

let sharedRoomSyncHandlers: SharedRoomSyncHandlers | null = null;
export function registerSharedRoomSync(handlers: SharedRoomSyncHandlers | null): void {
  sharedRoomSyncHandlers = handlers;
}

/**
 * Caches server-settled AddDiaryResult by diary ID so that if a caller invokes
 * `diaryClient.createDiary()` (which commits & applies server rewards) and then calls
 * `useStore.getState().addDiary({ id: dbRes.data.id, ... })`, the store returns the
 * server-settled result idempotently without duplicating the diary or double-granting rewards.
 */
const settledServerDiaryResults = new Map<string, AddDiaryResult>();

function isValidKstDateKey(raw: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return false;
  const [y, m, d] = raw.split("-").map(Number);
  if (!y || !m || !d) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function computeStreak(
  diaries: Diary[],
  asOf?: string,
  rewardDates?: readonly string[],
): number {
  const limit = asOf ?? dateKey();
  const days = new Set<string>();
  for (const d of diaries) {
    if (typeof d.date === "string" && isValidKstDateKey(d.date) && d.date <= limit) {
      days.add(d.date);
    }
  }
  if (Array.isArray(rewardDates)) {
    for (const rd of rewardDates) {
      if (typeof rd === "string" && isValidKstDateKey(rd) && rd <= limit) {
        days.add(rd);
      }
    }
  }
  let cur = limit;
  if (!asOf && !days.has(cur)) cur = shiftDateKey(cur, -1); // today not yet written — streak still alive if yesterday was written
  let n = 0;
  while (days.has(cur)) {
    n++;
    cur = shiftDateKey(cur, -1);
  }
  return n;
}

export const useStore = create<State>()(
  persist(
    (set, get) => ({
      ...initial(),
      unlocked: false,
      introSeen: false,
      hydrated: false,
      pendingInstallId: null,

      addDiary: (input) => {
        if (input.id && settledServerDiaryResults.has(input.id)) {
          const settled = settledServerDiaryResults.get(input.id)!;
          settledServerDiaryResults.delete(input.id);
          return settled;
        }
        const s = get();
        if (input.id && s.diaries.some((d) => d.id === input.id)) {
          const existing = s.diaries.find((d) => d.id === input.id)!;
          const elig = eligibleDiaries(s.diaries, s.rewardEpochAt);
          return {
            diary: existing,
            earned: 0,
            rewards: [],
            ticketRewards: [],
            streak: computeStreak(elig, existing.date, s.diaryRewardDates),
            totalDiaryDays: (s.diaryRewardDates ?? []).length,
          };
        }
        const now = input.createdAt ?? Date.now();
        const diary: Diary = { ...input, id: input.id ?? uid(), createdAt: now };
        const paid = s.diaryRewardDates ?? [];
        const eligPrev = eligibleDiaries(s.diaries, s.rewardEpochAt);
        const firstToday = !paid.includes(input.date) && !eligPrev.some((d) => d.date === input.date);
        const diaries = [...s.diaries, diary].sort((a, b) => b.createdAt - a.createdAt);
        const eligNext = eligibleDiaries(diaries, s.rewardEpochAt);
        const streak = computeStreak(eligNext, input.date, paid);
        const earned = firstToday ? diaryCloversForStreak(streak) : ECONOMY.extraDiary;

        const claimedStreaks = s.claimedStreaks ?? [];
        const newRewards = firstToday
          ? STREAK_REWARDS.filter((r) => streak >= r.days && !claimedStreaks.includes(r.days))
          : [];

        const nextPaidDates = firstToday ? [...paid, input.date] : paid;
        const totalDiaryDays = nextPaidDates.length;
        const claimedTicketMilestones = s.claimedTicketMilestones ?? [];
        const newTicketMilestones = firstToday
          ? TICKET_MILESTONES.filter((m) => totalDiaryDays >= m.count && !claimedTicketMilestones.includes(m.count))
          : [];

        let clovers = s.clovers + earned;
        let tickets = s.tickets + newTicketMilestones.reduce((acc, m) => acc + m.tickets, 0);
        const fashionTickets = s.fashionTickets ?? 0;
        const streakTicketPaid = [...(s.streakTicketPaid ?? [])];
        const owned = [...s.owned];
        const ownedFashion = [...s.ownedFashion];
        const pendingStreakFashion = [...(s.pendingStreakFashion ?? [])];

        newRewards.forEach((r) =>
          r.rewards.forEach((rw) => {
            if (rw.kind === "clover") clovers += rw.amount;
            if (rw.kind === "ticket") tickets += rw.amount;
            if (rw.kind === "furniture" && !owned.includes(rw.id)) owned.push(rw.id);
          }),
        );

        // 3D room snapshots are completely independent of diary writing and are never created or mutated here.
        set({
          diaries,
          clovers,
          tickets,
          fashionTickets,
          streakTicketPaid,
          owned,
          ownedFashion,
          pendingStreakFashion,
          diaryRewardDates: nextPaidDates,
          claimedStreaks: [...claimedStreaks, ...newRewards.map((r) => r.days)],
          claimedTicketMilestones: [...claimedTicketMilestones, ...newTicketMilestones.map((m) => m.count)],
        });
        notifyPersonalStateMutated(get(), "diary_local");
        return { diary, earned, rewards: newRewards, ticketRewards: newTicketMilestones, streak, totalDiaryDays };
      },
      applyServerDiaryCreation: (diary, serverReward) => {
        const s = get();
        const exists = s.diaries.some((d) => d.id === diary.id);
        const diaries = (
          exists
            ? s.diaries.map((d) => (d.id === diary.id ? diary : d))
            : [...s.diaries, diary]
        ).sort((a, b) => b.createdAt - a.createdAt);

        const milestoneDays = Array.isArray(serverReward.newStreakMilestones)
          ? serverReward.newStreakMilestones
          : [];
        const ticketMilestoneCounts = Array.isArray(serverReward.newTicketMilestones)
          ? serverReward.newTicketMilestones
          : [];

        const rewards = STREAK_REWARDS.filter((r) => milestoneDays.includes(r.days));
        const ticketRewards = TICKET_MILESTONES.filter((m) => ticketMilestoneCounts.includes(m.count));

        set({
          diaries,
          clovers: typeof serverReward.clovers === "number" ? serverReward.clovers : s.clovers,
          tickets: typeof serverReward.tickets === "number" ? serverReward.tickets : s.tickets,
          diaryRewardDates: Array.isArray(serverReward.diaryRewardDates)
            ? serverReward.diaryRewardDates
            : s.diaryRewardDates,
          claimedStreaks: Array.isArray(serverReward.claimedStreaks)
            ? serverReward.claimedStreaks
            : s.claimedStreaks,
          claimedTicketMilestones: Array.isArray(serverReward.claimedTicketMilestones)
            ? serverReward.claimedTicketMilestones
            : s.claimedTicketMilestones,
        });

        const result: AddDiaryResult = {
          diary,
          earned: typeof serverReward.earned === "number" ? serverReward.earned : 0,
          rewards,
          ticketRewards,
          streak: typeof serverReward.streak === "number" ? serverReward.streak : 1,
          totalDiaryDays:
            typeof serverReward.totalDiaryDays === "number"
              ? serverReward.totalDiaryDays
              : (serverReward.diaryRewardDates ?? s.diaryRewardDates).length,
        };
        settledServerDiaryResults.set(diary.id, result);
        return result;
      },
      redeemCoupon: (rawCode) => {
        const code = normalizeCouponCode(typeof rawCode === "string" ? rawCode : "");
        const reward = COUPON_REWARDS[code];
        if (!code || !reward) {
          return {
            ok: false,
            reason: "invalid_code",
            message: COUPON_INVALID_MESSAGE,
          };
        }
        const s = get();
        const redeemed = s.redeemedCoupons ?? [];
        if (redeemed.includes(code)) {
          return {
            ok: false,
            reason: "already_redeemed",
            message: COUPON_ALREADY_REDEEMED_MESSAGE,
          };
        }
        const nextClovers = s.clovers + reward.clovers;
        const nextTickets = s.tickets + reward.tickets;
        const nextRedeemed = [...redeemed, code];
        set({
          clovers: nextClovers,
          tickets: nextTickets,
          redeemedCoupons: nextRedeemed,
        });
        return {
          ok: true,
          code,
          addedClovers: reward.clovers,
          addedTickets: reward.tickets,
          clovers: nextClovers,
          tickets: nextTickets,
          redeemedCoupons: nextRedeemed,
          message: COUPON_SUCCESS_MESSAGE,
        };
      },
      applyServerCouponRedemption: (payload) => {
        const s = get();
        const code = normalizeCouponCode(payload.code ?? "webpiending");
        const nextClovers = typeof payload.clovers === "number" ? payload.clovers : s.clovers;
        const nextTickets = typeof payload.tickets === "number" ? payload.tickets : s.tickets;
        const nextRedeemed = Array.isArray(payload.redeemedCoupons)
          ? Array.from(new Set([...(s.redeemedCoupons ?? []), ...payload.redeemedCoupons]))
          : Array.from(new Set([...(s.redeemedCoupons ?? []), code]));
        set({
          clovers: nextClovers,
          tickets: nextTickets,
          redeemedCoupons: nextRedeemed,
        });
        return {
          ok: true,
          code,
          addedClovers: typeof payload.addedClovers === "number" ? payload.addedClovers : 10000,
          addedTickets: typeof payload.addedTickets === "number" ? payload.addedTickets : 4,
          clovers: nextClovers,
          tickets: nextTickets,
          redeemedCoupons: nextRedeemed,
          message: COUPON_SUCCESS_MESSAGE,
        };
      },
      updateDiary: (id, patch) => {
        const s = get();
        const d = s.diaries.find((x) => x.id === id);
        const trimmedText = patch.text.trim();
        if (!d || d.date !== dateKey() || !trimmedText) return false;
        if (!Number.isInteger(patch.score) || patch.score < 1 || patch.score > 10) return false;

        let nextKeywords = d.keywords;
        let nextSelectedKeywords = d.selectedKeywords;

        if (patch.keywords !== undefined || patch.selectedKeywords !== undefined) {
          const candidateKeywords =
            patch.keywords !== undefined
              ? patch.keywords.map((k) => (typeof k === "string" ? k.trim() : ""))
              : d.keywords.map((k) => (typeof k === "string" ? k.trim() : ""));
          const candidateSelected =
            patch.selectedKeywords !== undefined
              ? patch.selectedKeywords.map((k) => (typeof k === "string" ? k.trim() : ""))
              : d.selectedKeywords.map((k) => (typeof k === "string" ? k.trim() : ""));

          if (
            !Array.isArray(candidateKeywords) ||
            candidateKeywords.length === 0 ||
            candidateKeywords.some((k) => !k)
          ) {
            return false;
          }
          if (
            !Array.isArray(candidateSelected) ||
            candidateSelected.length !== 1 ||
            !candidateSelected[0] ||
            !candidateKeywords.includes(candidateSelected[0])
          ) {
            return false;
          }
          nextKeywords = candidateKeywords;
          nextSelectedKeywords = [candidateSelected[0]];
        }

        const nextEmotion = patch.emotion !== undefined ? patch.emotion : d.emotion;
        const nextSummary = patch.summary !== undefined ? patch.summary : d.summary;
        const nextAnalysisSource =
          patch.analysisSource !== undefined ? patch.analysisSource : d.analysisSource;

        set({
          diaries: s.diaries.map((x) =>
            x.id === id
              ? {
                  ...x,
                  text: trimmedText,
                  score: patch.score,
                  emotion: nextEmotion,
                  keywords: nextKeywords,
                  selectedKeywords: nextSelectedKeywords,
                  summary: nextSummary,
                  analysisSource: nextAnalysisSource,
                  createdAt: x.createdAt,
                  updatedAt: Date.now(),
                }
              : x,
          ),
        });
        return true;
      },
      updateDiaryKeywords: (id, kws, allKeywords) => {
        const s = get();
        const d = s.diaries.find((x) => x.id === id);
        if (!d || d.date !== dateKey()) return;
        if (!Array.isArray(kws) || kws.length !== 1 || typeof kws[0] !== "string" || !kws[0].trim()) return;
        const picked = kws[0].trim();
        const nextKeywords = Array.isArray(allKeywords)
          ? allKeywords.map((k) => (typeof k === "string" ? k.trim() : "")).filter(Boolean).slice(0, 5)
          : d.keywords;
        if (!Array.isArray(nextKeywords) || nextKeywords.length === 0 || !nextKeywords.includes(picked)) return;
        set({
          diaries: s.diaries.map((x) =>
            x.id === id
              ? { ...x, keywords: nextKeywords, selectedKeywords: [picked], createdAt: x.createdAt, updatedAt: Date.now() }
              : x,
          ),
        });
      },
      deleteDiary: (id) => {
        const s = get();
        const d = s.diaries.find((x) => x.id === id);
        if (!d || d.date !== dateKey()) return false;
        settledServerDiaryResults.delete(id);
        set({ diaries: s.diaries.filter((x) => x.id !== id) });
        return true;
      },
      setDiariesForUser: (userId, diaries) =>
        set({
          diaryOwnerId: userId,
          diaries: [...diaries].sort((a, b) => b.createdAt - a.createdAt),
        }),
      clearUserDiaries: () => set({ diaryOwnerId: null, diaries: [] }),
      applyRemotePersonalRoom: (userId, remote) =>
        set((s) => ({
          roomOwnerId: userId,
          theme: remote.theme,
          ownedThemes: remote.ownedThemes,
          basicRoomColor: remote.basicRoomColor,
          owned: remote.owned,
          placements: remote.placements,
          snapshots: remote.snapshots,
          clovers: remote.clovers,
          tickets: remote.tickets,
          fashionTickets: remote.fashionTickets,
          initialGrantClaimed: remote.initialGrantClaimed,
          diaryRewardDates: remote.diaryRewardDates,
          claimedStreaks: remote.claimedStreaks,
          claimedTicketMilestones: remote.claimedTicketMilestones,
          pendingStreakFashion: remote.pendingStreakFashion,
          streakTicketPaid: remote.streakTicketPaid,
          redeemedCoupons: Array.isArray(remote.redeemedCoupons)
            ? remote.redeemedCoupons
            : s.roomOwnerId === userId
              ? (s.redeemedCoupons ?? [])
              : [],
          attendance: remote.attendance,
          limitedClaims: remote.limitedClaims,
          characterLooks: { ...s.characterLooks, [ME.id]: remote.characterLook },
          ownedFashion: remote.ownedFashion,
          gachaHistory: remote.gachaHistory,
        })),
      resetPersonalStateForGuest: () => {
        const init = initial();
        ME.name = "나";
        set((s) => ({
          roomOwnerId: null,
          diaryOwnerId: null,
          sharedRoomOwnerId: null,
          diaries: [],
          clovers: init.clovers,
          tickets: init.tickets,
          fashionTickets: init.fashionTickets,
          initialGrantClaimed: init.initialGrantClaimed,
          owned: init.owned,
          placements: init.placements,
          theme: init.theme,
          ownedThemes: init.ownedThemes,
          basicRoomColor: init.basicRoomColor,
          snapshots: init.snapshots,
          claimedStreaks: init.claimedStreaks,
          claimedTicketMilestones: init.claimedTicketMilestones,
          diaryRewardDates: init.diaryRewardDates,
          pendingStreakFashion: init.pendingStreakFashion,
          streakTicketPaid: init.streakTicketPaid,
          redeemedCoupons: init.redeemedCoupons,
          attendance: init.attendance,
          limitedClaims: init.limitedClaims,
          characterLooks: { ...s.characterLooks, [ME.id]: DEFAULT_LOOK },
          ownedFashion: init.ownedFashion,
          gachaHistory: init.gachaHistory,
          sharedRooms: init.sharedRooms,
          sharedDiaries: init.sharedDiaries,
          sharedComments: init.sharedComments,
          sharedRoomStates: init.sharedRoomStates,
          sharedPerms: init.sharedPerms,
          sharedRewards: init.sharedRewards,
          sharedBadges: init.sharedBadges,
          sharedMemberDays: init.sharedMemberDays,
          pendingInstallId: null,
          unlocked: false,
        }));
      },
      applyRemoteSharedRooms: (userId, remote) => {
        if (remote.myDisplayName) {
          ME.name = remote.myDisplayName;
        }
        set((s) => {
          const isSameUser = s.sharedRoomOwnerId === userId;
          const mergedStates: Record<string, SharedRoomState> = { ...remote.sharedRoomStates };
          if (isSameUser) {
            for (const [roomId, localSt] of Object.entries(s.sharedRoomStates ?? {})) {
              const remSt = mergedStates[roomId];
              if (remSt) {
                const localRev = localSt.layoutRevision ?? 1;
                const remRev = remSt.layoutRevision ?? 1;
                const mergedColor = localSt.color ?? remSt.color;
                mergedStates[roomId] = {
                  ...remSt,
                  clovers: Math.max(remSt.clovers, localSt.clovers),
                  owned: Array.from(new Set([...remSt.owned, ...localSt.owned])),
                  ...(localRev > remRev
                    ? {
                        placements: localSt.placements,
                        ...(mergedColor ? { color: mergedColor } : {}),
                        layoutRevision: localRev,
                      }
                    : {}),
                };
              } else if (s.sharedRooms.some((r) => r.id === roomId)) {
                mergedStates[roomId] = localSt;
              }
            }
          }
          const remoteIds = new Set(remote.sharedRooms.map((r) => r.id));
          const preservedLocalRooms = isSameUser
            ? s.sharedRooms.filter((r) => !remoteIds.has(r.id) && mergedStates[r.id])
            : [];
          const nextCharacterLooks: Record<string, CharacterLook> = { ...s.characterLooks };
          for (const room of remote.sharedRooms) {
            for (const m of room.members) {
              if (m.id !== ME.id && m.look) {
                nextCharacterLooks[m.id] = m.look;
              }
            }
          }
          return {
            sharedRoomOwnerId: userId,
            sharedRooms: [...remote.sharedRooms, ...preservedLocalRooms],
            sharedRoomStates: mergedStates,
            sharedPerms: { ...(isSameUser ? s.sharedPerms : {}), ...remote.sharedPerms },
            sharedDiaries: remote.sharedDiaries,
            sharedComments: remote.sharedComments,
            sharedBadges: { ...(isSameUser ? s.sharedBadges : {}), ...remote.sharedBadges },
            sharedMemberDays: { ...(isSameUser ? s.sharedMemberDays : {}), ...remote.sharedMemberDays },
            characterLooks: nextCharacterLooks,
          };
        });
      },
      resetSharedStateForGuest: () => {
        const init = initial();
        ME.name = "나";
        set({
          sharedRoomOwnerId: null,
          sharedRooms: init.sharedRooms,
          sharedDiaries: init.sharedDiaries,
          sharedComments: init.sharedComments,
          sharedRoomStates: init.sharedRoomStates,
          sharedPerms: init.sharedPerms,
          sharedRewards: init.sharedRewards,
          sharedBadges: init.sharedBadges,
          sharedMemberDays: init.sharedMemberDays,
        });
      },
      setPlacements: (rawPlacements) => {
        const cur = get().placements ?? [];
        const base = basePlacements();
        const seen = new Set<string>();
        const deduped: Placement[] = [];
        for (const p of rawPlacements) {
          if (seen.has(p.furnitureId)) continue; // prevent duplicate placement of the same furnitureId
          seen.add(p.furnitureId);
          deduped.push(p);
        }
        // Essential starter items (bed, desk, chair) must always exist once in the personal room (keep moved/rotated coords)
        const essential: Placement[] = [];
        for (const fid of FIXED_FURNITURE_IDS) {
          const fromNext = deduped.find((p) => p.furnitureId === fid);
          if (fromNext) {
            essential.push(fromNext);
          } else {
            const fromCur = cur.find((p) => p.furnitureId === fid) ?? base.find((p) => p.furnitureId === fid)!;
            essential.push(fromCur);
          }
        }
        const custom = deduped.filter((p) => !isFixedFurniture(p.furnitureId));
        const merged = [...essential, ...custom];
        const validUids = new Set(merged.map((p) => p.uid));
        // If a cushion's host (bed or sofa) was removed or invalid, store the cushion back in inventory
        const placements = merged.filter((p) => {
          if (furnitureById(p.furnitureId)?.kind === "cushion") {
            const host = p.on ? merged.find((h) => h.uid === p.on) : undefined;
            return !!host && (host.furnitureId === "bed" || host.furnitureId === "sofa") && validUids.has(host.uid);
          }
          return true;
        });
        const today = dateKey();
        const s = get();
        set({
          placements,
          snapshots: {
            ...s.snapshots,
            [today]: { date: today, theme: s.theme, placements, basicRoomColor: s.basicRoomColor },
          },
        });
        notifyPersonalStateMutated(get(), "layout");
      },
      buy: (id) => {
        const f = furnitureById(id);
        const s = get();
        if (!f || f.fixed || f.price <= 0 || s.owned.includes(id) || s.clovers < f.price) return false;
        set({ clovers: s.clovers - f.price, owned: [...s.owned, id] });
        notifyPersonalStateMutated(get(), "furniture_purchase");
        return true;
      },
      requestInstallFurniture: (id) => {
        const f = furnitureById(id);
        const s = get();
        if (!f || f.fixed || !s.owned.includes(id) || s.placements.some((p) => p.furnitureId === id)) return false;
        set({ pendingInstallId: id });
        return true;
      },
      consumePendingInstall: () => {
        const id = get().pendingInstallId;
        if (!id) return null;
        set({ pendingInstallId: null });
        return id;
      },
      purchasePersonalTheme: (t) => {
        const s = get();
        const safeTickets = Math.max(0, s.tickets);
        if (!isAvailableTheme(t)) {
          return { ok: false, reason: "invalid", required: 0, owned: safeTickets };
        }
        if (isPersonalThemeOwned(t, s.ownedThemes)) {
          return { ok: false, reason: "already_owned", required: 0, owned: safeTickets };
        }
        const cost = Math.max(0, themeById(t).ticketCost);
        if (safeTickets < cost || s.tickets - cost < 0) {
          return { ok: false, reason: "insufficient_tickets", required: cost, owned: safeTickets };
        }
        const today = dateKey();
        const nextOwnedThemes = Array.from(new Set<ThemeId>(["basic", ...s.ownedThemes, t]));
        // Atomic state update: deduct ticket + grant permanent ownership + apply theme + update today's snapshot
        set({
          tickets: s.tickets - cost,
          ownedThemes: nextOwnedThemes,
          theme: t,
          snapshots: {
            ...s.snapshots,
            [today]: { date: today, theme: t, placements: s.placements, basicRoomColor: s.basicRoomColor },
          },
        });
        notifyPersonalStateMutated(get(), "theme_purchase");
        return { ok: true, themeId: t, spentTickets: cost };
      },
      applyPersonalTheme: (t) => {
        if (!isAvailableTheme(t)) return false;
        const s = get();
        if (!isPersonalThemeOwned(t, s.ownedThemes)) return false;
        if (t === s.theme) return true;
        const today = dateKey();
        set({
          theme: t,
          snapshots: {
            ...s.snapshots,
            [today]: { date: today, theme: t, placements: s.placements, basicRoomColor: s.basicRoomColor },
          },
        });
        notifyPersonalStateMutated(get(), "layout");
        return true;
      },
      changeTheme: (t) => {
        if (!isAvailableTheme(t)) return false;
        const s = get();
        if (isPersonalThemeOwned(t, s.ownedThemes)) {
          return get().applyPersonalTheme(t);
        }
        return get().purchasePersonalTheme(t).ok;
      },
      setBasicRoomColor: (c) => {
        const s = get();
        const today = dateKey();
        set({
          basicRoomColor: c,
          snapshots: {
            ...s.snapshots,
            [today]: { date: today, theme: s.theme, placements: s.placements, basicRoomColor: c },
          },
        });
        notifyPersonalStateMutated(get(), "layout");
      },
      createSharedRoom: (rawName) => {
        const trimmed = rawName.trim().slice(0, 20) || "새 공유룸";
        const room: SharedRoom = { id: uid(), name: trimmed, code: genCode(), hostId: ME.id, members: [{ ...ME, x: 0, z: 0.8, isDemo: false }], createdAt: Date.now() };
        const st = defaultSharedState();
        set((s) => ({
          sharedRooms: [...s.sharedRooms, room],
          sharedRoomStates: { ...s.sharedRoomStates, [room.id]: st },
          sharedPerms: {
            ...s.sharedPerms,
            [room.id]: { [ME.id]: { decorate: true, purchase: true } },
          },
        }));
        if (sharedRoomSyncHandlers?.onRoomCreated) {
          sharedRoomSyncHandlers.onRoomCreated(room, st);
        }
        return room;
      },
      previewRoomByCode: (code) => {
        const c = code.trim().toUpperCase();
        if (!/^[A-Z0-9]{6}$/.test(c)) return null;
        const mine = get().sharedRooms.find((r) => r.code === c);
        if (mine) {
          return {
            roomId: mine.id,
            name: mine.name,
            code: mine.code,
            memberCount: mine.members.length,
            maxMembers: SHARED_MAX_MEMBERS,
            alreadyMember: mine.members.some((m) => m.id === ME.id),
          };
        }
        const found = DEMO_DIRECTORY.find((r) => r.code === c);
        if (!found) return null;
        return {
          roomId: found.id,
          name: found.name,
          code: found.code,
          memberCount: found.members.length,
          maxMembers: SHARED_MAX_MEMBERS,
          alreadyMember: found.members.some((m) => m.id === ME.id),
        };
      },
      joinByCode: (code) => {
        const c = code.trim().toUpperCase();
        const mine = get().sharedRooms.find((r) => r.code === c);
        if (mine) return mine;
        const found = DEMO_DIRECTORY.find((r) => r.code === c);
        if (!found || found.members.length >= SHARED_MAX_MEMBERS) return null;
        const room = { ...found, members: [...found.members, { ...ME, x: 0, z: 1.5, isDemo: false }] };
        set({ sharedRooms: [...get().sharedRooms, room] });
        return room;
      },
      moveMember: (roomId, memberId, x, z) => {
        set({
          sharedRooms: get().sharedRooms.map((r) =>
            r.id !== roomId ? r : { ...r, members: r.members.map((m) => (m.id === memberId ? { ...m, x, z } : m)) },
          ),
        });
        if (get().sharedRoomOwnerId && sharedRoomSyncHandlers?.onMemberMoved) {
          sharedRoomSyncHandlers.onMemberMoved(roomId, memberId, x, z);
        }
      },
      leaveRoom: (roomId) => {
        const s = get();
        const target = s.sharedRooms.find((r) => r.id === roomId);
        if (!target) return false;
        const wasHost = target.hostId === ME.id;
        const remaining = Math.max(0, target.members.length - 1);
        // Host cannot leave while other members remain; must transfer host first.
        if (wasHost && remaining > 0) return false;
        set({ sharedRooms: s.sharedRooms.filter((r) => r.id !== roomId) });
        if (s.sharedRoomOwnerId && sharedRoomSyncHandlers?.onRoomLeft) {
          sharedRoomSyncHandlers.onRoomLeft(roomId, wasHost, remaining);
        }
        return true;
      },
      transferSharedRoomHost: (roomId, newHostId) => {
        const s = get();
        const room = s.sharedRooms.find((r) => r.id === roomId);
        if (!room || room.hostId !== ME.id || newHostId === ME.id || !room.members.some((m) => m.id === newHostId)) {
          return false;
        }
        const roomPerms = { ...(s.sharedPerms?.[roomId] ?? {}) };
        // Previous host retains decorate = true; new host gets decorate = true, purchase = true
        roomPerms[ME.id] = { decorate: true, purchase: false };
        roomPerms[newHostId] = { decorate: true, purchase: true };
        set({
          sharedRooms: s.sharedRooms.map((r) => (r.id === roomId ? { ...r, hostId: newHostId } : r)),
          sharedPerms: { ...s.sharedPerms, [roomId]: roomPerms },
        });
        if (s.sharedRoomOwnerId && sharedRoomSyncHandlers?.onHostTransferred) {
          sharedRoomSyncHandlers.onHostTransferred(roomId, newHostId);
        }
        return true;
      },
      renameSharedRoom: (roomId, nextName) => {
        const s = get();
        const room = s.sharedRooms.find((r) => r.id === roomId);
        const trimmed = nextName.trim();
        if (!room || room.hostId !== ME.id || !isValidSharedRoomName(trimmed)) return false;
        set({
          sharedRooms: s.sharedRooms.map((r) => (r.id === roomId ? { ...r, name: trimmed } : r)),
        });
        if (s.sharedRoomOwnerId && sharedRoomSyncHandlers?.onRoomRenamed) {
          sharedRoomSyncHandlers.onRoomRenamed(roomId, trimmed);
        }
        return true;
      },
      deleteSharedRoom: (roomId, confirmName) => {
        const s = get();
        const room = s.sharedRooms.find((r) => r.id === roomId);
        if (!room || room.hostId !== ME.id || confirmName.trim() !== room.name) return false;
        const nextStates = { ...s.sharedRoomStates };
        delete nextStates[roomId];
        const nextPerms = { ...s.sharedPerms };
        delete nextPerms[roomId];
        set({
          sharedRooms: s.sharedRooms.filter((r) => r.id !== roomId),
          sharedRoomStates: nextStates,
          sharedPerms: nextPerms,
          sharedDiaries: s.sharedDiaries.filter((d) => d.roomId !== roomId),
          sharedComments: s.sharedComments.filter((c) => c.roomId !== roomId),
        });
        if (s.sharedRoomOwnerId && sharedRoomSyncHandlers?.onRoomDeleted) {
          sharedRoomSyncHandlers.onRoomDeleted(roomId, room.name);
        }
        return true;
      },
      claimSharedRoomAttendance: (roomId, dateOverride) => {
        if (!SHARED_ECONOMY_ENABLED) return 0;
        const s = get();
        const room = s.sharedRooms.find((r) => r.id === roomId);
        if (!room || !room.members.some((m) => m.id === ME.id)) return 0;
        const date = dateOverride ?? kstDateKey();
        if (!shouldGrantAttendanceReward(s.sharedRewards ?? [], roomId, ME.id, date)) {
          if (s.sharedRoomOwnerId && sharedRoomSyncHandlers?.onSharedAttendanceClaimed) {
            sharedRoomSyncHandlers.onSharedAttendanceClaimed(roomId);
          }
          return 0;
        }
        const st = sharedStateOf(s, roomId);
        set({
          sharedRewards: [
            ...(s.sharedRewards ?? []),
            {
              roomId,
              userId: ME.id,
              date,
              diaryId: `attendance:${date}`,
              amount: SHARED_ATTENDANCE_CLOVERS,
              at: Date.now(),
              type: "attendance",
            },
          ],
          sharedRoomStates: {
            ...s.sharedRoomStates,
            [roomId]: { ...st, clovers: st.clovers + SHARED_ATTENDANCE_CLOVERS },
          },
        });
        if (s.sharedRoomOwnerId && sharedRoomSyncHandlers?.onSharedAttendanceClaimed) {
          sharedRoomSyncHandlers.onSharedAttendanceClaimed(roomId);
        }
        return SHARED_ATTENDANCE_CLOVERS;
      },
      sharedBuyFurniture: (roomId, fid) => {
        if (!SHARED_ECONOMY_ENABLED) return "invalid";
        const s = get();
        const room = s.sharedRooms.find((r) => r.id === roomId);
        const r = buyFurnitureFor(sharedStateOf(s, roomId), permsOf(room, s.sharedPerms?.[roomId], ME.id), fid);
        if (!r.ok) return r.reason;
        set({ sharedRoomStates: { ...s.sharedRoomStates, [roomId]: r.state } });
        if (s.sharedRoomOwnerId && sharedRoomSyncHandlers?.onSharedFurniturePurchased) {
          sharedRoomSyncHandlers.onSharedFurniturePurchased(roomId, fid);
        }
        return "ok";
      },
      sharedBuyTheme: (roomId, t) => {
        if (!SHARED_ECONOMY_ENABLED) return "invalid";
        const s = get();
        const room = s.sharedRooms.find((r) => r.id === roomId);
        const r = buyThemeFor(sharedStateOf(s, roomId), permsOf(room, s.sharedPerms?.[roomId], ME.id), t);
        if (!r.ok) return r.reason;
        set({ sharedRoomStates: { ...s.sharedRoomStates, [roomId]: r.state } });
        return "ok";
      },
      sharedApplyTheme: (roomId, t) => {
        if (!SHARED_ECONOMY_ENABLED) return false; // special themes are off in shared rooms; saved theme ids stay
        const s = get();
        const room = s.sharedRooms.find((r) => r.id === roomId);
        const st = sharedStateOf(s, roomId);
        if (!permsOf(room, s.sharedPerms?.[roomId], ME.id).decorate || !st.ownedThemes.includes(t)) return false;
        set({ sharedRoomStates: { ...s.sharedRoomStates, [roomId]: { ...st, theme: t } } }); // placements untouched
        return true;
      },
      sharedSetPlacements: (roomId, placements) => {
        const s = get();
        const room = s.sharedRooms.find((r) => r.id === roomId);
        const st = sharedStateOf(s, roomId);
        if (!permsOf(room, s.sharedPerms?.[roomId], ME.id).decorate) return false;
        if (!validateSharedPlacements(st, placements)) return false;
        const nextSt = { ...st, placements };
        set({ sharedRoomStates: { ...s.sharedRoomStates, [roomId]: nextSt } });
        if (s.sharedRoomOwnerId && sharedRoomSyncHandlers?.onRoomStateUpdated) {
          sharedRoomSyncHandlers.onRoomStateUpdated(roomId, nextSt, s.sharedBadges?.[roomId], s.sharedMemberDays?.[roomId]);
        }
        return true;
      },
      sharedExpand: (roomId) => {
        const s = get();
        const room = s.sharedRooms.find((r) => r.id === roomId);
        const st = sharedStateOf(s, roomId);
        const c = canExpand(room, st, ME.id);
        if (!c.ok) return false;
        const nextSt = { ...st, level: c.next };
        set({ sharedRoomStates: { ...s.sharedRoomStates, [roomId]: nextSt } }); // wallet & placements untouched
        if (s.sharedRoomOwnerId) {
          if (sharedRoomSyncHandlers?.onRoomExpanded) {
            sharedRoomSyncHandlers.onRoomExpanded(roomId);
          } else if (sharedRoomSyncHandlers?.onRoomStateUpdated) {
            sharedRoomSyncHandlers.onRoomStateUpdated(roomId, nextSt, s.sharedBadges?.[roomId], s.sharedMemberDays?.[roomId]);
          }
        }
        return true;
      },
      sharedSetColor: (roomId, colorId) => {
        const s = get();
        const room = s.sharedRooms.find((r) => r.id === roomId);
        if (!permsOf(room, s.sharedPerms?.[roomId], ME.id).decorate || !ROOM_COLORS.some((c) => c.id === colorId)) return false;
        const st = sharedStateOf(s, roomId);
        const nextSt = { ...st, color: colorId };
        set({ sharedRoomStates: { ...s.sharedRoomStates, [roomId]: nextSt } });
        if (s.sharedRoomOwnerId && sharedRoomSyncHandlers?.onRoomStateUpdated) {
          sharedRoomSyncHandlers.onRoomStateUpdated(roomId, nextSt, s.sharedBadges?.[roomId], s.sharedMemberDays?.[roomId]);
        }
        return true;
      },
      setMemberPerms: (roomId, userId, perms, localTest) => {
        const s = get();
        const room = s.sharedRooms.find((r) => r.id === roomId);
        if (!room || room.hostId === userId || !room.members.some((m) => m.id === userId)) return false;
        const isHost = room.hostId === ME.id;
        if (!isHost && !(localTest && userId === ME.id)) return false;
        const roomPerms = s.sharedPerms?.[roomId] ?? {};
        const cur = roomPerms[userId] ?? { decorate: false, purchase: false };
        const nextPerms = { ...cur, ...perms };
        set({ sharedPerms: { ...s.sharedPerms, [roomId]: { ...roomPerms, [userId]: nextPerms } } });
        if (s.sharedRoomOwnerId && !localTest && sharedRoomSyncHandlers?.onMemberPermsUpdated) {
          sharedRoomSyncHandlers.onMemberPermsUpdated(roomId, userId, nextPerms);
        }
        return true;
      },
      setPin: (pin) => set({ pin, unlocked: true }),
      setMyLook: (look) => {
        set((s) => ({ characterLooks: { ...s.characterLooks, [ME.id]: look } }));
        notifyPersonalStateMutated(get(), "appearance");
      },
      addSharedDiary: (roomId, text) => {
        const s = get();
        const room = s.sharedRooms.find((r) => r.id === roomId);
        const body = text.trim();
        if (!room || !body || !room.members.some((m) => m.id === ME.id)) return null;
        const date = kstDateKey();
        const firstOfDay = !s.sharedDiaries.some((d) => d.roomId === roomId && d.authorId === ME.id && d.date === date);
        const diary: SharedDiary = { id: uid(), roomId, authorId: ME.id, authorName: ME.name, date, createdAt: Date.now(), updatedAt: null, text: body, firstOfDay };
        const grant = shouldGrantDiaryReward(s.sharedRewards ?? [], s.sharedDiaries, roomId, ME.id, date);
        if (!grant || !SHARED_ECONOMY_ENABLED) {
          set({ sharedDiaries: [...s.sharedDiaries, diary] });
          if (s.sharedRoomOwnerId && sharedRoomSyncHandlers?.onSharedDiaryAdded) {
            sharedRoomSyncHandlers.onSharedDiaryAdded(diary);
          }
          return diary;
        }
        const st = sharedStateOf(s, roomId);
        set({
          sharedDiaries: [...s.sharedDiaries, diary],
          sharedRewards: [...(s.sharedRewards ?? []), { roomId, userId: ME.id, date, diaryId: diary.id, amount: SHARED_FIRST_DIARY_CLOVERS, at: Date.now(), type: "first_diary" }],
          sharedRoomStates: { ...s.sharedRoomStates, [roomId]: { ...st, clovers: st.clovers + SHARED_FIRST_DIARY_CLOVERS } },
        });
        if (s.sharedRoomOwnerId && sharedRoomSyncHandlers?.onSharedDiaryAdded) {
          sharedRoomSyncHandlers.onSharedDiaryAdded(diary);
        }
        return diary;
      },
      updateSharedDiary: (id, text) => {
        const s = get();
        const d = s.sharedDiaries.find((x) => x.id === id);
        const body = text.trim();
        if (!d || !body || d.authorId !== ME.id || d.date !== kstDateKey()) return false;
        const updated: SharedDiary = { ...d, text: body, updatedAt: Date.now() };
        set({ sharedDiaries: s.sharedDiaries.map((x) => (x.id === id ? updated : x)) });
        if (s.sharedRoomOwnerId && sharedRoomSyncHandlers?.onSharedDiaryUpdated) {
          sharedRoomSyncHandlers.onSharedDiaryUpdated(updated);
        }
        return true;
      },
      deleteSharedDiary: (id) => {
        const s = get();
        const d = s.sharedDiaries.find((x) => x.id === id);
        if (!d || d.authorId !== ME.id || d.date !== kstDateKey()) return false;
        set({
          sharedDiaries: s.sharedDiaries.filter((x) => x.id !== id),
          sharedComments: s.sharedComments.filter((c) => c.diaryId !== id),
        });
        if (s.sharedRoomOwnerId && sharedRoomSyncHandlers?.onSharedDiaryDeleted) {
          sharedRoomSyncHandlers.onSharedDiaryDeleted(id);
        }
        return true;
      },
      addSharedComment: (diaryId, text) => {
        const s = get();
        const d = s.sharedDiaries.find((x) => x.id === diaryId);
        const body = text.trim();
        const room = d && s.sharedRooms.find((r) => r.id === d.roomId);
        if (!d || !room || !body || !room.members.some((m) => m.id === ME.id)) return null;
        const c: SharedComment = { id: uid(), diaryId, roomId: d.roomId, authorId: ME.id, authorName: ME.name, createdAt: Date.now(), updatedAt: null, text: body };
        set({ sharedComments: [...s.sharedComments, c] });
        if (s.sharedRoomOwnerId && sharedRoomSyncHandlers?.onSharedCommentAdded) {
          sharedRoomSyncHandlers.onSharedCommentAdded(c);
        }
        return c;
      },
      updateSharedComment: (id, text) => {
        const s = get();
        const c = s.sharedComments.find((x) => x.id === id);
        const body = text.trim();
        if (!c || !body || c.authorId !== ME.id) return false;
        const updated: SharedComment = { ...c, text: body, updatedAt: Date.now() };
        set({ sharedComments: s.sharedComments.map((x) => (x.id === id ? updated : x)) });
        if (s.sharedRoomOwnerId && sharedRoomSyncHandlers?.onSharedCommentUpdated) {
          sharedRoomSyncHandlers.onSharedCommentUpdated(updated);
        }
        return true;
      },
      deleteSharedComment: (id) => {
        const s = get();
        const c = s.sharedComments.find((x) => x.id === id);
        if (!c || c.authorId !== ME.id) return false;
        set({ sharedComments: s.sharedComments.filter((x) => x.id !== id) });
        if (s.sharedRoomOwnerId && sharedRoomSyncHandlers?.onSharedCommentDeleted) {
          sharedRoomSyncHandlers.onSharedCommentDeleted(id);
        }
        return true;
      },
      unlock: () => set({ unlocked: true }),
      setIntroSeen: () => set({ introSeen: true }),
      checkInToday: (dateOverride?: string) => {
        const s = get();
        let attendance = { ...(s.attendance ?? {}) }, claims = { ...(s.limitedClaims ?? {}) };
        let tickets = s.tickets, fashionTickets = s.fashionTickets ?? 0, owned = s.owned, ownedFashion = s.ownedFashion ?? [], clovers = s.clovers;
        let initialGrantClaimed = s.initialGrantClaimed ?? true;
        if (!initialGrantClaimed) {
          clovers += ECONOMY.startClovers;
          tickets += ECONOMY.startTickets;
          initialGrantClaimed = true;
        }
        const now = Date.now();
        const give = (date: string, g: GrantedItem) => {
          if (g.kind === "themeTickets") tickets += g.amount;
          if (g.kind === "fashionTickets") fashionTickets += g.amount;
          if (g.kind === "limitedFurniture" || g.kind === "limitedFashion") {
            if (g.rewardId) { const k = claimKey(date, g.rewardId); if (claims[k]) return false; claims = { ...claims, [k]: { rewardId: g.rewardId, date, itemId: g.id, at: now } }; }
            if (g.kind === "limitedFurniture" && !owned.includes(g.id)) owned = [...owned, g.id];
            if (g.kind === "limitedFashion" && !ownedFashion.includes(g.id)) ownedFashion = [...ownedFashion, g.id];
          }
          return true;
        };
        // late payment for past attended dates whose item is now ready (no clovers)
        for (const { date, grant } of settlePending(attendance, claims, LIMITED_REWARDS)) {
          const r = attendance[date]!;
          if (give(date, grant)) attendance[date] = { ...r, granted: [...r.granted, grant], pending: undefined, pendingRewardId: undefined };
        }
        const targetDate = dateOverride ?? kstDateKey();
        const rec = judgeAttendance(attendance, targetDate, now);
        if (rec) {
          rec.granted = rec.granted.filter((g) => give(rec.date, g));
          attendance[rec.date] = rec;
          clovers += rec.clovers;
        }
        set({ attendance, limitedClaims: claims, clovers, tickets, fashionTickets, owned, ownedFashion, initialGrantClaimed });
        notifyPersonalStateMutated(get(), "attendance");
        return rec;
      },
      markAttendancePopupSeen: (date) => {
        const r = get().attendance?.[date];
        if (r && !r.popupSeen) {
          set({ attendance: { ...get().attendance, [date]: { ...r, popupSeen: true } } });
          notifyPersonalStateMutated(get(), "attendance");
        }
      },
      drawFashion: (payment) => {
        const s = get();
        const r = performDraw({ clovers: s.clovers, fashionTickets: s.fashionTickets ?? 0, ownedFashion: s.ownedFashion ?? [] }, payment);
        if (r.ok) {
          set({ ...r.next, gachaHistory: [...(s.gachaHistory ?? []), r.record] });
          notifyPersonalStateMutated(get(), "gacha");
        }
        return r;
      },
      syncRoomBadges: (roomId) => {
        const s = get();
        const room = s.sharedRooms.find((r) => r.id === roomId);
        if (!room) return [];
        const today = kstDateKey();
        const days = { ...(s.sharedMemberDays?.[roomId] ?? {}) };
        const ids = room.members.map((m) => m.id);
        const prev = days[today] ?? [];
        days[today] = Array.from(new Set([...prev, ...ids])); // anyone seen as a member today counts for today
        const memberChanged = days[today].length !== prev.length;
        const progress = questProgress({
          diaries: s.sharedDiaries.filter((d) => d.roomId === roomId),
          comments: s.sharedComments.filter((c) => c.roomId === roomId),
          memberDays: days,
          createdDate: room.createdAt ? kstDateKey(new Date(room.createdAt)) : undefined,
          level: sharedStateOf(s, roomId).level ?? 1,
          today,
        });
        const earned = s.sharedBadges?.[roomId] ?? {};
        const add = newlyEarned(progress, earned);
        if (!add.length && !memberChanged) return [];
        const now = Date.now();
        const nextEarned = { ...earned };
        add.forEach((id) => (nextEarned[id] = { at: now, date: today, notified: false }));
        set({
          sharedMemberDays: { ...s.sharedMemberDays, [roomId]: days },
          sharedBadges: add.length ? { ...s.sharedBadges, [roomId]: nextEarned } : s.sharedBadges,
        });
        if (s.sharedRoomOwnerId && sharedRoomSyncHandlers?.onRoomStateUpdated) {
          sharedRoomSyncHandlers.onRoomStateUpdated(roomId, sharedStateOf(get(), roomId), nextEarned, days);
        }
        return add;
      },
      markBadgesNotified: (roomId, ids) => {
        const s = get();
        const cur = s.sharedBadges?.[roomId];
        if (!cur) return;
        const next = { ...cur };
        ids.forEach((id) => { const b = next[id]; if (b) next[id] = { ...b, notified: true }; });
        set({ sharedBadges: { ...s.sharedBadges, [roomId]: next } });
        if (s.sharedRoomOwnerId && sharedRoomSyncHandlers?.onRoomStateUpdated) {
          sharedRoomSyncHandlers.onRoomStateUpdated(roomId, sharedStateOf(get(), roomId), next, s.sharedMemberDays?.[roomId]);
        }
      },
      resetDemo: () => {
        settledServerDiaryResults.clear();
        set({ ...initial(), claimedStreaks: [], claimedTicketMilestones: [], pendingInstallId: null });
      },
    }),
    {
      name: "webpiending-v1",
      skipHydration: true,
      version: 16,
      // v0 → v1: themes become permanently owned; the free theme and the currently applied one count as owned.
      migrate: (persisted, version) => {
        const st = (persisted ?? {}) as Partial<State>;
        if (version < 1) st.ownedThemes = Array.from(new Set<ThemeId>(["basic", st.theme ?? "basic"]));
        // v1 → v2: add per-user character looks + fashion ownership (existing data untouched)
        if (version < 2) {
          st.characterLooks = st.characterLooks ?? { [ME.id]: DEFAULT_LOOK };
          st.ownedFashion = st.ownedFashion ?? [];
        }
        // v2 → v3: shared-room diaries/comments (demo rows added, existing data untouched)
        if (version < 3) {
          const demo = demoShared();
          st.sharedDiaries = st.sharedDiaries ?? demo.sharedDiaries;
          st.sharedComments = st.sharedComments ?? demo.sharedComments;
        }
        // v3 → v4: shared-room wallets/furniture/themes/perms/reward ledger (rooms fall back to defaults lazily)
        if (version < 4) {
          st.sharedRoomStates = st.sharedRoomStates ?? {};
          st.sharedPerms = st.sharedPerms ?? {};
          st.sharedRewards = st.sharedRewards ?? [];
        }
        // v4 → v5: personal desk chair (owned once; placed once in front of the desk, never duplicated)
        if (version < 5) {
          st.owned = st.owned ?? [];
          if (!st.owned.includes("chair")) st.owned = [...st.owned, "chair"];
          const pl = st.placements ?? [];
          const desk = pl.find((p) => p.furnitureId === "desk");
          if (desk && !pl.some((p) => p.furnitureId === "chair")) st.placements = [...pl, chairFor(desk)];
        }
        // v5 → v6: retire only the surprised expression, preserving every user's other fields.
        if (version < 6 && st.characterLooks) {
          st.characterLooks = Object.fromEntries(Object.entries(st.characterLooks).map(([id, look]) => [
            id, (look.expression as string) === "surprised" ? { ...look, expression: "default" as const } : look,
          ]));
        }
        // v6 → v7: attendance records + fashion draw tickets (new fields only)
        if (version < 7) {
          st.attendance = st.attendance ?? {};
          st.fashionTickets = st.fashionTickets ?? 0;
        }
        // v7 → v8: first-diary reward ledger seeded from existing diary dates; claimedStreaks kept as-is (no retroactive pay)
        if (version < 8) {
          st.diaryRewardDates = st.diaryRewardDates ?? Array.from(new Set((st.diaries ?? []).map((d) => d.date)));
          st.pendingStreakFashion = st.pendingStreakFashion ?? [];
        }
        // v8 → v9: 털모자 is no longer a default item; existing users keep it as owned (nothing removed)
        if (version < 9) {
          const of = st.ownedFashion ?? [];
          st.ownedFashion = of.includes("hat:beanie") ? of : [...of, "hat:beanie"];
        }
        // v9 → v10: fashion draw history (new field only)
        if (version < 10) st.gachaHistory = st.gachaHistory ?? [];
        // v10 → v11: limited-reward payment ledger (new field only)
        if (version < 11) st.limitedClaims = st.limitedClaims ?? {};
        // v11 → v12: 7-day streak fashion item replaced by 1 fashion ticket. Only an explicit unpaid 7-day record converts (no guessing).
        if (version < 12) {
          const paid = st.streakTicketPaid ?? [];
          const pend = st.pendingStreakFashion ?? [];
          if (pend.includes(7) && (st.claimedStreaks ?? []).includes(7) && !paid.includes(7)) {
            st.fashionTickets = (st.fashionTickets ?? 0) + 1;
            st.streakTicketPaid = [...paid, 7];
          } else st.streakTicketPaid = paid;
          st.pendingStreakFashion = pend.filter((d) => d !== 7);
        }
        // v12 → v13: shared-room badges + observed member days (new fields only; no past history guessed)
        if (version < 13) {
          st.sharedBadges = st.sharedBadges ?? {};
          st.sharedMemberDays = st.sharedMemberDays ?? {};
        }
        // v13 → v14: one-time transition to the v9 personal-room economy & 19-furniture system.
        // Preserves character/fashion/fashionTickets, shared rooms/quests/badges, personal theme/PIN, limited items, and user-written diary texts.
        if (version < 14 && !st.personalEconomyV14Initialized) {
          try {
            if (typeof window !== "undefined" && window.localStorage && !window.localStorage.getItem("webpiending-v1-backup-v13")) {
              window.localStorage.setItem(
                "webpiending-v1-backup-v13",
                JSON.stringify({ backedUpAt: Date.now(), fromVersion: version, state: persisted }),
              );
            }
          } catch {
            // ignore storage quota errors on backup
          }
          const limitedOwned = (st.owned ?? []).filter((id) => furnitureById(id)?.limited);
          const userDiaries = (st.diaries ?? []).filter((d) => !isSeedDiary(d));
          const userDates = new Set(userDiaries.map((d) => d.date));
          const preservedSnapshots: Record<string, RoomSnapshot> = {};
          for (const [k, snap] of Object.entries(st.snapshots ?? {})) {
            if (userDates.has(k)) preservedSnapshots[k] = snap;
          }
          st.clovers = ECONOMY.startClovers;
          st.tickets = ECONOMY.startTickets;
          st.initialGrantClaimed = true;
          st.rewardEpochAt = Date.now() + 1;
          st.personalEconomyV14Initialized = true;
          st.owned = Array.from(new Set([...FIXED_FURNITURE_IDS, ...limitedOwned]));
          st.placements = basePlacements();
          st.diaries = userDiaries;
          st.snapshots = preservedSnapshots;
          st.attendance = {};
          st.diaryRewardDates = [];
          st.claimedStreaks = [];
          st.claimedTicketMilestones = [];
          st.pendingStreakFashion = [];
        }
        // v14 → v15: retire witch/princess/christmas from active personal room theme selection.
        // Safely switches active theme to "basic" if a retired theme was applied; preserves ownedThemes history, snapshots, wallet, and furniture untouched.
        if (version < 15) {
          if (!isAvailableTheme(st.theme)) {
            st.theme = "basic";
          }
          st.ownedThemes = Array.from(new Set<ThemeId>(["basic", ...(st.ownedThemes ?? [])]));
        }
        // v15 → v16: redeemed coupons ledger (new field only; existing data untouched)
        if (version < 16) {
          st.redeemedCoupons = Array.isArray(st.redeemedCoupons) ? st.redeemedCoupons : [];
        }
        return st as State;
      },
      partialize: ({ unlocked, introSeen, hydrated, pendingInstallId, ...rest }) => rest as unknown as State,
    },
  ),
);

export const useStreak = () =>
  useStore((s) => computeStreak(eligibleDiaries(s.diaries, s.rewardEpochAt), undefined, s.diaryRewardDates));
export const useAttendanceStreak = () => useStore((s) => computeAttendanceStreak(s.attendance ?? {}, kstDateKey()));
export const useTotalDiaryDays = () => useStore((s) => (s.diaryRewardDates ?? []).length);

/**
 * Returns the saved 3D room snapshot for the exact date, or null if no snapshot was saved on that date.
 * Never substitutes another date's snapshot or the live room for a past date without a saved snapshot.
 */
export function snapshotFor(date: string, snapshots: Record<string, RoomSnapshot>): RoomSnapshot | null {
  return snapshots[date] ?? null;
}

/** the signed-in user's look (stable reference; merge with DEFAULT_LOOK at render) */
export const useMyLook = (): CharacterLook => useStore((s) => s.characterLooks?.[ME.id] ?? DEFAULT_LOOK);
