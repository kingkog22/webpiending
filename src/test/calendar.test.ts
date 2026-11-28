import { describe, expect, it } from "vitest";
import { ROOM_COLORS, themeById } from "@/lib/catalog";
import {
  basePlacements,
  dateKey,
  getCalendarKeywordsForDate,
  useStore,
  type Diary,
  type RoomSnapshot,
} from "@/lib/store";
import {
  MAX_CALENDAR_KEYWORDS,
  buildCalendarCellAriaLabel,
  buildCalendarSearchWithDate,
  canWriteDiaryForDate,
  formatDiaryTimeKst,
  getCalendarCellDisplay,
  getDateDiaryList,
  getDiaryPreviewText,
  parseValidCalendarDate,
  resolveCalendarInitialState,
  resolveCalendarRoomSnapshot,
  resolveCalendarSnapshotRoomColors,
  shouldReplaceCalendarHistory,
  sortDiariesByCreatedDesc,
} from "@/routes/calendar";

function makeDiary(overrides: Partial<Diary> & { id: string }): Diary {
  return {
    date: "2026-11-27",
    createdAt: 1700000000000,
    updatedAt: null,
    score: 8,
    text: "테스트 일기",
    emotion: "joy",
    keywords: ["와플", "카페", "친구"],
    selectedKeywords: ["와플"],
    summary: "",
    analysisSource: "ai",
    ...overrides,
  };
}

