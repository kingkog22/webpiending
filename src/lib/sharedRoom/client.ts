import type { SupabaseClient } from "@supabase/supabase-js";
import type { ChatMessage } from "@/components/chat/ChatPanel";
import type { ThemeId } from "@/lib/catalog";
import type {
  Database,
  SharedRoomCommentRow,
  SharedRoomDiaryRow,
  SharedRoomMemberRow,
  SharedRoomMessageRow,
  SharedRoomRow,
  SharedRoomUpdate,
} from "@/lib/database.types";
import type { BadgeId, BadgeRecord, MemberDays } from "@/lib/quests";
import {
  SHARED_DEFAULT_COLOR,
  defaultSharedState,
  type MemberPerms,
  type RoomLevel,
  type SharedRoomState,
} from "@/lib/sharedRoom";
import {
  ME,
  registerSharedRoomSync,
  useStore,
  type Member,
  type Placement,
  type SharedComment,
  type SharedDiary,
  type SharedRoom,
  type SharedRoomsRemotePayload,
} from "@/lib/store";
import { supabase } from "@/lib/supabase";

export type SharedRoomFailureReason =
  | "not_connected"
  | "unauthorized"
  | "not_found"
  | "invalid"
  | "forbidden"
  | "error";

export type SharedRoomResult<T = void> =
  | { ok: true; data: T }
  | { ok: false; reason: SharedRoomFailureReason; message: string };

export interface SharedRoomClient {
  readonly connected: boolean;
  loadMySharedRooms(): Promise<SharedRoomResult<SharedRoomsRemotePayload>>;
  listMyRooms(): Promise<SharedRoomResult<SharedRoomsRemotePayload>>;
  createRoom(room: SharedRoom, state: SharedRoomState): Promise<SharedRoomResult<void>>;
  joinByCode(code: string): Promise<SharedRoomResult<{ roomId: string }>>;
  leaveRoom(roomId: string, wasHost: boolean, remainingMembers: number): Promise<SharedRoomResult<void>>;
  updateRoomState(
    roomId: string,
    state: SharedRoomState,
    badges?: Partial<Record<BadgeId, BadgeRecord>>,
    memberDays?: MemberDays,
  ): Promise<SharedRoomResult<void>>;
  updateMemberPosition(roomId: string, memberId: string, x: number, z: number): Promise<SharedRoomResult<void>>;
  updateMemberPerms(roomId: string, targetUserId: string, perms: MemberPerms): Promise<SharedRoomResult<void>>;
  createDiary(diary: SharedDiary): Promise<SharedRoomResult<void>>;
  updateDiary(diary: SharedDiary): Promise<SharedRoomResult<void>>;
  createComment(comment: SharedComment): Promise<SharedRoomResult<void>>;
  updateComment(comment: SharedComment): Promise<SharedRoomResult<void>>;
  deleteComment(commentId: string): Promise<SharedRoomResult<void>>;
  listMessages(roomId: string): Promise<SharedRoomResult<ChatMessage[]>>;
  sendMessage(roomId: string, text: string, authorName?: string): Promise<SharedRoomResult<ChatMessage>>;
  subscribeMessages(roomId: string, onMessage: (message: ChatMessage) => void): () => void;
}

export const SHARED_ROOM_NOT_CONNECTED_MESSAGE =
  "공유룸 서버 기능은 아직 연결 준비 중이에요.";

const notConnected = async () => ({
  ok: false as const,
  reason: "not_connected" as const,
  message: SHARED_ROOM_NOT_CONNECTED_MESSAGE,
});

export const pendingSharedRoomClient: SharedRoomClient = {
  connected: false,
  loadMySharedRooms: notConnected,
  listMyRooms: notConnected,
  createRoom: notConnected,
  joinByCode: notConnected,
  leaveRoom: notConnected,
  updateRoomState: notConnected,
  updateMemberPosition: notConnected,
  updateMemberPerms: notConnected,
  createDiary: notConnected,
  updateDiary: notConnected,
  createComment: notConnected,
  updateComment: notConnected,
  deleteComment: notConnected,
  listMessages: notConnected,
  sendMessage: notConnected,
  subscribeMessages: () => () => {},
};

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * Maps a DB user_id to `ME.id` ("me") when it matches the currently logged-in user,
 * so existing UI components (`r.hostId === ME.id`, `m.id === ME.id`, `d.authorId === ME.id`)
 * work without modifying frontend UI files.
 */
