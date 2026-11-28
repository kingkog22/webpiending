import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { DEFAULT_LOOK } from "@/components/room/Character";
import type { Database, UserRoomRow } from "@/lib/database.types";
import { basePlacements, useStore } from "@/lib/store";
import {
  createSupabaseRoomClient,
  extractScopedUserRoomUpdatePayload,
  extractUserRoomUpdatePayload,
  mapSupabaseRoomError,
  rowToPersonalRoomState,
  syncUserRoomWithSession,
} from "./client";

const sampleRoomRow: UserRoomRow = {
  user_id: "u-1",
  theme: "spring" as string,
  owned_themes: ["basic", "spring"],
  basic_room_color: "pink",
  owned_furniture: ["bed", "desk", "chair", "sofa", "plant"],
  placements: [
    ...basePlacements(),
    { uid: "p-sofa", furnitureId: "sofa", x: 0, z: 0, rot: 0 },
  ],
  snapshots: {},
  clovers: 320,
  tickets: 2,
  fashion_tickets: 1,
  initial_grant_claimed: true,
  streak_count: 5,
  last_diary_date: "2026-11-20",
  diary_reward_dates: ["2026-11-16", "2026-11-17", "2026-11-18", "2026-11-19", "2026-11-20"],
  claimed_streaks: [7],
  claimed_ticket_milestones: [7],
  pending_streak_fashion: [],
  streak_ticket_paid: [],
  attendance: {},
  limited_claims: {},
  character_look: DEFAULT_LOOK,
  owned_fashion: ["hat:beanie"],
  gacha_history: [],
  created_at: "2026-11-20T09:00:00.000Z",
  updated_at: "2026-11-20T09:00:00.000Z",
};

function createMockRoomSupabase(overrides: {
  sessionUserId?: string | null;
  maybeSingleResult?: { data: UserRoomRow | null; error: unknown };
  upsertResult?: { data: UserRoomRow | null; error: unknown };
} = {}) {
  const userId = overrides.sessionUserId === undefined ? "u-1" : overrides.sessionUserId;

  const maybeSingleMock = vi.fn().mockResolvedValue(
    overrides.maybeSingleResult ?? { data: sampleRoomRow, error: null },
  );
  const eqSelectMock = vi.fn().mockReturnValue({ maybeSingle: maybeSingleMock });
  const selectMock = vi.fn().mockReturnValue({ eq: eqSelectMock });

  const singleUpsertMock = vi.fn().mockResolvedValue(
    overrides.upsertResult ?? { data: sampleRoomRow, error: null },
  );
  const selectUpsertMock = vi.fn().mockReturnValue({ single: singleUpsertMock });
  const upsertMock = vi.fn().mockReturnValue({ select: selectUpsertMock });

  const fromMock = vi.fn().mockReturnValue({
    select: selectMock,
    upsert: upsertMock,
  });

  const client = {
    auth: {
      getSession: vi.fn().mockResolvedValue({
        data: { session: userId ? { user: { id: userId } } : null },
        error: null,
      }),
    },
    from: fromMock,
  } as unknown as SupabaseClient<Database>;

  return { client, fromMock, selectMock, upsertMock, maybeSingleMock };
}

