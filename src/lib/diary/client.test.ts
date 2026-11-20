import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, DiaryRow } from "@/lib/database.types";
import { useStore } from "@/lib/store";
import {
  createSupabaseDiaryClient,
  mapSupabaseDiaryError,
  rowToDiary,
  syncUserDiariesWithSession,
} from "./client";

const sampleRow: DiaryRow = {
  id: "11111111-1111-4111-8111-111111111111",
  user_id: "u-1",
  date: "2026-11-20",
  score: 8,
  text: "오늘 산책하면서 기분이 정말 좋았다.",
  emotion: "joy",
  keywords: ["산책", "행복"],
  selected_keywords: ["산책"],
  summary: "",
  analysis_source: "sample",
  created_at: "2026-11-20T09:00:00.000Z",
  updated_at: "2026-11-20T09:00:00.000Z",
};

function createMockDiarySupabase(overrides: {
  sessionUserId?: string | null;
  insertResult?: { data: DiaryRow | null; error: unknown };
  selectListResult?: { data: DiaryRow[] | null; error: unknown };
  maybeSingleResult?: { data: DiaryRow | null; error: unknown };
  updateResult?: { data: DiaryRow | null; error: unknown };
  deleteResult?: { error: unknown };
} = {}) {
  const userId = overrides.sessionUserId === undefined ? "u-1" : overrides.sessionUserId;

  const singleInsertMock = vi.fn().mockResolvedValue(
    overrides.insertResult ?? { data: sampleRow, error: null },
  );
  const selectInsertMock = vi.fn().mockReturnValue({ single: singleInsertMock });
  const insertMock = vi.fn().mockReturnValue({ select: selectInsertMock });

  const singleUpdateMock = vi.fn().mockResolvedValue(
    overrides.updateResult ?? { data: { ...sampleRow, text: "수정된 일기", score: 9 }, error: null },
  );
  const selectUpdateMock = vi.fn().mockReturnValue({ single: singleUpdateMock });
  const eqUpdateUserMock = vi.fn().mockReturnValue({ select: selectUpdateMock });
  const eqUpdateIdMock = vi.fn().mockReturnValue({ eq: eqUpdateUserMock });
  const updateMock = vi.fn().mockReturnValue({ eq: eqUpdateIdMock });

  const eqDeleteUserMock = vi.fn().mockResolvedValue(overrides.deleteResult ?? { error: null });
  const eqDeleteIdMock = vi.fn().mockReturnValue({ eq: eqDeleteUserMock });
  const deleteMock = vi.fn().mockReturnValue({ eq: eqDeleteIdMock });

  const maybeSingleMock = vi.fn().mockResolvedValue(
    overrides.maybeSingleResult ?? { data: sampleRow, error: null },
  );
  const orderCreatedAtMock = vi.fn().mockResolvedValue(
    overrides.selectListResult ?? { data: [sampleRow], error: null },
  );
  const orderDateMock = vi.fn().mockReturnValue({ order: orderCreatedAtMock });

  const queryChain: Record<string, unknown> = {};
  const eqMock = vi.fn().mockImplementation(() => queryChain);
  const likeMock = vi.fn().mockImplementation(() => queryChain);
  Object.assign(queryChain, {
    eq: eqMock,
    like: likeMock,
    order: orderDateMock,
    maybeSingle: maybeSingleMock,
  });

  const selectMock = vi.fn().mockReturnValue(queryChain);

  const fromMock = vi.fn().mockReturnValue({
    select: selectMock,
    insert: insertMock,
    update: updateMock,
    delete: deleteMock,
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

  return {
    client,
    fromMock,
    insertMock,
    updateMock,
    deleteMock,
    eqMock,
    likeMock,
  };
}

describe("Step 5: Supabase Diary CRUD & Korean error mapping", () => {
  it("converts DB DiaryRow to domain Diary accurately", () => {
    const d = rowToDiary(sampleRow);
    expect(d.id).toBe(sampleRow.id);
    expect(d.date).toBe("2026-11-20");
    expect(d.score).toBe(8);
    expect(d.emotion).toBe("joy");
    expect(d.keywords).toEqual(["산책", "행복"]);
    expect(d.selectedKeywords).toEqual(["산책"]);
  });

  it("creates a diary and maps 23505 UNIQUE(user_id, date) violation to Korean duplicate message", async () => {
    const { client, insertMock } = createMockDiarySupabase();
    const diaryApi = createSupabaseDiaryClient(client);

    const res = await diaryApi.createDiary({
      date: "2026-11-20",
      score: 8,
      text: "오늘 산책하면서 기분이 정말 좋았다.",
      emotion: "joy",
      keywords: ["산책", "행복"],
      selectedKeywords: ["산책"],
      summary: "",
      analysisSource: "sample",
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.date).toBe("2026-11-20");
    }
    expect(insertMock).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: "u-1",
        date: "2026-11-20",
        score: 8,
        selected_keywords: ["산책"],
      }),
    );

    // Duplicate date for same user (23505)
    const { client: dupClient } = createMockDiarySupabase({
      insertResult: {
        data: null,
        error: {
          code: "23505",
          message: 'duplicate key value violates unique constraint "diaries_user_id_date_key"',
        },
      },
    });
    const dupApi = createSupabaseDiaryClient(dupClient);
    const dupRes = await dupApi.createDiary({
      date: "2026-11-20",
      score: 7,
      text: "두 번째 일기 시도",
      emotion: "calm",
      keywords: [],
      selectedKeywords: [],
      summary: "",
      analysisSource: "sample",
    });
    expect(dupRes).toEqual({
      ok: false,
      reason: "duplicate_date",
      message: "오늘의 일기는 이미 작성했어요. 하루에 한 편만 작성할 수 있어요.",
    });
  });

  it("lists diaries by month/date and fetches single diary by date", async () => {
    const { client, likeMock, eqMock } = createMockDiarySupabase();
    const diaryApi = createSupabaseDiaryClient(client);

    const monthRes = await diaryApi.listDiaries({ yearMonth: "2026-11" });
    expect(monthRes.ok).toBe(true);
    expect(likeMock).toHaveBeenCalledWith("date", "2026-11-%");

    const dayRes = await diaryApi.getDiaryByDate("2026-11-20");
    expect(dayRes.ok).toBe(true);
    expect(eqMock).toHaveBeenCalledWith("date", "2026-11-20");
  });

  it("updates and deletes a diary owned by the authenticated user", async () => {
    const { client, updateMock, deleteMock } = createMockDiarySupabase();
    const diaryApi = createSupabaseDiaryClient(client);

    const upd = await diaryApi.updateDiary(sampleRow.id, {
      text: "수정된 일기",
      score: 9,
      selectedKeywords: ["행복"],
    });
    expect(upd.ok).toBe(true);
    if (upd.ok) {
      expect(upd.data.text).toBe("수정된 일기");
      expect(upd.data.score).toBe(9);
    }
    expect(updateMock).toHaveBeenCalledWith({
      text: "수정된 일기",
      score: 9,
      selected_keywords: ["행복"],
    });

    const del = await diaryApi.deleteDiary(sampleRow.id);
    expect(del).toEqual({ ok: true, data: undefined });
    expect(deleteMock).toHaveBeenCalledTimes(1);
  });

  it("rejects diary CRUD when user is not logged in", async () => {
    const { client } = createMockDiarySupabase({ sessionUserId: null });
    const diaryApi = createSupabaseDiaryClient(client);

    const res = await diaryApi.listDiaries();
    expect(res).toEqual({
      ok: false,
      reason: "unauthorized",
      message: "로그인이 필요해요. 로그인 후 다시 시도해 주세요.",
    });
  });

  it("maps various PostgreSQL and PostgREST diary errors to Korean messages", () => {
    expect(mapSupabaseDiaryError({ code: "23514", message: "violates check constraint" })).toEqual({
      reason: "invalid",
      message: "일기 입력 형식이 올바르지 않아요. 내용과 기분 점수를 확인해 주세요.",
    });
    expect(mapSupabaseDiaryError({ code: "PGRST116", message: "Results contain 0 rows" })).toEqual({
      reason: "not_found",
      message: "일기를 찾을 수 없어요.",
    });
  });

  it("clears previous account diaries on logout and isolates diaries when switching accounts", async () => {
    const { client: clientA } = createMockDiarySupabase({
      sessionUserId: "u-a",
      selectListResult: {
        data: [{ ...sampleRow, id: "d-a", user_id: "u-a", text: "A의 일기" }],
        error: null,
      },
    });
    const apiA = createSupabaseDiaryClient(clientA);

    await syncUserDiariesWithSession("u-a", apiA);
    expect(useStore.getState().diaryOwnerId).toBe("u-a");
    expect(useStore.getState().diaries).toHaveLength(1);
    expect(useStore.getState().diaries[0]?.text).toBe("A의 일기");

    // Switch to account u-b with empty diaries
    const { client: clientB } = createMockDiarySupabase({
      sessionUserId: "u-b",
      selectListResult: { data: [], error: null },
    });
    const apiB = createSupabaseDiaryClient(clientB);

    await syncUserDiariesWithSession("u-b", apiB);
    expect(useStore.getState().diaryOwnerId).toBe("u-b");
    expect(useStore.getState().diaries).toEqual([]);

    // Populate u-b diary then sign out (userId = null) -> cache is cleared
    useStore.getState().setDiariesForUser("u-b", [rowToDiary({ ...sampleRow, id: "d-b", user_id: "u-b" })]);
    expect(useStore.getState().diaries).toHaveLength(1);

    await syncUserDiariesWithSession(null, apiB);
    expect(useStore.getState().diaryOwnerId).toBeNull();
    expect(useStore.getState().diaries).toEqual([]);
  });
});
