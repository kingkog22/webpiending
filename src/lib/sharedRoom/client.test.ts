import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  Database,
  SharedRoomCommentRow,
  SharedRoomDiaryRow,
  SharedRoomMemberRow,
  SharedRoomRow,
} from "@/lib/database.types";
import { SHARED_DEFAULT_PLACEMENTS, defaultSharedState } from "@/lib/sharedRoom";
import { ME, useStore } from "@/lib/store";
import {
  buildSharedRoomsPayload,
  createSupabaseSharedRoomClient,
  mapSupabaseSharedRoomError,
  rowToActivityLog,
  syncSharedRoomsWithSession,
} from "./client";
import { formatActivityLogText } from "@/components/chat/ChatPanel";

const sampleRoomRow: SharedRoomRow = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "우리의 아지트",
  code: "ABC123",
  host_id: "u-host",
  level: 2,
  color: "lavender",
  theme: "basic",
  owned_themes: ["basic"],
  owned_furniture: ["bed", "desk", "chair", "sofa", "plant"],
  placements: SHARED_DEFAULT_PLACEMENTS,
  clovers: 0,
  tickets: 0,
  badges: { firstpage: { at: 1700000000000, date: "2026-11-20", notified: true } },
  member_days: { "2026-11-20": ["u-host", "u-friend"] },
  created_at: "2026-11-20T09:00:00.000Z",
  updated_at: "2026-11-20T09:00:00.000Z",
};

const sampleMembers: SharedRoomMemberRow[] = [
  {
    room_id: sampleRoomRow.id,
    user_id: "u-host",
    display_name: "우재",
    color: "#ffb7c5",
    x: 0,
    z: 0.8,
    can_decorate: true,
    can_purchase: true,
    joined_at: "2026-11-20T09:00:00.000Z",
    updated_at: "2026-11-20T09:00:00.000Z",
  },
  {
    room_id: sampleRoomRow.id,
    user_id: "u-friend",
    display_name: "민지",
    color: "#c6d8fb",
    x: 1.2,
    z: 1.0,
    can_decorate: true,
    can_purchase: false,
    joined_at: "2026-11-20T09:05:00.000Z",
    updated_at: "2026-11-20T09:05:00.000Z",
  },
];

const sampleDiaries: SharedRoomDiaryRow[] = [
  {
    id: "33333333-3333-4333-8333-333333333333",
    room_id: sampleRoomRow.id,
    author_id: "u-host",
    author_name: "우재",
    date: "2026-11-20",
    text: "공유방 첫 일기!",
    first_of_day: true,
    created_at: "2026-11-20T10:00:00.000Z",
    updated_at: null,
  },
];

const sampleComments: SharedRoomCommentRow[] = [
  {
    id: "44444444-4444-4444-8444-444444444444",
    diary_id: "33333333-3333-4333-8333-333333333333",
    room_id: sampleRoomRow.id,
    author_id: "u-friend",
    author_name: "민지",
    text: "반가워!",
    created_at: "2026-11-20T10:05:00.000Z",
    updated_at: null,
  },
];

