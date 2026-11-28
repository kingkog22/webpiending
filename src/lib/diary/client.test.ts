import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { shiftDateKey } from "@/lib/attendance";
import type {
  CreatePersonalDiaryRpcResponse,
  Database,
  DiaryRow,
} from "@/lib/database.types";
import {
  dateKey,
  getCalendarKeywordsForDate,
  getRepresentativeKeyword,
  snapshotFor,
  useStore,
} from "@/lib/store";
import {
  createSupabaseDiaryClient,
  mapSupabaseDiaryError,
  rowToDiary,
  syncUserDiariesWithSession,
  validateRepresentativeKeyword,
} from "./client";

const TODAY = dateKey();
const YESTERDAY = shiftDateKey(TODAY, -1);

const sampleRow: DiaryRow = {
  id: "11111111-1111-4111-8111-111111111111",
  user_id: "u-1",
  date: TODAY,
  score: 8,
  text: "오늘 산책하면서 기분이 정말 좋았다.",
  emotion: "joy",
  keywords: ["산책", "행복", "고양이"],
  selected_keywords: ["산책"],
  summary: "산책하며 기분 좋았던 하루",
  analysis_source: "sample",
  created_at: `${TODAY}T09:00:00.000Z`,
  updated_at: `${TODAY}T09:00:00.000Z`,
};