export function toStoreUserId(dbUserId: string, currentUserId: string): string {
  return dbUserId === currentUserId ? ME.id : dbUserId;
}

export function toDbUserId(storeUserId: string, currentUserId: string): string {
  return storeUserId === ME.id ? currentUserId : storeUserId;
}

export function buildSharedRoomsPayload(
  currentUserId: string,
  myDisplayName: string,
  rooms: SharedRoomRow[],
  members: SharedRoomMemberRow[],
  diaries: SharedRoomDiaryRow[],
  comments: SharedRoomCommentRow[],
): SharedRoomsRemotePayload {
  const sharedRooms: SharedRoom[] = [];
  const sharedRoomStates: Record<string, SharedRoomState> = {};
  const sharedPerms: Record<string, Record<string, MemberPerms>> = {};
  const sharedBadges: Record<string, Partial<Record<BadgeId, BadgeRecord>>> = {};
  const sharedMemberDays: Record<string, MemberDays> = {};

  const membersByRoom = new Map<string, SharedRoomMemberRow[]>();
  for (const m of members) {
    const list = membersByRoom.get(m.room_id) ?? [];
    list.push(m);
    membersByRoom.set(m.room_id, list);
  }

  for (const r of rooms) {
    const roomMembersRows = membersByRoom.get(r.id) ?? [];
    const mappedMembers: Member[] = roomMembersRows.map((m) => {
      const id = toStoreUserId(m.user_id, currentUserId);
      const name = id === ME.id ? (myDisplayName || m.display_name || "나") : (m.display_name || "친구");
      return {
        id,
        name,
        color: m.color || "#ffb7c5",
        x: typeof m.x === "number" ? m.x : 0,
        z: typeof m.z === "number" ? m.z : 1,
        isDemo: false,
      };
    });

    // Ensure current user is present in the member list if they are host
    if (r.host_id === currentUserId && !mappedMembers.some((m) => m.id === ME.id)) {
      mappedMembers.unshift({
        id: ME.id,
        name: myDisplayName || "나",
        color: ME.color,
        x: 0,
        z: 0.8,
        isDemo: false,
      });
    }

    const createdAt = Date.parse(r.created_at);
    sharedRooms.push({
      id: r.id,
      name: r.name,
      code: r.code,
      hostId: toStoreUserId(r.host_id, currentUserId),
      members: mappedMembers,
      ...(Number.isFinite(createdAt) ? { createdAt } : {}),
    });

    const baseSt = defaultSharedState();
    const level: RoomLevel = r.level === 2 || r.level === 3 ? r.level : 1;
    sharedRoomStates[r.id] = {
      clovers: typeof r.clovers === "number" ? r.clovers : 0,
      tickets: typeof r.tickets === "number" ? r.tickets : 0,
      owned: Array.isArray(r.owned_furniture) && r.owned_furniture.length > 0 ? r.owned_furniture : baseSt.owned,
      placements: Array.isArray(r.placements) ? (r.placements as Placement[]) : baseSt.placements,
      ownedThemes:
        Array.isArray(r.owned_themes) && r.owned_themes.length > 0
          ? (r.owned_themes as ThemeId[])
          : baseSt.ownedThemes,
      theme: (r.theme || "basic") as ThemeId,
      color: r.color || SHARED_DEFAULT_COLOR,
      level,
    };

    const roomPermMap: Record<string, MemberPerms> = {};
    for (const m of roomMembersRows) {
      const uid = toStoreUserId(m.user_id, currentUserId);
      roomPermMap[uid] = {
        decorate: Boolean(m.can_decorate),
        purchase: Boolean(m.can_purchase),
      };
    }
    sharedPerms[r.id] = roomPermMap;

    if (isPlainObject(r.badges)) {
      sharedBadges[r.id] = r.badges as Partial<Record<BadgeId, BadgeRecord>>;
    }
    if (isPlainObject(r.member_days)) {
      const rawDays = r.member_days as Record<string, unknown>;
      const convertedDays: MemberDays = {};
      for (const [dateKey, ids] of Object.entries(rawDays)) {
        if (Array.isArray(ids)) {
          convertedDays[dateKey] = ids.map((id) => toStoreUserId(String(id), currentUserId));
        }
      }
      sharedMemberDays[r.id] = convertedDays;
    }
  }

  const sharedDiaries: SharedDiary[] = diaries.map((d) => ({
    id: d.id,
    roomId: d.room_id,
    authorId: toStoreUserId(d.author_id, currentUserId),
    authorName: d.author_id === currentUserId ? (myDisplayName || d.author_name || "나") : d.author_name,
    date: d.date,
    createdAt: Date.parse(d.created_at) || Date.now(),
    updatedAt: d.updated_at ? Date.parse(d.updated_at) || null : null,
    text: d.text,
    firstOfDay: Boolean(d.first_of_day),
  }));

  const sharedComments: SharedComment[] = comments.map((c) => ({
    id: c.id,
    diaryId: c.diary_id,
    roomId: c.room_id,
    authorId: toStoreUserId(c.author_id, currentUserId),
    authorName: c.author_id === currentUserId ? (myDisplayName || c.author_name || "나") : c.author_name,
    createdAt: Date.parse(c.created_at) || Date.now(),
    updatedAt: c.updated_at ? Date.parse(c.updated_at) || null : null,
    text: c.text,
  }));

  return {
    myDisplayName,
    sharedRooms,
    sharedRoomStates,
    sharedPerms,
    sharedDiaries,
    sharedComments,
    sharedBadges,
    sharedMemberDays,
  };
}

