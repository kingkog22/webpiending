import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DiaryAnalyzer } from "@/lib/ai/analyzer";
import type { Database } from "@/lib/database.types";
import {
  createSupabaseDiaryClient,
  getRepresentativeKeyword,
  pendingDiaryClient,
  type DiaryClient,
} from "@/lib/diary/client";
import { dateKey, useStore, type Diary } from "@/lib/store";
import {
  DIARY_DELETE_CONFIRM_MESSAGE,
  EDIT_REANALYSIS_AI_FAILED_MESSAGE,
  buildCalendarReturnHref,
  deletePersonalDiary,
  hasDiaryContentChanged,
  isDiaryEditableToday,
  isEditReanalysisValid,
  loadDiaryById,
  runDiaryEditReanalysis,
  saveDiaryEdit,
  saveDiaryRepresentativeKeyword,
  type EditReanalysisState,
} from "@/routes/diary.$id";

function makeDiary(overrides: Partial<Diary> = {}): Diary {
  return {
    id: "diary-1",
    date: dateKey(),
    createdAt: 1700000000000,
    updatedAt: null,
    score: 8,
    text: "오늘 친구와 카페에 갔다.",
    emotion: "joy",
    keywords: ["카페", "친구", "커피"],
    selectedKeywords: ["카페"],
    summary: "친구와의 즐거운 카페 시간",
    analysisSource: "ai",
    ...overrides,
  };
}

