import { beforeEach, describe, expect, it, vi } from "vitest";
import { pendingDiaryClient, type DiaryClient } from "@/lib/diary/client";
import { dateKey, useStore } from "@/lib/store";
import {
  addCustomKeywordToCandidates,
  getDiaryCompletionCopy,
  isDefiniteCreateFailure,
  isPendingRequestApplicable,
  normalizeCustomKeyword,
  pickDefaultRepresentativeKeyword,
  selectSingleRepresentativeKeyword,
  submitPersonalDiary,
  type DiaryDraftPayload,
} from "@/routes/diary.new";

function makeDraft(overrides: Partial<DiaryDraftPayload> = {}): DiaryDraftPayload {
  return {
    date: dateKey(),
    score: 8,
    text: "오늘 카페에서 친구랑 와플을 맛있게 먹었다.",
    emotion: "joy",
    keywords: ["와플", "카페", "친구"],
    selectedKeywords: ["와플"],
    summary: "친구와 즐거운 카페 시간",
    analysisSource: "ai",
    ...overrides,
  };
}

describe("STEP 13-2 diary.new — multi-entry writing, single representative keyword, uncertain retry safety & reward display", () => {
  beforeEach(() => {
    useStore.getState().resetDemo();
  });

  it("picks exactly 1 default representative keyword and enforces single-select replacement", () => {
    expect(pickDefaultRepresentativeKeyword(["  ", "와플", "카페"])).toEqual(["와플"]);
    expect(pickDefaultRepresentativeKeyword([])).toEqual([]);

    const kws = ["와플", "카페", "친구"];
    expect(selectSingleRepresentativeKeyword(kws, "카페")).toEqual(["카페"]);
    expect(selectSingleRepresentativeKeyword(kws, "친구")).toEqual(["친구"]);
    expect(selectSingleRepresentativeKeyword(kws, "임의키워드")).toEqual([]);
    expect(selectSingleRepresentativeKeyword(kws, "   ")).toEqual([]);

    // Custom keyword normalization & auto-selection
    expect(normalizeCustomKeyword("  #야식 타임  ")).toEqual({ ok: true, keyword: "야식 타임" });
    expect(normalizeCustomKeyword("   ###   ").ok).toBe(false);
    expect(normalizeCustomKeyword("열두글자를초과하는아주긴키워드").ok).toBe(false);

    const added = addCustomKeywordToCandidates(["피곤한 하루", "배고픔", "고된 일상"], " #야식 ");
    expect(added).toEqual({
      ok: true,
      keyword: "야식",
      keywords: ["피곤한 하루", "배고픔", "고된 일상", "야식"],
      selectedKeywords: ["야식"],
      alreadyExisted: false,
    });

    // Duplicate prevention: does not add a duplicate chip, auto-selects existing
    const dup = addCustomKeywordToCandidates(["피곤한 하루", "배고픔", "야식"], "#배고픔");
    expect(dup).toEqual({
      ok: true,
      keyword: "배고픔",
      keywords: ["피곤한 하루", "배고픔", "야식"],
      selectedKeywords: ["배고픔"],
      alreadyExisted: true,
    });

    // Caps candidate list at 5 (DB cardinality limit) while ensuring the custom keyword is included & selected
    const capped = addCustomKeywordToCandidates(["k1", "k2", "k3", "k4", "k5"], "직접입력");
    expect(capped.ok).toBe(true);
    if (capped.ok) {
      expect(capped.keywords).toHaveLength(5);
      expect(capped.keywords).toContain("직접입력");
      expect(capped.selectedKeywords).toEqual(["직접입력"]);
    }
  });

  it("blocks saving when representative keyword is missing or invalid without mutating store", async () => {
    const res = await submitPersonalDiary({
      draft: makeDraft({ selectedKeywords: [] }),
      pending: null,
      client: pendingDiaryClient,
      addDiaryLocal: useStore.getState().addDiary,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.uncertain).toBe(false);
      expect(res.nextPending).toBeNull();
    }
    expect(useStore.getState().diaries).toHaveLength(0);

    const multiRes = await submitPersonalDiary({
      draft: makeDraft({ selectedKeywords: ["와플", "카페"] }),
      pending: null,
      client: pendingDiaryClient,
      addDiaryLocal: useStore.getState().addDiary,
    });
    expect(multiRes.ok).toBe(false);
    expect(useStore.getState().diaries).toHaveLength(0);
  });

  it("allows multiple independent diaries on the same KST date, grants reward only on first, preserves full AI results & keeps snapshots independent", async () => {
    const snapshotsBefore = JSON.stringify(useStore.getState().snapshots);
    const cloversBefore = useStore.getState().clovers;
    let seq = 0;
    const idFactory = () => `diary-local-${++seq}`;

    const first = await submitPersonalDiary({
      draft: makeDraft({ text: "아침 산책을 했다.", keywords: ["산책", "아침"], selectedKeywords: ["산책"] }),
      pending: null,
      client: pendingDiaryClient,
      addDiaryLocal: useStore.getState().addDiary,
      idFactory,
    });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.data.diary.id).toBe("diary-local-1");
    expect(first.data.diary.keywords).toEqual(["산책", "아침"]);
    expect(first.data.diary.selectedKeywords).toEqual(["산책"]);
    expect(first.data.diary.summary).toBe("친구와 즐거운 카페 시간");
    expect(first.data.earned).toBe(24);
    expect(first.data.hasReward).toBe(true);
    expect(getDiaryCompletionCopy(first.data)).toEqual({
      title: "일기를 저장했어요!",
      subtitle: null,
      showCloverChip: true,
    });
    expect(useStore.getState().clovers).toBe(cloversBefore + 24);

    const second = await submitPersonalDiary({
      draft: makeDraft({ text: "저녁에 영화를 봤다.", keywords: ["영화", "저녁"], selectedKeywords: ["영화"] }),
      pending: first.nextPending,
      client: pendingDiaryClient,
      addDiaryLocal: useStore.getState().addDiary,
      idFactory,
    });
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.data.diary.id).toBe("diary-local-2");
    expect(second.data.earned).toBe(0);
    expect(second.data.hasReward).toBe(false);
    expect(getDiaryCompletionCopy(second.data)).toEqual({
      title: "오늘의 마음이 하나 더 기록되었어요!",
      subtitle: "오늘의 일기 작성 보상은 이미 받았어요.",
      showCloverChip: false,
    });

    expect(useStore.getState().diaries).toHaveLength(2);
    expect(useStore.getState().diaries.map((d) => d.id).sort()).toEqual(["diary-local-1", "diary-local-2"]);
    expect(useStore.getState().clovers).toBe(cloversBefore + 24);
    expect(JSON.stringify(useStore.getState().snapshots)).toBe(snapshotsBefore);
  });

  it("prevents duplicate diary A+B when response is lost after server commit: locks original UUID+payload even if caller passes modified draft, and prevents double rewards", async () => {
    const sentRequests: { id: string; text: string; selectedKeywords: string[] }[] = [];
    let attempt = 0;
    const mockClient: DiaryClient = {
      ...pendingDiaryClient,
      connected: true,
      createDiary: vi.fn(async (input) => {
        attempt++;
        sentRequests.push({
          id: input.id ?? "",
          text: input.text,
          selectedKeywords: [...input.selectedKeywords],
        });
        if (attempt === 1) {
          // Simulate server commit succeeded, but network response was lost
          return {
            ok: false as const,
            reason: "error" as const,
            message: "네트워크 연결을 확인한 뒤 다시 시도해 주세요.",
          };
        }
        // Retry with same UUID returns existing committed diary & server-settled reward
        const diary = {
          id: input.id!,
          date: input.date,
          createdAt: Date.now(),
          updatedAt: null,
          score: input.score,
          text: input.text,
          emotion: input.emotion,
          keywords: input.keywords,
          selectedKeywords: input.selectedKeywords,
          summary: input.summary,
          analysisSource: input.analysisSource,
        };
        const rewardPayload = {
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
          diaryRewardDates: [input.date],
          claimedStreaks: [],
          claimedTicketMilestones: [],
        };
        useStore.getState().applyServerDiaryCreation(diary, rewardPayload);
        return {
          ok: true as const,
          data: { ...diary, reward: { ...rewardPayload, rewards: [], ticketRewards: [] } },
        };
      }),
    };

    let uuidCounter = 0;
    const idFactory = () => `req-uuid-${++uuidCounter}`;
    const originalDraft = makeDraft({ text: "원본 일기 내용", selectedKeywords: ["와플"] });

    // 1. First attempt fails with uncertain network error
    const failed = await submitPersonalDiary({
      draft: originalDraft,
      pending: null,
      client: mockClient,
      addDiaryLocal: useStore.getState().addDiary,
      ownerId: "user-1",
      idFactory,
    });
    expect(failed.ok).toBe(false);
    if (failed.ok) return;
    expect(failed.uncertain).toBe(true);
    expect(failed.nextPending?.status).toBe("uncertain");
    expect(failed.nextPending?.id).toBe("req-uuid-1");
    expect(failed.nextPending?.payload.text).toBe("원본 일기 내용");
    expect(useStore.getState().diaries).toHaveLength(0);
    expect(useStore.getState().clovers).toBe(150);

    // 2. Even if a modified draft is passed while uncertain, MUST NOT mint uuid-2; MUST retry exact uuid-1 + original payload
    const retried = await submitPersonalDiary({
      draft: makeDraft({ text: "수정 시도된 본문", selectedKeywords: ["카페"] }),
      pending: failed.nextPending,
      client: mockClient,
      addDiaryLocal: useStore.getState().addDiary,
      ownerId: "user-1",
      idFactory,
    });
    expect(retried.ok).toBe(true);
    if (!retried.ok) return;
    expect(retried.nextPending).toBeNull();
    expect(sentRequests).toEqual([
      { id: "req-uuid-1", text: "원본 일기 내용", selectedKeywords: ["와플"] },
      { id: "req-uuid-1", text: "원본 일기 내용", selectedKeywords: ["와플"] },
    ]);
    expect(useStore.getState().diaries).toHaveLength(1);
    expect(useStore.getState().diaries[0]!.id).toBe("req-uuid-1");
    expect(useStore.getState().clovers).toBe(174); // server-authoritative, zero double-grant
  });

  it("clears pending request on definite server rejection so user can edit & submit a fresh UUID, and invalidates stale pending on account switch or KST date rollover", async () => {
    expect(isDefiniteCreateFailure("invalid")).toBe(true);
    expect(isDefiniteCreateFailure("invalid_keyword")).toBe(true);
    expect(isDefiniteCreateFailure("past_date")).toBe(true);
    expect(isDefiniteCreateFailure("unauthorized")).toBe(true);
    expect(isDefiniteCreateFailure("error")).toBe(false);

    let uuidCounter = 0;
    const idFactory = () => `fresh-uuid-${++uuidCounter}`;
    let rejectFirst = true;
    const seenIds: string[] = [];

    const mockClient: DiaryClient = {
      ...pendingDiaryClient,
      connected: true,
      createDiary: vi.fn(async (input) => {
        seenIds.push(input.id ?? "");
        if (rejectFirst) {
          rejectFirst = false;
          return {
            ok: false as const,
            reason: "invalid" as const,
            message: "일기 입력 형식이 올바르지 않아요.",
          };
        }
        const diary = {
          id: input.id!,
          date: input.date,
          createdAt: Date.now(),
          updatedAt: null,
          score: input.score,
          text: input.text,
          emotion: input.emotion,
          keywords: input.keywords,
          selectedKeywords: input.selectedKeywords,
          summary: input.summary,
          analysisSource: input.analysisSource,
        };
        const rewardPayload = {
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
          diaryRewardDates: [input.date],
          claimedStreaks: [],
          claimedTicketMilestones: [],
        };
        useStore.getState().applyServerDiaryCreation(diary, rewardPayload);
        return {
          ok: true as const,
          data: { ...diary, reward: { ...rewardPayload, rewards: [], ticketRewards: [] } },
        };
      }),
    };

    // Definite rejection clears nextPending so user can edit and submit with a new UUID
    const rejected = await submitPersonalDiary({
      draft: makeDraft(),
      pending: null,
      client: mockClient,
      addDiaryLocal: useStore.getState().addDiary,
      ownerId: "user-1",
      idFactory,
    });
    expect(rejected.ok).toBe(false);
    if (rejected.ok) return;
    expect(rejected.uncertain).toBe(false);
    expect(rejected.nextPending).toBeNull();

    const succeeded = await submitPersonalDiary({
      draft: makeDraft({ text: "수정된 정상 일기" }),
      pending: rejected.nextPending,
      client: mockClient,
      addDiaryLocal: useStore.getState().addDiary,
      ownerId: "user-1",
      idFactory,
    });
    expect(succeeded.ok).toBe(true);
    expect(seenIds).toEqual(["fresh-uuid-1", "fresh-uuid-2"]);

    // Session switch or KST date rollover invalidates previous uncertain pending request
    const samplePending = {
      id: "pending-x",
      payload: makeDraft(),
      status: "uncertain" as const,
      date: dateKey(),
      ownerId: "user-1",
    };
    expect(isPendingRequestApplicable(samplePending, dateKey(), "user-1")).toBe(true);
    expect(isPendingRequestApplicable(samplePending, dateKey(), "user-2")).toBe(false);
    expect(isPendingRequestApplicable(samplePending, "2099-01-01", "user-1")).toBe(false);
  });

  it("preserves uncertain pending UUID+payload even if a subsequent retry fails with unauthorized or another definite error, then settles cleanly on retry success", async () => {
    const sentRequests: { id: string; text: string }[] = [];
    let attempt = 0;
    const mockClient: DiaryClient = {
      ...pendingDiaryClient,
      connected: true,
      createDiary: vi.fn(async (input) => {
        attempt++;
        sentRequests.push({ id: input.id ?? "", text: input.text });
        if (attempt === 1) {
          return {
            ok: false as const,
            reason: "error" as const,
            message: "네트워크 연결을 확인한 뒤 다시 시도해 주세요.",
          };
        }
        if (attempt === 2) {
          // JWT expired during retry of an already-uncertain request
          return {
            ok: false as const,
            reason: "unauthorized" as const,
            message: "로그인이 필요해요. 로그인 후 다시 시도해 주세요.",
          };
        }
        if (attempt === 3) {
          // Another definite error code on an already-uncertain request must still NOT discard UUID
          return {
            ok: false as const,
            reason: "invalid" as const,
            message: "일기 입력 형식이 올바르지 않아요.",
          };
        }
        // Attempt 4 succeeds with the EXACT same UUID
        const diary = {
          id: input.id!,
          date: input.date,
          createdAt: Date.now(),
          updatedAt: null,
          score: input.score,
          text: input.text,
          emotion: input.emotion,
          keywords: input.keywords,
          selectedKeywords: input.selectedKeywords,
          summary: input.summary,
          analysisSource: input.analysisSource,
        };
        const rewardPayload = {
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
          diaryRewardDates: [input.date],
          claimedStreaks: [],
          claimedTicketMilestones: [],
        };
        useStore.getState().applyServerDiaryCreation(diary, rewardPayload);
        return {
          ok: true as const,
          data: { ...diary, reward: { ...rewardPayload, rewards: [], ticketRewards: [] } },
        };
      }),
    };

    let seq = 0;
    const idFactory = () => `uncertain-uuid-${++seq}`;
    const original = makeDraft({ text: "원본 일기" });

    // 1. Uncertain failure creates pending with uncertain-uuid-1
    const r1 = await submitPersonalDiary({
      draft: original,
      pending: null,
      client: mockClient,
      addDiaryLocal: useStore.getState().addDiary,
      ownerId: "user-1",
      idFactory,
    });
    expect(r1.ok).toBe(false);
    if (r1.ok) return;
    expect(r1.uncertain).toBe(true);
    expect(r1.nextPending?.id).toBe("uncertain-uuid-1");

    // 2. Retry fails with unauthorized -> MUST keep uncertain-uuid-1 and show re-login guidance
    const r2 = await submitPersonalDiary({
      draft: makeDraft({ text: "다른 본문 시도" }),
      pending: r1.nextPending,
      client: mockClient,
      addDiaryLocal: useStore.getState().addDiary,
      ownerId: "user-1",
      idFactory,
    });
    expect(r2.ok).toBe(false);
    if (r2.ok) return;
    expect(r2.uncertain).toBe(true);
    expect(r2.reason).toBe("unauthorized");
    expect(r2.nextPending?.id).toBe("uncertain-uuid-1");
    expect(r2.nextPending?.payload.text).toBe("원본 일기");
    expect(r2.message).toContain("다시 로그인");

    // 3. Retry fails with another definite error -> MUST still keep uncertain-uuid-1
    const r3 = await submitPersonalDiary({
      draft: makeDraft({ text: "또 다른 본문 시도" }),
      pending: r2.nextPending,
      client: mockClient,
      addDiaryLocal: useStore.getState().addDiary,
      ownerId: "user-1",
      idFactory,
    });
    expect(r3.ok).toBe(false);
    if (r3.ok) return;
    expect(r3.uncertain).toBe(true);
    expect(r3.nextPending?.id).toBe("uncertain-uuid-1");

    // 4. Retry succeeds -> settles single diary with uncertain-uuid-1 and single reward
    const r4 = await submitPersonalDiary({
      draft: original,
      pending: r3.nextPending,
      client: mockClient,
      addDiaryLocal: useStore.getState().addDiary,
      ownerId: "user-1",
      idFactory,
    });
    expect(r4.ok).toBe(true);
    if (!r4.ok) return;
    expect(r4.nextPending).toBeNull();
    expect(sentRequests).toEqual([
      { id: "uncertain-uuid-1", text: "원본 일기" },
      { id: "uncertain-uuid-1", text: "원본 일기" },
      { id: "uncertain-uuid-1", text: "원본 일기" },
      { id: "uncertain-uuid-1", text: "원본 일기" },
    ]);
    expect(useStore.getState().diaries).toHaveLength(1);
    expect(useStore.getState().clovers).toBe(174);
  });

  it("blocks local-mode save after KST midnight rollover without re-dating or deleting the user's draft", async () => {
    const draftFromYesterday = makeDraft({
      date: "2026-11-26",
      text: "자정 직전에 작성하던 소중한 일기 내용",
    });

    const res = await submitPersonalDiary({
      draft: draftFromYesterday,
      pending: null,
      client: pendingDiaryClient,
      addDiaryLocal: useStore.getState().addDiary,
      todayKst: "2026-11-27",
    });

    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.reason).toBe("past_date");
    expect(res.uncertain).toBe(false);
    expect(res.nextPending).toBeNull();
    expect(res.message).toContain("날짜가 변경");
    // No diary saved under yesterday OR silently re-dated to today
    expect(useStore.getState().diaries).toHaveLength(0);
    // Original draft object remains untouched
    expect(draftFromYesterday.text).toBe("자정 직전에 작성하던 소중한 일기 내용");
  });
});
