import type { SupabaseClient } from "@supabase/supabase-js";
import { DEFAULT_LOOK, type CharacterLook } from "@/components/room/Character";
import type { AttendanceRecord, LimitedClaim } from "@/lib/attendance";
import { ECONOMY, isAvailableTheme, type ThemeId } from "@/lib/catalog";
import { sanitizeLook } from "@/lib/character";
import type { Database, RedeemCouponRpcResponse, UserRoomRow, UserRoomUpdate } from "@/lib/database.types";
import type { GachaRecord } from "@/lib/gacha";
import {
  COUPON_ALREADY_REDEEMED_MESSAGE,
  COUPON_INVALID_MESSAGE,
  COUPON_REWARDS,
  FIXED_FURNITURE_IDS,
  ME,
  basePlacements,
  computeStreak,
  eligibleDiaries,
  normalizeCouponCode,
  registerPersonalStateSync,
  useStore,
  type PersonalRoomRemoteState,
  type PersonalSyncScope,
  type Placement,
  type RedeemCouponResult,
  type RoomSnapshot,
} from "@/lib/store";
import { supabase } from "@/lib/supabase";

export type RoomFailureReason =
  | "not_connected"
  | "unauthorized"
  | "invalid"
  | "not_found"
  | "error";

export type RoomResult<T = void> =
  | { ok: true; data: T }
  | { ok: false; reason: RoomFailureReason; message: string };

export interface RoomClient {
  readonly connected: boolean;
  getOrCreateUserRoom(): Promise<RoomResult<PersonalRoomRemoteState>>;
  saveUserRoom(patch: UserRoomUpdate): Promise<RoomResult<PersonalRoomRemoteState>>;
  redeemCoupon(rawCode: string): Promise<RedeemCouponResult>;
}

export const ROOM_NOT_CONNECTED_MESSAGE =
  "개인룸 서버 기능은 아직 연결 준비 중이에요.";

const notConnected = async () => ({
  ok: false as const,
  reason: "not_connected" as const,
  message: ROOM_NOT_CONNECTED_MESSAGE,
});

export const pendingRoomClient: RoomClient = {
  connected: false,
  getOrCreateUserRoom: notConnected,
  saveUserRoom: notConnected,
  redeemCoupon: async (rawCode) => useStore.getState().redeemCoupon(rawCode),
};

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function rowToPersonalRoomState(row: UserRoomRow): PersonalRoomRemoteState {
  const rawTheme = (typeof row.theme === "string" && row.theme.trim() ? row.theme.trim() : "basic") as ThemeId;
  const theme: ThemeId = isAvailableTheme(rawTheme) ? rawTheme : "basic";
  const rawOwnedThemes = Array.isArray(row.owned_themes) ? row.owned_themes : [];
  const ownedThemes = Array.from(new Set<string>(["basic", rawTheme, ...rawOwnedThemes])) as ThemeId[];

  const rawOwnedFurniture = Array.isArray(row.owned_furniture) ? row.owned_furniture : [];
  const owned = Array.from(new Set<string>([...FIXED_FURNITURE_IDS, ...rawOwnedFurniture]));

  const placements =
    Array.isArray(row.placements) && row.placements.length > 0
      ? (row.placements as Placement[])
      : basePlacements();

  const snapshots = isPlainObject(row.snapshots)
    ? (row.snapshots as unknown as Record<string, RoomSnapshot>)
    : {};

  const clovers =
    typeof row.clovers === "number" && Number.isFinite(row.clovers) && row.clovers >= 0
      ? row.clovers
      : ECONOMY.startClovers;

  const tickets =
    typeof row.tickets === "number" && Number.isFinite(row.tickets) && row.tickets >= 0
      ? row.tickets
      : ECONOMY.startTickets;

  const fashionTickets =
    typeof row.fashion_tickets === "number" && Number.isFinite(row.fashion_tickets) && row.fashion_tickets >= 0
      ? row.fashion_tickets
      : 0;

  const initialGrantClaimed =
    typeof row.initial_grant_claimed === "boolean" ? row.initial_grant_claimed : true;

  const diaryRewardDates = Array.isArray(row.diary_reward_dates) ? row.diary_reward_dates : [];
  const claimedStreaks = Array.isArray(row.claimed_streaks) ? row.claimed_streaks : [];
  const claimedTicketMilestones = Array.isArray(row.claimed_ticket_milestones)
    ? row.claimed_ticket_milestones
    : [];
  const pendingStreakFashion = Array.isArray(row.pending_streak_fashion)
    ? row.pending_streak_fashion
    : [];
  const streakTicketPaid = Array.isArray(row.streak_ticket_paid) ? row.streak_ticket_paid : [];
  const redeemedCoupons = Array.isArray(row.redeemed_coupons) ? row.redeemed_coupons : [];

  const attendance = isPlainObject(row.attendance)
    ? (row.attendance as unknown as Record<string, AttendanceRecord>)
    : {};

  const limitedClaims = isPlainObject(row.limited_claims)
    ? (row.limited_claims as unknown as Record<string, LimitedClaim>)
    : {};

  const characterLook = isPlainObject(row.character_look)
    ? sanitizeLook({ ...DEFAULT_LOOK, ...(row.character_look as Partial<CharacterLook>) })
    : DEFAULT_LOOK;

  const ownedFashion = Array.isArray(row.owned_fashion) ? row.owned_fashion : [];
  const gachaHistory = Array.isArray(row.gacha_history)
    ? (row.gacha_history as GachaRecord[])
    : [];

  return {
    theme,
    ownedThemes,
    basicRoomColor: row.basic_room_color || "white",
    owned,
    placements,
    snapshots,
    clovers,
    tickets,
    fashionTickets,
    initialGrantClaimed,
    diaryRewardDates,
    claimedStreaks,
    claimedTicketMilestones,
    pendingStreakFashion,
    streakTicketPaid,
    redeemedCoupons,
    attendance,
    limitedClaims,
    characterLook,
    ownedFashion,
    gachaHistory,
  };
}

