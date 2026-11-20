import type { SupabaseClient } from "@supabase/supabase-js";
import type { AnalysisResult, EmotionId } from "@/lib/ai/analyzer";
import type { Database, DiaryRow, DiaryUpdate } from "@/lib/database.types";
import { useStore, type Diary } from "@/lib/store";
import { supabase } from "@/lib/supabase";

export type DiaryFailureReason =
  | "not_connected"
  | "unauthorized"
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

export interface DiaryClient {
  readonly connected: boolean;
  listDiaries(filter?: DiaryListFilter): Promise<DiaryResult<Diary[]>>;
  getDiaryByDate(date: string): Promise<DiaryResult<Diary | null>>;
  createDiary(input: CreateDiaryInput): Promise<DiaryResult<Diary>>;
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
  getDiaryByDate: notConnected,
  createDiary: notConnected,
  updateDiary: notConnected,
  deleteDiary: notConnected,
};

const VALID_EMOTIONS = new Set<EmotionId>(["joy", "calm", "excited", "sad", "angry", "tired"]);

export function rowToDiary(row: DiaryRow): Diary {
  const parsedTime = Date.parse(row.created_at);
  const emotion = VALID_EMOTIONS.has(row.emotion as EmotionId)
    ? (row.emotion as EmotionId)
    : "calm";
  const analysisSource: AnalysisResult["source"] =
    row.analysis_source === "ai" ? "ai" : "sample";

  return {
    id: row.id,
    date: row.date,
    createdAt: Number.isFinite(parsedTime) ? parsedTime : Date.now(),
    score: row.score,
    text: row.text,
    emotion,
    keywords: Array.isArray(row.keywords) ? row.keywords : [],
    selectedKeywords: Array.isArray(row.selected_keywords) ? row.selected_keywords : [],
    summary: row.summary ?? "",
    analysisSource,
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
    code === "23505" ||
    msg.includes("diaries_user_id_date_key") ||
    msg.includes("duplicate key")
  ) {
    return {
      reason: "duplicate_date",
      message: "오늘의 일기는 이미 작성했어요. 하루에 한 편만 작성할 수 있어요.",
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

  if (code === "23514" || msg.includes("check constraint")) {
    return {
      reason: "invalid",
      message: "일기 입력 형식이 올바르지 않아요. 내용과 기분 점수를 확인해 주세요.",
    };
  }

  if (code === "pgrst116" || msg.includes("0 rows")) {
    return {
      reason: "not_found",
      message: "일기를 찾을 수 없어요.",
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
        .order("date", { ascending: true })
        .order("created_at", { ascending: true });

      if (error) {
        return { ok: false, ...mapSupabaseDiaryError(error) };
      }

      return {
        ok: true,
        data: (data ?? []).map(rowToDiary),
      };
    },

    async getDiaryByDate(date) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        return { ok: false, reason: "invalid", message: "올바른 날짜 형식이 아니에요." };
      }
      const auth = await requireAuthenticatedUserId(client);
      if (!auth.ok) return auth;

      const { data, error } = await client
        .from("diaries")
        .select("*")
        .eq("user_id", auth.data)
        .eq("date", date)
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
      if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) {
        return { ok: false, reason: "invalid", message: "올바른 날짜 형식이 아니에요." };
      }
      const trimmedText = input.text.trim();
      if (!trimmedText) {
        return { ok: false, reason: "invalid", message: "일기 내용을 입력해 주세요." };
      }
      if (!Number.isInteger(input.score) || input.score < 1 || input.score > 10) {
        return { ok: false, reason: "invalid", message: "기분 점수는 1~10점 사이여야 해요." };
      }

      const auth = await requireAuthenticatedUserId(client);
      if (!auth.ok) return auth;

      const payload = {
        ...(input.id ? { id: input.id } : {}),
        user_id: auth.data,
        date: input.date,
        score: input.score,
        text: trimmedText,
        emotion: input.emotion,
        keywords: input.keywords,
        selected_keywords: input.selectedKeywords,
        summary: input.summary ?? "",
        analysis_source: input.analysisSource,
      };

      const { data, error } = await client
        .from("diaries")
        .insert(payload)
        .select("*")
        .single();

      if (error) {
        return { ok: false, ...mapSupabaseDiaryError(error) };
      }

      return { ok: true, data: rowToDiary(data) };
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

      const auth = await requireAuthenticatedUserId(client);
      if (!auth.ok) return auth;

      const updatePayload: DiaryUpdate = {};
      if (patch.text !== undefined) updatePayload.text = patch.text.trim();
      if (patch.score !== undefined) updatePayload.score = patch.score;
      if (patch.emotion !== undefined) updatePayload.emotion = patch.emotion;
      if (patch.keywords !== undefined) updatePayload.keywords = patch.keywords;
      if (patch.selectedKeywords !== undefined) updatePayload.selected_keywords = patch.selectedKeywords;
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

      return { ok: true, data: rowToDiary(data) };
    },

    async deleteDiary(id) {
      if (!id) {
        return { ok: false, reason: "invalid", message: "일기 정보를 찾을 수 없어요." };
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
 * - Fetches the authenticated user's diaries from Supabase and updates the store.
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
