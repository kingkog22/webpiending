import type { SupabaseClient } from "@supabase/supabase-js";
import type { AnalysisResult, EmotionId } from "@/lib/ai/analyzer";
import { STREAK_REWARDS, TICKET_MILESTONES, type Reward } from "@/lib/catalog";
import type {
  CreatePersonalDiaryRpcResponse,
  Database,
  DiaryRow,
  DiaryUpdate,
  ServerPersonalDiaryRewardPayload,
} from "@/lib/database.types";
import {
  dateKey,
  getCalendarKeywordsForDate,
  getRepresentativeKeyword,
  useStore,
  type Diary,
} from "@/lib/store";
import { supabase } from "@/lib/supabase";

export { getCalendarKeywordsForDate, getRepresentativeKeyword };

export type DiaryFailureReason =
  | "not_connected"
  | "unauthorized"
  | "past_date"
  | "invalid_keyword"
  | "duplicate_date"
  | "invalid"
  | "not_found"
  | "error";

export type DiaryResult<T = void> =
  | { ok: true; data: T }
  | { ok: false; reason: DiaryFailureReason; message: string };

export interface DiaryListFilter {
  /** Exact KST date key (YYYY-MM-DD) */
  date?: string;
  /** Month prefix (YYYY-MM) */
  yearMonth?: string;
}

export interface CreateDiaryInput {
  id?: string;
  date: string;
  score: number;
  text: string;
  emotion: EmotionId;
  keywords: string[];
  selectedKeywords: string[];
  summary: string;
  analysisSource: AnalysisResult["source"];
}

export interface UpdateDiaryPatch {
  text?: string;
  score?: number;
  emotion?: EmotionId;
  keywords?: string[];
  selectedKeywords?: string[];
  summary?: string;
}

export interface ServerDiaryRewardSummary {
  firstOfDay: boolean;
  earned: number;
  milestoneClovers: number;
  totalEarnedClovers: number;
  earnedTickets: number;
  rewards: { days: number; rewards: Reward[] }[];
  ticketRewards: { count: number; tickets: number }[];
  streak: number;
  totalDiaryDays: number;
  clovers: number;
  tickets: number;
  diaryRewardDates: string[];
  claimedStreaks: number[];
  claimedTicketMilestones: number[];
}

export type CreatedDiaryWithReward = Diary & {
  reward?: ServerDiaryRewardSummary | undefined;
};

export interface DiaryClient {
  readonly connected: boolean;
  listDiaries(filter?: DiaryListFilter): Promise<DiaryResult<Diary[]>>;
  listDiariesByDate(date: string): Promise<DiaryResult<Diary[]>>;
  getDiaryByDate(date: string): Promise<DiaryResult<Diary | null>>;
  getDiaryById(id: string): Promise<DiaryResult<Diary | null>>;
  createDiary(input: CreateDiaryInput): Promise<DiaryResult<CreatedDiaryWithReward>>;
  updateDiary(id: string, patch: UpdateDiaryPatch): Promise<DiaryResult<Diary>>;
  deleteDiary(id: string): Promise<DiaryResult<void>>;
}

export const DIARY_NOT_CONNECTED_MESSAGE =
  "일기 서버 기능은 아직 연결 준비 중이에요.";

const notConnected = async () => ({
  ok: false as const,
  reason: "not_connected" as const,
  message: DIARY_NOT_CONNECTED_MESSAGE,
});

export const pendingDiaryClient: DiaryClient = {
  connected: false,
  listDiaries: notConnected,
  listDiariesByDate: notConnected,
  getDiaryByDate: notConnected,
  getDiaryById: notConnected,
  createDiary: notConnected,
  updateDiary: notConnected,
  deleteDiary: notConnected,
};

const VALID_EMOTIONS = new Set<EmotionId>(["joy", "calm", "excited", "sad", "angry", "tired"]);

/**
 * Validates that the user selected exactly 1 representative keyword and that it belongs
 * to the AI-extracted keywords list for that diary.
 */
export function validateRepresentativeKeyword(
  keywords: readonly string[],
  selectedKeywords: readonly string[],
): { ok: true; keyword: string } | { ok: false; reason: "invalid_keyword"; message: string } {
  if (!Array.isArray(selectedKeywords) || selectedKeywords.length !== 1) {
    return {
      ok: false,
      reason: "invalid_keyword",
      message: "대표 키워드는 1개만 선택해 주세요.",
    };
  }
  const picked = typeof selectedKeywords[0] === "string" ? selectedKeywords[0].trim() : "";
  if (!picked) {
    return {
      ok: false,
      reason: "invalid_keyword",
      message: "대표 키워드를 선택해 주세요.",
    };
  }
  if (!Array.isArray(keywords) || !keywords.includes(picked)) {
    return {
      ok: false,
      reason: "invalid_keyword",
      message: "AI가 추출한 키워드 중에서 대표 키워드를 1개 선택해 주세요.",
    };
  }
  return { ok: true, keyword: picked };
}