describe("STEP 13-4 calendar — representative keywords (max 3), duplicates, createdAt sort, show-more & date search param", () => {
  it("displays 0/1/2/3/4+ diaries per policy, preserves duplicate keywords, and never shows full AI keyword list", () => {
    expect(MAX_CALENDAR_KEYWORDS).toBe(3);

    // 0 diaries
    expect(getCalendarCellDisplay([])).toEqual({ tags: [], totalCount: 0, showMore: false });

    // 1 diary: 1 representative keyword only (not full AI keywords), no showMore
    const d1 = makeDiary({ id: "d1", createdAt: 1000, keywords: ["와플", "카페", "친구"], selectedKeywords: ["와플"] });
    expect(getCalendarCellDisplay([d1])).toEqual({
      tags: [{ id: "d1", keyword: "와플" }],
      totalCount: 1,
      showMore: false,
    });

    // 2 diaries with identical representative keyword -> duplicates preserved, no showMore (< 4)
    const d2 = makeDiary({ id: "d2", createdAt: 2000, keywords: ["와플", "저녁"], selectedKeywords: ["와플"] });
    expect(getCalendarCellDisplay([d1, d2])).toEqual({
      tags: [
        { id: "d2", keyword: "와플" },
        { id: "d1", keyword: "와플" },
      ],
      totalCount: 2,
      showMore: false,
    });

    // 3 diaries -> 3 representative keywords, no showMore (< 4)
    const d3 = makeDiary({ id: "d3", createdAt: 3000, keywords: ["영화"], selectedKeywords: ["영화"] });
    expect(getCalendarCellDisplay([d1, d2, d3])).toEqual({
      tags: [
        { id: "d3", keyword: "영화" },
        { id: "d2", keyword: "와플" },
        { id: "d1", keyword: "와플" },
      ],
      totalCount: 3,
      showMore: false,
    });

    // 3 -> 4 diaries: only latest 3 representative keywords, totalCount = 4, showMore = true
    const d4 = makeDiary({ id: "d4", createdAt: 4000, keywords: ["산책"], selectedKeywords: ["산책"] });
    expect(getCalendarCellDisplay([d1, d2, d3, d4])).toEqual({
      tags: [
        { id: "d4", keyword: "산책" },
        { id: "d3", keyword: "영화" },
        { id: "d2", keyword: "와플" },
      ],
      totalCount: 4,
      showMore: true,
    });

    // 4 -> 3 diaries (after deletion): showMore hides again
    expect(getCalendarCellDisplay([d1, d2, d3])).toEqual({
      tags: [
        { id: "d3", keyword: "영화" },
        { id: "d2", keyword: "와플" },
        { id: "d1", keyword: "와플" },
      ],
      totalCount: 3,
      showMore: false,
    });

    // 5 diaries -> only latest 3 representative keywords, totalCount = 5, showMore = true
    const d5 = makeDiary({ id: "d5", createdAt: 5000, keywords: ["커피"], selectedKeywords: ["커피"] });
    const res5 = getCalendarCellDisplay([d1, d3, d5, d2, d4]);
    expect(res5).toEqual({
      tags: [
        { id: "d5", keyword: "커피" },
        { id: "d4", keyword: "산책" },
        { id: "d3", keyword: "영화" },
      ],
      totalCount: 5,
      showMore: true,
    });
    // Exact parity with shared store utility
    expect(res5.tags.map((t) => t.keyword)).toEqual(getCalendarKeywordsForDate([d1, d3, d5, d2, d4]));
  });

  it("sorts strictly by createdAt DESC (ignores updatedAt), uses stable ID tie-breaker, and recalculates after delete", () => {
    const olderEditedLater = makeDiary({
      id: "d-a",
      createdAt: 1000,
      updatedAt: 999999,
      selectedKeywords: ["오래된일기"],
    });
    const newerUnedited = makeDiary({
      id: "d-b",
      createdAt: 2000,
      updatedAt: null,
      selectedKeywords: ["최신일기"],
    });
    expect(sortDiariesByCreatedDesc([olderEditedLater, newerUnedited]).map((d) => d.id)).toEqual(["d-b", "d-a"]);

    // Identical createdAt -> deterministic ID tie-breaker
    const tie1 = makeDiary({ id: "id-1", createdAt: 5000, selectedKeywords: ["하나"] });
    const tie2 = makeDiary({ id: "id-2", createdAt: 5000, selectedKeywords: ["둘"] });
    expect(sortDiariesByCreatedDesc([tie1, tie2]).map((d) => d.id)).toEqual(["id-2", "id-1"]);
    expect(sortDiariesByCreatedDesc([tie2, tie1]).map((d) => d.id)).toEqual(["id-2", "id-1"]);

    // After deleting latest diary, remaining list recalculates cleanly
    const afterDelete = getCalendarCellDisplay([olderEditedLater]);
    expect(afterDelete).toEqual({
      tags: [{ id: "d-a", keyword: "오래된일기" }],
      totalCount: 1,
      showMore: false,
    });
  });

  it("handles legacy multi-keyword and 0-keyword diaries safely without mutating data or fabricating keywords", () => {
    const legacyMulti = makeDiary({
      id: "leg-multi",
      createdAt: 2000,
      selectedKeywords: ["첫키워드", "둘째키워드"],
    });
    const legacyEmpty = makeDiary({
      id: "leg-empty",
      createdAt: 3000,
      selectedKeywords: [],
    });
    const display = getCalendarCellDisplay([legacyMulti, legacyEmpty]);
    expect(display).toEqual({
      tags: [{ id: "leg-multi", keyword: "첫키워드" }],
      totalCount: 2,
      showMore: false,
    });
    // Original legacy objects remain unmutated
    expect(legacyMulti.selectedKeywords).toEqual(["첫키워드", "둘째키워드"]);
    expect(legacyEmpty.selectedKeywords).toEqual([]);
  });

  it("validates /calendar?date=YYYY-MM-DD search param, restores cross-month date, and ignores invalid dates safely", () => {
    expect(parseValidCalendarDate("2026-11-27")).toBe("2026-11-27");
    expect(parseValidCalendarDate("2024-02-29")).toBe("2024-02-29"); // leap year valid
    expect(parseValidCalendarDate("2026-02-29")).toBeUndefined(); // non-leap year invalid
    expect(parseValidCalendarDate("2026-02-30")).toBeUndefined();
    expect(parseValidCalendarDate("2026-13-01")).toBeUndefined();
    expect(parseValidCalendarDate("not-a-date")).toBeUndefined();
    expect(parseValidCalendarDate(undefined)).toBeUndefined();

    // Valid cross-month date restores target month and picked state
    expect(resolveCalendarInitialState("2025-03-15", "2026-11-27")).toEqual({
      year: 2025,
      monthIndex: 2,
      picked: "2025-03-15",
    });

    // Missing/invalid search param falls back to current KST month with no picked date
    expect(resolveCalendarInitialState(undefined, "2026-11-27")).toEqual({
      year: 2026,
      monthIndex: 10,
      picked: null,
    });
  });
});

