import type { SupabaseClient } from "@supabase/supabase-js";
import type { ChatMessage } from "@/components/chat/ChatPanel";
import type { ThemeId } from "@/lib/catalog";
import {
  BASE_DEFAULT_LOOK,
  parseCharacterLook,
  sanitizeLook,
  type CharacterLook,
} from "@/lib/character";
import type {
  AcquireSharedRoomEditLockRpcResponse,
  ClaimSharedRoomAttendanceRpcResponse,
  CreateSharedRoomDiaryRpcResponse,
  Database,
  DeleteSharedRoomDiaryRpcResponse,
  ExpandSharedRoomLevelRpcResponse,
  HeartbeatSharedRoomEditLockRpcResponse,
  ManageSharedRoomRpcResponse,
  PreviewSharedRoomRpcResponse,
  PurchaseSharedRoomFurnitureRpcResponse,
  ReleaseSharedRoomEditLockRpcResponse,
  SaveSharedRoomLayoutRpcResponse,
  SharedRoomActivityLogRow,
  SharedRoomCommentRow,
  SharedRoomDiaryRow,
  SharedRoomLayoutLockRow,
  SharedRoomMemberRow,
  SharedRoomMessageRow,
  SharedRoomRow,
  SharedRoomUpdate,
  TransferSharedRoomHostRpcResponse,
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
  type SharedRoomSubPage,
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

export interface ActivityLogItem {
  id: string;
  roomId: string;
  actorUserId: string | null;
  actorName: string;
  eventType: string;
  payload: Record<string, unknown>;
  createdAt: string;
  at: number;
}

export interface SharedRoomActiveLock {
  roomId: string;
  editorUserId: string;
  editorName: string;
  expiresAt: string;
}

export interface SharedRoomLiveMotion {
  userId: string;
  name: string;
  color: string;
  x: number;
  y?: number | undefined;
  z: number;
  rot?: number | undefined;
  rotationY?: number | undefined;
  pose?: "idle" | "walk" | "sit" | "lie" | undefined;
  activity?: "idle" | "walk" | "sit" | "ride" | "jump" | undefined;
  seatUid?: string | null | undefined;
  furnitureId?: string | null | undefined;
  seatIndex?: number | null | undefined;
  look?: CharacterLook | undefined;
  subPage?: SharedRoomSubPage | undefined;
}

export interface SharedRoomLiveSessionHandle {
  broadcastMotion: (motion: Omit<SharedRoomLiveMotion, "userId" | "name" | "color">) => void;
  updateMyLook?: (look: CharacterLook) => void;
  unsubscribe: () => void;
}

export type SharedRoomResult<T = void> =
  | { ok: true; data: T }
  | { ok: false; reason: SharedRoomFailureReason; message: string };

export interface SharedRoomClient {
  readonly connected: boolean;
  loadMySharedRooms(): Promise<SharedRoomResult<SharedRoomsRemotePayload>>;
  listMyRooms(): Promise<SharedRoomResult<SharedRoomsRemotePayload>>;
  createRoom(room: SharedRoom, state: SharedRoomState): Promise<SharedRoomResult<void>>;
  previewByCode(code: string): Promise<SharedRoomResult<PreviewSharedRoomRpcResponse | null>>;
  joinByCode(code: string): Promise<SharedRoomResult<{ roomId: string }>>;
  leaveRoom(roomId: string, wasHost: boolean, remainingMembers: number): Promise<SharedRoomResult<void>>;
  transferHost(roomId: string, newHostId: string): Promise<SharedRoomResult<TransferSharedRoomHostRpcResponse>>;
  renameRoom(roomId: string, name: string): Promise<SharedRoomResult<ManageSharedRoomRpcResponse>>;
  deleteRoom(roomId: string, confirmName: string): Promise<SharedRoomResult<ManageSharedRoomRpcResponse>>;
  expandRoomLevel(roomId: string): Promise<SharedRoomResult<ExpandSharedRoomLevelRpcResponse>>;
  claimAttendance(roomId: string): Promise<SharedRoomResult<ClaimSharedRoomAttendanceRpcResponse>>;
  purchaseFurniture(roomId: string, furnitureId: string): Promise<SharedRoomResult<PurchaseSharedRoomFurnitureRpcResponse>>;
  acquireEditLock(roomId: string): Promise<SharedRoomResult<AcquireSharedRoomEditLockRpcResponse>>;
  heartbeatEditLock(roomId: string, lockToken: string): Promise<SharedRoomResult<HeartbeatSharedRoomEditLockRpcResponse>>;
  releaseEditLock(roomId: string, lockToken?: string): Promise<SharedRoomResult<ReleaseSharedRoomEditLockRpcResponse>>;
  saveLayout(
    roomId: string,
    placements: Placement[],
    color?: string,
    lockToken?: string | null,
    expectedRevision?: number | null,
  ): Promise<SharedRoomResult<SaveSharedRoomLayoutRpcResponse>>;
  updateRoomState(
    roomId: string,
    state: SharedRoomState,
    badges?: Partial<Record<BadgeId, BadgeRecord>>,
    memberDays?: MemberDays,
  ): Promise<SharedRoomResult<void>>;
  updateMemberPosition(roomId: string, memberId: string, x: number, z: number): Promise<SharedRoomResult<void>>;
  updateMemberPerms(roomId: string, targetUserId: string, perms: MemberPerms): Promise<SharedRoomResult<void>>;
  createDiary(diary: SharedDiary): Promise<SharedRoomResult<CreateSharedRoomDiaryRpcResponse | void>>;
  updateDiary(diary: SharedDiary): Promise<SharedRoomResult<void>>;
  deleteDiary(diaryId: string): Promise<SharedRoomResult<DeleteSharedRoomDiaryRpcResponse | void>>;
  createComment(comment: SharedComment): Promise<SharedRoomResult<void>>;
  updateComment(comment: SharedComment): Promise<SharedRoomResult<void>>;
  deleteComment(commentId: string): Promise<SharedRoomResult<void>>;
  listMessages(roomId: string): Promise<SharedRoomResult<ChatMessage[]>>;
  sendMessage(roomId: string, text: string, authorName?: string): Promise<SharedRoomResult<ChatMessage>>;
  subscribeMessages(roomId: string, onMessage: (message: ChatMessage) => void): () => void;
  listActivityLogs(
    roomId: string,
    options?: { beforeCreatedAt?: string; beforeId?: string; limit?: number },
  ): Promise<SharedRoomResult<{ items: ActivityLogItem[]; hasMore: boolean }>>;
  subscribeActivityLogs(roomId: string, onLog: (log: ActivityLogItem) => void): () => void;
  getEditLockStatus(roomId: string): Promise<SharedRoomResult<SharedRoomActiveLock | null>>;
  subscribeRoomRealtime(
    roomId: string,
    callbacks: {
      onLockChanged?: (lock: SharedRoomActiveLock | null) => void;
      onRoomDeleted?: () => void;
    },
  ): () => void;
  joinLiveSession(
    roomId: string,
    initialMe: {
      name: string;
      color: string;
      x: number;
      z: number;
      look?: CharacterLook | undefined;
      subPage?: SharedRoomSubPage | undefined;
    },
    callbacks: {
      onOnlineUsersChange: (onlineIds: string[]) => void;
      onMemberMotion: (motion: SharedRoomLiveMotion) => void;
    },
  ): SharedRoomLiveSessionHandle;
  setLiveSubPage?: (roomId: string, subPage: SharedRoomSubPage) => void;
  leaveLiveSession?: (roomId?: string) => void;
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
  previewByCode: notConnected,
  joinByCode: notConnected,
  leaveRoom: notConnected,
  transferHost: notConnected,
  renameRoom: notConnected,
  deleteRoom: notConnected,
  expandRoomLevel: notConnected,
  claimAttendance: notConnected,
  purchaseFurniture: notConnected,
  acquireEditLock: notConnected,
  heartbeatEditLock: notConnected,
  releaseEditLock: notConnected,
  saveLayout: notConnected,
  updateRoomState: notConnected,
  updateMemberPosition: notConnected,
  updateMemberPerms: notConnected,
  createDiary: notConnected,
  updateDiary: notConnected,
  deleteDiary: notConnected,
  createComment: notConnected,
  updateComment: notConnected,
  deleteComment: notConnected,
  listMessages: notConnected,
  sendMessage: notConnected,
  subscribeMessages: () => () => {},
  listActivityLogs: notConnected,
  subscribeActivityLogs: () => () => {},
  getEditLockStatus: notConnected,
  subscribeRoomRealtime: () => () => {},
  joinLiveSession: () => ({
    broadcastMotion: () => {},
    updateMyLook: () => {},
    unsubscribe: () => {},
  }),
  setLiveSubPage: () => {},
  leaveLiveSession: () => {},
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
  memberLooks?: Map<string, CharacterLook>,
): SharedRoomsRemotePayload {
  const sharedRooms: SharedRoom[] = [];
  const sharedRoomStates: Record<string, SharedRoomState> = {};
  const sharedPerms: Record<string, Record<string, MemberPerms>> = {};
  const sharedBadges: Record<string, Partial<Record<BadgeId, BadgeRecord>>> = {};
  const sharedMemberDays: Record<string, MemberDays> = {};
  const cachedLooks = useStore.getState().characterLooks ?? {};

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
      const resolvedLook = memberLooks?.get(id) ?? cachedLooks[id];
      return {
        id,
        name,
        color: m.color || "#ffb7c5",
        x: typeof m.x === "number" && Number.isFinite(m.x) ? m.x : 0,
        z: typeof m.z === "number" && Number.isFinite(m.z) ? m.z : 1,
        ...(resolvedLook ? { look: resolvedLook } : {}),
        isDemo: false,
      };
    });

    // Ensure current user is present in the member list if they are host
    if (r.host_id === currentUserId && !mappedMembers.some((m) => m.id === ME.id)) {
      const myResolvedLook = memberLooks?.get(ME.id) ?? cachedLooks[ME.id];
      mappedMembers.unshift({
        id: ME.id,
        name: myDisplayName || "나",
        color: ME.color,
        x: 0,
        z: 0.8,
        ...(myResolvedLook ? { look: myResolvedLook } : {}),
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
      layoutRevision: typeof r.layout_revision === "number" ? r.layout_revision : 1,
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

export function rowToActivityLog(row: SharedRoomActivityLogRow, currentUserId: string): ActivityLogItem {
  return {
    id: row.id,
    roomId: row.room_id,
    actorUserId: row.actor_user_id ? toStoreUserId(row.actor_user_id, currentUserId) : null,
    actorName: row.actor_name || "멤버",
    eventType: row.event_type,
    payload: isPlainObject(row.payload) ? row.payload : {},
    createdAt: row.created_at,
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

  if (msg.includes("shared room is full") || msg.includes("max 4 members")) {
    return {
      reason: "invalid",
      message: "공유룸 정원(4명)이 가득 차서 입장할 수 없어요.",
    };
  }

  if (msg.includes("transfer host") || msg.includes("위임")) {
    return {
      reason: "forbidden",
      message: "방장을 다른 멤버에게 위임한 뒤에 나갈 수 있어요.",
    };
  }

  if (msg.includes("room name confirmation does not match")) {
    return {
      reason: "invalid",
      message: "입력한 공유룸 이름이 일치하지 않아요.",
    };
  }

  if (msg.includes("between 1 and 20 characters")) {
    return {
      reason: "invalid",
      message: "공유룸 이름은 1~20자로 입력해 주세요.",
    };
  }

  if (msg.includes("insufficient shared room clovers")) {
    return {
      reason: "invalid",
      message: "공유룸 클로버가 부족해요.",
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
  let stateEpoch = 0;
  const authoritativeClovers = new Map<string, { clovers: number; owned?: string[]; at: number }>();

  const applyAuthoritativeRoomPatch = (
    roomId: string,
    patch: {
      clovers?: number;
      owned?: string[];
      placements?: Placement[];
      color?: string;
      level?: RoomLevel;
      layoutRevision?: number;
      name?: string;
      hostId?: string;
    },
  ) => {
    stateEpoch++;
    if (typeof patch.clovers === "number") {
      const prev = authoritativeClovers.get(roomId);
      authoritativeClovers.set(roomId, {
        clovers: patch.clovers,
        ...(patch.owned ? { owned: patch.owned } : prev?.owned ? { owned: prev.owned } : {}),
        at: Date.now(),
      });
    }
    const s = useStore.getState();
    const curSt = s.sharedRoomStates?.[roomId] ?? defaultSharedState();
    const nextSt: SharedRoomState = {
      ...curSt,
      ...(typeof patch.clovers === "number" ? { clovers: patch.clovers } : {}),
      ...(Array.isArray(patch.owned) ? { owned: Array.from(new Set([...curSt.owned, ...patch.owned])) } : {}),
      ...(Array.isArray(patch.placements) ? { placements: patch.placements } : {}),
      ...(typeof patch.color === "string" && patch.color ? { color: patch.color } : {}),
      ...(patch.level !== undefined ? { level: patch.level } : {}),
      ...(typeof patch.layoutRevision === "number" ? { layoutRevision: patch.layoutRevision } : {}),
    };
    useStore.setState({
      ...(patch.name || patch.hostId
        ? {
            sharedRooms: s.sharedRooms.map((r) =>
              r.id === roomId
                ? {
                    ...r,
                    ...(patch.name ? { name: patch.name } : {}),
                    ...(patch.hostId ? { hostId: patch.hostId } : {}),
                  }
                : r,
            ),
          }
        : {}),
      sharedRoomStates: {
        ...s.sharedRoomStates,
        [roomId]: nextSt,
      },
    });
  };

  const enqueueMutation = <T>(fn: () => Promise<T>): Promise<T> => {
    lastSharedSyncedAt = 0;
    const next = mutationQueue.then(fn, fn);
    mutationQueue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  };

  interface LiveSessionListener {
    onOnlineUsersChange: (onlineIds: string[]) => void;
    onMemberMotion: (motion: SharedRoomLiveMotion) => void;
  }

  interface ManagedRoomLiveSession {
    roomId: string;
    channel: ReturnType<typeof client.channel>;
    active: boolean;
    subscribed: boolean;
    resolvedUserId: string;
    myState: SharedRoomLiveMotion;
    onlineSet: Set<string>;
    motionsByUser: Map<string, { motion: SharedRoomLiveMotion; at: number }>;
    leaveGraceTimers: Map<string, ReturnType<typeof setTimeout>>;
    listeners: Set<LiveSessionListener>;
    trackTimer: ReturnType<typeof setTimeout> | null;
    lastTrackAt: number;
    scheduleTrack: () => void;
    broadcastCurrentState: (alsoTrack: boolean) => void;
    teardown: () => void;
  }

  const PRESENCE_LEAVE_GRACE_MS = 2600;
  const TRACK_THROTTLE_MS = 320;
  let activeLiveSession: ManagedRoomLiveSession | null = null;

  const getMyCurrentLook = (override?: CharacterLook): CharacterLook => {
    const raw = override ?? useStore.getState().characterLooks?.[ME.id] ?? BASE_DEFAULT_LOOK;
    return sanitizeLook({ ...BASE_DEFAULT_LOOK, ...raw });
  };

  const cacheRemoteMemberLook = (storeUid: string, look: CharacterLook | undefined) => {
    if (!look || !storeUid || storeUid === ME.id) return;
    const s = useStore.getState();
    const prev = s.characterLooks?.[storeUid];
    if (!prev || JSON.stringify(prev) !== JSON.stringify(look)) {
      useStore.setState({
        characterLooks: {
          ...s.characterLooks,
          [storeUid]: look,
        },
      });
    }
  };

  const normalizeSubPage = (raw: unknown): SharedRoomSubPage => {
    if (raw === "diary" || raw === "shop" || raw === "memories" || raw === "room") {
      return raw;
    }
    return "room";
  };

  const parseIncomingLiveMotion = (
    p: Record<string, unknown>,
    storeUid: string,
    fallbackPrev?: SharedRoomLiveMotion,
  ): SharedRoomLiveMotion | null => {
    const rawX = typeof p["x"] === "number" && Number.isFinite(p["x"]) ? p["x"] : fallbackPrev?.x;
    const rawZ = typeof p["z"] === "number" && Number.isFinite(p["z"]) ? p["z"] : fallbackPrev?.z;
    if (typeof rawX !== "number" || typeof rawZ !== "number") return null;

    const rawRot =
      typeof p["rotationY"] === "number" && Number.isFinite(p["rotationY"])
        ? p["rotationY"]
        : typeof p["rot"] === "number" && Number.isFinite(p["rot"])
          ? p["rot"]
          : (fallbackPrev?.rotationY ?? fallbackPrev?.rot ?? 0);

    const rawPoseStr = typeof p["pose"] === "string" ? p["pose"] : "";
    const normalizedPose: "idle" | "walk" | "sit" | "lie" =
      rawPoseStr === "stand" || rawPoseStr === "idle"
        ? "idle"
        : rawPoseStr === "walk" || rawPoseStr === "sit" || rawPoseStr === "lie"
          ? rawPoseStr
          : (fallbackPrev?.pose ?? "idle");

    const rawActStr = typeof p["activity"] === "string" ? p["activity"] : "";
    const normalizedActivity: "idle" | "walk" | "sit" | "ride" | "jump" =
      rawActStr === "idle" ||
      rawActStr === "walk" ||
      rawActStr === "sit" ||
      rawActStr === "ride" ||
      rawActStr === "jump"
        ? rawActStr
        : normalizedPose === "walk"
          ? "walk"
          : normalizedPose === "sit" || normalizedPose === "lie"
            ? "sit"
            : "idle";

    const isStandingOrWalking =
      normalizedActivity === "idle" ||
      normalizedActivity === "walk" ||
      normalizedPose === "idle" ||
      normalizedPose === "walk";

    const safePose: "idle" | "walk" | "sit" | "lie" = isStandingOrWalking
      ? normalizedActivity === "walk"
        ? "walk"
        : "idle"
      : normalizedPose;

    const safeY = isStandingOrWalking
      ? 0
      : typeof p["y"] === "number" && Number.isFinite(p["y"]) && p["y"] >= 0
        ? p["y"]
        : (fallbackPrev?.y ?? 0);

    const safeSeatUid = isStandingOrWalking
      ? null
      : typeof p["seatUid"] === "string" && p["seatUid"]
        ? p["seatUid"]
        : null;
    const safeFurnitureId = isStandingOrWalking
      ? null
      : typeof p["furnitureId"] === "string" && p["furnitureId"]
        ? p["furnitureId"]
        : null;
    const safeSeatIndex = isStandingOrWalking
      ? null
      : typeof p["seatIndex"] === "number" && Number.isFinite(p["seatIndex"])
        ? p["seatIndex"]
        : null;

    const colorStr =
      typeof p["color"] === "string" && p["color"]
        ? p["color"]
        : (fallbackPrev?.color ?? "#c6d8fb");
    const parsedLook =
      parseCharacterLook(p["look"], colorStr) ??
      fallbackPrev?.look ??
      useStore.getState().characterLooks?.[storeUid];

    if (parsedLook) {
      cacheRemoteMemberLook(storeUid, parsedLook);
    }

    const subPage = p["subPage"] !== undefined ? normalizeSubPage(p["subPage"]) : (fallbackPrev?.subPage ?? "room");

    return {
      userId: storeUid,
      name: typeof p["name"] === "string" && p["name"] ? p["name"] : (fallbackPrev?.name ?? "친구"),
      color: colorStr,
      x: rawX,
      y: safeY,
      z: rawZ,
      rot: rawRot,
      rotationY: rawRot,
      pose: safePose,
      activity: normalizedActivity,
      seatUid: safeSeatUid,
      furnitureId: safeFurnitureId,
      seatIndex: safeSeatIndex,
      ...(parsedLook ? { look: parsedLook } : {}),
      subPage,
    };
  };

  const closeRoomLiveSession = (targetRoomId?: string) => {
    if (!activeLiveSession) return;
    if (targetRoomId && activeLiveSession.roomId !== targetRoomId) return;
    const session = activeLiveSession;
    activeLiveSession = null;
    session.teardown();
  };

  const updateRoomLiveSubPage = (roomId: string, subPage: SharedRoomSubPage) => {
    if (!activeLiveSession || activeLiveSession.roomId !== roomId || !activeLiveSession.active) {
      return;
    }
    const prev = activeLiveSession.myState;
    const nextIsWalking = prev.activity === "walk" && subPage !== "room";
    activeLiveSession.myState = {
      ...prev,
      ...(nextIsWalking ? { activity: "idle", pose: "idle", y: 0 } : {}),
      look: getMyCurrentLook(prev.look),
      subPage,
    };
    activeLiveSession.broadcastCurrentState(true);
  };

  const ensureRoomLiveSession = (
    roomId: string,
    initialMe: {
      name: string;
      color: string;
      x: number;
      z: number;
      look?: CharacterLook | undefined;
      subPage?: SharedRoomSubPage | undefined;
    },
    callbacks: LiveSessionListener,
  ): SharedRoomLiveSessionHandle => {
    if (activeLiveSession && activeLiveSession.roomId !== roomId) {
      closeRoomLiveSession();
    }

    if (activeLiveSession && activeLiveSession.roomId === roomId && activeLiveSession.active) {
      const existing = activeLiveSession;
      existing.listeners.add(callbacks);
      existing.myState = {
        ...existing.myState,
        name: initialMe.name || existing.myState.name,
        color: initialMe.color || existing.myState.color,
        look: getMyCurrentLook(initialMe.look ?? existing.myState.look),
        subPage: initialMe.subPage ?? "room",
      };
      // Replay current online users and motions immediately to the newly mounted view
      callbacks.onOnlineUsersChange([...existing.onlineSet]);
      for (const entry of existing.motionsByUser.values()) {
        callbacks.onMemberMotion(entry.motion);
      }
      existing.broadcastCurrentState(true);

      return {
        broadcastMotion(motion) {
          if (!existing.active) return;
          const safeX = typeof motion.x === "number" && Number.isFinite(motion.x) ? motion.x : existing.myState.x;
          const safeZ = typeof motion.z === "number" && Number.isFinite(motion.z) ? motion.z : existing.myState.z;
          const rawPoseStr = (motion.pose as string) ?? "idle";
          const safePose: "idle" | "walk" | "sit" | "lie" =
            rawPoseStr === "stand" || rawPoseStr === "idle"
              ? "idle"
              : rawPoseStr === "walk" || rawPoseStr === "sit" || rawPoseStr === "lie"
                ? rawPoseStr
                : "idle";
          const safeAct: "idle" | "walk" | "sit" | "ride" | "jump" =
            motion.activity ??
            (safePose === "walk" ? "walk" : safePose === "sit" || safePose === "lie" ? "sit" : "idle");
          const isStandingOrWalking =
            safeAct === "idle" || safeAct === "walk" || safePose === "idle" || safePose === "walk";
          const safeY =
            !isStandingOrWalking && typeof motion.y === "number" && Number.isFinite(motion.y) && motion.y >= 0
              ? motion.y
              : 0;
          const safeRot =
            typeof motion.rotationY === "number" && Number.isFinite(motion.rotationY)
              ? motion.rotationY
              : typeof motion.rot === "number" && Number.isFinite(motion.rot)
                ? motion.rot
                : (existing.myState.rotationY ?? 0);

          existing.myState = {
            ...existing.myState,
            x: safeX,
            y: safeY,
            z: safeZ,
            rot: safeRot,
            rotationY: safeRot,
            pose: isStandingOrWalking ? (safeAct === "walk" ? "walk" : "idle") : safePose,
            activity: safeAct,
            seatUid: isStandingOrWalking ? null : (motion.seatUid ?? null),
            furnitureId: isStandingOrWalking ? null : (motion.furnitureId ?? null),
            seatIndex: isStandingOrWalking ? null : (motion.seatIndex ?? null),
            look: getMyCurrentLook(motion.look ?? existing.myState.look),
            ...(motion.subPage ? { subPage: motion.subPage } : {}),
          };
          existing.broadcastCurrentState(safeAct !== "walk");
        },
        updateMyLook(look) {
          if (!existing.active) return;
          existing.myState = {
            ...existing.myState,
            look: getMyCurrentLook(look),
          };
          existing.broadcastCurrentState(true);
        },
        unsubscribe() {
          existing.listeners.delete(callbacks);
          const stillInSameSharedRoom =
            typeof window !== "undefined" &&
            typeof window.location?.pathname === "string" &&
            window.location.pathname.startsWith(`/shared-room/${roomId}`);
          if (!stillInSameSharedRoom && existing.listeners.size === 0) {
            closeRoomLiveSession(roomId);
          }
        },
      };
    }

    const resolvedUserId = useStore.getState().sharedRoomOwnerId ?? "";
    const safeStartX = typeof initialMe.x === "number" && Number.isFinite(initialMe.x) ? initialMe.x : 0;
    const safeStartZ = typeof initialMe.z === "number" && Number.isFinite(initialMe.z) ? initialMe.z : 0.8;

    const channel = client.channel(`shared_room_live:${roomId}`, {
      config: {
        broadcast: { self: false },
      },
    });

    const session: ManagedRoomLiveSession = {
      roomId,
      channel,
      active: true,
      subscribed: false,
      resolvedUserId,
      myState: {
        userId: resolvedUserId || ME.id,
        name: initialMe.name || ME.name,
        color: initialMe.color || ME.color,
        x: safeStartX,
        y: 0,
        z: safeStartZ,
        rot: 0,
        rotationY: 0,
        pose: "idle",
        activity: "idle",
        seatUid: null,
        furnitureId: null,
        seatIndex: null,
        look: getMyCurrentLook(initialMe.look),
        subPage: initialMe.subPage ?? "room",
      },
      onlineSet: new Set<string>([ME.id]),
      motionsByUser: new Map(),
      leaveGraceTimers: new Map(),
      listeners: new Set([callbacks]),
      trackTimer: null,
      lastTrackAt: 0,
      scheduleTrack() {
        if (!session.active || !session.subscribed || typeof session.channel.track !== "function") return;
        const currentUid = useStore.getState().sharedRoomOwnerId || session.resolvedUserId;
        if (!currentUid) return;
        const runTrack = () => {
          session.trackTimer = null;
          if (!session.active || !session.subscribed || typeof session.channel.track !== "function") return;
          const uidNow = useStore.getState().sharedRoomOwnerId || session.resolvedUserId;
          if (!uidNow) return;
          session.lastTrackAt = Date.now();
          void session.channel.track({
            ...session.myState,
            userId: uidNow,
            look: getMyCurrentLook(session.myState.look),
          });
        };
        const elapsed = Date.now() - session.lastTrackAt;
        if (elapsed >= TRACK_THROTTLE_MS && !session.trackTimer) {
          runTrack();
        } else if (!session.trackTimer) {
          session.trackTimer = setTimeout(runTrack, Math.max(50, TRACK_THROTTLE_MS - elapsed));
        }
      },
      broadcastCurrentState(alsoTrack) {
        if (!session.active) return;
        const currentUid = useStore.getState().sharedRoomOwnerId || session.resolvedUserId;
        if (!currentUid) return;
        const payload = {
          ...session.myState,
          userId: currentUid,
          look: getMyCurrentLook(session.myState.look),
        };
        if (session.subscribed && typeof session.channel.send === "function") {
          void session.channel.send({
            type: "broadcast",
            event: "motion",
            payload,
          });
        }
        if (alsoTrack) {
          session.scheduleTrack();
        }
      },
      teardown() {
        session.active = false;
        session.subscribed = false;
        if (session.trackTimer) {
          clearTimeout(session.trackTimer);
          session.trackTimer = null;
        }
        for (const t of session.leaveGraceTimers.values()) {
          clearTimeout(t);
        }
        session.leaveGraceTimers.clear();
        session.listeners.clear();
        const currentUid = useStore.getState().sharedRoomOwnerId || session.resolvedUserId;
        if (currentUid && typeof session.channel.send === "function") {
          try {
            void session.channel.send({
              type: "broadcast",
              event: "leave_room",
              payload: { userId: currentUid },
            });
          } catch {
            // ignore send error on teardown
          }
        }
        if (typeof session.channel.untrack === "function") {
          void session.channel.untrack();
        }
        void client.removeChannel(session.channel);
      },
    };

    const notifyOnlineUsers = () => {
      if (!session.active) return;
      const list = [...session.onlineSet];
      for (const l of session.listeners) {
        l.onOnlineUsersChange(list);
      }
    };

    const notifyMotion = (motion: SharedRoomLiveMotion) => {
      if (!session.active) return;
      for (const l of session.listeners) {
        l.onMemberMotion(motion);
      }
    };

    const cancelLeaveGrace = (storeUid: string) => {
      const timer = session.leaveGraceTimers.get(storeUid);
      if (timer) {
        clearTimeout(timer);
        session.leaveGraceTimers.delete(storeUid);
      }
    };

    const emitPresenceSync = () => {
      if (!session.active || typeof session.channel.presenceState !== "function") return;
      const state = session.channel.presenceState();
      const currentUid = useStore.getState().sharedRoomOwnerId || session.resolvedUserId;
      const presentNow = new Set<string>([ME.id]);
      const now = Date.now();

      for (const [key, presences] of Object.entries(state)) {
        const list = Array.isArray(presences) ? presences : [];
        for (const raw of list) {
          const p = (raw ?? {}) as Record<string, unknown>;
          const rawUid = typeof p["userId"] === "string" ? p["userId"] : key;
          if (!rawUid) continue;
          const storeUid = currentUid ? toStoreUserId(rawUid, currentUid) : rawUid;
          presentNow.add(storeUid);
          cancelLeaveGrace(storeUid);
          session.onlineSet.add(storeUid);

          if (storeUid !== ME.id) {
            const existingEntry = session.motionsByUser.get(storeUid);
            const parsed = parseIncomingLiveMotion(p, storeUid, existingEntry?.motion);
            if (parsed) {
              // If a live broadcast arrived within the last 500ms, keep its fresh coordinates while merging look & subPage
              const mergedMotion: SharedRoomLiveMotion =
                existingEntry && now - existingEntry.at < 500
                  ? {
                      ...existingEntry.motion,
                      name: parsed.name,
                      color: parsed.color,
                      ...(parsed.look ? { look: parsed.look } : {}),
                      ...(parsed.subPage ? { subPage: parsed.subPage } : {}),
                    }
                  : parsed;
              session.motionsByUser.set(storeUid, {
                motion: mergedMotion,
                at: existingEntry ? existingEntry.at : now,
              });
              notifyMotion(mergedMotion);
            }
          }
        }
      }

      // Apply a 2.6s grace timer before removing a user missing from presenceState()
      // so transient channel.track() re-track leave/join diffs never cause a character to disappear
      for (const existingUid of [...session.onlineSet]) {
        if (existingUid === ME.id) continue;
        if (!presentNow.has(existingUid) && !session.leaveGraceTimers.has(existingUid)) {
          const timer = setTimeout(() => {
            session.leaveGraceTimers.delete(existingUid);
            if (!session.active) return;
            // Re-check presenceState before actually removing
            let stillPresent = false;
            if (typeof session.channel.presenceState === "function") {
              const latestState = session.channel.presenceState();
              const uidNow = useStore.getState().sharedRoomOwnerId || session.resolvedUserId;
              for (const [k, presList] of Object.entries(latestState)) {
                const arr = Array.isArray(presList) ? presList : [];
                for (const item of arr) {
                  const rec = (item ?? {}) as Record<string, unknown>;
                  const rUid = typeof rec["userId"] === "string" ? rec["userId"] : k;
                  const sUid = uidNow ? toStoreUserId(rUid, uidNow) : rUid;
                  if (sUid === existingUid) {
                    stillPresent = true;
                    break;
                  }
                }
              }
            }
            if (!stillPresent) {
              session.onlineSet.delete(existingUid);
              session.motionsByUser.delete(existingUid);
              notifyOnlineUsers();
            }
          }, PRESENCE_LEAVE_GRACE_MS);
          session.leaveGraceTimers.set(existingUid, timer);
        }
      }

      notifyOnlineUsers();
    };

    channel
      .on("presence", { event: "sync" }, () => {
        emitPresenceSync();
      })
      .on("presence", { event: "join" }, () => {
        emitPresenceSync();
      })
      .on("presence", { event: "leave" }, () => {
        emitPresenceSync();
      })
      .on("broadcast", { event: "motion" }, ({ payload }) => {
        if (!session.active || !isPlainObject(payload)) return;
        const currentUid = useStore.getState().sharedRoomOwnerId || session.resolvedUserId;
        const rawUid = typeof payload["userId"] === "string" ? payload["userId"] : "";
        if (!rawUid) return;
        const storeUid = currentUid ? toStoreUserId(rawUid, currentUid) : rawUid;
        if (storeUid === ME.id) return;

        cancelLeaveGrace(storeUid);
        const wasOnline = session.onlineSet.has(storeUid);
        session.onlineSet.add(storeUid);
        if (!wasOnline) {
          notifyOnlineUsers();
        }

        const prevMotion = session.motionsByUser.get(storeUid)?.motion;
        const parsed = parseIncomingLiveMotion(payload, storeUid, prevMotion);
        if (!parsed) return;
        session.motionsByUser.set(storeUid, { motion: parsed, at: Date.now() });
        notifyMotion(parsed);
      })
      .on("broadcast", { event: "leave_room" }, ({ payload }) => {
        if (!session.active || !isPlainObject(payload)) return;
        const currentUid = useStore.getState().sharedRoomOwnerId || session.resolvedUserId;
        const rawUid = typeof payload["userId"] === "string" ? payload["userId"] : "";
        if (!rawUid) return;
        const storeUid = currentUid ? toStoreUserId(rawUid, currentUid) : rawUid;
        if (storeUid === ME.id) return;
        cancelLeaveGrace(storeUid);
        if (session.onlineSet.delete(storeUid)) {
          session.motionsByUser.delete(storeUid);
          notifyOnlineUsers();
        }
      })
      .subscribe(async (status) => {
        if (!session.active || status !== "SUBSCRIBED") return;
        session.subscribed = true;
        if (!session.resolvedUserId) {
          const { data } = await client.auth.getSession();
          session.resolvedUserId = data?.session?.user?.id ?? "";
        }
        const currentUid = useStore.getState().sharedRoomOwnerId || session.resolvedUserId;
        if (session.active && currentUid && typeof channel.track === "function") {
          session.myState = {
            ...session.myState,
            userId: currentUid,
            look: getMyCurrentLook(session.myState.look),
          };
          session.lastTrackAt = Date.now();
          void channel.track(session.myState);
        }
      });

    activeLiveSession = session;

    return {
      broadcastMotion(motion) {
        if (!session.active) return;
        const safeX = typeof motion.x === "number" && Number.isFinite(motion.x) ? motion.x : session.myState.x;
        const safeZ = typeof motion.z === "number" && Number.isFinite(motion.z) ? motion.z : session.myState.z;
        const rawPoseStr = (motion.pose as string) ?? "idle";
        const safePose: "idle" | "walk" | "sit" | "lie" =
          rawPoseStr === "stand" || rawPoseStr === "idle"
            ? "idle"
            : rawPoseStr === "walk" || rawPoseStr === "sit" || rawPoseStr === "lie"
              ? rawPoseStr
              : "idle";
        const safeAct: "idle" | "walk" | "sit" | "ride" | "jump" =
          motion.activity ??
          (safePose === "walk" ? "walk" : safePose === "sit" || safePose === "lie" ? "sit" : "idle");
        const isStandingOrWalking =
          safeAct === "idle" || safeAct === "walk" || safePose === "idle" || safePose === "walk";
        const safeY =
          !isStandingOrWalking && typeof motion.y === "number" && Number.isFinite(motion.y) && motion.y >= 0
            ? motion.y
            : 0;
        const safeRot =
          typeof motion.rotationY === "number" && Number.isFinite(motion.rotationY)
            ? motion.rotationY
            : typeof motion.rot === "number" && Number.isFinite(motion.rot)
              ? motion.rot
              : (session.myState.rotationY ?? 0);

        session.myState = {
          ...session.myState,
          x: safeX,
          y: safeY,
          z: safeZ,
          rot: safeRot,
          rotationY: safeRot,
          pose: isStandingOrWalking ? (safeAct === "walk" ? "walk" : "idle") : safePose,
          activity: safeAct,
          seatUid: isStandingOrWalking ? null : (motion.seatUid ?? null),
          furnitureId: isStandingOrWalking ? null : (motion.furnitureId ?? null),
          seatIndex: isStandingOrWalking ? null : (motion.seatIndex ?? null),
          look: getMyCurrentLook(motion.look ?? session.myState.look),
          ...(motion.subPage ? { subPage: motion.subPage } : {}),
        };
        session.broadcastCurrentState(safeAct !== "walk");
      },
      updateMyLook(look) {
        if (!session.active) return;
        session.myState = {
          ...session.myState,
          look: getMyCurrentLook(look),
        };
        session.broadcastCurrentState(true);
      },
      unsubscribe() {
        session.listeners.delete(callbacks);
        const stillInSameSharedRoom =
          typeof window !== "undefined" &&
          typeof window.location?.pathname === "string" &&
          window.location.pathname.startsWith(`/shared-room/${roomId}`);
        if (!stillInSameSharedRoom && session.listeners.size === 0) {
          closeRoomLiveSession(roomId);
        }
      },
    };
  };

  return {
    connected: true,

    async loadMySharedRooms() {
      // Wait for any in-flight room creation or mutation so we never read stale DB state
      await mutationQueue;

      const auth = await requireAuthenticatedUserId(client);
      if (!auth.ok) return auth;
      const userId = auth.data;

      const [{ data: profileRow }, { data: rooms, error: roomsErr }] = await Promise.all([
        client
          .from("profiles")
          .select("nickname")
          .eq("id", userId)
          .maybeSingle(),
        client
          .from("shared_rooms")
          .select("*")
          .order("created_at", { ascending: true }),
      ]);

      const myDisplayName = profileRow?.nickname?.trim() || "나";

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

      // Best-effort lookup of members' character_look from user_rooms (when permitted by RLS)
      const memberLooks = new Map<string, CharacterLook>();
      const uniqueMemberUserIds = Array.from(new Set(memberRows.map((m) => m.user_id).filter(Boolean)));
      if (uniqueMemberUserIds.length > 0) {
        try {
          const { data: lookRows } = await client
            .from("user_rooms")
            .select("user_id, character_look")
            .in("user_id", uniqueMemberUserIds);
          if (Array.isArray(lookRows)) {
            for (const row of lookRows) {
              const r = (row ?? {}) as { user_id?: unknown; character_look?: unknown };
              if (typeof r.user_id === "string") {
                const parsedLook = parseCharacterLook(r.character_look);
                if (parsedLook) {
                  memberLooks.set(toStoreUserId(r.user_id, userId), parsedLook);
                }
              }
            }
          }
        } catch {
          // Non-fatal: online members also broadcast their full CharacterLook via Presence & Broadcast
        }
      }

      return {
        ok: true,
        data: (() => {
          const payload = buildSharedRoomsPayload(
            userId,
            myDisplayName,
            roomList,
            memberRows,
            diariesRes.data ?? [],
            commentsRes.data ?? [],
            memberLooks,
          );
          const now = Date.now();
          for (const [rid, authEntry] of authoritativeClovers.entries()) {
            const st = payload.sharedRoomStates[rid];
            if (st && now - authEntry.at < 15_000) {
              payload.sharedRoomStates[rid] = {
                ...st,
                clovers: authEntry.clovers,
                ...(authEntry.owned ? { owned: Array.from(new Set([...st.owned, ...authEntry.owned])) } : {}),
              };
            }
          }
          return payload;
        })(),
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

        // Immediately claim the host's first-day attendance (+5 clovers) once the room row exists in DB
        if (typeof client.rpc === "function") {
          const attRes = await client.rpc("claim_shared_room_attendance", {
            p_room_id: room.id,
          });
          if (!attRes.error && attRes.data && typeof attRes.data.clovers === "number") {
            applyAuthoritativeRoomPatch(room.id, { clovers: attRes.data.clovers });
          }
        }

        return { ok: true, data: undefined };
      });
    },

    async previewByCode(code) {
      const trimmed = code.trim().toUpperCase();
      if (!/^[A-Z0-9]{6}$/.test(trimmed)) {
        return { ok: false, reason: "invalid", message: "영문+숫자 6자리를 입력해주세요" };
      }

      const auth = await requireAuthenticatedUserId(client);
      if (!auth.ok) return auth;

      const { data, error } = await client.rpc("preview_shared_room_by_code", {
        invite_code: trimmed,
      });

      if (error) {
        return { ok: false, ...mapSupabaseSharedRoomError(error) };
      }

      if (!data) {
        return {
          ok: false,
          reason: "not_found",
          message: "해당 코드의 공유룸을 찾을 수 없어요",
        };
      }

      return { ok: true, data };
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
      closeRoomLiveSession(roomId);
      const auth = await requireAuthenticatedUserId(client);
      if (!auth.ok) return auth;

      if (wasHost && remainingMembers > 0) {
        return {
          ok: false,
          reason: "forbidden",
          message: "방장을 다른 멤버에게 위임한 뒤에 나갈 수 있어요.",
        };
      }

      if (typeof client.rpc === "function") {
        const rpcRes = await client.rpc("leave_shared_room", { p_room_id: roomId });
        if (!rpcRes.error && rpcRes.data && typeof rpcRes.data === "object" && "deletedRoom" in rpcRes.data) {
          return { ok: true, data: undefined };
        }
        const msg = `${rpcRes.error?.message ?? ""}`.toLowerCase();
        if (rpcRes.error && !msg.includes("could not find") && !msg.includes("schema cache")) {
          return { ok: false, ...mapSupabaseSharedRoomError(rpcRes.error) };
        }
      }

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

    async transferHost(roomId, newHostId) {
      const auth = await requireAuthenticatedUserId(client);
      if (!auth.ok) return auth;

      const dbNewHostId = toDbUserId(newHostId, auth.data);
      const { data, error } = await client.rpc("transfer_shared_room_host", {
        p_room_id: roomId,
        p_new_host_id: dbNewHostId,
      });

      if (error) {
        return { ok: false, ...mapSupabaseSharedRoomError(error) };
      }

      return {
        ok: true,
        data: data ?? {
          roomId,
          previousHostId: auth.data,
          newHostId: dbNewHostId,
          newHostName: "새 방장",
        },
      };
    },

    async renameRoom(roomId, name) {
      const auth = await requireAuthenticatedUserId(client);
      if (!auth.ok) return auth;

      const trimmed = name.trim();
      const { data, error } = await client.rpc("manage_shared_room", {
        p_room_id: roomId,
        p_action: "rename",
        p_name: trimmed,
      });

      if (error) {
        return { ok: false, ...mapSupabaseSharedRoomError(error) };
      }

      return {
        ok: true,
        data: data ?? { roomId, action: "rename", name: trimmed },
      };
    },

    async deleteRoom(roomId, confirmName) {
      const auth = await requireAuthenticatedUserId(client);
      if (!auth.ok) return auth;

      const { data, error } = await client.rpc("manage_shared_room", {
        p_room_id: roomId,
        p_action: "delete",
        p_name: confirmName.trim(),
      });

      if (error) {
        return { ok: false, ...mapSupabaseSharedRoomError(error) };
      }

      return {
        ok: true,
        data: data ?? { roomId, action: "delete", deleted: true },
      };
    },

    async expandRoomLevel(roomId) {
      const auth = await requireAuthenticatedUserId(client);
      if (!auth.ok) return auth;

      const { data, error } = await client.rpc("expand_shared_room_level", {
        p_room_id: roomId,
      });

      if (error) {
        return { ok: false, ...mapSupabaseSharedRoomError(error) };
      }

      return {
        ok: true,
        data: data ?? { roomId, level: 2 },
      };
    },

    async claimAttendance(roomId) {
      return enqueueMutation(async () => {
        const auth = await requireAuthenticatedUserId(client);
        if (!auth.ok) return auth;

        const { data, error } = await client.rpc("claim_shared_room_attendance", {
          p_room_id: roomId,
        });

        if (error) {
          return { ok: false, ...mapSupabaseSharedRoomError(error) };
        }

        if (data && typeof data.clovers === "number") {
          applyAuthoritativeRoomPatch(roomId, { clovers: data.clovers });
        }

        return {
          ok: true,
          data: data ?? { roomId, date: "", granted: false, amount: 0, clovers: 0 },
        };
      });
    },

    async purchaseFurniture(roomId, furnitureId) {
      return enqueueMutation(async () => {
        const auth = await requireAuthenticatedUserId(client);
        if (!auth.ok) return auth;

        const { data, error } = await client.rpc("purchase_shared_room_furniture", {
          p_room_id: roomId,
          p_furniture_id: furnitureId,
        });

        if (error) {
          return { ok: false, ...mapSupabaseSharedRoomError(error) };
        }

        if (data && typeof data.clovers === "number") {
          applyAuthoritativeRoomPatch(roomId, {
            clovers: data.clovers,
            ...(Array.isArray(data.ownedFurniture) ? { owned: data.ownedFurniture } : {}),
          });
        }

        return {
          ok: true,
          data: data ?? {
            roomId,
            furnitureId,
            furnitureName: furnitureId,
            spentClovers: 0,
            clovers: 0,
            ownedFurniture: [],
          },
        };
      });
    },

    async acquireEditLock(roomId) {
      const auth = await requireAuthenticatedUserId(client);
      if (!auth.ok) return auth;

      const { data, error } = await client.rpc("acquire_shared_room_edit_lock", {
        p_room_id: roomId,
      });

      if (error) {
        return { ok: false, ...mapSupabaseSharedRoomError(error) };
      }

      return {
        ok: true,
        data: data ?? {
          acquired: true,
          roomId,
          editorUserId: auth.data,
          editorName: ME.name,
          expiresAt: new Date(Date.now() + 60_000).toISOString(),
          layoutRevision: 1,
        },
      };
    },

    async heartbeatEditLock(roomId, lockToken) {
      const auth = await requireAuthenticatedUserId(client);
      if (!auth.ok) return auth;

      const { data, error } = await client.rpc("heartbeat_shared_room_edit_lock", {
        p_room_id: roomId,
        p_lock_token: lockToken,
      });

      if (error) {
        return { ok: false, ...mapSupabaseSharedRoomError(error) };
      }

      return {
        ok: true,
        data: data ?? { ok: true, roomId },
      };
    },

    async releaseEditLock(roomId, lockToken) {
      const auth = await requireAuthenticatedUserId(client);
      if (!auth.ok) return auth;

      const { data, error } = await client.rpc("release_shared_room_edit_lock", {
        p_room_id: roomId,
        p_lock_token: lockToken ?? null,
      });

      if (error) {
        return { ok: false, ...mapSupabaseSharedRoomError(error) };
      }

      return {
        ok: true,
        data: data ?? { released: true, roomId },
      };
    },

    async saveLayout(roomId, placements, color, lockToken, expectedRevision) {
      const auth = await requireAuthenticatedUserId(client);
      if (!auth.ok) return auth;

      const { data, error } = await client.rpc("save_shared_room_layout", {
        p_room_id: roomId,
        p_lock_token: lockToken ?? null,
        p_expected_revision: expectedRevision ?? null,
        p_placements: placements,
        p_color: color ?? null,
      });

      if (error) {
        return { ok: false, ...mapSupabaseSharedRoomError(error) };
      }

      return {
        ok: true,
        data: data ?? {
          roomId,
          layoutRevision: (expectedRevision ?? 1) + 1,
          color: color ?? SHARED_DEFAULT_COLOR,
          placements,
        },
      };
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
      return enqueueMutation(async () => {
        const auth = await requireAuthenticatedUserId(client);
        if (!auth.ok) return auth;

        if (typeof client.rpc === "function") {
          const rpcRes = await client.rpc("create_shared_room_diary", {
            p_room_id: diary.roomId,
            p_text: diary.text,
            p_id: diary.id,
          });
          if (!rpcRes.error && rpcRes.data && typeof rpcRes.data === "object" && "diary" in rpcRes.data) {
            if (typeof rpcRes.data.clovers === "number") {
              applyAuthoritativeRoomPatch(diary.roomId, { clovers: rpcRes.data.clovers });
            }
            return { ok: true, data: rpcRes.data };
          }
          const msg = `${rpcRes.error?.message ?? ""}`.toLowerCase();
          if (rpcRes.error && !msg.includes("could not find") && !msg.includes("schema cache")) {
            return { ok: false, ...mapSupabaseSharedRoomError(rpcRes.error) };
          }
        }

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
      });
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

    async deleteDiary(diaryId) {
      const auth = await requireAuthenticatedUserId(client);
      if (!auth.ok) return auth;

      if (typeof client.rpc === "function") {
        const rpcRes = await client.rpc("delete_shared_room_diary", {
          p_diary_id: diaryId,
        });
        if (!rpcRes.error && rpcRes.data && typeof rpcRes.data === "object" && "deleted" in rpcRes.data) {
          return { ok: true, data: rpcRes.data };
        }
        const msg = `${rpcRes.error?.message ?? ""}`.toLowerCase();
        if (rpcRes.error && !msg.includes("could not find") && !msg.includes("schema cache")) {
          return { ok: false, ...mapSupabaseSharedRoomError(rpcRes.error) };
        }
      }

      const { error } = await client
        .from("shared_room_diaries")
        .delete()
        .eq("id", diaryId)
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

    async listActivityLogs(roomId, options) {
      const auth = await requireAuthenticatedUserId(client);
      if (!auth.ok) return auth;

      const limit = options?.limit ?? 30;
      const sevenDaysAgoIso = new Date(Date.now() - 7 * 86400_000).toISOString();
      let cutoffIso = sevenDaysAgoIso;

      const { data: memberRow } = await client
        .from("shared_room_members")
        .select("joined_at")
        .eq("room_id", roomId)
        .eq("user_id", auth.data)
        .maybeSingle();

      if (memberRow?.joined_at) {
        const joinedMs = Date.parse(memberRow.joined_at);
        const sevenMs = Date.parse(sevenDaysAgoIso);
        if (Number.isFinite(joinedMs) && joinedMs > sevenMs) {
          cutoffIso = new Date(joinedMs).toISOString();
        }
      }

      let query = client
        .from("shared_room_activity_logs")
        .select("*")
        .eq("room_id", roomId)
        .gte("created_at", cutoffIso);

      if (options?.beforeCreatedAt) {
        query = query.lt("created_at", options.beforeCreatedAt);
      }

      const { data, error } = await query
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(limit + 1);

      if (error) {
        return { ok: false, ...mapSupabaseSharedRoomError(error) };
      }

      const rows = data ?? [];
      const hasMore = rows.length > limit;
      const slice = hasMore ? rows.slice(0, limit) : rows;
      const items = slice
        .map((r) => rowToActivityLog(r, auth.data))
        .sort((a, b) => a.at - b.at);

      return {
        ok: true,
        data: { items, hasMore },
      };
    },

    subscribeActivityLogs(roomId, onLog) {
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
        .channel(`shared_room_activity_logs:${roomId}`)
        .on(
          "postgres_changes",
          {
            event: "INSERT",
            schema: "public",
            table: "shared_room_activity_logs",
            filter: `room_id=eq.${roomId}`,
          },
          (payload) => {
            if (!active) return;
            const row = payload.new as SharedRoomActivityLogRow | undefined;
            if (!row || typeof row.id !== "string" || typeof row.event_type !== "string") return;
            if (row.room_id && row.room_id !== roomId) return;
            const currentUid = useStore.getState().sharedRoomOwnerId || resolvedUserId;
            onLog(rowToActivityLog(row, currentUid));
          },
        )
        .subscribe();

      return () => {
        active = false;
        void client.removeChannel(channel);
      };
    },

    async getEditLockStatus(roomId) {
      const auth = await requireAuthenticatedUserId(client);
      if (!auth.ok) return auth;

      const { data: lockRow, error } = await client
        .from("shared_room_layout_locks")
        .select("*")
        .eq("room_id", roomId)
        .maybeSingle();

      if (error) {
        return { ok: false, ...mapSupabaseSharedRoomError(error) };
      }

      if (!lockRow || !lockRow.editor_user_id) {
        return { ok: true, data: null };
      }

      const expiresMs = Date.parse(lockRow.expires_at);
      if (Number.isFinite(expiresMs) && expiresMs <= Date.now()) {
        return { ok: true, data: null };
      }

      const mappedUserId = toStoreUserId(lockRow.editor_user_id, auth.data);
      const room = useStore.getState().sharedRooms.find((r) => r.id === roomId);
      const editorName =
        room?.members.find((m) => m.id === mappedUserId)?.name ??
        (mappedUserId === ME.id ? ME.name : "다른 멤버");

      return {
        ok: true,
        data: {
          roomId,
          editorUserId: mappedUserId,
          editorName,
          expiresAt: lockRow.expires_at,
        },
      };
    },

    subscribeRoomRealtime(roomId, callbacks) {
      let active = true;
      let resolvedUserId = useStore.getState().sharedRoomOwnerId ?? "";

      if (!resolvedUserId) {
        void client.auth.getSession().then(({ data }) => {
          if (active && data?.session?.user?.id) {
            resolvedUserId = data.session.user.id;
          }
        });
      }

      const refreshLock = async () => {
        if (!active || !callbacks.onLockChanged) return;
        const res = await this.getEditLockStatus(roomId);
        if (active && res.ok) {
          callbacks.onLockChanged(res.data);
        }
      };

      const channel = client
        .channel(`shared_room_state_sync:${roomId}`)
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "shared_rooms",
            filter: `id=eq.${roomId}`,
          },
          (payload) => {
            if (!active) return;
            if (payload.eventType === "DELETE") {
              callbacks.onRoomDeleted?.();
              return;
            }
            const row = payload.new as SharedRoomRow | undefined;
            if (!row || row.id !== roomId) return;
            const currentUid = useStore.getState().sharedRoomOwnerId || resolvedUserId;
            const level: RoomLevel = row.level === 2 || row.level === 3 ? row.level : 1;
            applyAuthoritativeRoomPatch(roomId, {
              ...(typeof row.clovers === "number" ? { clovers: row.clovers } : {}),
              ...(Array.isArray(row.owned_furniture) ? { owned: row.owned_furniture } : {}),
              ...(Array.isArray(row.placements) ? { placements: row.placements as Placement[] } : {}),
              ...(typeof row.color === "string" && row.color ? { color: row.color } : {}),
              level,
              ...(typeof row.layout_revision === "number" ? { layoutRevision: row.layout_revision } : {}),
              ...(typeof row.name === "string" && row.name ? { name: row.name } : {}),
              ...(row.host_id ? { hostId: toStoreUserId(row.host_id, currentUid) } : {}),
            });
          },
        )
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "shared_room_members",
            filter: `room_id=eq.${roomId}`,
          },
          () => {
            if (!active) return;
            const currentUid = useStore.getState().sharedRoomOwnerId || resolvedUserId;
            if (!currentUid) return;
            const epochBefore = stateEpoch;
            void this.loadMySharedRooms().then((res) => {
              if (!active || !res.ok) return;
              // Never overwrite clovers if an authoritative RPC/Realtime update arrived while this query was in flight
              if (stateEpoch !== epochBefore) {
                const latestSt = useStore.getState().sharedRoomStates?.[roomId];
                const loadedSt = res.data.sharedRoomStates[roomId];
                if (latestSt && loadedSt) {
                  res.data.sharedRoomStates[roomId] = {
                    ...loadedSt,
                    clovers: latestSt.clovers,
                    owned: Array.from(new Set([...loadedSt.owned, ...latestSt.owned])),
                    placements: latestSt.placements,
                    ...(latestSt.color ?? loadedSt.color ? { color: (latestSt.color ?? loadedSt.color)! } : {}),
                    ...(latestSt.level ?? loadedSt.level ? { level: (latestSt.level ?? loadedSt.level)! } : {}),
                  };
                }
              }
              useStore.getState().applyRemoteSharedRooms(currentUid, res.data);
            });
          },
        )
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "shared_room_layout_locks",
            filter: `room_id=eq.${roomId}`,
          },
          (payload) => {
            if (!active) return;
            if (payload.eventType === "DELETE") {
              callbacks.onLockChanged?.(null);
              return;
            }
            const row = payload.new as SharedRoomLayoutLockRow | undefined;
            if (!row || !row.editor_user_id) {
              callbacks.onLockChanged?.(null);
              return;
            }
            const expiresMs = Date.parse(row.expires_at);
            if (Number.isFinite(expiresMs) && expiresMs <= Date.now()) {
              callbacks.onLockChanged?.(null);
              return;
            }
            const currentUid = useStore.getState().sharedRoomOwnerId || resolvedUserId;
            const mappedEditorId = toStoreUserId(row.editor_user_id, currentUid);
            const room = useStore.getState().sharedRooms.find((r) => r.id === roomId);
            const editorName =
              room?.members.find((m) => m.id === mappedEditorId)?.name ??
              (mappedEditorId === ME.id ? ME.name : "다른 멤버");
            callbacks.onLockChanged?.({
              roomId,
              editorUserId: mappedEditorId,
              editorName,
              expiresAt: row.expires_at,
            });
          },
        )
        .subscribe();

      void refreshLock();

      return () => {
        active = false;
        void client.removeChannel(channel);
      };
    },

    joinLiveSession(roomId, initialMe, callbacks) {
      return ensureRoomLiveSession(roomId, initialMe, callbacks);
    },

    setLiveSubPage(roomId, subPage) {
      updateRoomLiveSubPage(roomId, subPage);
    },

    leaveLiveSession(roomId) {
      closeRoomLiveSession(roomId);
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
    onRoomRenamed: (roomId, name) => {
      void sharedRoomClient.renameRoom(roomId, name);
    },
    onRoomDeleted: (roomId, confirmName) => {
      void sharedRoomClient.deleteRoom(roomId, confirmName);
    },
    onHostTransferred: (roomId, newHostId) => {
      void sharedRoomClient.transferHost(roomId, newHostId);
    },
    onRoomExpanded: (roomId) => {
      void sharedRoomClient.expandRoomLevel(roomId);
    },
    onSharedAttendanceClaimed: (roomId) => {
      void sharedRoomClient.claimAttendance(roomId);
    },
    onSharedFurniturePurchased: (roomId, furnitureId) => {
      void sharedRoomClient.purchaseFurniture(roomId, furnitureId);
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
    onSharedDiaryDeleted: (diaryId) => {
      void sharedRoomClient.deleteDiary(diaryId);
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

const SHARED_SYNC_TTL_MS = 4_000;
let lastSharedSyncedUserId: string | null = null;
let lastSharedSyncedAt = 0;
let inFlightSharedSync: Promise<void> | null = null;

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
    lastSharedSyncedUserId = null;
    lastSharedSyncedAt = 0;
    store.resetSharedStateForGuest();
    return;
  }

  if (store.sharedRoomOwnerId !== userId) {
    lastSharedSyncedAt = 0;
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

  const isDefaultApi = api === sharedRoomClient;
  if (
    isDefaultApi &&
    lastSharedSyncedUserId === userId &&
    store.sharedRoomOwnerId === userId &&
    Date.now() - lastSharedSyncedAt < SHARED_SYNC_TTL_MS
  ) {
    return;
  }

  if (isDefaultApi && inFlightSharedSync && lastSharedSyncedUserId === userId) {
    return inFlightSharedSync;
  }

  const runSync = (async () => {
    try {
      const res = await api.loadMySharedRooms();
      if (res.ok) {
        useStore.getState().applyRemoteSharedRooms(userId, res.data);
        if (isDefaultApi) {
          lastSharedSyncedUserId = userId;
          lastSharedSyncedAt = Date.now();
        }
      } else {
        console.error("[syncSharedRoomsWithSession] Failed to load shared rooms:", res.message);
      }
    } finally {
      if (isDefaultApi) {
        inFlightSharedSync = null;
      }
    }
  })();

  if (isDefaultApi) {
    lastSharedSyncedUserId = userId;
    inFlightSharedSync = runSync;
  }
  return runSync;
}