export function extractUserRoomUpdatePayload(
  s: ReturnType<typeof useStore.getState>,
): UserRoomUpdate {
  const elig = eligibleDiaries(s.diaries ?? [], s.rewardEpochAt);
  const rewardDates = s.diaryRewardDates ?? [];
  const streakCount = computeStreak(elig, undefined, rewardDates);
  const diaryDates = (s.diaries ?? []).map((d) => d.date);
  const allDates = [...rewardDates, ...diaryDates].filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  const lastDiaryDate = allDates.at(-1) ?? null;

  return {
    theme: s.theme,
    owned_themes: s.ownedThemes,
    basic_room_color: s.basicRoomColor,
    owned_furniture: s.owned,
    placements: s.placements,
    snapshots: s.snapshots,
    clovers: s.clovers,
    tickets: s.tickets,
    fashion_tickets: s.fashionTickets ?? 0,
    initial_grant_claimed: s.initialGrantClaimed ?? true,
    streak_count: streakCount,
    last_diary_date: lastDiaryDate,
    diary_reward_dates: rewardDates,
    claimed_streaks: s.claimedStreaks ?? [],
    claimed_ticket_milestones: s.claimedTicketMilestones ?? [],
    pending_streak_fashion: s.pendingStreakFashion ?? [],
    streak_ticket_paid: s.streakTicketPaid ?? [],
    redeemed_coupons: s.redeemedCoupons ?? [],
    attendance: s.attendance ?? {},
    limited_claims: s.limitedClaims ?? {},
    character_look: s.characterLooks?.[ME.id] ?? DEFAULT_LOOK,
    owned_fashion: s.ownedFashion ?? [],
    gacha_history: s.gachaHistory ?? [],
  };
}

/**
 * Extracts a minimal, scoped UserRoomUpdate payload so non-currency room edits
 * (placements, room color, applying an owned theme, character look) never overwrite
 * clovers, tickets, or server-managed diary reward ledgers with stale client values.
 */
export function extractScopedUserRoomUpdatePayload(
  s: ReturnType<typeof useStore.getState>,
  scope: PersonalSyncScope = "full",
): UserRoomUpdate {
  switch (scope) {
    case "layout":
      return {
        theme: s.theme,
        basic_room_color: s.basicRoomColor,
        placements: s.placements,
        snapshots: s.snapshots,
      };
    case "appearance":
      return {
        character_look: s.characterLooks?.[ME.id] ?? DEFAULT_LOOK,
      };
    case "furniture_purchase":
      return {
        clovers: s.clovers,
        owned_furniture: s.owned,
      };
    case "theme_purchase":
      return {
        tickets: s.tickets,
        owned_themes: s.ownedThemes,
        theme: s.theme,
        snapshots: s.snapshots,
      };
    case "attendance":
      return {
        attendance: s.attendance ?? {},
        limited_claims: s.limitedClaims ?? {},
        clovers: s.clovers,
        tickets: s.tickets,
        fashion_tickets: s.fashionTickets ?? 0,
        owned_furniture: s.owned,
        owned_fashion: s.ownedFashion ?? [],
        initial_grant_claimed: s.initialGrantClaimed ?? true,
      };
    case "gacha":
      return {
        clovers: s.clovers,
        fashion_tickets: s.fashionTickets ?? 0,
        owned_fashion: s.ownedFashion ?? [],
        gacha_history: s.gachaHistory ?? [],
      };
    case "diary_local":
    case "full":
    default:
      return extractUserRoomUpdatePayload(s);
  }
}