describe("STEP 13-5 calendar date detail — full diary list, card fields, KST time, and write permissions", () => {
  it("renders 0/1/2/3/5 diaries without slicing at 3, filters strictly by target date, and reports exact totalCount", () => {
    // 0 diaries
    expect(getDateDiaryList([], "2026-11-27")).toEqual({ items: [], totalCount: 0 });

    const otherDateDiary = makeDiary({
      id: "other-day",
      date: "2026-11-26",
      createdAt: Date.UTC(2026, 10, 26, 12, 0),
      selectedKeywords: ["어제"],
      text: "어제 쓴 일기",
    });

    const d1 = makeDiary({
      id: "d1",
      date: "2026-11-27",
      createdAt: Date.UTC(2026, 10, 27, 0, 15), // 09:15 KST
      emotion: "joy",
      keywords: ["와플", "카페", "친구"],
      selectedKeywords: ["와플"],
      text: "아침에\n맛있는   와플을 먹었다.",
    });
    const d2 = makeDiary({
      id: "d2",
      date: "2026-11-27",
      createdAt: Date.UTC(2026, 10, 27, 3, 30), // 12:30 KST
      emotion: "calm",
      keywords: ["와플", "산책"],
      selectedKeywords: ["와플"], // duplicate representative keyword
      text: "점심 산책 후 커피 한 잔",
    });
    const d3 = makeDiary({
      id: "d3",
      date: "2026-11-27",
      createdAt: Date.UTC(2026, 10, 27, 6, 45), // 15:45 KST
      emotion: "excited",
      selectedKeywords: ["영화"],
      text: "오후에 영화 감상",
    });
    const d4 = makeDiary({
      id: "d4",
      date: "2026-11-27",
      createdAt: Date.UTC(2026, 10, 27, 10, 5), // 19:05 KST
      emotion: "sad",
      selectedKeywords: ["운동"],
      text: "저녁 러닝 완료",
    });
    const d5 = makeDiary({
      id: "d5",
      date: "2026-11-27",
      createdAt: Date.UTC(2026, 10, 27, 14, 0), // 23:00 KST
      emotion: "tired",
      selectedKeywords: ["휴식"],
      text: "하루 마무리",
    });

    // 1 diary + another date diary excluded
    const res1 = getDateDiaryList([d1, otherDateDiary], "2026-11-27");
    expect(res1.totalCount).toBe(1);
    expect(res1.items).toEqual([
      {
        id: "d1",
        date: "2026-11-27",
        emotion: "joy",
        createdAt: d1.createdAt,
        timeKst: "09:15",
        representativeKeyword: "와플",
        preview: "아침에 맛있는 와플을 먹었다.",
        detailTo: "/diary/$id",
        detailParams: { id: "d1" },
      },
    ]);

    // 2 diaries with duplicate representative keyword -> independent cards with distinct unique IDs
    const res2 = getDateDiaryList([d1, d2, otherDateDiary], "2026-11-27");
    expect(res2.totalCount).toBe(2);
    expect(res2.items.map((x) => ({ id: x.id, kw: x.representativeKeyword, to: x.detailParams.id }))).toEqual([
      { id: "d2", kw: "와플", to: "d2" },
      { id: "d1", kw: "와플", to: "d1" },
    ]);

    // 3 diaries
    const res3 = getDateDiaryList([d1, d2, d3], "2026-11-27");
    expect(res3.totalCount).toBe(3);
    expect(res3.items.map((x) => x.id)).toEqual(["d3", "d2", "d1"]);

    // 5 diaries -> ALL 5 rendered in createdAt DESC order (NOT sliced to 3)
    const res5 = getDateDiaryList([d2, otherDateDiary, d5, d1, d4, d3], "2026-11-27");
    expect(res5.totalCount).toBe(5);
    expect(res5.items.map((x) => x.id)).toEqual(["d5", "d4", "d3", "d2", "d1"]);
    expect(res5.items.map((x) => x.detailParams.id)).toEqual(["d5", "d4", "d3", "d2", "d1"]);
    expect(res5.items.every((x) => x.date === "2026-11-27")).toBe(true);
  });

  it("keeps original createdAt order after edits (ignoring updatedAt) and recalculates cleanly after delete", () => {
    const firstEditedLater = makeDiary({
      id: "first",
      date: "2026-11-27",
      createdAt: Date.UTC(2026, 10, 27, 1, 0),
      updatedAt: Date.UTC(2026, 10, 27, 14, 30),
      selectedKeywords: ["아침"],
      text: "수정된 아침 일기",
    });
    const secondUnedited = makeDiary({
      id: "second",
      date: "2026-11-27",
      createdAt: Date.UTC(2026, 10, 27, 5, 0),
      updatedAt: null,
      selectedKeywords: ["점심"],
      text: "점심 일기",
    });
    const tieA = makeDiary({
      id: "tie-a",
      date: "2026-11-27",
      createdAt: Date.UTC(2026, 10, 27, 9, 0),
      selectedKeywords: ["저녁"],
    });
    const tieB = makeDiary({
      id: "tie-b",
      date: "2026-11-27",
      createdAt: Date.UTC(2026, 10, 27, 9, 0),
      selectedKeywords: ["저녁"],
    });

    const beforeDelete = getDateDiaryList([firstEditedLater, tieA, secondUnedited, tieB], "2026-11-27");
    expect(beforeDelete.totalCount).toBe(4);
    expect(beforeDelete.items.map((x) => x.id)).toEqual(["tie-b", "tie-a", "second", "first"]);

    // After deleting `second` and `tie-b`, count and order recalculate accurately
    const afterDelete = getDateDiaryList([firstEditedLater, tieA], "2026-11-27");
    expect(afterDelete.totalCount).toBe(2);
    expect(afterDelete.items.map((x) => x.id)).toEqual(["tie-a", "first"]);
  });

  it("handles legacy multi-keyword and 0-keyword diaries safely, formats KST time, and normalizes preview text", () => {
    const legacyMulti = makeDiary({
      id: "legacy-multi",
      date: "2026-11-27",
      createdAt: Date.UTC(2026, 10, 26, 15, 0), // 00:00 KST on 2026-11-27
      keywords: ["첫째", "둘째", "셋째"],
      selectedKeywords: ["첫째", "둘째"],
      text: "  첫 줄\r\n둘째 줄   셋째 줄  ",
    });
    const legacyNone = makeDiary({
      id: "legacy-none",
      date: "2026-11-27",
      createdAt: Date.UTC(2026, 10, 27, 14, 59), // 23:59 KST on 2026-11-27
      keywords: ["AI후보1", "AI후보2"],
      selectedKeywords: [],
      text: "키워드 없는 레거시 일기",
    });

    const res = getDateDiaryList([legacyMulti, legacyNone], "2026-11-27");
    expect(res.totalCount).toBe(2);
    expect(res.items[0]).toMatchObject({
      id: "legacy-none",
      timeKst: "23:59",
      representativeKeyword: null, // never fabricates keyword from AI candidates
      preview: "키워드 없는 레거시 일기",
    });
    expect(res.items[1]).toMatchObject({
      id: "legacy-multi",
      timeKst: "00:00",
      representativeKeyword: "첫째", // first selected keyword only
      preview: "첫 줄 둘째 줄 셋째 줄",
    });
    // Legacy objects remain unmutated
    expect(legacyMulti.selectedKeywords).toEqual(["첫째", "둘째"]);
    expect(legacyNone.selectedKeywords).toEqual([]);
    expect(formatDiaryTimeKst(Number.NaN)).toBe("");
    expect(getDiaryPreviewText("  안녕\n\n세상  ")).toBe("안녕 세상");
  });

  it("allows writing only on KST today (regardless of diary count) and blocks past/future or midnight-rolled dates", () => {
    // Today -> always allowed (0, 1, 3, 4+ diaries all share the same date permission)
    expect(canWriteDiaryForDate("2026-11-27", "2026-11-27")).toBe(true);
    // Past date -> never allowed
    expect(canWriteDiaryForDate("2026-11-26", "2026-11-27")).toBe(false);
    // Future date -> never allowed
    expect(canWriteDiaryForDate("2026-11-28", "2026-11-27")).toBe(false);
    // Null -> never allowed
    expect(canWriteDiaryForDate(null, "2026-11-27")).toBe(false);
    // KST midnight rollover: selected date was today ("2026-11-27"), now live KST today is "2026-11-28"
    expect(canWriteDiaryForDate("2026-11-27", "2026-11-28")).toBe(false);
  });
});