function createMockSharedRoomSupabase(overrides: {
  sessionUserId?: string | null;
  rooms?: SharedRoomRow[];
  rpcResult?: { data: string | null; error: unknown };
} = {}) {
  const userId = overrides.sessionUserId === undefined ? "u-host" : overrides.sessionUserId;
  const rooms = overrides.rooms ?? [sampleRoomRow];

  const insertMock = vi.fn().mockResolvedValue({ data: null, error: null });
  const upsertMock = vi.fn().mockResolvedValue({ data: null, error: null });
  const updateEq2Mock = vi.fn().mockResolvedValue({ error: null });
  const updateEq1Mock = vi.fn().mockReturnValue({ eq: updateEq2Mock });
  const updateMock = vi.fn().mockReturnValue({ eq: updateEq1Mock });
  const deleteEq2Mock = vi.fn().mockResolvedValue({ error: null });
  const deleteEq1Mock = vi.fn().mockReturnValue({ eq: deleteEq2Mock });
  const deleteMock = vi.fn().mockReturnValue({ eq: deleteEq1Mock });

  const fromMock = vi.fn().mockImplementation((table: string) => {
    if (table === "profiles") {
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: vi.fn().mockResolvedValue({ data: { nickname: "우재" }, error: null }),
          }),
        }),
      };
    }
    if (table === "shared_rooms") {
      return {
        select: () => ({
          order: vi.fn().mockResolvedValue({ data: rooms, error: null }),
        }),
        insert: insertMock,
        update: updateMock,
        delete: deleteMock,
      };
    }
    if (table === "shared_room_members") {
      return {
        select: () => ({
          in: () => ({
            order: vi.fn().mockResolvedValue({ data: sampleMembers, error: null }),
          }),
        }),
        upsert: upsertMock,
        update: updateMock,
        delete: deleteMock,
      };
    }
    if (table === "shared_room_diaries") {
      return {
        select: () => ({
          in: () => ({
            order: vi.fn().mockResolvedValue({ data: sampleDiaries, error: null }),
          }),
        }),
        insert: insertMock,
        update: updateMock,
      };
    }
    if (table === "shared_room_comments") {
      return {
        select: () => ({
          in: () => ({
            order: vi.fn().mockResolvedValue({ data: sampleComments, error: null }),
          }),
        }),
        insert: insertMock,
        update: updateMock,
        delete: deleteMock,
      };
    }
    return {
      select: () => ({
        eq: () => ({
          order: vi.fn().mockResolvedValue({ data: [], error: null }),
        }),
      }),
      insert: () => ({
        select: () => ({
          single: vi.fn().mockResolvedValue({
            data: {
              id: "m-1",
              room_id: sampleRoomRow.id,
              author_id: userId ?? "u-host",
              author_name: "우재",
              text: "안녕!",
              created_at: "2026-11-20T10:10:00.000Z",
            },
            error: null,
          }),
        }),
      }),
    };
  });

  const rpcMock = vi.fn().mockResolvedValue(
    overrides.rpcResult ?? { data: sampleRoomRow.id, error: null },
  );

  let postgresChangesCallback: ((payload: { new?: unknown }) => void) | null = null;
  const subscribeMock = vi.fn();
  const channelOnMock = vi.fn();
  const channelObj = {
    on: channelOnMock,
    subscribe: subscribeMock,
  };
  channelOnMock.mockImplementation((_type, _filter, cb) => {
    postgresChangesCallback = cb as (payload: { new?: unknown }) => void;
    return channelObj;
  });
  subscribeMock.mockReturnValue(channelObj);
  const channelMock = vi.fn().mockReturnValue(channelObj);
  const removeChannelMock = vi.fn().mockResolvedValue("ok");

  const client = {
    auth: {
      getSession: vi.fn().mockResolvedValue({
        data: { session: userId ? { user: { id: userId } } : null },
        error: null,
      }),
    },
    from: fromMock,
    rpc: rpcMock,
    channel: channelMock,
    removeChannel: removeChannelMock,
  } as unknown as SupabaseClient<Database>;

  return {
    client,
    fromMock,
    insertMock,
    upsertMock,
    updateMock,
    deleteMock,
    rpcMock,
    channelMock,
    channelOnMock,
    subscribeMock,
    removeChannelMock,
    channelObj,
    emitRealtimeInsert: (row: unknown) => postgresChangesCallback?.({ new: row }),
  };
}