interface ErrorLike {
  code?: string;
  message?: string;
  details?: string;
}

/**
 * Maps Supabase / PostgreSQL personal-room errors to user-friendly Korean messages.
 */
export function mapSupabaseRoomError(err: unknown): {
  reason: Exclude<RoomFailureReason, "not_connected">;
  message: string;
} {
  const e = (err ?? {}) as ErrorLike;
  const code = (e.code ?? "").toLowerCase();
  const msg = `${e.message ?? ""} ${e.details ?? ""}`.toLowerCase();

  if (
    code === "42501" ||
    code === "pgrst301" ||
    msg.includes("authentication required") ||
    msg.includes("auth session missing") ||
    msg.includes("jwt expired") ||
    msg.includes("row-level security")
  ) {
    return {
      reason: "unauthorized",
      message: "로그인이 필요해요. 로그인 후 다시 시도해 주세요.",
    };
  }

  if (code === "23514" || msg.includes("check constraint")) {
    return {
      reason: "invalid",
      message: "방 또는 보상 데이터 형식이 올바르지 않아요.",
    };
  }

  if (code === "pgrst116" || msg.includes("0 rows")) {
    return {
      reason: "not_found",
      message: "개인룸 정보를 찾을 수 없어요.",
    };
  }

  if (
    code === "pgrst205" ||
    msg.includes("could not find the table") ||
    msg.includes("schema cache")
  ) {
    return {
      reason: "error",
      message: "서버에서 개인룸 테이블을 찾을 수 없어요. Supabase SQL Editor에서 최신 schema.sql을 실행해 주세요.",
    };
  }

  if (msg.includes("failed to fetch") || msg.includes("networkerror")) {
    return {
      reason: "error",
      message: "네트워크 연결을 확인한 뒤 다시 시도해 주세요.",
    };
  }

  return {
    reason: "error",
    message: "개인룸 정보를 저장하지 못했어요. 잠시 후 다시 시도해 주세요.",
  };
}

async function requireAuthenticatedUserId(
  client: SupabaseClient<Database>,
): Promise<RoomResult<string>> {
  const { data, error } = await client.auth.getSession();
  if (error) {
    return { ok: false, ...mapSupabaseRoomError(error) };
  }
  const userId = data.session?.user?.id;
  if (!userId) {
    return {
      ok: false,
      reason: "unauthorized",
      message: "로그인이 필요해요. 로그인 후 다시 시도해 주세요.",
    };
  }
  return { ok: true, data: userId };
}