function makeSnapshot(overrides: Partial<RoomSnapshot> & { date: string }): RoomSnapshot {
  return {
    theme: "basic",
    placements: basePlacements(),
    basicRoomColor: "white",
    ...overrides,
  };
}

describe("STEP 13-6 calendar personal room snapshot — priority lookup, colors, legacy safety & diary independence", () => {
  it("resolves exact date first, then latest previous snapshot, never uses future snapshots, and handles before-first/empty/future dates", () => {
    const todayKst = "2026-11-27";
    const snap10 = makeSnapshot({ date: "2026-11-10", theme: "basic", basicRoomColor: "ivory" });
    const snap23 = makeSnapshot({ date: "2026-11-23", theme: "basic", basicRoomColor: "pink" });
    const snap26 = makeSnapshot({ date: "2026-11-26", theme: "winter", basicRoomColor: "sky" });
    const snapshots: Record<string, RoomSnapshot> = {
      "2026-11-10": snap10,
      "2026-11-23": snap23,
      "2026-11-26": snap26,
      "not-a-date": snap10, // malformed key must be ignored safely
    };
    const snapshotKeysBefore = Object.keys(snapshots);
    const liveToday = {
      theme: "summer" as const,
      placements: [...basePlacements(), { uid: "p-sofa", furnitureId: "sofa", x: 0, z: 0, rot: 0 }],
      basicRoomColor: "mint",
    };

    // Priority 1: exact match
    expect(resolveCalendarRoomSnapshot("2026-11-23", snapshots, todayKst, liveToday)).toEqual({
      source: "exact",
      snapshot: snap23,
      sourceDate: "2026-11-23",
    });
    expect(resolveCalendarRoomSnapshot("2026-11-26", snapshots, todayKst, liveToday)).toEqual({
      source: "exact",
      snapshot: snap26,
      sourceDate: "2026-11-26",
    });

    // Priority 2: latest strictly previous snapshot (24th and 25th -> 23rd, NOT 10th and NOT 26th)
    expect(resolveCalendarRoomSnapshot("2026-11-24", snapshots, todayKst, liveToday)).toEqual({
      source: "previous",
      snapshot: snap23,
      sourceDate: "2026-11-23",
    });
    expect(resolveCalendarRoomSnapshot("2026-11-25", snapshots, todayKst, liveToday)).toEqual({
      source: "previous",
      snapshot: snap23,
      sourceDate: "2026-11-23",
    });
    // Today (27th) with prior snapshot -> uses 26th saved snapshot (NOT liveToday fallback)
    expect(resolveCalendarRoomSnapshot("2026-11-27", snapshots, todayKst, liveToday)).toEqual({
      source: "previous",
      snapshot: snap26,
      sourceDate: "2026-11-26",
    });

    // Before earliest snapshot (9th) -> none, NEVER falls back to liveToday or future 10th snapshot
    expect(resolveCalendarRoomSnapshot("2026-11-09", snapshots, todayKst, liveToday)).toEqual({
      source: "none",
      snapshot: null,
      sourceDate: null,
    });

    // Future date (28th > todayKst) -> NEVER shows past snapshot as future record
    expect(resolveCalendarRoomSnapshot("2026-11-28", snapshots, todayKst, liveToday)).toEqual({
      source: "none",
      snapshot: null,
      sourceDate: null,
    });

    // Invalid selected date -> none
    expect(resolveCalendarRoomSnapshot("2026-02-30", snapshots, todayKst, liveToday)).toEqual({
      source: "none",
      snapshot: null,
      sourceDate: null,
    });

    // Immutability: lookup never mutates snapshots or creates new snapshot entries
    expect(Object.keys(snapshots)).toEqual(snapshotKeysBefore);
  });

  it("allows live personal room fallback ONLY on KST today when no saved snapshot exists, and never on past dates", () => {
    const todayKst = "2026-11-27";
    const liveToday = {
      theme: "basic" as const,
      placements: basePlacements(),
      basicRoomColor: "sky",
    };
    const emptySnapshots: Record<string, RoomSnapshot> = {};

    // Today with zero saved snapshots -> read-only live_today fallback
    const todayRes = resolveCalendarRoomSnapshot("2026-11-27", emptySnapshots, todayKst, liveToday);
    expect(todayRes).toEqual({
      source: "live_today",
      snapshot: {
        date: "2026-11-27",
        theme: "basic",
        placements: liveToday.placements,
        basicRoomColor: "sky",
      },
      sourceDate: null,
    });
    // Must not write into emptySnapshots
    expect(Object.keys(emptySnapshots)).toEqual([]);

    // Past date with zero saved snapshots -> none (NEVER falls back to liveToday)
    expect(resolveCalendarRoomSnapshot("2026-11-26", emptySnapshots, todayKst, liveToday)).toEqual({
      source: "none",
      snapshot: null,
      sourceDate: null,
    });
  });

  it("renders snapshot's own theme, placements, and basicRoomColor without mixing live colors into legacy snapshots", () => {
    // 1. Basic theme with saved basicRoomColor ("pink")
    const pinkSnap = makeSnapshot({
      date: "2026-11-20",
      theme: "basic",
      basicRoomColor: "pink",
    });
    const pinkPalette = ROOM_COLORS.find((c) => c.id === "pink")!;
    const resolvedPink = resolveCalendarSnapshotRoomColors(pinkSnap);
    expect(resolvedPink.id).toBe("basic");
    expect(resolvedPink.wall).toBe(pinkPalette.wall);
    expect(resolvedPink.wall2).toBe(pinkPalette.wall2);
    expect(resolvedPink.floor).toBe(pinkPalette.floor);
    expect(resolvedPink.bg).toBe(themeById("basic").bg);

    // 2. Seasonal theme ("winter") keeps its own theme palette untouched even if basicRoomColor is present
    const winterSnap = makeSnapshot({
      date: "2026-11-21",
      theme: "winter",
      basicRoomColor: "pink",
    });
    const resolvedWinter = resolveCalendarSnapshotRoomColors(winterSnap);
    expect(resolvedWinter).toEqual(themeById("winter"));

    // 3. Legacy snapshot missing `basicRoomColor` falls back to basic theme defaults (never current live color)
    const legacySnap: RoomSnapshot = {
      date: "2026-11-15",
      theme: "basic",
      placements: basePlacements(),
    };
    const resolvedLegacy = resolveCalendarSnapshotRoomColors(legacySnap);
    expect(resolvedLegacy).toEqual(themeById("basic"));
    expect("basicRoomColor" in legacySnap).toBe(false);
  });

  it("keeps personal room snapshots completely independent from diary presence, creation, edits, and deletion", () => {
    const today = dateKey();
    const prevState = useStore.getState();
    const savedSnap = makeSnapshot({
      date: "2026-11-23",
      theme: "autumn",
      placements: [...basePlacements(), { uid: "p-lamp", furnitureId: "lamp", x: 1.2, z: -2.2, rot: 0 }],
      basicRoomColor: "lavender",
    });
    const initialSnapshots: Record<string, RoomSnapshot> = { "2026-11-23": savedSnap };

    useStore.setState({
      diaries: [],
      snapshots: initialSnapshots,
      theme: "basic",
      basicRoomColor: "mint",
    });

    try {
      // Date with 0 diaries still resolves its snapshot independently
      expect(getDateDiaryList(useStore.getState().diaries, "2026-11-23").totalCount).toBe(0);
      expect(resolveCalendarRoomSnapshot("2026-11-23", useStore.getState().snapshots, today)).toEqual({
        source: "exact",
        snapshot: savedSnap,
        sourceDate: "2026-11-23",
      });

      // Adding, updating, and deleting a diary on today NEVER creates, mutates, or deletes snapshots
      const created = useStore.getState().addDiary({
        date: today,
        text: "스냅샷 독립성 테스트",
        score: 8,
        emotion: "joy",
        keywords: ["산책", "휴식"],
        selectedKeywords: ["산책"],
        summary: "요약",
        analysisSource: "ai",
      });
      expect(useStore.getState().snapshots).toEqual(initialSnapshots);

      useStore.getState().updateDiary(created.diary.id, {
        text: "스냅샷 독립성 수정 테스트",
        score: 9,
        keywords: ["산책", "커피"],
        selectedKeywords: ["커피"],
      });
      expect(useStore.getState().snapshots).toEqual(initialSnapshots);

      useStore.getState().deleteDiary(created.diary.id);
      expect(useStore.getState().snapshots).toEqual(initialSnapshots);
    } finally {
      useStore.setState({
        diaries: prevState.diaries,
        snapshots: prevState.snapshots,
        theme: prevState.theme,
        basicRoomColor: prevState.basicRoomColor,
        clovers: prevState.clovers,
        tickets: prevState.tickets,
        diaryRewardDates: prevState.diaryRewardDates,
        claimedStreaks: prevState.claimedStreaks,
        claimedTicketMilestones: prevState.claimedTicketMilestones,
      });
    }
  });
});