export function rowToDiary(row: DiaryRow): Diary {
  const parsedCreated = Date.parse(row.created_at);
  const parsedUpdated = row.updated_at ? Date.parse(row.updated_at) : NaN;
  const emotion = VALID_EMOTIONS.has(row.emotion as EmotionId)
    ? (row.emotion as EmotionId)
    : "calm";
  const analysisSource: AnalysisResult["source"] =
    row.analysis_source === "ai" ? "ai" : "sample";

  return {
    id: row.id,
    date: row.date,
    createdAt: Number.isFinite(parsedCreated) ? parsedCreated : Date.now(),
    updatedAt: Number.isFinite(parsedUpdated) ? parsedUpdated : null,
    score: row.score,
    text: row.text,
    emotion,
    keywords: Array.isArray(row.keywords) ? row.keywords : [],
    selectedKeywords: Array.isArray(row.selected_keywords) ? row.selected_keywords : [],
    summary: row.summary ?? "",
    analysisSource,
  };
}

/** Sorts diaries by date DESC, then by original creation timestamp (createdAt) DESC (latest first). */
export function sortDiariesLatestFirst(diaries: readonly Diary[]): Diary[] {
  return [...diaries].sort((a, b) => {
    if (a.date !== b.date) return b.date.localeCompare(a.date);
    return b.createdAt - a.createdAt;
  });
}

function toRewardSummary(payload: ServerPersonalDiaryRewardPayload): ServerDiaryRewardSummary {
  const milestoneDays = Array.isArray(payload.newStreakMilestones) ? payload.newStreakMilestones : [];
  const ticketCounts = Array.isArray(payload.newTicketMilestones) ? payload.newTicketMilestones : [];
  return {
    firstOfDay: Boolean(payload.firstOfDay),
    earned: payload.earned ?? 0,
    milestoneClovers: payload.milestoneClovers ?? 0,
    totalEarnedClovers: payload.totalEarnedClovers ?? payload.earned ?? 0,
    earnedTickets: payload.earnedTickets ?? 0,
    rewards: STREAK_REWARDS.filter((r) => milestoneDays.includes(r.days)),
    ticketRewards: TICKET_MILESTONES.filter((m) => ticketCounts.includes(m.count)),
    streak: payload.streak ?? 1,
    totalDiaryDays: payload.totalDiaryDays ?? (payload.diaryRewardDates ?? []).length,
    clovers: payload.clovers,
    tickets: payload.tickets,
    diaryRewardDates: Array.isArray(payload.diaryRewardDates) ? payload.diaryRewardDates : [],
    claimedStreaks: Array.isArray(payload.claimedStreaks) ? payload.claimedStreaks : [],
    claimedTicketMilestones: Array.isArray(payload.claimedTicketMilestones)
      ? payload.claimedTicketMilestones
      : [],
  };
}

interface ErrorLike {
  code?: string;
  message?: string;
  details?: string;
  status?: number;
}

/**
 * Maps Supabase / PostgreSQL diary errors to user-friendly Korean messages.
 */