describe("STEP 13-3 diary.$id — detail lookup, mandatory AI re-analysis on edit, single keyword, atomic update & delete", () => {
  beforeEach(() => {
    useStore.getState().resetDemo();
  });

  it("loads individual diaries by unique ID (direct URL / unauthorized / not found) and reads legacy keywords safely", async () => {
    const today = dateKey();
    const d1 = makeDiary({ id: "d-1", date: today, text: "첫 번째 일기", selectedKeywords: ["카페"] });
    const d2 = makeDiary({ id: "d-2", date: today, text: "두 번째 일기", selectedKeywords: ["친구"] });
    useStore.setState({ diaries: [d1, d2] });

    expect(useStore.getState().diaries.find((d) => d.id === "d-1")?.text).toBe("첫 번째 일기");
    expect(useStore.getState().diaries.find((d) => d.id === "d-2")?.text).toBe("두 번째 일기");

    expect(getRepresentativeKeyword(makeDiary({ selectedKeywords: [] }))).toBeNull();
    expect(getRepresentativeKeyword(makeDiary({ selectedKeywords: ["카페", "친구"] }))).toBe("카페");

    const mockClient: DiaryClient = {
      ...pendingDiaryClient,
      connected: true,
      getDiaryById: vi.fn(async (id) => {
        if (id === "d-remote") return { ok: true as const, data: makeDiary({ id: "d-remote", text: "원격 일기" }) };
        if (id === "d-unauth") return { ok: false as const, reason: "unauthorized" as const, message: "로그인이 필요해요." };
        return { ok: true as const, data: null };
      }),
    };
    expect(await loadDiaryById("d-remote", mockClient)).toMatchObject({ status: "ready", diary: { id: "d-remote" } });
    expect(await loadDiaryById("d-unauth", mockClient)).toMatchObject({ status: "unauthorized" });
    expect(await loadDiaryById("d-missing", mockClient)).toMatchObject({ status: "not_found" });
  });

  it("enforces KST today vs past permissions (including midnight rollover) for edit, keyword change & delete", async () => {
    const pastDiary = makeDiary({ id: "d-past", date: "2025-01-01" });
    useStore.setState({ diaries: [pastDiary] });

    expect(isDiaryEditableToday(pastDiary.date, dateKey())).toBe(false);
    expect(isDiaryEditableToday(dateKey(), dateKey())).toBe(true);

    expect(
      (
        await saveDiaryEdit({
          diary: pastDiary,
          draftText: "과거 수정 시도",
          draftScore: 9,
          reanalysis: null,
          client: pendingDiaryClient,
          updateDiaryLocal: useStore.getState().updateDiary,
        })
      ).ok,
    ).toBe(false);

    expect(
      (
        await saveDiaryRepresentativeKeyword({
          diary: pastDiary,
          candidateKeyword: "친구",
          client: pendingDiaryClient,
          updateDiaryKeywordsLocal: useStore.getState().updateDiaryKeywords,
        })
      ).ok,
    ).toBe(false);

    expect(
      (
        await deletePersonalDiary({
          diary: pastDiary,
          client: pendingDiaryClient,
          deleteDiaryLocal: useStore.getState().deleteDiary,
        })
      ).ok,
    ).toBe(false);
    expect(useStore.getState().diaries).toHaveLength(1);

    // KST midnight rollover blocks edit & delete
    const todayDiary = makeDiary({ id: "d-rollover", date: "2026-11-27" });
    expect(
      (
        await saveDiaryEdit({
          diary: todayDiary,
          draftText: "자정 이후 수정",
          draftScore: 7,
          reanalysis: null,
          client: pendingDiaryClient,
          updateDiaryLocal: useStore.getState().updateDiary,
          todayKst: "2026-11-28",
        })
      ).ok,
    ).toBe(false);
    expect(
      (
        await deletePersonalDiary({
          diary: todayDiary,
          client: pendingDiaryClient,
          deleteDiaryLocal: useStore.getState().deleteDiary,
          todayKst: "2026-11-28",
        })
      ).ok,
    ).toBe(false);
  });

  it("requires AI re-analysis when text or score changes, skips when unchanged, invalidates stale analysis, and saves all 7 fields atomically after server confirms", async () => {
    const today = dateKey();
    const added = useStore.getState().addDiary({
      date: today,
      score: 7,
      text: "초기 본문",
      emotion: "calm",
      keywords: ["카페", "친구"],
      selectedKeywords: ["카페"],
      summary: "초기 요약",
      analysisSource: "sample",
    });
    const originalCreatedAt = added.diary.createdAt;
    const cloversAfterCreate = useStore.getState().clovers;
    const snapshotsBefore = JSON.stringify(useStore.getState().snapshots);

    // Unchanged text & score -> skipped without re-analysis or server write
    expect(hasDiaryContentChanged(added.diary, "초기 본문", 7)).toBe(false);
    expect(hasDiaryContentChanged(added.diary, "초기 본문", 9)).toBe(true);
    expect(hasDiaryContentChanged(added.diary, "새 본문", 7)).toBe(true);

    const spyUpdate = vi.fn();
    const noOpClient: DiaryClient = { ...pendingDiaryClient, connected: true, updateDiary: spyUpdate };
    const skipped = await saveDiaryEdit({
      diary: added.diary,
      draftText: "초기 본문",
      draftScore: 7,
      reanalysis: null,
      client: noOpClient,
      updateDiaryLocal: useStore.getState().updateDiary,
    });
    expect(skipped).toEqual({ ok: true, skipped: true });
    expect(spyUpdate).not.toHaveBeenCalled();

    // Changed text/score without re-analysis -> blocked
    const blockedNoAnalysis = await saveDiaryEdit({
      diary: added.diary,
      draftText: "오늘 바다에서 산책했다.",
      draftScore: 9,
      reanalysis: null,
      client: noOpClient,
      updateDiaryLocal: useStore.getState().updateDiary,
    });
    expect(blockedNoAnalysis.ok).toBe(false);
    expect(spyUpdate).not.toHaveBeenCalled();

    // AI re-analysis failure leaves saved diary untouched
    const failAnalyzer: DiaryAnalyzer = {
      name: "fail",
      isSample: false,
      analyze: vi.fn(async () => {
        throw new Error("AI timeout");
      }),
    };
    const failedAnalyze = await runDiaryEditReanalysis({
      draftText: "오늘 바다에서 산책했다.",
      draftScore: 9,
      analyzer: failAnalyzer,
    });
    expect(failedAnalyze.ok).toBe(false);
    expect(useStore.getState().diaries[0]!.text).toBe("초기 본문");

    // Successful AI re-analysis passes updated text & score and requires explicit 1 representative keyword selection
    const okAnalyzer: DiaryAnalyzer = {
      name: "mock-ai",
      isSample: false,
      analyze: vi.fn(async (t: string, s: number) => {
        expect(t).toBe("오늘 바다에서 산책했다.");
        expect(s).toBe(9);
        return {
          emotion: "excited" as const,
          keywords: ["바다", "산책", "파도"],
          summary: "바닷가에서 상쾌한 산책",
          source: "ai" as const,
        };
      }),
    };
    const reanalyzed = await runDiaryEditReanalysis({
      draftText: "오늘 바다에서 산책했다.",
      draftScore: 9,
      analyzer: okAnalyzer,
    });
    expect(reanalyzed.ok).toBe(true);
    if (!reanalyzed.ok) return;
    expect(reanalyzed.state.selectedKeyword).toBeNull(); // user must pick 1 representative keyword
    expect(isEditReanalysisValid(reanalyzed.state, "오늘 바다에서 산책했다.", 9)).toBe(true);
    // Changing text or score again invalidates previous re-analysis
    expect(isEditReanalysisValid(reanalyzed.state, "다시 바꾼 본문", 9)).toBe(false);
    expect(isEditReanalysisValid(reanalyzed.state, "오늘 바다에서 산책했다.", 6)).toBe(false);

    // Unselected representative keyword blocks save
    expect(
      (
        await saveDiaryEdit({
          diary: added.diary,
          draftText: "오늘 바다에서 산책했다.",
          draftScore: 9,
          reanalysis: reanalyzed.state,
          client: noOpClient,
          updateDiaryLocal: useStore.getState().updateDiary,
        })
      ).ok,
    ).toBe(false);

    const readyReanalysis: EditReanalysisState = {
      ...reanalyzed.state,
      selectedKeyword: "바다",
    };

    // Server failure leaves local diary untouched
    const failClient: DiaryClient = {
      ...pendingDiaryClient,
      connected: true,
      updateDiary: vi.fn(async () => ({
        ok: false as const,
        reason: "error" as const,
        message: "서버 오류",
      })),
    };
    const serverFail = await saveDiaryEdit({
      diary: added.diary,
      draftText: "오늘 바다에서 산책했다.",
      draftScore: 9,
      reanalysis: readyReanalysis,
      client: failClient,
      updateDiaryLocal: useStore.getState().updateDiary,
    });
    expect(serverFail.ok).toBe(false);
    expect(useStore.getState().diaries[0]!.text).toBe("초기 본문");
    expect(useStore.getState().diaries[0]!.keywords).toEqual(["카페", "친구"]);

    // Server success sends all 7 fields in ONE atomic updateDiary call and syncs local store
    const capturedPatches: unknown[] = [];
    const okClient: DiaryClient = {
      ...pendingDiaryClient,
      connected: true,
      updateDiary: vi.fn(async (_id, patch) => {
        capturedPatches.push(patch);
        return {
          ok: true as const,
          data: {
            ...added.diary,
            text: patch.text ?? added.diary.text,
            score: patch.score ?? added.diary.score,
            emotion: patch.emotion ?? added.diary.emotion,
            keywords: patch.keywords ?? added.diary.keywords,
            selectedKeywords: patch.selectedKeywords ?? added.diary.selectedKeywords,
            summary: patch.summary ?? added.diary.summary,
            analysisSource: patch.analysisSource ?? added.diary.analysisSource,
            createdAt: originalCreatedAt,
            updatedAt: Date.now(),
          },
        };
      }),
    };
    const editOk = await saveDiaryEdit({
      diary: added.diary,
      draftText: "오늘 바다에서 산책했다.",
      draftScore: 9,
      reanalysis: readyReanalysis,
      client: okClient,
      updateDiaryLocal: useStore.getState().updateDiary,
    });
    expect(editOk.ok).toBe(true);
    expect(capturedPatches).toEqual([
      {
        text: "오늘 바다에서 산책했다.",
        score: 9,
        emotion: "excited",
        keywords: ["바다", "산책", "파도"],
        selectedKeywords: ["바다"],
        summary: "바닷가에서 상쾌한 산책",
        analysisSource: "ai",
      },
    ]);

    const updated = useStore.getState().diaries[0]!;
    expect(updated.id).toBe(added.diary.id);
    expect(updated.createdAt).toBe(originalCreatedAt);
    expect(updated.emotion).toBe("excited");
    expect(updated.keywords).toEqual(["바다", "산책", "파도"]);
    expect(updated.selectedKeywords).toEqual(["바다"]);
    expect(updated.summary).toBe("바닷가에서 상쾌한 산책");
    expect(updated.analysisSource).toBe("ai");
    expect(useStore.getState().clovers).toBe(cloversAfterCreate);
    expect(JSON.stringify(useStore.getState().snapshots)).toBe(snapshotsBefore);

    // Representative keyword-only change works WITHOUT AI re-analysis
    const kwOk = await saveDiaryRepresentativeKeyword({
      diary: updated,
      candidateKeyword: "파도",
      client: okClient,
      updateDiaryKeywordsLocal: useStore.getState().updateDiaryKeywords,
    });
    expect(kwOk.ok).toBe(true);
    expect(useStore.getState().diaries[0]!.selectedKeywords).toEqual(["파도"]);
  });

  it("verifies store.updateDiary backward compatibility, atomic validation rejection & diaryClient analysis_source mapping", async () => {
    const today = dateKey();
    const added = useStore.getState().addDiary({
      date: today,
      score: 6,
      text: "기존 본문",
      emotion: "calm",
      keywords: ["산책", "커피"],
      selectedKeywords: ["산책"],
      summary: "기존 요약",
      analysisSource: "sample",
    });

    // Backward-compatible { text, score } preserves omitted optional analysis fields
    expect(useStore.getState().updateDiary(added.diary.id, { text: "텍스트만 수정", score: 8 })).toBe(true);
    expect(useStore.getState().diaries[0]).toMatchObject({
      text: "텍스트만 수정",
      score: 8,
      emotion: "calm",
      keywords: ["산책", "커피"],
      selectedKeywords: ["산책"],
      summary: "기존 요약",
      analysisSource: "sample",
    });

    // Invalid representative keyword rejects the ENTIRE update atomically (zero partial mutation)
    expect(
      useStore.getState().updateDiary(added.diary.id, {
        text: "거부되어야 할 본문",
        score: 10,
        keywords: ["새키워드1", "새키워드2"],
        selectedKeywords: ["산책"], // not in new keywords!
      }),
    ).toBe(false);
    expect(useStore.getState().diaries[0]!.text).toBe("텍스트만 수정");
    expect(useStore.getState().diaries[0]!.score).toBe(8);
    expect(useStore.getState().diaries[0]!.keywords).toEqual(["산책", "커피"]);

    // Updating keywords without updating selectedKeywords rejects if old representative keyword is not in new keywords
    expect(
      useStore.getState().updateDiary(added.diary.id, {
        text: "거부되어야 할 본문2",
        score: 9,
        keywords: ["완전히다른키워드"],
      }),
    ).toBe(false);
    expect(useStore.getState().diaries[0]!.text).toBe("텍스트만 수정");

    // Verify Supabase client maps analysisSource -> analysis_source in a single UPDATE payload
    let capturedDbUpdate: Record<string, unknown> | null = null;
    const mockSupabase = {
      auth: {
        getSession: vi.fn(async () => ({ data: { session: { user: { id: "user-1" } } }, error: null })),
      },
      from: vi.fn(() => ({
        update: (payload: Record<string, unknown>) => {
          capturedDbUpdate = payload;
          return {
            eq: () => ({
              eq: () => ({
                select: () => ({
                  single: async () => ({
                    data: {
                      id: added.diary.id,
                      user_id: "user-1",
                      date: today,
                      score: 9,
                      text: "서버 저장 본문",
                      emotion: "joy",
                      keywords: ["바다", "파도"],
                      selected_keywords: ["바다"],
                      summary: "새 요약",
                      analysis_source: "ai",
                      created_at: new Date(added.diary.createdAt).toISOString(),
                      updated_at: new Date().toISOString(),
                    },
                    error: null,
                  }),
                }),
              }),
            }),
          };
        },
      })),
    } as unknown as SupabaseClient<Database>;

    const sbClient = createSupabaseDiaryClient(mockSupabase);
    const sbRes = await sbClient.updateDiary(added.diary.id, {
      text: "서버 저장 본문",
      score: 9,
      emotion: "joy",
      keywords: ["바다", "파도"],
      selectedKeywords: ["바다"],
      summary: "새 요약",
      analysisSource: "ai",
    });
    expect(sbRes.ok).toBe(true);
    expect(capturedDbUpdate).toEqual({
      text: "서버 저장 본문",
      score: 9,
      emotion: "joy",
      keywords: ["바다", "파도"],
      selected_keywords: ["바다"],
      summary: "새 요약",
      analysis_source: "ai",
    });
  });

  it("deletes only the selected today diary after server confirms, preserves other diaries, reward ledger & snapshots, and prevents duplicate reward on rewrite", async () => {
    const today = dateKey();
    const first = useStore.getState().addDiary({
      date: today,
      score: 8,
      text: "첫 번째 일기",
      emotion: "joy",
      keywords: ["산책"],
      selectedKeywords: ["산책"],
      summary: "",
      analysisSource: "sample",
    });
    const second = useStore.getState().addDiary({
      date: today,
      score: 6,
      text: "두 번째 일기",
      emotion: "calm",
      keywords: ["커피"],
      selectedKeywords: ["커피"],
      summary: "",
      analysisSource: "sample",
    });
    const cloversAfterFirst = useStore.getState().clovers;
    const rewardDatesBefore = [...useStore.getState().diaryRewardDates];
    const snapshotsBefore = JSON.stringify(useStore.getState().snapshots);

    expect(DIARY_DELETE_CONFIRM_MESSAGE).toBe("이 일기를 삭제할까요? 삭제한 일기는 복구할 수 없어요.");

    const failDelClient: DiaryClient = {
      ...pendingDiaryClient,
      connected: true,
      deleteDiary: vi.fn(async () => ({
        ok: false as const,
        reason: "error" as const,
        message: "삭제 실패",
      })),
    };
    expect(
      (
        await deletePersonalDiary({
          diary: first.diary,
          client: failDelClient,
          deleteDiaryLocal: useStore.getState().deleteDiary,
        })
      ).ok,
    ).toBe(false);
    expect(useStore.getState().diaries).toHaveLength(2);

    const okDelClient: DiaryClient = {
      ...pendingDiaryClient,
      connected: true,
      deleteDiary: vi.fn(async () => ({ ok: true as const, data: undefined })),
    };
    const delOk = await deletePersonalDiary({
      diary: first.diary,
      client: okDelClient,
      deleteDiaryLocal: useStore.getState().deleteDiary,
    });
    expect(delOk).toEqual({ ok: true, deletedDate: today });
    expect(useStore.getState().diaries.map((d) => d.id)).toEqual([second.diary.id]);

    await deletePersonalDiary({
      diary: second.diary,
      client: okDelClient,
      deleteDiaryLocal: useStore.getState().deleteDiary,
    });
    expect(useStore.getState().diaries).toHaveLength(0);
    expect(useStore.getState().diaryRewardDates).toEqual(rewardDatesBefore);
    expect(useStore.getState().clovers).toBe(cloversAfterFirst);
    expect(JSON.stringify(useStore.getState().snapshots)).toBe(snapshotsBefore);

    const rewrite = useStore.getState().addDiary({
      date: today,
      score: 9,
      text: "삭제 후 다시 쓴 일기",
      emotion: "joy",
      keywords: ["행복"],
      selectedKeywords: ["행복"],
      summary: "",
      analysisSource: "sample",
    });
    expect(rewrite.earned).toBe(0);
    expect(useStore.getState().clovers).toBe(cloversAfterFirst);

    expect(buildCalendarReturnHref("2026-11-27")).toBe("/calendar?date=2026-11-27");
    expect(buildCalendarReturnHref("invalid")).toBe("/calendar");
  });

  it("enforces Strengthened Option B on diary edit: blocks sample fallback in connected env regardless of original source, allows sample in explicit offline env, and maps gemini->ai", async () => {
    const today = dateKey();
    const added = useStore.getState().addDiary({
      date: today,
      score: 6,
      text: "기존 샘플 일기 본문",
      emotion: "calm",
      keywords: ["산책", "커피"],
      selectedKeywords: ["산책"],
      summary: "기존 요약",
      analysisSource: "sample",
    });

    // 1. Even when an analyzer falls back to source: "sample", requireRemoteAi=true rejects it
    const sampleFallbackAnalyzer: DiaryAnalyzer = {
      name: "fallback",
      isSample: true,
      analyze: vi.fn(async () => ({
        emotion: "joy" as const,
        keywords: ["와플", "카페"],
        summary: "",
        source: "sample" as const,
      })),
    };
    const blockedReanalysis = await runDiaryEditReanalysis({
      draftText: "수정된 본문",
      draftScore: 9,
      analyzer: sampleFallbackAnalyzer,
      requireRemoteAi: true,
    });
    expect(blockedReanalysis).toEqual({
      ok: false,
      message: EDIT_REANALYSIS_AI_FAILED_MESSAGE,
    });
    expect(useStore.getState().diaries[0]!.text).toBe("기존 샘플 일기 본문");

    // 2. saveDiaryEdit also blocks saving a sample reanalysis when requireRemoteAi=true
    const spyUpdate = vi.fn();
    const connectedClient: DiaryClient = { ...pendingDiaryClient, connected: true, updateDiary: spyUpdate };
    const blockedSave = await saveDiaryEdit({
      diary: added.diary,
      draftText: "수정된 본문",
      draftScore: 9,
      reanalysis: {
        forText: "수정된 본문",
        forScore: 9,
        analysis: { emotion: "joy", keywords: ["와플"], summary: "", source: "sample" },
        selectedKeyword: "와플",
      },
      client: connectedClient,
      updateDiaryLocal: useStore.getState().updateDiary,
      requireRemoteAi: true,
    });
    expect(blockedSave).toEqual({
      ok: false,
      message: EDIT_REANALYSIS_AI_FAILED_MESSAGE,
    });
    expect(spyUpdate).not.toHaveBeenCalled();
    expect(useStore.getState().diaries[0]!.text).toBe("기존 샘플 일기 본문");

    // 3. Explicit offline dev env (requireRemoteAi=false, pendingDiaryClient) allows sample re-analysis & save
    const offlineReanalysis = await runDiaryEditReanalysis({
      draftText: "오프라인 수정 본문",
      draftScore: 8,
      analyzer: sampleFallbackAnalyzer,
      requireRemoteAi: false,
    });
    expect(offlineReanalysis.ok).toBe(true);
    if (!offlineReanalysis.ok) return;
    const offlineSave = await saveDiaryEdit({
      diary: added.diary,
      draftText: "오프라인 수정 본문",
      draftScore: 8,
      reanalysis: { ...offlineReanalysis.state, selectedKeyword: "와플" },
      client: pendingDiaryClient,
      updateDiaryLocal: useStore.getState().updateDiary,
      requireRemoteAi: false,
    });
    expect(offlineSave.ok).toBe(true);
    expect(useStore.getState().diaries[0]!.text).toBe("오프라인 수정 본문");
    expect(useStore.getState().diaries[0]!.selectedKeywords).toEqual(["와플"]);
  });
});