describe("STEP 13-7 supplement — calendar URL search sync, history strategy & keyboard accessibility helpers", () => {
  it("updates and removes `date` search param while preserving unrelated query params and rejecting invalid dates", () => {
    // Select date from empty search
    expect(buildCalendarSearchWithDate({}, "2026-11-23")).toEqual({ date: "2026-11-23" });

    // Switch date while preserving other search params
    expect(buildCalendarSearchWithDate({ date: "2026-11-23", tab: "mood" }, "2026-11-25")).toEqual({
      tab: "mood",
      date: "2026-11-25",
    });

    // Close modal -> removes `date` cleanly (so reload never re-opens) while preserving other params
    const afterClose = buildCalendarSearchWithDate({ date: "2026-11-25", tab: "mood" }, null);
    expect(afterClose).toEqual({ tab: "mood" });
    expect("date" in afterClose).toBe(false);

    // Invalid date -> stripped safely
    expect(buildCalendarSearchWithDate({ date: "2026-11-25", foo: "bar" }, "2026-02-30")).toEqual({
      foo: "bar",
    });
  });

  it("uses push on modal open (null -> date) and replace on date switch or modal close so Back/Forward behave naturally", () => {
    // Opening modal from closed state -> push (replace: false) so browser Back closes modal
    expect(shouldReplaceCalendarHistory(null, "2026-11-23")).toBe(false);
    // Switching date while modal is already open -> replace (replace: true) to avoid history spam
    expect(shouldReplaceCalendarHistory("2026-11-23", "2026-11-25")).toBe(true);
    // Closing modal -> replace (replace: true) so reload stays closed and Back doesn't re-open
    expect(shouldReplaceCalendarHistory("2026-11-25", null)).toBe(true);
    expect(shouldReplaceCalendarHistory(null, null)).toBe(true);
  });

  it("builds descriptive aria-labels for every calendar day cell (0, 1, 2+ diaries, today vs non-today)", () => {
    expect(buildCalendarCellAriaLabel(2026, 11, 27, 0, true)).toBe(
      "2026년 11월 27일 (오늘), 작성된 일기 없음",
    );
    expect(buildCalendarCellAriaLabel(2026, 11, 27, 3, true)).toBe(
      "2026년 11월 27일 (오늘), 일기 3편 보기",
    );
    expect(buildCalendarCellAriaLabel(2026, 11, 23, 1, false)).toBe(
      "2026년 11월 23일, 일기 1편 보기",
    );
  });

  it("supports opening date detail for both today (0 diaries) and past (0 diaries) with independent snapshot lookup and write permissions", () => {
    const today = "2026-11-27";
    const pastEmpty = "2026-11-22";
    const prevSnap = makeSnapshot({ date: "2026-11-26", theme: "winter" });

    // Selecting today with 0 diaries updates search param, shows 0-diary list, allows writing, and resolves snapshot
    expect(buildCalendarSearchWithDate({}, today)).toEqual({ date: today });
    expect(getDateDiaryList([], today)).toEqual({ items: [], totalCount: 0 });
    expect(canWriteDiaryForDate(today, today)).toBe(true);
    expect(resolveCalendarRoomSnapshot(today, { "2026-11-26": prevSnap }, today)).toEqual({
      source: "previous",
      snapshot: prevSnap,
      sourceDate: "2026-11-26",
    });

    // Selecting past date with 0 diaries updates search param, shows 0-diary list, blocks writing, and shows empty room if before first snapshot
    expect(buildCalendarSearchWithDate({}, pastEmpty)).toEqual({ date: pastEmpty });
    expect(getDateDiaryList([], pastEmpty)).toEqual({ items: [], totalCount: 0 });
    expect(canWriteDiaryForDate(pastEmpty, today)).toBe(false);
    expect(resolveCalendarRoomSnapshot(pastEmpty, { "2026-11-26": prevSnap }, today)).toEqual({
      source: "none",
      snapshot: null,
      sourceDate: null,
    });
  });
});