export function mapSupabaseDiaryError(err: unknown): {
  reason: Exclude<DiaryFailureReason, "not_connected">;
  message: string;
} {
  const e = (err ?? {}) as ErrorLike;
  const code = (e.code ?? "").toLowerCase();
  const msg = `${e.message ?? ""} ${e.details ?? ""}`.toLowerCase();

  if (
    msg.includes("only today") ||
    msg.includes("past diaries") ||
    msg.includes("cannot be modified")
  ) {
    return {
      reason: "past_date",
      message: "오늘 날짜(KST)의 일기만 작성·수정·삭제할 수 있어요.",
    };
  }

  if (msg.includes("representative keyword")) {
    return {
      reason: "invalid_keyword",
      message: "AI가 추출한 키워드 중에서 대표 키워드를 1개 선택해 주세요.",
    };
  }

  if (
    code === "23505" ||
    msg.includes("diaries_user_id_date_key") ||
    msg.includes("duplicate key")
  ) {
    return {
      reason: "duplicate_date",
      message: "일기 ID가 중복되었어요. 잠시 후 다시 시도해 주세요.",
    };
  }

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

  if (code === "23514" || code === "22023" || msg.includes("check constraint")) {
    return {
      reason: "invalid",
      message: "일기 입력 형식이 올바르지 않아요. 내용과 기분 점수를 확인해 주세요.",
    };
  }

  if (code === "pgrst116" || msg.includes("0 rows")) {
    return {
      reason: "not_found",
      message: "일기를 찾을 수 없거나 권한이 없어요.",
    };
  }

  if (
    code === "pgrst205" ||
    msg.includes("could not find the table") ||
    msg.includes("schema cache")
  ) {
    return {
      reason: "error",
      message: "서버에서 일기 테이블을 찾을 수 없어요. Supabase SQL Editor에서 최신 schema.sql을 실행해 주세요.",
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
    message: "일기를 처리하지 못했어요. 잠시 후 다시 시도해 주세요.",
  };
}

async function requireAuthenticatedUserId(
  client: SupabaseClient<Database>,
): Promise<DiaryResult<string>> {
  const { data, error } = await client.auth.getSession();
  if (error) {
    return { ok: false, ...mapSupabaseDiaryError(error) };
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

export function createSupabaseDiaryClient(client: SupabaseClient<Database>): DiaryClient {
  // Per-client serialization queue so concurrent createDiary calls never race on first-of-day reward calculation
  let createQueue: Promise<unknown> = Promise.resolve();
  const enqueueCreate = <T>(fn: () => Promise<T>): Promise<T> => {
    const next = createQueue.then(fn, fn);
    createQueue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  };

  return {
    connected: true,

    async listDiaries(filter) {
      const auth = await requireAuthenticatedUserId(client);
      if (!auth.ok) return auth;

      let query = client
        .from("diaries")
        .select("*")
        .eq("user_id", auth.data);

      if (filter?.date) {
        query = query.eq("date", filter.date);
      } else if (filter?.yearMonth) {
        query = query.like("date", `${filter.yearMonth}-%`);
      }

      const { data, error } = await query
        .order("date", { ascending: false })
        .order("created_at", { ascending: false });

      if (error) {
        return { ok: false, ...mapSupabaseDiaryError(error) };
      }

      return {
        ok: true,
        data: sortDiariesLatestFirst((data ?? []).map(rowToDiary)),
      };
    },

    async listDiariesByDate(date) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        return { ok: false, reason: "invalid", message: "올바른 날짜 형식이 아니에요." };
      }
      return this.listDiaries({ date });
    },

    async getDiaryByDate(date) {
      const res = await this.listDiariesByDate(date);
      if (!res.ok) return res;
      return {
        ok: true,
        data: res.data[0] ?? null,
      };
    },

    async getDiaryById(id) {
      if (!id || !id.trim()) {
        return { ok: false, reason: "invalid", message: "일기 정보를 찾을 수 없어요." };
      }
      const auth = await requireAuthenticatedUserId(client);
      if (!auth.ok) return auth;

      const { data, error } = await client
        .from("diaries")
        .select("*")
        .eq("user_id", auth.data)
        .eq("id", id)
        .maybeSingle();

      if (error) {
        return { ok: false, ...mapSupabaseDiaryError(error) };
      }

      return {
        ok: true,
        data: data ? rowToDiary(data) : null,
      };
    },

    async createDiary(input) {
      return enqueueCreate(async () => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) {
          return { ok: false, reason: "invalid", message: "올바른 날짜 형식이 아니에요." };
        }
        const today = dateKey();
        if (input.date !== today) {
          return {
            ok: false,
            reason: "past_date",
            message: "오늘 날짜(KST)의 일기만 작성할 수 있어요.",
          };
        }

        const trimmedText = input.text.trim();
        if (!trimmedText) {
          return { ok: false, reason: "invalid", message: "일기 내용을 입력해 주세요." };
        }
        if (!Number.isInteger(input.score) || input.score < 1 || input.score > 10) {
          return { ok: false, reason: "invalid", message: "기분 점수는 1~10점 사이여야 해요." };
        }

        const kwCheck = validateRepresentativeKeyword(input.keywords, input.selectedKeywords);
        if (!kwCheck.ok) {
          return kwCheck;
        }
        const normalizedSelectedKeywords = [kwCheck.keyword];

        const auth = await requireAuthenticatedUserId(client);
        if (!auth.ok) return auth;

        // 1. Prefer atomic server RPC (create_personal_diary) with FOR UPDATE row locking on public.user_rooms
        const rpcFn = (client as { rpc?: SupabaseClient<Database>["rpc"] }).rpc;
        if (typeof rpcFn === "function") {
          const { data: rpcData, error: rpcError } = await client.rpc("create_personal_diary", {
            p_date: input.date,
            p_score: input.score,
            p_text: trimmedText,
            p_emotion: input.emotion,
            p_keywords: input.keywords,
            p_selected_keywords: normalizedSelectedKeywords,
            p_summary: input.summary ?? "",
            p_analysis_source: input.analysisSource,
            ...(input.id ? { p_id: input.id } : {}),
          });

          if (!rpcError && rpcData) {
            const payload = rpcData as CreatePersonalDiaryRpcResponse;
            const diary = rowToDiary(payload.diary);
            useStore.getState().applyServerDiaryCreation(diary, payload.reward);
            const rewardSummary = toRewardSummary(payload.reward);
            return {
              ok: true,
              data: {
                ...diary,
                reward: rewardSummary,
              },
            };
          }

          if (rpcError) {
            const errCode = ((rpcError as ErrorLike).code ?? "").toLowerCase();
            const errMsg = ((rpcError as ErrorLike).message ?? "").toLowerCase();
            const isFunctionMissing =
              errCode === "pgrst202" || errMsg.includes("could not find the function");
            if (!isFunctionMissing) {
              return { ok: false, ...mapSupabaseDiaryError(rpcError) };
            }
          }
        }

        // 2. Fallback direct INSERT when RPC is not yet deployed or in lightweight unit-test mocks
        const insertPayload = {
          ...(input.id ? { id: input.id } : {}),
          user_id: auth.data,
          date: input.date,
          score: input.score,
          text: trimmedText,
          emotion: input.emotion,
          keywords: input.keywords,
          selected_keywords: normalizedSelectedKeywords,
          summary: input.summary ?? "",
          analysis_source: input.analysisSource,
        };

        const { data, error } = await client
          .from("diaries")
          .insert(insertPayload)
          .select("*")
          .single();

        if (error) {
          return { ok: false, ...mapSupabaseDiaryError(error) };
        }

        const diary = rowToDiary(data);
        const storeBefore = useStore.getState();
        const paidBefore = storeBefore.diaryRewardDates ?? [];
        const firstOfDay =
          !paidBefore.includes(diary.date) &&
          !storeBefore.diaries.some((d) => d.date === diary.date);

        const localResult = useStore.getState().addDiary({
          id: diary.id,
          createdAt: diary.createdAt,
          date: diary.date,
          score: diary.score,
          text: diary.text,
          emotion: diary.emotion,
          keywords: diary.keywords,
          selectedKeywords: diary.selectedKeywords,
          summary: diary.summary,
          analysisSource: diary.analysisSource,
        });

        const storeAfter = useStore.getState();
        const milestoneClovers = localResult.rewards.reduce(
          (acc, r) =>
            acc +
            r.rewards.reduce((sum, rw) => (rw.kind === "clover" ? sum + rw.amount : sum), 0),
          0,
        );
        const earnedTickets = (localResult.ticketRewards ?? []).reduce(
          (acc, m) => acc + m.tickets,
          0,
        );
        const fallbackPayload: ServerPersonalDiaryRewardPayload = {
          firstOfDay,
          earned: localResult.earned,
          milestoneClovers,
          totalEarnedClovers: localResult.earned + milestoneClovers,
          earnedTickets,
          newStreakMilestones: localResult.rewards.map((r) => r.days),
          newTicketMilestones: (localResult.ticketRewards ?? []).map((m) => m.count),
          streak: localResult.streak ?? 1,
          totalDiaryDays: localResult.totalDiaryDays ?? storeAfter.diaryRewardDates.length,
          clovers: storeAfter.clovers,
          tickets: storeAfter.tickets,
          diaryRewardDates: storeAfter.diaryRewardDates,
          claimedStreaks: storeAfter.claimedStreaks,
          claimedTicketMilestones: storeAfter.claimedTicketMilestones,
        };

        // Mark as settled so a subsequent store.addDiary({ id: diary.id }) call from UI is idempotent
        useStore.getState().applyServerDiaryCreation(diary, fallbackPayload);

        return {
          ok: true,
          data: {
            ...diary,
            reward: toRewardSummary(fallbackPayload),
          },
        };
      });
    },

    async updateDiary(id, patch) {
      if (!id) {
        return { ok: false, reason: "invalid", message: "일기 정보를 찾을 수 없어요." };
      }
      if (patch.text !== undefined && !patch.text.trim()) {
        return { ok: false, reason: "invalid", message: "일기 내용을 입력해 주세요." };
      }
      if (
        patch.score !== undefined &&
        (!Number.isInteger(patch.score) || patch.score < 1 || patch.score > 10)
      ) {
        return { ok: false, reason: "invalid", message: "기분 점수는 1~10점 사이여야 해요." };
      }

      const today = dateKey();
      const cached = useStore.getState().diaries.find((d) => d.id === id);
      if (cached && cached.date !== today) {
        return {
          ok: false,
          reason: "past_date",
          message: "과거에 작성한 일기는 수정할 수 없어요.",
        };
      }

      let normalizedSelectedKeywords: string[] | undefined;
      if (patch.selectedKeywords !== undefined) {
        const candidateKeywords = patch.keywords ?? cached?.keywords;
        if (candidateKeywords && candidateKeywords.length > 0) {
          const kwCheck = validateRepresentativeKeyword(candidateKeywords, patch.selectedKeywords);
          if (!kwCheck.ok) return kwCheck;
          normalizedSelectedKeywords = [kwCheck.keyword];
        } else {
          if (
            !Array.isArray(patch.selectedKeywords) ||
            patch.selectedKeywords.length !== 1 ||
            !patch.selectedKeywords[0]?.trim()
          ) {
            return {
              ok: false,
              reason: "invalid_keyword",
              message: "대표 키워드는 1개만 선택해 주세요.",
            };
          }
          normalizedSelectedKeywords = [patch.selectedKeywords[0]!.trim()];
        }
      }

      const auth = await requireAuthenticatedUserId(client);
      if (!auth.ok) return auth;

      const updatePayload: DiaryUpdate = {};
      if (patch.text !== undefined) updatePayload.text = patch.text.trim();
      if (patch.score !== undefined) updatePayload.score = patch.score;
      if (patch.emotion !== undefined) updatePayload.emotion = patch.emotion;
      if (patch.keywords !== undefined) updatePayload.keywords = patch.keywords;
      if (normalizedSelectedKeywords !== undefined) {
        updatePayload.selected_keywords = normalizedSelectedKeywords;
      }
      if (patch.summary !== undefined) updatePayload.summary = patch.summary;

      const { data, error } = await client
        .from("diaries")
        .update(updatePayload)
        .eq("id", id)
        .eq("user_id", auth.data)
        .select("*")
        .single();

      if (error) {
        return { ok: false, ...mapSupabaseDiaryError(error) };
      }

      const updated = rowToDiary(data);
      const preserved: Diary = {
        ...updated,
        createdAt: cached ? cached.createdAt : updated.createdAt,
      };
      return { ok: true, data: preserved };
    },

    async deleteDiary(id) {
      if (!id) {
        return { ok: false, reason: "invalid", message: "일기 정보를 찾을 수 없어요." };
      }
      const today = dateKey();
      const cached = useStore.getState().diaries.find((d) => d.id === id);
      if (cached && cached.date !== today) {
        return {
          ok: false,
          reason: "past_date",
          message: "과거에 작성한 일기는 삭제할 수 없어요.",
        };
      }

      const auth = await requireAuthenticatedUserId(client);
      if (!auth.ok) return auth;

      const { error } = await client
        .from("diaries")
        .delete()
        .eq("id", id)
        .eq("user_id", auth.data);

      if (error) {
        return { ok: false, ...mapSupabaseDiaryError(error) };
      }

      return { ok: true, data: undefined };
    },
  };
}

export const diaryClient: DiaryClient = supabase
  ? createSupabaseDiaryClient(supabase)
  : pendingDiaryClient;

/**
 * Synchronizes the local zustand diary cache with the current authenticated user.
 * - If signed out (userId === null), clears cached diaries immediately so previous user data never leaks.
 * - If switching to a different userId, clears the previous user's diaries immediately before fetching.
 * - Fetches the authenticated user's diaries from Supabase (ordered latest-first) and updates the store.
 */
export async function syncUserDiariesWithSession(
  userId: string | null,
  api: DiaryClient = diaryClient,
): Promise<void> {
  if (!api.connected) return;

  const store = useStore.getState();
  if (!userId) {
    store.clearUserDiaries();
    return;
  }

  if (store.diaryOwnerId !== userId) {
    store.setDiariesForUser(userId, []);
  }

  const res = await api.listDiaries();
  if (res.ok) {
    useStore.getState().setDiariesForUser(userId, res.data);
  }
}