export function rowToChatMessage(row: SharedRoomMessageRow, currentUserId: string): ChatMessage {
  return {
    id: row.id,
    authorId: toStoreUserId(row.author_id, currentUserId),
    authorName: row.author_name || "친구",
    text: row.text,
    at: Date.parse(row.created_at) || Date.now(),
  };
}

interface ErrorLike {
  code?: string;
  message?: string;
  details?: string;
}

/**
 * Maps Supabase / PostgreSQL shared-room errors to user-friendly Korean messages.
 */
export function mapSupabaseSharedRoomError(err: unknown): {
  reason: Exclude<SharedRoomFailureReason, "not_connected">;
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

  if (code === "22023" || msg.includes("invalid invite code")) {
    return {
      reason: "invalid",
      message: "영문+숫자 6자리를 입력해주세요",
    };
  }

  if (code === "23505" || msg.includes("shared_rooms_code_key") || msg.includes("duplicate key")) {
    return {
      reason: "invalid",
      message: "초대 코드가 중복되었어요. 다시 시도해 주세요.",
    };
  }

  if (code === "23514" || msg.includes("check constraint")) {
    return {
      reason: "invalid",
      message: "공유룸 입력 형식이 올바르지 않아요.",
    };
  }

  if (code === "pgrst116" || msg.includes("0 rows")) {
    return {
      reason: "not_found",
      message: "공유룸을 찾을 수 없어요.",
    };
  }

  if (
    code === "pgrst202" ||
    code === "pgrst205" ||
    msg.includes("could not find the") ||
    msg.includes("schema cache")
  ) {
    return {
      reason: "error",
      message: "서버에서 공유룸 테이블 또는 함수를 찾을 수 없어요. Supabase SQL Editor에서 최신 schema.sql을 실행해 주세요.",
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
    message: "공유룸 요청을 처리하지 못했어요. 잠시 후 다시 시도해 주세요.",
  };
}

async function requireAuthenticatedUserId(
  client: SupabaseClient<Database>,
): Promise<SharedRoomResult<string>> {
  const { data, error } = await client.auth.getSession();
  if (error) {
    return { ok: false, ...mapSupabaseSharedRoomError(error) };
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

export function createSupabaseSharedRoomClient(client: SupabaseClient<Database>): SharedRoomClient {
  let mutationQueue: Promise<unknown> = Promise.resolve();
  const enqueueMutation = <T>(fn: () => Promise<T>): Promise<T> => {
    const next = mutationQueue.then(fn, fn);
    mutationQueue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  };

  return {
    connected: true,

    async loadMySharedRooms() {
      // Wait for any in-flight room creation or mutation so we never read stale DB state
      await mutationQueue;

      const auth = await requireAuthenticatedUserId(client);
      if (!auth.ok) return auth;
      const userId = auth.data;

      const { data: profileRow } = await client
        .from("profiles")
        .select("nickname")
        .eq("id", userId)
        .maybeSingle();

      const myDisplayName = profileRow?.nickname?.trim() || "나";

      const { data: rooms, error: roomsErr } = await client
        .from("shared_rooms")
        .select("*")
        .order("created_at", { ascending: true });

      if (roomsErr) {
        console.error("[sharedRoomClient.loadMySharedRooms] Failed to query shared_rooms:", roomsErr);
        return { ok: false, ...mapSupabaseSharedRoomError(roomsErr) };
      }

      const roomList = rooms ?? [];
      if (roomList.length === 0) {
        return {
          ok: true,
          data: buildSharedRoomsPayload(userId, myDisplayName, [], [], [], []),
        };
      }

      const roomIds = roomList.map((r) => r.id);

      const [membersRes, diariesRes, commentsRes] = await Promise.all([
        client
          .from("shared_room_members")
          .select("*")
          .in("room_id", roomIds)
          .order("joined_at", { ascending: true }),
        client
          .from("shared_room_diaries")
          .select("*")
          .in("room_id", roomIds)
          .order("created_at", { ascending: true }),
        client
          .from("shared_room_comments")
          .select("*")
          .in("room_id", roomIds)
          .order("created_at", { ascending: true }),
      ]);

      if (membersRes.error) {
        console.error("[sharedRoomClient.loadMySharedRooms] Failed to query shared_room_members:", membersRes.error);
        return { ok: false, ...mapSupabaseSharedRoomError(membersRes.error) };
      }
      if (diariesRes.error) {
        console.warn("[sharedRoomClient.loadMySharedRooms] Failed to query shared_room_diaries (continuing with rooms):", diariesRes.error);
      }
      if (commentsRes.error) {
        console.warn("[sharedRoomClient.loadMySharedRooms] Failed to query shared_room_comments (continuing with rooms):", commentsRes.error);
      }

      const memberRows = membersRes.data ?? [];

      // Self-heal: if the current user is the host of any room but missing from shared_room_members, upsert them
      for (const r of roomList) {
        if (
          r.host_id === userId &&
          !memberRows.some((m) => m.room_id === r.id && m.user_id === userId)
        ) {
          void client
            .from("shared_room_members")
            .upsert(
              {
                room_id: r.id,
                user_id: userId,
                display_name: myDisplayName,
                color: ME.color,
                x: 0,
                z: 0.8,
                can_decorate: true,
                can_purchase: true,
              },
              { onConflict: "room_id,user_id" },
            );
        }
      }

      return {
        ok: true,
        data: buildSharedRoomsPayload(
          userId,
          myDisplayName,
          roomList,
          memberRows,
          diariesRes.data ?? [],
          commentsRes.data ?? [],
        ),
      };
    },

    async listMyRooms() {
      return this.loadMySharedRooms();
    },

    async createRoom(room, state) {
      return enqueueMutation(async () => {
        const auth = await requireAuthenticatedUserId(client);
        if (!auth.ok) {
          console.warn("[sharedRoomClient.createRoom] Skipped DB insert (not authenticated):", auth.message);
          return auth;
        }
        const userId = auth.data;

        const { error: roomError } = await client.from("shared_rooms").insert({
          id: room.id,
          name: room.name.trim() || "새 공유룸",
          code: room.code.toUpperCase(),
          host_id: userId,
          level: state.level ?? 1,
          color: state.color ?? SHARED_DEFAULT_COLOR,
          theme: state.theme ?? "basic",
          owned_themes: state.ownedThemes,
          owned_furniture: state.owned,
          placements: state.placements,
          clovers: state.clovers,
          tickets: state.tickets,
        });

        if (roomError) {
          console.error("[sharedRoomClient.createRoom] Failed to insert into public.shared_rooms:", roomError);
          return { ok: false, ...mapSupabaseSharedRoomError(roomError) };
        }

        const hostMember = room.members.find((m) => m.id === ME.id);
        const { error: memberError } = await client.from("shared_room_members").upsert(
          {
            room_id: room.id,
            user_id: userId,
            display_name: hostMember?.name || ME.name || "나",
            color: hostMember?.color || ME.color,
            x: hostMember?.x ?? 0,
            z: hostMember?.z ?? 0.8,
            can_decorate: true,
            can_purchase: true,
          },
          { onConflict: "room_id,user_id" },
        );

        if (memberError) {
          console.error("[sharedRoomClient.createRoom] Failed to upsert host into public.shared_room_members:", memberError);
          return { ok: false, ...mapSupabaseSharedRoomError(memberError) };
        }

        if (useStore.getState().sharedRoomOwnerId !== userId) {
          useStore.setState({ sharedRoomOwnerId: userId });
        }

        return { ok: true, data: undefined };
      });
    },

    async joinByCode(code) {
      const trimmed = code.trim().toUpperCase();
      if (!/^[A-Z0-9]{6}$/.test(trimmed)) {
        return { ok: false, reason: "invalid", message: "영문+숫자 6자리를 입력해주세요" };
      }

      const auth = await requireAuthenticatedUserId(client);
      if (!auth.ok) return auth;

      const { data: roomId, error } = await client.rpc("join_shared_room_by_code", {
        invite_code: trimmed,
      });

      if (error) {
        return { ok: false, ...mapSupabaseSharedRoomError(error) };
      }

      if (!roomId) {
        return {
          ok: false,
          reason: "not_found",
          message: "해당 코드의 공유룸을 찾을 수 없어요",
        };
      }

      const loaded = await this.loadMySharedRooms();
      if (loaded.ok) {
        useStore.getState().applyRemoteSharedRooms(auth.data, loaded.data);
      }

      return { ok: true, data: { roomId } };
    },

    async leaveRoom(roomId, wasHost, remainingMembers) {
      const auth = await requireAuthenticatedUserId(client);
      if (!auth.ok) return auth;

      const { error } = await client
        .from("shared_room_members")
        .delete()
        .eq("room_id", roomId)
        .eq("user_id", auth.data);

      if (error) {
        return { ok: false, ...mapSupabaseSharedRoomError(error) };
      }

      if (wasHost && remainingMembers === 0) {
        await client.from("shared_rooms").delete().eq("id", roomId).eq("host_id", auth.data);
      }

      return { ok: true, data: undefined };
    },

    async updateRoomState(roomId, state, badges, memberDays) {
      const auth = await requireAuthenticatedUserId(client);
      if (!auth.ok) return auth;

      const patch: SharedRoomUpdate = {
        level: state.level ?? 1,
        color: state.color ?? SHARED_DEFAULT_COLOR,
        theme: state.theme ?? "basic",
        owned_themes: state.ownedThemes,
        owned_furniture: state.owned,
        placements: state.placements,
        clovers: state.clovers,
        tickets: state.tickets,
      };

      if (badges !== undefined) {
        patch.badges = badges;
      }
      if (memberDays !== undefined) {
        const dbDays: MemberDays = {};
        for (const [dateKey, ids] of Object.entries(memberDays)) {
          dbDays[dateKey] = ids.map((id) => toDbUserId(id, auth.data));
        }
        patch.member_days = dbDays;
      }

      const { error } = await client
        .from("shared_rooms")
        .update(patch)
        .eq("id", roomId);

      if (error) {
        return { ok: false, ...mapSupabaseSharedRoomError(error) };
      }

      return { ok: true, data: undefined };
    },

    async updateMemberPosition(roomId, memberId, x, z) {
      const auth = await requireAuthenticatedUserId(client);
      if (!auth.ok) return auth;

      const dbMemberId = toDbUserId(memberId, auth.data);
      const { error } = await client
        .from("shared_room_members")
        .update({ x, z })
        .eq("room_id", roomId)
        .eq("user_id", dbMemberId);

      if (error) {
        return { ok: false, ...mapSupabaseSharedRoomError(error) };
      }

      return { ok: true, data: undefined };
    },

    async updateMemberPerms(roomId, targetUserId, perms) {
      const auth = await requireAuthenticatedUserId(client);
      if (!auth.ok) return auth;

      const dbUserId = toDbUserId(targetUserId, auth.data);
      const { error } = await client
        .from("shared_room_members")
        .update({
          can_decorate: perms.decorate,
          can_purchase: perms.purchase,
        })
        .eq("room_id", roomId)
        .eq("user_id", dbUserId);

      if (error) {
        return { ok: false, ...mapSupabaseSharedRoomError(error) };
      }

      return { ok: true, data: undefined };
    },

    async createDiary(diary) {
      const auth = await requireAuthenticatedUserId(client);
      if (!auth.ok) return auth;

      const { error } = await client.from("shared_room_diaries").insert({
        id: diary.id,
        room_id: diary.roomId,
        author_id: auth.data,
        author_name: diary.authorName || ME.name || "나",
        date: diary.date,
        text: diary.text,
        first_of_day: diary.firstOfDay,
      });

      if (error) {
        return { ok: false, ...mapSupabaseSharedRoomError(error) };
      }

      return { ok: true, data: undefined };
    },

    async updateDiary(diary) {
      const auth = await requireAuthenticatedUserId(client);
      if (!auth.ok) return auth;

      const { error } = await client
        .from("shared_room_diaries")
        .update({
          text: diary.text,
          updated_at: new Date().toISOString(),
        })
        .eq("id", diary.id)
        .eq("author_id", auth.data);

      if (error) {
        return { ok: false, ...mapSupabaseSharedRoomError(error) };
      }

      return { ok: true, data: undefined };
    },

    async createComment(comment) {
      const auth = await requireAuthenticatedUserId(client);
      if (!auth.ok) return auth;

      const { error } = await client.from("shared_room_comments").insert({
        id: comment.id,
        diary_id: comment.diaryId,
        room_id: comment.roomId,
        author_id: auth.data,
        author_name: comment.authorName || ME.name || "나",
        text: comment.text,
      });

      if (error) {
        return { ok: false, ...mapSupabaseSharedRoomError(error) };
      }

      return { ok: true, data: undefined };
    },

    async updateComment(comment) {
      const auth = await requireAuthenticatedUserId(client);
      if (!auth.ok) return auth;

      const { error } = await client
        .from("shared_room_comments")
        .update({
          text: comment.text,
          updated_at: new Date().toISOString(),
        })
        .eq("id", comment.id)
        .eq("author_id", auth.data);

      if (error) {
        return { ok: false, ...mapSupabaseSharedRoomError(error) };
      }

      return { ok: true, data: undefined };
    },

    async deleteComment(commentId) {
      const auth = await requireAuthenticatedUserId(client);
      if (!auth.ok) return auth;

      const { error } = await client
        .from("shared_room_comments")
        .delete()
        .eq("id", commentId)
        .eq("author_id", auth.data);

      if (error) {
        return { ok: false, ...mapSupabaseSharedRoomError(error) };
      }

      return { ok: true, data: undefined };
    },

    async listMessages(roomId) {
      const auth = await requireAuthenticatedUserId(client);
      if (!auth.ok) return auth;

      const { data, error } = await client
        .from("shared_room_messages")
        .select("*")
        .eq("room_id", roomId)
        .order("created_at", { ascending: true });

      if (error) {
        return { ok: false, ...mapSupabaseSharedRoomError(error) };
      }

      return {
        ok: true,
        data: (data ?? []).map((row) => rowToChatMessage(row, auth.data)),
      };
    },

    async sendMessage(roomId, text, authorName) {
      const trimmed = text.trim();
      if (!trimmed) {
        return { ok: false, reason: "invalid", message: "메시지를 입력해 주세요." };
      }

      const auth = await requireAuthenticatedUserId(client);
      if (!auth.ok) return auth;

      const { data, error } = await client
        .from("shared_room_messages")
        .insert({
          room_id: roomId,
          author_id: auth.data,
          author_name: authorName || ME.name || "나",
          text: trimmed,
        })
        .select("*")
        .single();

      if (error) {
        return { ok: false, ...mapSupabaseSharedRoomError(error) };
      }

      return {
        ok: true,
        data: rowToChatMessage(data, auth.data),
      };
    },

    subscribeMessages(roomId, onMessage) {
      let active = true;
      let resolvedUserId = useStore.getState().sharedRoomOwnerId ?? "";

      if (!resolvedUserId) {
        void client.auth.getSession().then(({ data }) => {
          if (active && data?.session?.user?.id) {
            resolvedUserId = data.session.user.id;
          }
        });
      }

      const channel = client
        .channel(`shared_room_messages:${roomId}`)
        .on(
          "postgres_changes",
          {
            event: "INSERT",
            schema: "public",
            table: "shared_room_messages",
            filter: `room_id=eq.${roomId}`,
          },
          (payload) => {
            if (!active) return;
            const row = payload.new as SharedRoomMessageRow | undefined;
            if (!row || typeof row.id !== "string" || typeof row.text !== "string") return;
            if (row.room_id && row.room_id !== roomId) return;
            const currentUid = useStore.getState().sharedRoomOwnerId || resolvedUserId;
            onMessage(rowToChatMessage(row, currentUid));
          },
        )
        .subscribe();

      return () => {
        active = false;
        void client.removeChannel(channel);
      };
    },
  };
}

export const sharedRoomClient: SharedRoomClient = supabase
  ? createSupabaseSharedRoomClient(supabase)
  : pendingSharedRoomClient;

if (sharedRoomClient.connected) {
  registerSharedRoomSync({
    onRoomCreated: (room, st) => {
      void sharedRoomClient.createRoom(room, st);
    },
    onRoomLeft: (roomId, wasHost, remaining) => {
      void sharedRoomClient.leaveRoom(roomId, wasHost, remaining);
    },
    onRoomStateUpdated: (roomId, st, badges, memberDays) => {
      void sharedRoomClient.updateRoomState(roomId, st, badges, memberDays);
    },
    onMemberMoved: (roomId, memberId, x, z) => {
      void sharedRoomClient.updateMemberPosition(roomId, memberId, x, z);
    },
    onMemberPermsUpdated: (roomId, userId, perms) => {
      void sharedRoomClient.updateMemberPerms(roomId, userId, perms);
    },
    onSharedDiaryAdded: (diary) => {
      void sharedRoomClient.createDiary(diary);
    },
    onSharedDiaryUpdated: (diary) => {
      void sharedRoomClient.updateDiary(diary);
    },
    onSharedCommentAdded: (comment) => {
      void sharedRoomClient.createComment(comment);
    },
    onSharedCommentUpdated: (comment) => {
      void sharedRoomClient.updateComment(comment);
    },
    onSharedCommentDeleted: (commentId) => {
      void sharedRoomClient.deleteComment(commentId);
    },
  });
}

/**
 * Synchronizes the local zustand shared-room cache with the current authenticated user.
 * - On logout (userId === null), resets shared rooms to clean guest state.
 * - On account switch (userA -> userB), immediately clears userA's shared rooms before loading userB's.
 */
export async function syncSharedRoomsWithSession(
  userId: string | null,
  api: SharedRoomClient = sharedRoomClient,
): Promise<void> {
  if (!api.connected) return;

  const store = useStore.getState();
  if (!userId) {
    store.resetSharedStateForGuest();
    return;
  }

  if (store.sharedRoomOwnerId !== userId) {
    store.applyRemoteSharedRooms(userId, {
      sharedRooms: [],
      sharedRoomStates: {},
      sharedPerms: {},
      sharedDiaries: [],
      sharedComments: [],
      sharedBadges: {},
      sharedMemberDays: {},
    });
  }

  const res = await api.loadMySharedRooms();
  if (res.ok) {
    useStore.getState().applyRemoteSharedRooms(userId, res.data);
  } else {
    console.error("[syncSharedRoomsWithSession] Failed to load shared rooms:", res.message);
  }
}