describe("Step 6: Supabase Personal Room · Theme · Furniture · Streak · Rewards integration", () => {
  it("converts DB UserRoomRow (including seasonal themes and furniture placements) to PersonalRoomRemoteState", () => {
    const state = rowToPersonalRoomState(sampleRoomRow);
    expect(state.theme).toBe("spring");
    expect(state.ownedThemes).toContain("basic");
    expect(state.ownedThemes).toContain("spring");
    expect(state.owned).toEqual(["bed", "desk", "chair", "sofa", "plant"]);
    expect(state.placements).toHaveLength(4);
    expect(state.clovers).toBe(320);
    expect(state.tickets).toBe(2);
    expect(state.fashionTickets).toBe(1);
    expect(state.diaryRewardDates).toHaveLength(5);
  });

  it("safely falls back to 'basic' when DB UserRoomRow has a retired theme while preserving ownedThemes history", () => {
    const retiredRow: UserRoomRow = {
      ...sampleRoomRow,
      theme: "witch",
      owned_themes: ["basic", "witch", "spring"],
    };
    const state = rowToPersonalRoomState(retiredRow);
    expect(state.theme).toBe("basic");
    expect(state.ownedThemes).toEqual(["basic", "witch", "spring"]);
  });

  it("loads existing user room or auto-initializes a default user_rooms row on first entry", async () => {
    // Case 1: existing row
    const { client, upsertMock } = createMockRoomSupabase();
    const api = createSupabaseRoomClient(client);
    const res = await api.getOrCreateUserRoom();
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.clovers).toBe(320);
      expect(res.data.theme).toBe("spring");
    }
    expect(upsertMock).not.toHaveBeenCalled();

    // Case 2: first entry (row not found -> auto-creates via upsert)
    const { client: newClient, upsertMock: newUpsertMock } = createMockRoomSupabase({
      maybeSingleResult: { data: null, error: null },
    });
    const newApi = createSupabaseRoomClient(newClient);
    const createdRes = await newApi.getOrCreateUserRoom();
    expect(createdRes.ok).toBe(true);
    expect(newUpsertMock).toHaveBeenCalledWith({ user_id: "u-1" }, { onConflict: "user_id" });
  });

  it("saves theme, furniture placements, streak, and reward updates to public.user_rooms", async () => {
    const { client, upsertMock } = createMockRoomSupabase();
    const api = createSupabaseRoomClient(client);

    useStore.getState().resetDemo();
    const payload = extractUserRoomUpdatePayload(useStore.getState());
    const res = await api.saveUserRoom({ ...payload, clovers: 210, theme: "autumn" });
    expect(res.ok).toBe(true);
    expect(upsertMock).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: "u-1",
        clovers: 210,
        theme: "autumn",
      }),
      { onConflict: "user_id" },
    );
  });

  it("rejects negative currency values and maps PostgreSQL/PostgREST errors to Korean messages", async () => {
    const { client } = createMockRoomSupabase();
    const api = createSupabaseRoomClient(client);

    const negRes = await api.saveUserRoom({ clovers: -10 });
    expect(negRes).toEqual({
      ok: false,
      reason: "invalid",
      message: "재화 수량은 0보다 작을 수 없어요.",
    });

    expect(mapSupabaseRoomError({ code: "42501", message: "new row violates row-level security" })).toEqual({
      reason: "unauthorized",
      message: "로그인이 필요해요. 로그인 후 다시 시도해 주세요.",
    });
    expect(mapSupabaseRoomError({ code: "23514", message: "violates check constraint" })).toEqual({
      reason: "invalid",
      message: "방 또는 보상 데이터 형식이 올바르지 않아요.",
    });
  });

  it("syncs personal room state on login and resets room/reward cache to initial defaults on logout or account switch", async () => {
    const { client: clientA } = createMockRoomSupabase({
      sessionUserId: "u-a",
      maybeSingleResult: {
        data: {
          ...sampleRoomRow,
          user_id: "u-a",
          clovers: 777,
          tickets: 4,
          owned_furniture: ["bed", "desk", "chair", "vanity"],
        },
        error: null,
      },
    });
    const apiA = createSupabaseRoomClient(clientA);

    await syncUserRoomWithSession("u-a", apiA);
    expect(useStore.getState().roomOwnerId).toBe("u-a");
    expect(useStore.getState().clovers).toBe(777);
    expect(useStore.getState().tickets).toBe(4);
    expect(useStore.getState().owned).toContain("vanity");

    // Sign out (userId = null) -> resets back to initial guest defaults (150 clovers, 1 ticket, 3 fixed furniture)
    await syncUserRoomWithSession(null, apiA);
    expect(useStore.getState().roomOwnerId).toBeNull();
    expect(useStore.getState().clovers).toBe(150);
    expect(useStore.getState().tickets).toBe(1);
    expect(useStore.getState().owned).toEqual(["bed", "desk", "chair"]);
  });

  it("extracts scoped update payloads so layout, color, and look edits never overwrite wallet balances or diary reward ledgers", () => {
    useStore.getState().resetDemo();
    useStore.setState({
      clovers: 174,
      tickets: 2,
      basicRoomColor: "mint",
      diaryRewardDates: ["2026-11-27"],
      claimedStreaks: [7],
      claimedTicketMilestones: [7],
    });

    const st = useStore.getState();

    // 1. Layout scope (setPlacements, setBasicRoomColor, applyPersonalTheme) omits clovers, tickets, and diary reward ledgers
    const layoutPatch = extractScopedUserRoomUpdatePayload(st, "layout");
    expect(layoutPatch).toEqual({
      theme: st.theme,
      basic_room_color: "mint",
      placements: st.placements,
      snapshots: st.snapshots,
    });
    expect(layoutPatch.clovers).toBeUndefined();
    expect(layoutPatch.tickets).toBeUndefined();
    expect(layoutPatch.diary_reward_dates).toBeUndefined();
    expect(layoutPatch.claimed_streaks).toBeUndefined();
    expect(layoutPatch.claimed_ticket_milestones).toBeUndefined();

    // 2. Appearance scope omits wallet and diary reward ledgers
    const appearancePatch = extractScopedUserRoomUpdatePayload(st, "appearance");
    expect(appearancePatch.character_look).toBeDefined();
    expect(appearancePatch.clovers).toBeUndefined();
    expect(appearancePatch.diary_reward_dates).toBeUndefined();

    // 3. Shop/attendance/gacha scopes never include diary reward ledgers (preventing stale tabs from erasing diary_reward_dates)
    for (const scope of ["furniture_purchase", "theme_purchase", "attendance", "gacha"] as const) {
      const patch = extractScopedUserRoomUpdatePayload(st, scope);
      expect(patch.diary_reward_dates).toBeUndefined();
      expect(patch.claimed_streaks).toBeUndefined();
      expect(patch.claimed_ticket_milestones).toBeUndefined();
    }
  });

  it("keeps extractUserRoomUpdatePayload streak_count consistent with diaryRewardDates after deleting today's diary while layout scope still omits streak/wallet", () => {
    useStore.getState().resetDemo();
    const today = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
    const shift = (delta: number) => {
      const [y, m, d] = today.split("-").map(Number);
      return new Date(Date.UTC(y!, m! - 1, d! + delta)).toISOString().slice(0, 10);
    };
    const d1 = shift(-1);
    const d2 = shift(-2);
    useStore.setState({
      diaries: [
        {
          id: "r-d2",
          date: d2,
          createdAt: 1000,
          score: 7,
          text: "이틀 전",
          emotion: "calm",
          keywords: ["휴식"],
          selectedKeywords: ["휴식"],
          summary: "",
          analysisSource: "ai",
        },
        {
          id: "r-d1",
          date: d1,
          createdAt: 2000,
          score: 8,
          text: "어제",
          emotion: "joy",
          keywords: ["산책"],
          selectedKeywords: ["산책"],
          summary: "",
          analysisSource: "ai",
        },
      ],
      // Today's diary was written then deleted -> diaryRewardDates still holds today
      diaryRewardDates: [d2, d1, today],
    });

    const fullPayload = extractScopedUserRoomUpdatePayload(useStore.getState(), "full");
    expect(fullPayload.streak_count).toBe(3);
    expect(fullPayload.last_diary_date).toBe(today);

    const layoutPayload = extractScopedUserRoomUpdatePayload(useStore.getState(), "layout");
    expect(layoutPayload.streak_count).toBeUndefined();
    expect(layoutPayload.clovers).toBeUndefined();
    expect(layoutPayload.diary_reward_dates).toBeUndefined();
    expect(layoutPayload.redeemed_coupons).toBeUndefined();
  });

  it("redeems 'webpiending' coupon (+10,000 clovers, +4 tickets), blocks duplicates, rejects invalid/typo codes, isolates across accounts, and preserves v15->v16 persisted data", async () => {
    useStore.getState().resetDemo();
    const initialClovers = useStore.getState().clovers;
    const initialTickets = useStore.getState().tickets;

    // 1. Invalid / typo coupon codes are rejected
    const invalidRes = useStore.getState().redeemCoupon("webpiendng-typo");
    expect(invalidRes).toEqual({
      ok: false,
      reason: "invalid_code",
      message: "유효하지 않은 쿠폰 코드예요.",
    });
    expect(useStore.getState().clovers).toBe(initialClovers);
    expect(useStore.getState().tickets).toBe(initialTickets);

    // 2. Valid coupon (with surrounding whitespace & mixed case) grants +10,000 clovers and +4 tickets
    const validRes = useStore.getState().redeemCoupon("  WebPiending  ");
    expect(validRes).toEqual({
      ok: true,
      code: "webpiending",
      addedClovers: 10000,
      addedTickets: 4,
      clovers: initialClovers + 10000,
      tickets: initialTickets + 4,
      redeemedCoupons: ["webpiending"],
      message: "🎉 쿠폰이 적용되었어요! 클로버 10,000개와 테마 선택권 4개를 받았어요.",
    });
    expect(useStore.getState().clovers).toBe(initialClovers + 10000);
    expect(useStore.getState().tickets).toBe(initialTickets + 4);
    expect(useStore.getState().redeemedCoupons).toEqual(["webpiending"]);

    // 3. Duplicate redemption is blocked locally
    const dupLocalRes = useStore.getState().redeemCoupon("webpiending");
    expect(dupLocalRes).toEqual({
      ok: false,
      reason: "already_redeemed",
      message: "이미 사용한 쿠폰이에요.",
    });
    expect(useStore.getState().clovers).toBe(initialClovers + 10000);
    expect(useStore.getState().tickets).toBe(initialTickets + 4);

    // 4. Remote Supabase RPC coupon redemption & server duplicate prevention
    useStore.getState().resetDemo();
    const rpcMock = vi
      .fn()
      .mockResolvedValueOnce({
        data: {
          code: "webpiending",
          addedClovers: 10000,
          addedTickets: 4,
          clovers: 10150,
          tickets: 5,
          redeemedCoupons: ["webpiending"],
        },
        error: null,
      })
      .mockResolvedValueOnce({
        data: null,
        error: { code: "23505", message: "Coupon already redeemed." },
      });

    const { client: baseClient } = createMockRoomSupabase();
    const rpcClient = {
      ...baseClient,
      rpc: rpcMock,
    } as unknown as SupabaseClient<Database>;
    const api = createSupabaseRoomClient(rpcClient);

    // Typo rejected before RPC call
    const remoteInvalid = await api.redeemCoupon("wrong-code");
    expect(remoteInvalid).toEqual({
      ok: false,
      reason: "invalid_code",
      message: "유효하지 않은 쿠폰 코드예요.",
    });
    expect(rpcMock).not.toHaveBeenCalled();

    // Valid RPC redemption updates store clovers, tickets, and redeemedCoupons
    const remoteSuccess = await api.redeemCoupon("  WEBPIENDING ");
    expect(rpcMock).toHaveBeenCalledWith("redeem_coupon", { p_code: "webpiending" });
    expect(remoteSuccess.ok).toBe(true);
    expect(useStore.getState().clovers).toBe(10150);
    expect(useStore.getState().tickets).toBe(5);
    expect(useStore.getState().redeemedCoupons).toEqual(["webpiending"]);

    // Re-applying same server coupon payload is idempotent (never double-adds clovers/tickets)
    useStore.getState().applyServerCouponRedemption({
      code: "webpiending",
      addedClovers: 10000,
      addedTickets: 4,
      clovers: 10150,
      tickets: 5,
      redeemedCoupons: ["webpiending"],
    });
    expect(useStore.getState().clovers).toBe(10150);
    expect(useStore.getState().tickets).toBe(5);

    // Second attempt is blocked by redeemedCoupons ledger
    const remoteDup = await api.redeemCoupon("webpiending");
    expect(remoteDup).toEqual({
      ok: false,
      reason: "already_redeemed",
      message: "이미 사용한 쿠폰이에요.",
    });

    // Even if local ledger was cleared (e.g., new browser session before sync), server 23505 blocks duplicate
    useStore.setState({ redeemedCoupons: [] });
    const serverDup = await api.redeemCoupon("webpiending");
    expect(serverDup).toEqual({
      ok: false,
      reason: "already_redeemed",
      message: "이미 사용한 쿠폰이에요.",
    });
    expect(useStore.getState().redeemedCoupons).toEqual(["webpiending"]);

    // 5. Account switch isolates redeemedCoupons even if new user's remote payload omits redeemedCoupons
    useStore.setState({ roomOwnerId: "u-a", redeemedCoupons: ["webpiending"] });
    const partialRemoteForB = rowToPersonalRoomState(sampleRoomRow);
    delete (partialRemoteForB as { redeemedCoupons?: string[] }).redeemedCoupons;
    useStore.getState().applyRemotePersonalRoom("u-b", partialRemoteForB);
    expect(useStore.getState().roomOwnerId).toBe("u-b");
    expect(useStore.getState().redeemedCoupons).toEqual([]);

    // Same user with partial remote response preserves existing redeemedCoupons
    useStore.setState({ roomOwnerId: "u-b", redeemedCoupons: ["webpiending"] });
    useStore.getState().applyRemotePersonalRoom("u-b", partialRemoteForB);
    expect(useStore.getState().redeemedCoupons).toEqual(["webpiending"]);

    // 6. Persist v15 -> v16 migration preserves all existing user data and initializes redeemedCoupons
    const migrate = useStore.persist.getOptions().migrate!;
    const v15State = {
      clovers: 320,
      tickets: 2,
      theme: "winter",
      ownedThemes: ["basic", "winter"],
      basicRoomColor: "pink",
      diaries: [{ id: "d-v15", date: "2026-11-20", createdAt: 1000, score: 8, text: "보존 일기", emotion: "joy", keywords: ["산책"], selectedKeywords: ["산책"], summary: "", analysisSource: "ai" }],
      snapshots: { "2026-11-20": { date: "2026-11-20", theme: "winter", placements: [], basicRoomColor: "pink" } },
      diaryRewardDates: ["2026-11-20"],
      claimedStreaks: [7],
      claimedTicketMilestones: [7],
    };
    const migrated = await migrate(v15State, 15);
    expect(migrated.clovers).toBe(320);
    expect(migrated.tickets).toBe(2);
    expect(migrated.diaries).toEqual(v15State.diaries);
    expect(migrated.snapshots).toEqual(v15State.snapshots);
    expect(migrated.diaryRewardDates).toEqual(["2026-11-20"]);
    expect(migrated.claimedStreaks).toEqual([7]);
    expect(migrated.claimedTicketMilestones).toEqual([7]);
    expect(migrated.redeemedCoupons).toEqual([]);
  });
});