export function createSupabaseRoomClient(client: SupabaseClient<Database>): RoomClient {
  let saveQueue: Promise<unknown> = Promise.resolve();
  const enqueueSave = <T>(fn: () => Promise<T>): Promise<T> => {
    const next = saveQueue.then(fn, fn);
    saveQueue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  };

  return {
    connected: true,

    async getOrCreateUserRoom() {
      const auth = await requireAuthenticatedUserId(client);
      if (!auth.ok) return auth;

      const { data, error } = await client
        .from("user_rooms")
        .select("*")
        .eq("user_id", auth.data)
        .maybeSingle();

      if (error) {
        return { ok: false, ...mapSupabaseRoomError(error) };
      }

      if (data) {
        return { ok: true, data: rowToPersonalRoomState(data) };
      }

      // First entry fallback if row was not created by trigger yet
      const { data: created, error: createError } = await client
        .from("user_rooms")
        .upsert({ user_id: auth.data }, { onConflict: "user_id" })
        .select("*")
        .single();

      if (createError) {
        return { ok: false, ...mapSupabaseRoomError(createError) };
      }

      return { ok: true, data: rowToPersonalRoomState(created) };
    },

    async saveUserRoom(patch) {
      return enqueueSave(async () => {
        if (
          (patch.clovers !== undefined && patch.clovers < 0) ||
          (patch.tickets !== undefined && patch.tickets < 0) ||
          (patch.fashion_tickets !== undefined && patch.fashion_tickets < 0)
        ) {
          return {
            ok: false,
            reason: "invalid",
            message: "재화 수량은 0보다 작을 수 없어요.",
          };
        }

        const auth = await requireAuthenticatedUserId(client);
        if (!auth.ok) return auth;

        const { data, error } = await client
          .from("user_rooms")
          .upsert({ ...patch, user_id: auth.data }, { onConflict: "user_id" })
          .select("*")
          .single();

        if (error) {
          return { ok: false, ...mapSupabaseRoomError(error) };
        }

        return { ok: true, data: rowToPersonalRoomState(data) };
      });
    },

    async redeemCoupon(rawCode) {
      return enqueueSave(async () => {
        const code = normalizeCouponCode(typeof rawCode === "string" ? rawCode : "");
        if (!code || !(code in COUPON_REWARDS)) {
          return {
            ok: false,
            reason: "invalid_code",
            message: COUPON_INVALID_MESSAGE,
          };
        }

        if ((useStore.getState().redeemedCoupons ?? []).includes(code)) {
          return {
            ok: false,
            reason: "already_redeemed",
            message: COUPON_ALREADY_REDEEMED_MESSAGE,
          };
        }

        const auth = await requireAuthenticatedUserId(client);
        if (!auth.ok) {
          return {
            ok: false,
            reason: "unauthorized",
            message: auth.message,
          };
        }

        const { data, error } = await client.rpc("redeem_coupon", {
          p_code: code,
        });

        if (error || !data) {
          const e = (error ?? {}) as ErrorLike;
          const errCode = (e.code ?? "").toLowerCase();
          const errMsg = `${e.message ?? ""} ${e.details ?? ""}`.toLowerCase();

          if (errCode === "23505" || errMsg.includes("already redeemed")) {
            const curRedeemed = useStore.getState().redeemedCoupons ?? [];
            if (!curRedeemed.includes(code)) {
              useStore.setState({ redeemedCoupons: [...curRedeemed, code] });
            }
            return {
              ok: false,
              reason: "already_redeemed",
              message: COUPON_ALREADY_REDEEMED_MESSAGE,
            };
          }

          if (errCode === "22023" || errMsg.includes("invalid coupon")) {
            return {
              ok: false,
              reason: "invalid_code",
              message: COUPON_INVALID_MESSAGE,
            };
          }

          const mapped = mapSupabaseRoomError(error);
          return {
            ok: false,
            reason: mapped.reason === "unauthorized" ? "unauthorized" : "error",
            message: mapped.message,
          };
        }

        return useStore.getState().applyServerCouponRedemption(data as RedeemCouponRpcResponse);
      });
    },
  };
}

export const roomClient: RoomClient = supabase
  ? createSupabaseRoomClient(supabase)
  : pendingRoomClient;

// Automatically persist personal room mutations using scoped payloads so layout/color/look edits
// never overwrite server-managed diary reward ledgers or wallet balances.
if (roomClient.connected) {
  registerPersonalStateSync((state, scope) => {
    lastRoomSyncedAt = 0;
    void roomClient.saveUserRoom(extractScopedUserRoomUpdatePayload(state, scope));
  });
}

const ROOM_SYNC_TTL_MS = 5_000;
let lastRoomSyncedUserId: string | null = null;
let lastRoomSyncedAt = 0;
let inFlightRoomSync: Promise<void> | null = null;

/**
 * Synchronizes the local zustand personal-room, theme, furniture, streak, and reward cache
 * with the current authenticated user.
 * - On logout (userId === null), resets personal state to clean initial defaults.
 * - On account switch (userA -> userB), immediately clears userA's cache before loading userB's room.
 */
export async function syncUserRoomWithSession(
  userId: string | null,
  api: RoomClient = roomClient,
): Promise<void> {
  if (!api.connected) return;

  const store = useStore.getState();
  if (!userId) {
    lastRoomSyncedUserId = null;
    lastRoomSyncedAt = 0;
    store.resetPersonalStateForGuest();
    return;
  }

  if (store.roomOwnerId && store.roomOwnerId !== userId) {
    lastRoomSyncedAt = 0;
    store.resetPersonalStateForGuest();
  }

  const isDefaultApi = api === roomClient;
  if (
    isDefaultApi &&
    lastRoomSyncedUserId === userId &&
    store.roomOwnerId === userId &&
    Date.now() - lastRoomSyncedAt < ROOM_SYNC_TTL_MS
  ) {
    return;
  }

  if (isDefaultApi && inFlightRoomSync && lastRoomSyncedUserId === userId) {
    return inFlightRoomSync;
  }

  const runSync = (async () => {
    try {
      const res = await api.getOrCreateUserRoom();
      if (res.ok) {
        useStore.getState().applyRemotePersonalRoom(userId, res.data);
        if (isDefaultApi) {
          lastRoomSyncedUserId = userId;
          lastRoomSyncedAt = Date.now();
        }
      }
    } finally {
      if (isDefaultApi) {
        inFlightRoomSync = null;
      }
    }
  })();

  if (isDefaultApi) {
    lastRoomSyncedUserId = userId;
    inFlightRoomSync = runSync;
  }
  return runSync;
}

