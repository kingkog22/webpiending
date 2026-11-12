import { performDraw, type DrawResult, type GachaPayment, type GachaRecord } from "./gacha";
import { claimKey, judgeAttendance, settlePending, type AttendanceRecord, type GrantedItem, type LimitedClaim } from "./attendance";
import { LIMITED_REWARDS } from "./limitedRewards";
import { newlyEarned, questProgress, type BadgeId, type BadgeRecord, type MemberDays } from "./quests";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { AnalysisResult, EmotionId } from "./ai/analyzer";
import { DEFAULT_LOOK, type CharacterLook } from "@/components/room/Character";
import {
  SHARED_ECONOMY_ENABLED, SHARED_FIRST_DIARY_CLOVERS, buyFurnitureFor, validateSharedPlacements, buyThemeFor, defaultSharedState, permsOf, shouldGrantDiaryReward,
  type MemberPerms, type SharedRewardRecord, type SharedRoomState,
  canExpand,
} from "./sharedRoom";
import { ECONOMY, ROOM_COLORS, STREAK_REWARDS, furnitureById, themeById, type Reward, type ThemeId } from "./catalog";

export const dateKey = (d: Date = new Date()) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};
const daysAgo = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d;
};
const uid = () => Math.random().toString(36).slice(2, 10);

export interface Diary {
  id: string;
  date: string; // YYYY-MM-DD
  createdAt: number;
  score: number;
  text: string;
  emotion: EmotionId;
  keywords: string[]; // all suggested
  selectedKeywords: string[];
  summary: string;
  analysisSource: AnalysisResult["source"];
}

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
}

export interface Member {
  id: string;
  name: string;
  color: string;
  x: number;
  z: number;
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

/** Korea Standard Time date key (UTC+9, no DST) — shared-room diaries are dated in KST. */
export const kstDateKey = (d: Date = new Date()) => new Date(d.getTime() + 9 * 3600_000).toISOString().slice(0, 10);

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

const basePlacements = (): Placement[] => [
  { uid: "p-bed", furnitureId: "bed", x: -2.12, z: -1.7, rot: 0 },
  { uid: "p-desk", furnitureId: "desk", x: 1.6, z: -2.35, rot: 0 },
  { uid: "p-chair", furnitureId: "chair", x: 1.6, z: -1.35, rot: Math.PI },
];
/** desk chair in front of a desk, facing it */
export const chairFor = (desk: Placement): Placement => ({
  uid: "p-chair", furnitureId: "chair", rot: desk.rot + Math.PI,
  x: desk.x + Math.sin(desk.rot) * 1.0, z: desk.z + Math.cos(desk.rot) * 1.0,
});

function seed() {
  const placements1 = [...basePlacements(), { uid: "p-shelf", furnitureId: "bookshelf", x: -0.4, z: -2.55, rot: 0 }];
  const placements2 = [...placements1, { uid: "p-rug", furnitureId: "rug", x: 0.3, z: 0.6, rot: 0 }];
  const d = (n: number, h: number, score: number, text: string, emotion: EmotionId, kw: string[], sel: string[], summary: string): Diary => {
    const date = daysAgo(n);
    date.setHours(h, 0, 0, 0);
    return { id: uid(), date: dateKey(date), createdAt: date.getTime(), score, text, emotion, keywords: kw, selectedKeywords: sel, summary, analysisSource: "sample" };
  };
  const diaries: Diary[] = [
    d(9, 21, 6, "오랜만에 비가 와서 창문 열고 음악을 들었다.", "calm", ["비", "음악"], ["비", "음악"], "잔잔하고 편안한 마음이 느껴져요."),
    d(5, 23, 3, "시험 공부 때문에 너무 피곤하다. 졸려…", "tired", ["시험", "공부", "피곤함", "졸림"], ["시험", "피곤함"], "많이 지친 하루였어요. 푹 쉬어요."),
    d(2, 13, 8, "엄마랑 산책하고 맛있는 국수를 먹었다.", "calm", ["가족", "산책", "맛집"], ["가족", "산책", "맛집"], "잔잔하고 편안한 마음이 느껴져요."),
    d(1, 10, 9, "오늘 친구랑 카페에 갔는데 생각보다 너무 재미있었다.", "joy", ["친구", "카페", "즐거움"], ["친구", "카페"], "즐겁고 따뜻한 하루를 보낸 것 같아요."),
    d(1, 22, 7, "저녁엔 영화 한 편 보고 하루 마무리.", "joy", ["영화"], ["영화"], "즐겁고 따뜻한 하루를 보낸 것 같아요."),
  ];
  const snapshots: Record<string, RoomSnapshot> = {
    [dateKey(daysAgo(9))]: { date: dateKey(daysAgo(9)), theme: "basic", placements: basePlacements() },
    [dateKey(daysAgo(5))]: { date: dateKey(daysAgo(5)), theme: "basic", placements: placements1 },
    [dateKey(daysAgo(2))]: { date: dateKey(daysAgo(2)), theme: "basic", placements: placements2 },
  };
  return { diaries, snapshots, placements: placements2 };
}

interface State {
  clovers: number;
  tickets: number;
  diaries: Diary[];
  owned: string[];
  placements: Placement[];
  theme: ThemeId;
  /** themes owned by the personal room (shared rooms will keep their own list) */
  ownedThemes: ThemeId[];
  basicRoomColor: string;
  snapshots: Record<string, RoomSnapshot>;
  claimedStreaks: number[];
  /** KST dates whose first-diary reward was paid (survives diary deletion) */
  diaryRewardDates: string[];
  /** streak achievements whose fashion item is still owed (item not decided yet) — paid exactly once later */
  pendingStreakFashion: number[];
  /** streak tiers whose fashion-ticket reward was paid (incl. converted old pending fashion) — prevents double pay */
  streakTicketPaid: number[];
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
  /** personal fashion random-draw tickets (draw feature not built yet) */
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