describe("Step 7: Supabase Shared Rooms · Invite Code RPC · Diaries · Comments · Chat integration", () => {
  it("maps DB rows to store payload, converting current user ID to ME.id ('me') while keeping other members' UUIDs", () => {
    const payload = buildSharedRoomsPayload(
      "u-host",
      "우재",
      [sampleRoomRow],
      sampleMembers,
      sampleDiaries,
      sampleComments,
    );

    expect(payload.sharedRooms).toHaveLength(1);
    const room = payload.sharedRooms[0]!;
    expect(room.hostId).toBe(ME.id);
    expect(room.members.map((m) => m.id)).toEqual([ME.id, "u-friend"]);
    expect(payload.sharedRoomStates[room.id]?.level).toBe(2);
    expect(payload.sharedRoomStates[room.id]?.color).toBe("lavender");
    expect(payload.sharedPerms[room.id]?.["u-friend"]).toEqual({
      decorate: true,
      purchase: false,
    });
    expect(payload.sharedDiaries[0]?.authorId).toBe(ME.id);
    expect(payload.sharedComments[0]?.authorId).toBe("u-friend");
    expect(payload.sharedMemberDays[room.id]?.["2026-11-20"]).toEqual([ME.id, "u-friend"]);
  });

  it("joins a shared room by 6-char invite code via SECURITY DEFINER RPC and handles not_found/invalid codes", async () => {
    const { client, rpcMock } = createMockSharedRoomSupabase();
    const api = createSupabaseSharedRoomClient(client);

    const invalidRes = await api.joinByCode("123");
    expect(invalidRes).toEqual({
      ok: false,
      reason: "invalid",
      message: "영문+숫자 6자리를 입력해주세요",
    });

    const joinRes = await api.joinByCode("abc123");
    expect(joinRes).toEqual({
      ok: true,
      data: { roomId: sampleRoomRow.id },
    });
    expect(rpcMock).toHaveBeenCalledWith("join_shared_room_by_code", { invite_code: "ABC123" });

    // Unknown code (RPC returns null)
    const { client: notFoundClient } = createMockSharedRoomSupabase({
      rpcResult: { data: null, error: null },
    });
    const notFoundApi = createSupabaseSharedRoomClient(notFoundClient);
    expect(await notFoundApi.joinByCode("ZZZZZZ")).toEqual({
      ok: false,
      reason: "not_found",
      message: "해당 코드의 공유룸을 찾을 수 없어요",
    });
  });

  it("creates a shared room, saves diaries/comments/messages, and leaves room", async () => {
    const { client, insertMock, upsertMock, deleteMock } = createMockSharedRoomSupabase();
    const api = createSupabaseSharedRoomClient(client);

    const createRes = await api.createRoom(
      {
        id: sampleRoomRow.id,
        name: "새 공유룸",
        code: "ABC123",
        hostId: ME.id,
        members: [{ id: ME.id, name: "우재", color: "#ffb7c5", x: 0, z: 0.8, isDemo: false }],
      },
      defaultSharedState(),
    );
    expect(createRes.ok).toBe(true);
    expect(insertMock).toHaveBeenCalled();
    expect(upsertMock).toHaveBeenCalled();

    const msgRes = await api.sendMessage(sampleRoomRow.id, "안녕!", "우재");
    expect(msgRes.ok).toBe(true);
    if (msgRes.ok) {
      expect(msgRes.data.text).toBe("안녕!");
      expect(msgRes.data.authorId).toBe(ME.id);
    }

    const leaveRes = await api.leaveRoom(sampleRoomRow.id, false, 1);
    expect(leaveRes.ok).toBe(true);
    expect(deleteMock).toHaveBeenCalled();
  });

  it("syncs shared rooms on login and clears previous account's shared rooms on logout or account switch", async () => {
    const { client: clientA } = createMockSharedRoomSupabase({
      sessionUserId: "u-host",
      rooms: [sampleRoomRow],
    });
    const apiA = createSupabaseSharedRoomClient(clientA);

    await syncSharedRoomsWithSession("u-host", apiA);
    expect(useStore.getState().sharedRoomOwnerId).toBe("u-host");
    expect(useStore.getState().sharedRooms).toHaveLength(1);
    expect(useStore.getState().sharedRooms[0]?.name).toBe("우리의 아지트");

    // Switch to account u-other who has 0 shared rooms
    const { client: clientB } = createMockSharedRoomSupabase({
      sessionUserId: "u-other",
      rooms: [],
    });
    const apiB = createSupabaseSharedRoomClient(clientB);

    await syncSharedRoomsWithSession("u-other", apiB);
    expect(useStore.getState().sharedRoomOwnerId).toBe("u-other");
    expect(useStore.getState().sharedRooms).toEqual([]);
    expect(useStore.getState().sharedDiaries).toEqual([]);

    // Sign out (userId = null) -> resets sharedRoomOwnerId to null
    await syncSharedRoomsWithSession(null, apiB);
    expect(useStore.getState().sharedRoomOwnerId).toBeNull();
  });

  it("maps PostgreSQL and PostgREST errors to Korean messages", () => {
    expect(mapSupabaseSharedRoomError({ code: "42501", message: "row-level security" })).toEqual({
      reason: "unauthorized",
      message: "로그인이 필요해요. 로그인 후 다시 시도해 주세요.",
    });
    expect(mapSupabaseSharedRoomError({ code: "22023", message: "Invalid invite code format" })).toEqual({
      reason: "invalid",
      message: "영문+숫자 6자리를 입력해주세요",
    });
  });

  it("subscribes to shared_room_messages postgres_changes INSERT events and cleans up channel on unsubscribe", () => {
    const {
      client,
      channelMock,
      channelOnMock,
      subscribeMock,
      removeChannelMock,
      channelObj,
      emitRealtimeInsert,
    } = createMockSharedRoomSupabase({ sessionUserId: "u-host" });
    useStore.setState({ sharedRoomOwnerId: "u-host" });

    const api = createSupabaseSharedRoomClient(client);
    const received: unknown[] = [];
    const unsubscribe = api.subscribeMessages(sampleRoomRow.id, (msg) => {
      received.push(msg);
    });

    expect(channelMock).toHaveBeenCalledWith(`shared_room_messages:${sampleRoomRow.id}`);
    expect(channelOnMock).toHaveBeenCalledWith(
      "postgres_changes",
      {
        event: "INSERT",
        schema: "public",
        table: "shared_room_messages",
        filter: `room_id=eq.${sampleRoomRow.id}`,
      },
      expect.any(Function),
    );
    expect(subscribeMock).toHaveBeenCalled();

    // Message from another member ('u-friend')
    emitRealtimeInsert({
      id: "msg-live-1",
      room_id: sampleRoomRow.id,
      author_id: "u-friend",
      author_name: "민지",
      text: "실시간 채팅 테스트!",
      created_at: "2026-11-28T10:00:00.000Z",
    });

    // Message from self ('u-host' -> mapped to ME.id)
    emitRealtimeInsert({
      id: "msg-live-2",
      room_id: sampleRoomRow.id,
      author_id: "u-host",
      author_name: "우재",
      text: "나도 안녕!",
      created_at: "2026-11-28T10:01:00.000Z",
    });

    expect(received).toHaveLength(2);
    expect(received[0]).toMatchObject({
      id: "msg-live-1",
      authorId: "u-friend",
      authorName: "민지",
      text: "실시간 채팅 테스트!",
    });
    expect(received[1]).toMatchObject({
      id: "msg-live-2",
      authorId: ME.id,
      authorName: "우재",
      text: "나도 안녕!",
    });

    // Unsubscribe cleans up channel and ignores late events
    unsubscribe();
    expect(removeChannelMock).toHaveBeenCalledWith(channelObj);

    emitRealtimeInsert({
      id: "msg-live-3",
      room_id: sampleRoomRow.id,
      author_id: "u-friend",
      author_name: "민지",
      text: "언마운트 이후 메시지",
      created_at: "2026-11-28T10:02:00.000Z",
    });
    expect(received).toHaveLength(2);
  });

  it("persists a newly created shared room to DB even before sharedRoomOwnerId is hydrated, and restores it after logout and re-login", async () => {
    const dbRooms: SharedRoomRow[] = [];
    const dbMembers: SharedRoomMemberRow[] = [];

    const insertRoomMock = vi.fn().mockImplementation(async (row: Partial<SharedRoomRow>) => {
      dbRooms.push({
        id: row.id ?? sampleRoomRow.id,
        name: row.name ?? "새 공유룸",
        code: row.code ?? "NEW123",
        host_id: row.host_id ?? "u-host",
        level: row.level ?? 1,
        color: row.color ?? "mint",
        theme: row.theme ?? "basic",
        owned_themes: row.owned_themes ?? ["basic"],
        owned_furniture: row.owned_furniture ?? ["bed", "desk", "chair"],
        placements: row.placements ?? SHARED_DEFAULT_PLACEMENTS,
        clovers: row.clovers ?? 0,
        tickets: row.tickets ?? 0,
        badges: {},
        member_days: {},
        created_at: "2026-11-28T12:00:00.000Z",
        updated_at: "2026-11-28T12:00:00.000Z",
      });
      return { data: null, error: null };
    });

    const upsertMemberMock = vi.fn().mockImplementation(async (row: Partial<SharedRoomMemberRow>) => {
      dbMembers.push({
        room_id: row.room_id ?? sampleRoomRow.id,
        user_id: row.user_id ?? "u-host",
        display_name: row.display_name ?? "우재",
        color: row.color ?? "#ffb7c5",
        x: row.x ?? 0,
        z: row.z ?? 0.8,
        can_decorate: row.can_decorate ?? true,
        can_purchase: row.can_purchase ?? true,
        joined_at: "2026-11-28T12:00:00.000Z",
        updated_at: "2026-11-28T12:00:00.000Z",
      });
      return { data: null, error: null };
    });

    const mockClient = {
      auth: {
        getSession: vi.fn().mockResolvedValue({
          data: { session: { user: { id: "u-host" } } },
          error: null,
        }),
      },
      from: vi.fn().mockImplementation((table: string) => {
        if (table === "profiles") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: vi.fn().mockResolvedValue({ data: { nickname: "우재" }, error: null }),
              }),
            }),
          };
        }
        if (table === "shared_rooms") {
          return {
            select: () => ({
              order: vi.fn().mockImplementation(async () => ({ data: [...dbRooms], error: null })),
            }),
            insert: insertRoomMock,
          };
        }
        if (table === "shared_room_members") {
          return {
            select: () => ({
              in: () => ({
                order: vi.fn().mockImplementation(async () => ({ data: [...dbMembers], error: null })),
              }),
            }),
            upsert: upsertMemberMock,
          };
        }
        return {
          select: () => ({
            in: () => ({
              order: vi.fn().mockResolvedValue({ data: [], error: null }),
            }),
          }),
        };
      }),
    } as unknown as SupabaseClient<Database>;

    const api = createSupabaseSharedRoomClient(mockClient);

    // 1. User creates a new shared room while logged in (even if sharedRoomOwnerId was null before initial sync)
    useStore.getState().resetPersonalStateForGuest();
    expect(useStore.getState().sharedRoomOwnerId).toBeNull();

    const createdRoom = useStore.getState().createSharedRoom("영구 보존 비밀기지");
    const createRes = await api.createRoom(createdRoom, defaultSharedState());
    expect(createRes.ok).toBe(true);
    expect(insertRoomMock).toHaveBeenCalledTimes(1);
    expect(upsertMemberMock).toHaveBeenCalledWith(
      expect.objectContaining({
        room_id: createdRoom.id,
        user_id: "u-host",
        can_decorate: true,
        can_purchase: true,
      }),
      { onConflict: "room_id,user_id" },
    );
    expect(useStore.getState().sharedRoomOwnerId).toBe("u-host");

    // 2. User logs out -> local store resets to guest demo rooms
    await syncSharedRoomsWithSession(null, api);
    expect(useStore.getState().sharedRoomOwnerId).toBeNull();
    expect(useStore.getState().sharedRooms.some((r) => r.id === createdRoom.id)).toBe(false);

    // 3. User logs back in -> listMyRooms / syncSharedRoomsWithSession restores the created room from DB
    await syncSharedRoomsWithSession("u-host", api);
    expect(useStore.getState().sharedRoomOwnerId).toBe("u-host");
    expect(useStore.getState().sharedRooms).toHaveLength(1);
    expect(useStore.getState().sharedRooms[0]).toMatchObject({
      id: createdRoom.id,
      name: "영구 보존 비밀기지",
      code: createdRoom.code,
      hostId: ME.id,
    });
    expect(useStore.getState().sharedPerms[createdRoom.id]?.[ME.id]).toEqual({
      decorate: true,
      purchase: true,
    });
  });

  it("formats all required system activity log event types into centered Korean system notifications", () => {
    const base = {
      id: "log-1",
      roomId: sampleRoomRow.id,
      actor_user_id: "u-host",
      actor_name: "우재",
      idempotency_key: null,
      created_at: "2026-11-30T10:00:00.000Z",
    };

    expect(
      formatActivityLogText(
        rowToActivityLog({ ...base, room_id: sampleRoomRow.id, event_type: "attendance", payload: { amount: 5 } }, "u-host"),
      ),
    ).toContain("출석으로 공유 클로버 +5개");

    expect(
      formatActivityLogText(
        rowToActivityLog({ ...base, room_id: sampleRoomRow.id, event_type: "first_diary", payload: { amount: 10 } }, "u-host"),
      ),
    ).toContain("첫 공유 일기로 공유 클로버 +10개");

    expect(
      formatActivityLogText(
        rowToActivityLog(
          { ...base, room_id: sampleRoomRow.id, event_type: "purchase", payload: { furnitureName: "트램펄린", price: 130 } },
          "u-host",
        ),
      ),
    ).toContain("'트램펄린' 가구를 구매했어요 (-130 클로버)");

    expect(
      formatActivityLogText(
        rowToActivityLog({ ...base, room_id: sampleRoomRow.id, event_type: "transfer_host", payload: { newHostName: "민지" } }, "u-host"),
      ),
    ).toContain("민지님에게 방장을 위임했어요");

    expect(
      formatActivityLogText(
        rowToActivityLog(
          { ...base, room_id: sampleRoomRow.id, event_type: "permission", payload: { targetName: "민지", canDecorate: true } },
          "u-host",
        ),
      ),
    ).toContain("민지님에게 가구 꾸미기 권한을 부여했어요");

    expect(
      formatActivityLogText(
        rowToActivityLog({ ...base, room_id: sampleRoomRow.id, event_type: "save_layout", payload: {} }, "u-host"),
      ),
    ).toContain("방 가구 배치를 새로 저장했어요");
  });

  it("handles edit lock RPC lifecycle (acquire, heartbeat, release, saveLayout) and live 3D Presence/Broadcast session", async () => {
    const rpcMock = vi.fn().mockImplementation(async (fnName: string) => {
      if (fnName === "acquire_shared_room_edit_lock") {
        return {
          data: {
            acquired: true,
            roomId: sampleRoomRow.id,
            editorUserId: "u-host",
            editorName: "우재",
            lockToken: "tok-123",
            expiresAt: "2026-11-30T10:01:00.000Z",
            layoutRevision: 3,
          },
          error: null,
        };
      }
      if (fnName === "heartbeat_shared_room_edit_lock") {
        return { data: { ok: true, roomId: sampleRoomRow.id, expiresAt: "2026-11-30T10:02:00.000Z" }, error: null };
      }
      if (fnName === "save_shared_room_layout") {
        return {
          data: {
            roomId: sampleRoomRow.id,
            layoutRevision: 4,
            color: "pink",
            placements: SHARED_DEFAULT_PLACEMENTS,
          },
          error: null,
        };
      }
      if (fnName === "release_shared_room_edit_lock") {
        return { data: { released: true, roomId: sampleRoomRow.id }, error: null };
      }
      return { data: null, error: null };
    });

    let broadcastCb: ((msg: { payload: unknown }) => void) | null = null;
    const sendMock = vi.fn().mockResolvedValue("ok");
    const trackMock = vi.fn().mockResolvedValue("ok");
    const untrackMock = vi.fn().mockResolvedValue("ok");
    const removeChannelMock = vi.fn().mockResolvedValue("ok");

    const channelObj = {
      on: vi.fn().mockImplementation((type: string, filter: { event?: string }, cb: (arg: { payload: unknown }) => void) => {
        if (type === "broadcast" && filter?.event === "motion") {
          broadcastCb = cb;
        }
        return channelObj;
      }),
      subscribe: vi.fn().mockImplementation((cb?: (status: string) => void) => {
        if (cb) cb("SUBSCRIBED");
        return channelObj;
      }),
      presenceState: vi.fn().mockReturnValue({
        "u-friend": [{ userId: "u-friend", name: "민지", color: "#d9cdf3", x: 1.2, z: -0.5, pose: "sit", seatUid: "s-sofa", furnitureId: "sofa" }],
      }),
      track: trackMock,
      untrack: untrackMock,
      send: sendMock,
    };

    const mockClient = {
      auth: {
        getSession: vi.fn().mockResolvedValue({
          data: { session: { user: { id: "u-host" } } },
          error: null,
        }),
      },
      rpc: rpcMock,
      channel: vi.fn().mockReturnValue(channelObj),
      removeChannel: removeChannelMock,
    } as unknown as SupabaseClient<Database>;

    const api = createSupabaseSharedRoomClient(mockClient);

    const acq = await api.acquireEditLock(sampleRoomRow.id);
    expect(acq.ok).toBe(true);
    if (acq.ok) {
      expect(acq.data.acquired).toBe(true);
      expect(acq.data.lockToken).toBe("tok-123");
    }

    const hb = await api.heartbeatEditLock(sampleRoomRow.id, "tok-123");
    expect(hb.ok).toBe(true);

    const sv = await api.saveLayout(sampleRoomRow.id, SHARED_DEFAULT_PLACEMENTS, "pink", "tok-123", 3);
    expect(sv.ok).toBe(true);
    if (sv.ok) {
      expect(sv.data.layoutRevision).toBe(4);
    }

    const rel = await api.releaseEditLock(sampleRoomRow.id, "tok-123");
    expect(rel.ok).toBe(true);

    useStore.setState({ sharedRoomOwnerId: "u-host" });
    const motions: unknown[] = [];
    const live = api.joinLiveSession(
      sampleRoomRow.id,
      { name: "우재", color: "#ffb7c5", x: 0, z: 0.8 },
      {
        onOnlineUsersChange: () => {},
        onMemberMotion: (m) => motions.push(m),
      },
    );

    live.broadcastMotion({
      x: 0.5,
      y: 0,
      z: 1.1,
      rot: 1.5,
      rotationY: 1.5,
      pose: "walk",
      activity: "walk",
      seatUid: null,
      furnitureId: null,
      seatIndex: null,
    });
    expect(sendMock).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "broadcast",
        event: "motion",
      }),
    );

    expect(broadcastCb).not.toBeNull();
    broadcastCb!({
      payload: {
        userId: "u-friend",
        name: "민지",
        color: "#d9cdf3",
        x: -1,
        y: 0.35,
        z: 0.5,
        rot: 0.5,
        rotationY: 0.5,
        pose: "sit",
        activity: "ride",
        seatUid: "s-swing",
        furnitureId: "swing",
        seatIndex: 0,
      },
    });
    expect(motions).toHaveLength(1);
    expect(motions[0]).toMatchObject({
      userId: "u-friend",
      name: "민지",
      y: 0.35,
      rotationY: 0.5,
      pose: "sit",
      activity: "ride",
      furnitureId: "swing",
      seatIndex: 0,
    });

    live.unsubscribe();
    expect(untrackMock).toHaveBeenCalled();
    expect(removeChannelMock).toHaveBeenCalledWith(channelObj);
  });

  it("prevents stale loadMySharedRooms responses from overwriting newer RPC/Realtime clover balances", async () => {
    const { client } = createMockSharedRoomSupabase({
      sessionUserId: "u-host",
      rooms: [{ ...sampleRoomRow, clovers: 5 }],
    });
    (client as unknown as { rpc: ReturnType<typeof vi.fn> }).rpc = vi.fn().mockImplementation(async (fnName: string) => {
      if (fnName === "claim_shared_room_attendance") {
        return {
          data: {
            roomId: sampleRoomRow.id,
            date: "2026-11-30",
            granted: true,
            amount: 5,
            clovers: 10,
          },
          error: null,
        };
      }
      if (fnName === "create_shared_room_diary") {
        return {
          data: {
            diary: {
              id: "d-1",
              room_id: sampleRoomRow.id,
              author_id: "u-host",
              author_name: "우재",
              date: "2026-11-30",
              text: "일기",
              first_of_day: true,
              created_at: "2026-11-30T10:00:00.000Z",
              updated_at: null,
            },
            firstOfDay: true,
            earned: 10,
            clovers: 20,
          },
          error: null,
        };
      }
      return { data: null, error: null };
    });

    const api = createSupabaseSharedRoomClient(client);
    await syncSharedRoomsWithSession("u-host", api);
    expect(useStore.getState().sharedRoomStates[sampleRoomRow.id]?.clovers).toBe(5);

    // 1. Attendance RPC returns clovers = 10 -> immediately applied
    const attRes = await api.claimAttendance(sampleRoomRow.id);
    expect(attRes.ok).toBe(true);
    expect(useStore.getState().sharedRoomStates[sampleRoomRow.id]?.clovers).toBe(10);

    // 2. Diary RPC returns clovers = 20 -> immediately applied
    const diaryRes = await api.createDiary({
      id: "d-1",
      roomId: sampleRoomRow.id,
      authorId: ME.id,
      authorName: "우재",
      date: "2026-11-30",
      createdAt: Date.now(),
      updatedAt: null,
      text: "일기",
      firstOfDay: true,
    });
    expect(diaryRes.ok).toBe(true);
    expect(useStore.getState().sharedRoomStates[sampleRoomRow.id]?.clovers).toBe(20);

    // 3. Even if a stale loadMySharedRooms response returns old DB row (clovers: 5), authoritative balance (20) is preserved
    await syncSharedRoomsWithSession("u-host", api);
    expect(useStore.getState().sharedRoomStates[sampleRoomRow.id]?.clovers).toBe(20);
  });
});