function createMockDiarySupabase(overrides: {
  sessionUserId?: string | null;
  insertResult?: { data: DiaryRow | null; error: unknown };
  selectListResult?: { data: DiaryRow[] | null; error: unknown };
  maybeSingleResult?: { data: DiaryRow | null; error: unknown };
  updateResult?: { data: DiaryRow | null; error: unknown };
  deleteResult?: { error: unknown };
  rpcHandler?: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>;
} = {}) {
  const userId = overrides.sessionUserId === undefined ? "u-1" : overrides.sessionUserId;

  const singleInsertMock = vi.fn().mockResolvedValue(
    overrides.insertResult ?? { data: sampleRow, error: null },
  );
  const selectInsertMock = vi.fn().mockReturnValue({ single: singleInsertMock });
  const insertMock = vi.fn().mockReturnValue({ select: selectInsertMock });

  const singleUpdateMock = vi.fn().mockResolvedValue(
    overrides.updateResult ?? {
      data: {
        ...sampleRow,
        text: "수정된 일기",
        score: 9,
        selected_keywords: ["행복"],
        updated_at: `${TODAY}T11:00:00.000Z`,
      },
      error: null,
    },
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

  const rpcMock = vi.fn().mockImplementation(
    overrides.rpcHandler ??
      (async () => ({
        data: null,
        error: { code: "PGRST202", message: "Could not find the function create_personal_diary" },
      })),
  );

  const client = {
    auth: {
      getSession: vi.fn().mockResolvedValue({
        data: { session: userId ? { user: { id: userId } } : null },
        error: null,
      }),
    },
    from: fromMock,
    rpc: rpcMock,
  } as unknown as SupabaseClient<Database>;

  return {
    client,
    fromMock,
    insertMock,
    updateMock,
    deleteMock,
    eqMock,
    likeMock,
    rpcMock,
  };
}

describe("Personal Diary Multi-Entry, Representative Keywords, Rewards & Snapshot Independence", () => {
  beforeEach(() => {
    useStore.getState().resetDemo();
  });

  it("converts DB DiaryRow to domain Diary accurately and supports legacy multi/empty selectedKeywords compatibility", () => {
    const d = rowToDiary(sampleRow);
    expect(d.id).toBe(sampleRow.id);
    expect(d.date).toBe(TODAY);
    expect(d.score).toBe(8);
    expect(d.emotion).toBe("joy");
    expect(d.keywords).toEqual(["산책", "행복", "고양이"]);
    expect(d.selectedKeywords).toEqual(["산책"]);
    expect(getRepresentativeKeyword(d)).toBe("산책");

    // Legacy diary with 2 selected keywords -> returns the first keyword without mutating stored array
    const legacyMulti = rowToDiary({
      ...sampleRow,
      id: "legacy-2",
      selected_keywords: ["카페", "친구"],
    });
    expect(legacyMulti.selectedKeywords).toEqual(["카페", "친구"]);
    expect(getRepresentativeKeyword(legacyMulti)).toBe("카페");

    // Legacy diary with 0 selected keywords -> returns null safely without error
    const legacyEmpty = rowToDiary({
      ...sampleRow,
      id: "legacy-0",
      keywords: [],
      selected_keywords: [],
    });
    expect(getRepresentativeKeyword(legacyEmpty)).toBeNull();
  });

  it("validates single representative keyword strictly (exactly 1 from AI-extracted keywords), preserves full keywords array, and maps gemini->ai on create and update", async () => {
    expect(validateRepresentativeKeyword(["고양이", "산책", "카페", "와플"], ["고양이"])).toEqual({
      ok: true,
      keyword: "고양이",
    });

    // Rejects 0 keywords, 2+ keywords, null/undefined, empty string, whitespace string, or unextracted keyword
    expect(validateRepresentativeKeyword(["고양이", "산책"], []).ok).toBe(false);
    expect(validateRepresentativeKeyword(["고양이", "산책", "카페"], ["고양이", "산책"]).ok).toBe(false);
    expect(
      validateRepresentativeKeyword(
        ["고양이", "산책", "카페", "와플"],
        ["고양이", "산책", "카페", "와플"],
      ).ok,
    ).toBe(false);
    expect(validateRepresentativeKeyword(["고양이", "산책"], ["시험"]).ok).toBe(false);
    expect(validateRepresentativeKeyword(["고양이", "산책"], [""]).ok).toBe(false);
    expect(validateRepresentativeKeyword(["고양이", "산책"], ["   "]).ok).toBe(false);
    expect(validateRepresentativeKeyword(["고양이", "산책"], [null as unknown as string]).ok).toBe(false);
    expect(validateRepresentativeKeyword([], ["고양이"]).ok).toBe(false);
    expect(validateRepresentativeKeyword(["고양이", ""], ["고양이"]).ok).toBe(false);
    expect(validateRepresentativeKeyword(["고양이", null as unknown as string], ["고양이"]).ok).toBe(false);

    // createDiary preserves full AI keywords (4+ not sliced to 3) and maps gemini -> ai for DB
    let capturedRpcArgs: Record<string, unknown> | null = null;
    const { client: geminiClient } = createMockDiarySupabase({
      rpcHandler: async (_fn, args) => {
        capturedRpcArgs = args;
        const row: DiaryRow = {
          ...sampleRow,
          id: "d-gemini-1",
          keywords: args["p_keywords"] as string[],
          selected_keywords: args["p_selected_keywords"] as string[],
          analysis_source: String(args["p_analysis_source"]),
        };
        return {
          data: {
            diary: row,
            reward: {
              firstOfDay: true,
              earned: 24,
              milestoneClovers: 0,
              totalEarnedClovers: 24,
              earnedTickets: 0,
              newStreakMilestones: [],
              newTicketMilestones: [],
              streak: 1,
              totalDiaryDays: 1,
              clovers: 174,
              tickets: 1,
              diaryRewardDates: [TODAY],
              claimedStreaks: [],
              claimedTicketMilestones: [],
            },
          },
          error: null,
        };
      },
    });
    const geminiApi = createSupabaseDiaryClient(geminiClient);
    const createdGemini = await geminiApi.createDiary({
      date: TODAY,
      score: 9,
      text: "제미나이 분석 테스트 일기",
      emotion: "joy",
      keywords: ["와플", "카페", "친구", "산책"],
      selectedKeywords: ["와플"],
      summary: "즐거운 하루",
      analysisSource: "gemini",
    });
    expect(createdGemini.ok).toBe(true);
    expect(capturedRpcArgs?.["p_keywords"]).toEqual(["와플", "카페", "친구", "산책"]);
    expect(capturedRpcArgs?.["p_selected_keywords"]).toEqual(["와플"]);
    expect(capturedRpcArgs?.["p_analysis_source"]).toBe("ai");

    // updateDiary maps gemini -> ai, preserves full keywords, and omits analysis_source when undefined
    const todayDiary = rowToDiary({
      ...sampleRow,
      id: "d-kw-check",
      date: TODAY,
      keywords: ["산책", "행복"],
      selected_keywords: ["산책"],
    });
    useStore.getState().setDiariesForUser("u-1", [todayDiary]);
    const { client, updateMock } = createMockDiarySupabase();
    const api = createSupabaseDiaryClient(client);

    const invalidKwUpdate = await api.updateDiary("d-kw-check", {
      keywords: ["카페", "시험"], // existing selectedKeyword "산책" is not in the new keywords list
    });
    expect(invalidKwUpdate.ok).toBe(false);
    if (!invalidKwUpdate.ok) {
      expect(invalidKwUpdate.reason).toBe("invalid_keyword");
    }
    expect(updateMock).not.toHaveBeenCalled();

    const geminiUpdate = await api.updateDiary("d-kw-check", {
      text: "재분석 수정 일기",
      score: 8,
      emotion: "excited",
      keywords: ["카페", "시험", "커피", "저녁"],
      selectedKeywords: ["커피"],
      summary: "재분석 요약",
      analysisSource: "gemini",
    });
    expect(geminiUpdate.ok).toBe(true);
    expect(updateMock).toHaveBeenCalledWith({
      text: "재분석 수정 일기",
      score: 8,
      emotion: "excited",
      keywords: ["카페", "시험", "커피", "저녁"],
      selected_keywords: ["커피"],
      summary: "재분석 요약",
      analysis_source: "ai",
    });

    updateMock.mockClear();
    await api.updateDiary("d-kw-check", { text: "본문만 수정" });
    expect(updateMock).toHaveBeenCalledWith({ text: "본문만 수정" });

    // Calendar helper: 0, 1, 2, 3, and 4+ diaries on the same date (latest 3 createdAt DESC, duplicates preserved)
    expect(getCalendarKeywordsForDate([])).toEqual([]);

    const d1 = { ...rowToDiary(sampleRow), id: "d-1", createdAt: 1000, selectedKeywords: ["고양이"] };
    expect(getCalendarKeywordsForDate([d1])).toEqual(["고양이"]);

    const d2 = { ...rowToDiary(sampleRow), id: "d-2", createdAt: 2000, selectedKeywords: ["카페"] };
    expect(getCalendarKeywordsForDate([d1, d2])).toEqual(["카페", "고양이"]);

    const d3 = { ...rowToDiary(sampleRow), id: "d-3", createdAt: 3000, selectedKeywords: ["고양이"] };
    expect(getCalendarKeywordsForDate([d1, d2, d3])).toEqual(["고양이", "카페", "고양이"]);

    const d4 = { ...rowToDiary(sampleRow), id: "d-4", createdAt: 4000, selectedKeywords: ["시험"] };
    // 4+ diaries -> returns the latest 3 (d4, d3, d2) in latest-first order, keeping duplicate "고양이" if in top 3
    expect(getCalendarKeywordsForDate([d1, d2, d3, d4])).toEqual(["시험", "고양이", "카페"]);
  });

  it("saves 1, 2, 3, and 4+ diaries independently on the same KST date with unique UUIDs and lists them in latest-first (createdAt DESC) order", async () => {
    const storedRows: DiaryRow[] = [];
    let seq = 0;

    const { client } = createMockDiarySupabase({
      rpcHandler: async (_fn, args) => {
        seq += 1;
        const firstOfDay = seq === 1;
        const row: DiaryRow = {
          id: `00000000-0000-4000-8000-00000000000${seq}`,
          user_id: "u-1",
          date: String(args["p_date"]),
          score: Number(args["p_score"]),
          text: String(args["p_text"]),
          emotion: String(args["p_emotion"]),
          keywords: args["p_keywords"] as string[],
          selected_keywords: args["p_selected_keywords"] as string[],
          summary: String(args["p_summary"] ?? ""),
          analysis_source: String(args["p_analysis_source"] ?? "sample"),
          created_at: new Date(1700000000000 + seq * 60_000).toISOString(),
          updated_at: new Date(1700000000000 + seq * 60_000).toISOString(),
        };
        storedRows.push(row);

        const rpcPayload: CreatePersonalDiaryRpcResponse = {
          diary: row,
          reward: {
            firstOfDay,
            earned: firstOfDay ? 24 : 0,
            milestoneClovers: 0,
            totalEarnedClovers: firstOfDay ? 24 : 0,
            earnedTickets: 0,
            newStreakMilestones: [],
            newTicketMilestones: [],
            streak: 1,
            totalDiaryDays: 1,
            clovers: 150 + 24,
            tickets: 1,
            diaryRewardDates: [TODAY],
            claimedStreaks: [],
            claimedTicketMilestones: [],
          },
        };
        return { data: rpcPayload, error: null };
      },
      selectListResult: {
        get data() {
          return [...storedRows];
        },
        error: null,
      } as unknown as { data: DiaryRow[]; error: null },
    });

    const api = createSupabaseDiaryClient(client);

    // Write 4 diaries on the same KST today (2 of them share the same representative keyword "고양이")
    const entries = [
      { text: "아침에 고양이랑 놀았다.", kw: "고양이", all: ["고양이", "아침"] },
      { text: "점심에 친구랑 카페에 갔다.", kw: "카페", all: ["친구", "카페"] },
      { text: "오후에 시험 공부를 했다.", kw: "시험", all: ["시험", "공부"] },
      { text: "저녁에 또 고양이에게 간식을 줬다.", kw: "고양이", all: ["고양이", "간식"] },
    ];

    for (let i = 0; i < entries.length; i++) {
      const e = entries[i]!;
      const res = await api.createDiary({
        date: TODAY,
        score: 7 + (i % 3),
        text: e.text,
        emotion: "joy",
        keywords: e.all,
        selectedKeywords: [e.kw],
        summary: e.text,
        analysisSource: "sample",
      });
      expect(res.ok).toBe(true);
      if (res.ok) {
        // First diary of day grants +24 clovers; 2nd, 3rd, 4th grant 0 clovers
        expect(res.data.reward?.earned).toBe(i === 0 ? 24 : 0);
        expect(res.data.reward?.firstOfDay).toBe(i === 0);
      }
    }

    // Verify 4 distinct UUIDs and no overwriting
    const ids = new Set(storedRows.map((r) => r.id));
    expect(ids.size).toBe(4);
    expect(useStore.getState().diaries).toHaveLength(4);
    // Wallet received +24 clovers once (150 + 24 = 174) and streak is 1 (not 4)
    expect(useStore.getState().clovers).toBe(174);
    expect(useStore.getState().diaryRewardDates).toEqual([TODAY]);

    // List diaries by date -> ordered latest-first (createdAt DESC: 4th -> 3rd -> 2nd -> 1st)
    const listRes = await api.listDiariesByDate(TODAY);
    expect(listRes.ok).toBe(true);
    if (listRes.ok) {
      expect(listRes.data.map((d) => d.text)).toEqual([
        "저녁에 또 고양이에게 간식을 줬다.",
        "오후에 시험 공부를 했다.",
        "점심에 친구랑 카페에 갔다.",
        "아침에 고양이랑 놀았다.",
      ]);
      expect(getCalendarKeywordsForDate(listRes.data)).toEqual(["고양이", "시험", "카페"]);
    }

    // Backward-compatible getDiaryByDate returns the latest diary on that date without PGRST116 error
    const singleByDate = await api.getDiaryByDate(TODAY);
    expect(singleByDate.ok).toBe(true);
    if (singleByDate.ok) {
      expect(singleByDate.data?.text).toBe("저녁에 또 고양이에게 간식을 줬다.");
    }
  });

  it("fetches, updates (preserving original createdAt), and deletes a diary by ID on KST today while blocking past-date writes", async () => {
    const originalCreatedAt = Date.parse(`${TODAY}T08:30:00.000Z`);
    const todayDiary = rowToDiary({
      ...sampleRow,
      id: "d-today",
      date: TODAY,
      created_at: `${TODAY}T08:30:00.000Z`,
    });
    const pastDiary = rowToDiary({
      ...sampleRow,
      id: "d-past",
      date: YESTERDAY,
      created_at: `${YESTERDAY}T20:00:00.000Z`,
    });

    useStore.getState().setDiariesForUser("u-1", [todayDiary, pastDiary]);

    const { client, updateMock, deleteMock } = createMockDiarySupabase({
      maybeSingleResult: { data: sampleRow, error: null },
    });
    const api = createSupabaseDiaryClient(client);

    // 1. Detail lookup by ID
    const byId = await api.getDiaryById(sampleRow.id);
    expect(byId.ok).toBe(true);
    if (byId.ok) {
      expect(byId.data?.id).toBe(sampleRow.id);
    }

    // 2. Update today's diary -> succeeds, preserves original createdAt, and grants 0 extra clovers
    const cloversBefore = useStore.getState().clovers;
    const updRes = await api.updateDiary("d-today", {
      text: "수정된 일기",
      score: 9,
      selectedKeywords: ["행복"],
    });
    expect(updRes.ok).toBe(true);
    if (updRes.ok) {
      expect(updRes.data.text).toBe("수정된 일기");
      expect(updRes.data.score).toBe(9);
      expect(updRes.data.selectedKeywords).toEqual(["행복"]);
      expect(updRes.data.createdAt).toBe(originalCreatedAt);
    }
    expect(updateMock).toHaveBeenCalledWith({
      text: "수정된 일기",
      score: 9,
      selected_keywords: ["행복"],
    });
    expect(useStore.getState().clovers).toBe(cloversBefore);

    // Store updateDiary also preserves createdAt and blocks past diaries
    expect(useStore.getState().updateDiary("d-today", { text: "스토어 수정", score: 10 })).toBe(true);
    expect(useStore.getState().diaries.find((d) => d.id === "d-today")?.createdAt).toBe(originalCreatedAt);
    expect(useStore.getState().updateDiary("d-past", { text: "과거 수정 시도", score: 5 })).toBe(false);

    // 3. Past-date creation, update, and delete are blocked
    const createPast = await api.createDiary({
      date: YESTERDAY,
      score: 6,
      text: "어제 일기 작성 시도",
      emotion: "calm",
      keywords: ["산책"],
      selectedKeywords: ["산책"],
      summary: "",
      analysisSource: "sample",
    });
    expect(createPast).toEqual({
      ok: false,
      reason: "past_date",
      message: "오늘 날짜(KST)의 일기만 작성할 수 있어요.",
    });

    const updatePast = await api.updateDiary("d-past", { text: "과거 일기 수정 시도" });
    expect(updatePast).toEqual({
      ok: false,
      reason: "past_date",
      message: "과거에 작성한 일기는 수정할 수 없어요.",
    });

    const deletePast = await api.deleteDiary("d-past");
    expect(deletePast).toEqual({
      ok: false,
      reason: "past_date",
      message: "과거에 작성한 일기는 삭제할 수 없어요.",
    });
    expect(useStore.getState().deleteDiary("d-past")).toBe(false);

    // 4. Delete today's diary -> succeeds
    const delToday = await api.deleteDiary("d-today");
    expect(delToday).toEqual({ ok: true, data: undefined });
    expect(deleteMock).toHaveBeenCalledTimes(1);
    expect(useStore.getState().deleteDiary("d-today")).toBe(true);
  });

  it("never bypasses RPC with direct INSERT or client-side reward payout on RPC failure, and never double-pays on concurrent or delete-rewrite requests", async () => {
    // 1. RPC failure (including PGRST202 missing RPC or 23514 constraint error) NEVER falls back to direct table INSERT or local reward grant
    const { client: missingRpcClient, insertMock: missingRpcInsertMock } = createMockDiarySupabase({
      rpcHandler: async () => ({
        data: null,
        error: { code: "PGRST202", message: "Could not find the function public.create_personal_diary" },
      }),
    });
    const missingRpcApi = createSupabaseDiaryClient(missingRpcClient);
    const missingRpcRes = await missingRpcApi.createDiary({
      date: TODAY,
      score: 8,
      text: "RPC 미적용 상태에서 작성 시도",
      emotion: "joy",
      keywords: ["산책"],
      selectedKeywords: ["산책"],
      summary: "",
      analysisSource: "sample",
    });
    expect(missingRpcRes).toEqual({
      ok: false,
      reason: "error",
      message:
        "서버에서 일기 생성 함수를 찾을 수 없어요. Supabase SQL Editor에서 최신 마이그레이션 SQL을 실행해 주세요.",
    });
    expect(missingRpcInsertMock).not.toHaveBeenCalled();
    expect(useStore.getState().diaries).toHaveLength(0);
    expect(useStore.getState().clovers).toBe(150);
    expect(useStore.getState().diaryRewardDates).toEqual([]);

    const { client: failClient, insertMock: failInsertMock } = createMockDiarySupabase({
      rpcHandler: async () => ({
        data: null,
        error: { code: "23514", message: "violates check constraint" },
      }),
    });
    const failApi = createSupabaseDiaryClient(failClient);
    const failRes = await failApi.createDiary({
      date: TODAY,
      score: 8,
      text: "실패할 일기",
      emotion: "joy",
      keywords: ["산책"],
      selectedKeywords: ["산책"],
      summary: "",
      analysisSource: "sample",
    });
    expect(failRes.ok).toBe(false);
    expect(failInsertMock).not.toHaveBeenCalled();
    expect(useStore.getState().clovers).toBe(150);
    expect(useStore.getState().diaryRewardDates).toEqual([]);

    // 2. Concurrent requests (Promise.all) + delete & rewrite on the same day via atomic RPC
    let rpcCallCount = 0;
    let serverClovers = 150;
    const serverRewardDates: string[] = [];

    const { client: concClient, insertMock: concInsertMock } = createMockDiarySupabase({
      rpcHandler: async (_fn, args) => {
        rpcCallCount += 1;
        const firstOfDay = !serverRewardDates.includes(TODAY);
        if (firstOfDay) {
          serverRewardDates.push(TODAY);
          serverClovers += 24;
        }
        const row: DiaryRow = {
          ...sampleRow,
          id: String(args["p_id"] || `conc-${rpcCallCount}`),
          text: String(args["p_text"]),
          created_at: new Date(1700000000000 + rpcCallCount * 1000).toISOString(),
        };
        const payload: CreatePersonalDiaryRpcResponse = {
          diary: row,
          reward: {
            firstOfDay,
            earned: firstOfDay ? 24 : 0,
            milestoneClovers: 0,
            totalEarnedClovers: firstOfDay ? 24 : 0,
            earnedTickets: 0,
            newStreakMilestones: [],
            newTicketMilestones: [],
            streak: 1,
            totalDiaryDays: serverRewardDates.length,
            clovers: serverClovers,
            tickets: 1,
            diaryRewardDates: [...serverRewardDates],
            claimedStreaks: [],
            claimedTicketMilestones: [],
          },
        };
        return { data: payload, error: null };
      },
    });

    const concApi = createSupabaseDiaryClient(concClient);
    const [r1, r2] = await Promise.all([
      concApi.createDiary({
        date: TODAY,
        score: 8,
        text: "동시 작성 1",
        emotion: "joy",
        keywords: ["산책"],
        selectedKeywords: ["산책"],
        summary: "",
        analysisSource: "sample",
      }),
      concApi.createDiary({
        date: TODAY,
        score: 7,
        text: "동시 작성 2",
        emotion: "calm",
        keywords: ["산책"],
        selectedKeywords: ["산책"],
        summary: "",
        analysisSource: "sample",
      }),
    ]);

    expect(concInsertMock).not.toHaveBeenCalled();
    expect(r1.ok).toBe(true);
    expect(r2.ok).toBe(true);
    if (r1.ok && r2.ok) {
      // Even if UI subsequently calls useStore.getState().addDiary(r1.data), reward is not double-paid
      const uiFollowUp = useStore.getState().addDiary({
        id: r1.data.id,
        createdAt: r1.data.createdAt,
        date: r1.data.date,
        score: r1.data.score,
        text: r1.data.text,
        emotion: r1.data.emotion,
        keywords: r1.data.keywords,
        selectedKeywords: r1.data.selectedKeywords,
        summary: r1.data.summary,
        analysisSource: r1.data.analysisSource,
      });
      expect(uiFollowUp.earned).toBe(24);
      expect(r1.data.reward?.earned).toBe(24);
      expect(r2.data.reward?.earned).toBe(0);
    }
    expect(useStore.getState().clovers).toBe(150 + 24);
    expect(useStore.getState().diaryRewardDates).toEqual([TODAY]);

    // 3. Delete all diaries written today, then write a new one -> reward ledger survives, 0 clovers paid
    for (const d of [...useStore.getState().diaries]) {
      expect(useStore.getState().deleteDiary(d.id)).toBe(true);
    }
    expect(useStore.getState().diaries).toHaveLength(0);
    expect(useStore.getState().diaryRewardDates).toEqual([TODAY]);

    const rAfterDelete = await concApi.createDiary({
      date: TODAY,
      score: 9,
      text: "삭제 후 다시 쓴 오늘의 일기",
      emotion: "joy",
      keywords: ["산책"],
      selectedKeywords: ["산책"],
      summary: "",
      analysisSource: "sample",
    });
    expect(rAfterDelete.ok).toBe(true);
    if (rAfterDelete.ok) {
      expect(rAfterDelete.data.reward?.earned).toBe(0);
      expect(rAfterDelete.data.reward?.firstOfDay).toBe(false);
    }
    expect(useStore.getState().clovers).toBe(150 + 24);
  });

  it("keeps 3D personal room snapshots completely independent of diary create/update/delete and updates snapshots on room color/theme/placement changes", () => {
    // Initially no snapshots exist
    expect(useStore.getState().snapshots).toEqual({});

    // 1. Creating, updating, and deleting diaries on TODAY never creates or modifies 3D room snapshots
    const added1 = useStore.getState().addDiary({
      date: TODAY,
      score: 8,
      text: "첫 번째 일기",
      emotion: "joy",
      keywords: ["고양이"],
      selectedKeywords: ["고양이"],
      summary: "",
      analysisSource: "sample",
    });
    const added2 = useStore.getState().addDiary({
      date: TODAY,
      score: 9,
      text: "두 번째 일기",
      emotion: "excited",
      keywords: ["카페"],
      selectedKeywords: ["카페"],
      summary: "",
      analysisSource: "sample",
    });
    expect(useStore.getState().snapshots).toEqual({});

    expect(useStore.getState().updateDiary(added1.diary.id, { text: "첫 번째 일기 수정", score: 10 })).toBe(true);
    expect(useStore.getState().deleteDiary(added2.diary.id)).toBe(true);
    expect(useStore.getState().snapshots).toEqual({});

    // 2. Changing personal room color, furniture placements, or theme saves/updates today's snapshot independently
    useStore.getState().setBasicRoomColor("lavender");
    expect(useStore.getState().snapshots[TODAY]).toMatchObject({
      date: TODAY,
      theme: "basic",
      basicRoomColor: "lavender",
    });

    // Purchase & apply a seasonal theme -> updates today's snapshot to the last saved state
    const purchaseRes = useStore.getState().purchasePersonalTheme("spring");
    expect(purchaseRes.ok).toBe(true);
    expect(useStore.getState().snapshots[TODAY]).toMatchObject({
      date: TODAY,
      theme: "spring",
      basicRoomColor: "lavender",
    });

    // 3. Past snapshots remain untouched when today's room changes, and dates without a snapshot return null
    const pastDate = "2026-10-01";
    const missingDate = "2026-10-05";
    useStore.setState((s) => ({
      snapshots: {
        ...s.snapshots,
        [pastDate]: { date: pastDate, theme: "basic", placements: s.placements, basicRoomColor: "pink" },
      },
    }));

    useStore.getState().setBasicRoomColor("mint");
    expect(useStore.getState().snapshots[pastDate]?.basicRoomColor).toBe("pink");
    expect(useStore.getState().snapshots[TODAY]?.basicRoomColor).toBe("mint");
    // A date without a saved snapshot returns null (never substitutes another date's snapshot)
    expect(snapshotFor(missingDate, useStore.getState().snapshots)).toBeNull();
    expect(snapshotFor(pastDate, useStore.getState().snapshots)?.basicRoomColor).toBe("pink");
  });

  it("blocks unauthenticated access and isolates diaries on logout or account switch", async () => {
    const { client: unauthClient } = createMockDiarySupabase({ sessionUserId: null });
    const unauthApi = createSupabaseDiaryClient(unauthClient);

    expect(await unauthApi.listDiaries()).toEqual({
      ok: false,
      reason: "unauthorized",
      message: "로그인이 필요해요. 로그인 후 다시 시도해 주세요.",
    });

    expect(mapSupabaseDiaryError({ code: "23514", message: "violates check constraint" })).toEqual({
      reason: "invalid",
      message: "일기 입력 형식이 올바르지 않아요. 내용과 기분 점수를 확인해 주세요.",
    });
    expect(mapSupabaseDiaryError({ code: "PGRST116", message: "Results contain 0 rows" })).toEqual({
      reason: "not_found",
      message: "일기를 찾을 수 없거나 권한이 없어요.",
    });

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

    const { client: clientB } = createMockDiarySupabase({
      sessionUserId: "u-b",
      selectListResult: { data: [], error: null },
    });
    const apiB = createSupabaseDiaryClient(clientB);

    await syncUserDiariesWithSession("u-b", apiB);
    expect(useStore.getState().diaryOwnerId).toBe("u-b");
    expect(useStore.getState().diaries).toEqual([]);

    await syncUserDiariesWithSession(null, apiB);
    expect(useStore.getState().diaryOwnerId).toBeNull();
    expect(useStore.getState().diaries).toEqual([]);
  });

  it("manages multiple same-date diaries in latest-first order, pays rewards once, and supports independent edit/delete", () => {
    useStore.getState().resetPersonalStateForGuest();
    const initialClovers = useStore.getState().clovers;

    const first = useStore.getState().addDiary({
      id: "d-morning",
      createdAt: 1_700_000_001_000,
      date: TODAY,
      score: 7,
      text: "아침 산책 일기",
      emotion: "calm",
      keywords: ["산책", "아침", "공원"],
      selectedKeywords: ["산책"],
      summary: "아침 산책",
      analysisSource: "gemini",
    });
    expect(first.earned).toBe(24);
    expect(useStore.getState().clovers).toBe(initialClovers + 24);

    const second = useStore.getState().addDiary({
      id: "d-lunch",
      createdAt: 1_700_000_002_000,
      date: TODAY,
      score: 9,
      text: "점심 맛집 일기",
      emotion: "joy",
      keywords: ["점심", "파스타", "친구"],
      selectedKeywords: ["파스타"],
      summary: "점심 파스타",
      analysisSource: "gemini",
    });
    expect(second.earned).toBe(0);
    expect(second.rewards).toEqual([]);
    expect(useStore.getState().clovers).toBe(initialClovers + 24);

    // Latest-first order (d-lunch before d-morning)
    expect(useStore.getState().diaries.map((d) => d.id)).toEqual(["d-lunch", "d-morning"]);

    // Independent edit & single-keyword update on d-morning (2-keyword update is rejected)
    expect(useStore.getState().updateDiary("d-morning", { text: "아침 공원 산책 수정본", score: 8 })).toBe(true);
    useStore.getState().updateDiaryKeywords("d-morning", ["산책", "공원"]);
    expect(useStore.getState().diaries.find((d) => d.id === "d-morning")?.selectedKeywords).toEqual(["산책"]);
    useStore.getState().updateDiaryKeywords("d-morning", ["공원"]);
    const morningAfterEdit = useStore.getState().diaries.find((d) => d.id === "d-morning");
    const lunchAfterEdit = useStore.getState().diaries.find((d) => d.id === "d-lunch");
    expect(morningAfterEdit?.text).toBe("아침 공원 산책 수정본");
    expect(morningAfterEdit?.selectedKeywords).toEqual(["공원"]);
    expect(morningAfterEdit?.createdAt).toBe(1_700_000_001_000);
    expect(lunchAfterEdit?.text).toBe("점심 맛집 일기");

    // Independent delete on d-morning preserves d-lunch and prevents double reward on a 3rd diary
    expect(useStore.getState().deleteDiary("d-morning")).toBe(true);
    expect(useStore.getState().diaries.map((d) => d.id)).toEqual(["d-lunch"]);

    const third = useStore.getState().addDiary({
      id: "d-evening",
      createdAt: 1_700_000_003_000,
      date: TODAY,
      score: 8,
      text: "저녁 독서 일기",
      emotion: "calm",
      keywords: ["독서", "저녁"],
      selectedKeywords: ["독서"],
      summary: "저녁 독서",
      analysisSource: "gemini",
    });
    expect(third.earned).toBe(0);
    expect(useStore.getState().diaries.map((d) => d.id)).toEqual(["d-evening", "d-lunch"]);
  });
});