  addDiary: (d: Omit<Diary, "id" | "createdAt">) => { diary: Diary; earned: number; rewards: { days: number; rewards: Reward[] }[] };
  updateDiaryKeywords: (id: string, kws: string[]) => void;
  /** edits a diary written today; returns false if the date is not today. Never grants rewards. */
  updateDiary: (id: string, patch: { text: string; score: number }) => boolean;
  setPlacements: (p: Placement[]) => void;
  buy: (furnitureId: string) => boolean;
  changeTheme: (t: ThemeId) => boolean;
  setBasicRoomColor: (c: string) => void;
  createSharedRoom: (name: string) => SharedRoom;
  joinByCode: (code: string) => SharedRoom | null;
  moveMember: (roomId: string, memberId: string, x: number, z: number) => void;
  leaveRoom: (roomId: string) => void;
  setMyLook: (look: CharacterLook) => void;
  addSharedDiary: (roomId: string, text: string) => SharedDiary | null;
  updateSharedDiary: (id: string, text: string) => boolean;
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
  checkInToday: () => AttendanceRecord | null;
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
  const s = seed();
  return {
    clovers: ECONOMY.startClovers,
    tickets: ECONOMY.startTickets,
    diaries: s.diaries,
    owned: ["bed", "desk", "chair", "bookshelf", "wardrobe", "rug", "vase"],
    placements: s.placements,
    theme: "basic" as ThemeId,
    ownedThemes: ["basic"] as ThemeId[],
    characterLooks: { [ME.id]: DEFAULT_LOOK } as Record<string, CharacterLook>,
    ownedFashion: [] as string[],
    basicRoomColor: "white",
    snapshots: s.snapshots,
    claimedStreaks: [] as number[],
    diaryRewardDates: Array.from(new Set(s.diaries.map((d) => d.date))),
    pendingStreakFashion: [] as number[],
    streakTicketPaid: [] as number[],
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

export function computeStreak(diaries: Diary[]): number {
  const days = new Set(diaries.map((d) => d.date));
  let n = 0;
  const cur = new Date();
  if (!days.has(dateKey(cur))) cur.setDate(cur.getDate() - 1); // today not yet written — streak still alive
  while (days.has(dateKey(cur))) {
    n++;
    cur.setDate(cur.getDate() - 1);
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

      addDiary: (input) => {
        const s = get();
        const diary: Diary = { ...input, id: uid(), createdAt: Date.now() };
        const paid = s.diaryRewardDates ?? [];
        const firstToday = !paid.includes(input.date) && !s.diaries.some((d) => d.date === input.date);
        const earned = firstToday ? ECONOMY.firstDiaryOfDay : ECONOMY.extraDiary;
        const diaries = [...s.diaries, diary];
        const streak = computeStreak(diaries);
        const newRewards = STREAK_REWARDS.filter((r) => streak >= r.days && !s.claimedStreaks.includes(r.days));
        let clovers = s.clovers + earned;
        let tickets = s.tickets;
        let fashionTickets = s.fashionTickets ?? 0;
        const streakTicketPaid = [...(s.streakTicketPaid ?? [])];
        const owned = [...s.owned];
        const ownedFashion = [...s.ownedFashion];
        const pendingStreakFashion = [...(s.pendingStreakFashion ?? [])];
        newRewards.forEach((r) =>
          r.rewards.forEach((rw) => {
            if (rw.kind === "clover") clovers += rw.amount;
            if (rw.kind === "ticket") tickets += rw.amount;
            if (rw.kind === "fashionTicket" && !streakTicketPaid.includes(r.days)) { fashionTickets += rw.amount; streakTicketPaid.push(r.days); }
            if (rw.kind === "furniture" && !owned.includes(rw.id)) owned.push(rw.id);
            if (rw.kind === "fashion") {
              if (rw.id) { if (!ownedFashion.includes(rw.id)) ownedFashion.push(rw.id); }
              else if (!pendingStreakFashion.includes(r.days)) pendingStreakFashion.push(r.days);
            }
          }),
        );
        const snapshots = { ...s.snapshots };
        if (!snapshots[input.date]) snapshots[input.date] = { date: input.date, theme: s.theme, placements: s.placements };
        set({ diaries, clovers, tickets, fashionTickets, streakTicketPaid, owned, ownedFashion, pendingStreakFashion, diaryRewardDates: firstToday ? [...paid, input.date] : paid, snapshots, claimedStreaks: [...s.claimedStreaks, ...newRewards.map((r) => r.days)] });
        return { diary, earned, rewards: newRewards };
      },
      updateDiary: (id, patch) => {
        const s = get();
        const d = s.diaries.find((x) => x.id === id);
        if (!d || d.date !== dateKey() || !patch.text.trim()) return false;
        set({ diaries: s.diaries.map((x) => (x.id === id ? { ...x, text: patch.text.trim(), score: patch.score } : x)) });
        return true;
      },
      updateDiaryKeywords: (id, kws) =>
        set({ diaries: get().diaries.map((d) => (d.id === id ? { ...d, selectedKeywords: kws } : d)) }),
      setPlacements: (placements) => {
        const today = dateKey();
        set({ placements, snapshots: { ...get().snapshots, [today]: { date: today, theme: get().theme, placements } } });
      },
      buy: (id) => {
        const f = furnitureById(id);
        const s = get();
        if (!f || s.owned.includes(id) || s.clovers < f.price) return false;
        set({ clovers: s.clovers - f.price, owned: [...s.owned, id] });
        return true;
      },
      changeTheme: (t) => {
        const s = get();
        if (t === s.theme) return true;
        const owned = s.ownedThemes.includes(t);
        const cost = owned ? 0 : themeById(t).ticketCost;
        if (s.tickets < cost) return false;
        const today = dateKey();
        set({ theme: t, tickets: s.tickets - cost, ownedThemes: owned ? s.ownedThemes : [...s.ownedThemes, t], snapshots: { ...s.snapshots, [today]: { date: today, theme: t, placements: s.placements } } });
        return true;
      },
      setBasicRoomColor: (c) => set({ basicRoomColor: c }),
      createSharedRoom: (name) => {
        const room: SharedRoom = { id: uid(), name, code: genCode(), hostId: ME.id, members: [{ ...ME, x: 0, z: 0.8, isDemo: false }], createdAt: Date.now() };
        set({ sharedRooms: [...get().sharedRooms, room] });
        return room;
      },
      joinByCode: (code) => {
        const c = code.toUpperCase();
        const mine = get().sharedRooms.find((r) => r.code === c);
        if (mine) return mine;
        const found = DEMO_DIRECTORY.find((r) => r.code === c);
        if (!found) return null;
        const room = { ...found, members: [...found.members, { ...ME, x: 0, z: 1.5, isDemo: false }] };
        set({ sharedRooms: [...get().sharedRooms, room] });
        return room;
      },
      moveMember: (roomId, memberId, x, z) =>
        set({
          sharedRooms: get().sharedRooms.map((r) =>
            r.id !== roomId ? r : { ...r, members: r.members.map((m) => (m.id === memberId ? { ...m, x, z } : m)) },
          ),
        }),
      leaveRoom: (roomId) => set({ sharedRooms: get().sharedRooms.filter((r) => r.id !== roomId) }),
      sharedBuyFurniture: (roomId, fid) => {
        if (!SHARED_ECONOMY_ENABLED) return "invalid";
        const s = get();
        const room = s.sharedRooms.find((r) => r.id === roomId);
        const r = buyFurnitureFor(sharedStateOf(s, roomId), permsOf(room, s.sharedPerms?.[roomId], ME.id), fid);
        if (!r.ok) return r.reason;
        set({ sharedRoomStates: { ...s.sharedRoomStates, [roomId]: r.state } });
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
        set({ sharedRoomStates: { ...s.sharedRoomStates, [roomId]: { ...st, placements } } });
        return true;
      },
      sharedExpand: (roomId) => {
        const s = get();
        const room = s.sharedRooms.find((r) => r.id === roomId);
        const st = sharedStateOf(s, roomId);
        const c = canExpand(room, st, ME.id);
        if (!c.ok) return false;
        set({ sharedRoomStates: { ...s.sharedRoomStates, [roomId]: { ...st, level: c.next } } }); // wallet & placements untouched
        return true;
      },
      sharedSetColor: (roomId, colorId) => {
        const s = get();
        const room = s.sharedRooms.find((r) => r.id === roomId);
        if (!permsOf(room, s.sharedPerms?.[roomId], ME.id).decorate || !ROOM_COLORS.some((c) => c.id === colorId)) return false;
        const st = sharedStateOf(s, roomId);
        set({ sharedRoomStates: { ...s.sharedRoomStates, [roomId]: { ...st, color: colorId } } });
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
        set({ sharedPerms: { ...s.sharedPerms, [roomId]: { ...roomPerms, [userId]: { ...cur, ...perms } } } });
        return true;
      },
      setPin: (pin) => set({ pin, unlocked: true }),
      setMyLook: (look) => set((s) => ({ characterLooks: { ...s.characterLooks, [ME.id]: look } })),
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
          return diary;
        }
        const st = sharedStateOf(s, roomId);
        set({
          sharedDiaries: [...s.sharedDiaries, diary],
          sharedRewards: [...(s.sharedRewards ?? []), { roomId, userId: ME.id, date, diaryId: diary.id, amount: SHARED_FIRST_DIARY_CLOVERS, at: Date.now() }],
          sharedRoomStates: { ...s.sharedRoomStates, [roomId]: { ...st, clovers: st.clovers + SHARED_FIRST_DIARY_CLOVERS } },
        });
        return diary;
      },
      updateSharedDiary: (id, text) => {
        const s = get();
        const d = s.sharedDiaries.find((x) => x.id === id);
        const body = text.trim();
        if (!d || !body || d.authorId !== ME.id || d.date !== kstDateKey()) return false;
        set({ sharedDiaries: s.sharedDiaries.map((x) => (x.id === id ? { ...x, text: body, updatedAt: Date.now() } : x)) });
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
        return c;
      },
      updateSharedComment: (id, text) => {
        const s = get();
        const c = s.sharedComments.find((x) => x.id === id);
        const body = text.trim();
        if (!c || !body || c.authorId !== ME.id) return false;
        set({ sharedComments: s.sharedComments.map((x) => (x.id === id ? { ...x, text: body, updatedAt: Date.now() } : x)) });
        return true;
      },
      deleteSharedComment: (id) => {
        const s = get();
        const c = s.sharedComments.find((x) => x.id === id);
        if (!c || c.authorId !== ME.id) return false;
        set({ sharedComments: s.sharedComments.filter((x) => x.id !== id) });
        return true;
      },
      unlock: () => set({ unlocked: true }),
      setIntroSeen: () => set({ introSeen: true }),
      checkInToday: () => {
        const s = get();
        let attendance = { ...(s.attendance ?? {}) }, claims = { ...(s.limitedClaims ?? {}) };
        let tickets = s.tickets, fashionTickets = s.fashionTickets ?? 0, owned = s.owned, ownedFashion = s.ownedFashion ?? [], clovers = s.clovers;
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
        const rec = judgeAttendance(attendance, kstDateKey(), now, LIMITED_REWARDS, claims);
        if (rec) {
          rec.granted = rec.granted.filter((g) => give(rec.date, g));
          attendance[rec.date] = rec;
          clovers += rec.clovers;
        }
        set({ attendance, limitedClaims: claims, clovers, tickets, fashionTickets, owned, ownedFashion });
        return rec;
      },
      markAttendancePopupSeen: (date) => {
        const r = get().attendance?.[date];
        if (r && !r.popupSeen) set({ attendance: { ...get().attendance, [date]: { ...r, popupSeen: true } } });
      },
      drawFashion: (payment) => {
        const s = get();
        const r = performDraw({ clovers: s.clovers, fashionTickets: s.fashionTickets ?? 0, ownedFashion: s.ownedFashion ?? [] }, payment);
        if (r.ok) set({ ...r.next, gachaHistory: [...(s.gachaHistory ?? []), r.record] });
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
        return add;
      },
      markBadgesNotified: (roomId, ids) => {
        const s = get();
        const cur = s.sharedBadges?.[roomId];
        if (!cur) return;
        const next = { ...cur };
        ids.forEach((id) => { const b = next[id]; if (b) next[id] = { ...b, notified: true }; });
        set({ sharedBadges: { ...s.sharedBadges, [roomId]: next } });
      },
      resetDemo: () => set({ ...initial(), claimedStreaks: [] }),
    }),
    {
      name: "webpiending-v1",
      skipHydration: true,
      version: 13,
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
        return st as State;
      },
      partialize: ({ unlocked, introSeen, hydrated, ...rest }) => rest as unknown as State,
    },
  ),
);

export const useStreak = () => useStore((s) => computeStreak(s.diaries));

export function snapshotFor(date: string, snapshots: Record<string, RoomSnapshot>): RoomSnapshot | null {
  const keys = Object.keys(snapshots).filter((k) => k <= date).sort();
  const k = keys[keys.length - 1];
  return k ? snapshots[k] ?? null : null;
}

const EMPTY_LOOK = {} as Partial<CharacterLook>;
/** the signed-in user's look (stable reference; merge with DEFAULT_LOOK at render) */
export const useMyLook = () => useStore((s) => s.characterLooks?.[ME.id] ?? EMPTY_LOOK);
