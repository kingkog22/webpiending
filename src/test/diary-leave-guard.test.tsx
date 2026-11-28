import {
  Outlet,
  RouterProvider,
  createBrowserHistory,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  useLocation,
} from "@tanstack/react-router";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { activeAnalyzer } from "@/lib/ai/analyzer";
import { diaryClient } from "@/lib/diary/client";
import { dateKey, useStore, type Diary } from "@/lib/store";
import { DiaryDetail, hasUnsavedDiaryEdit } from "@/routes/diary.$id";

function LocationProbe({ label }: { label: string }) {
  const loc = useLocation();
  return (
    <div data-testid="dest-page">
      <span data-testid="dest-label">{label}</span>
      <span data-testid="dest-href">{loc.href}</span>
    </div>
  );
}

function makeTodayDiary(overrides: Partial<Diary> = {}): Diary {
  return {
    id: "d-guard-1",
    date: dateKey(),
    createdAt: 1700000000000,
    updatedAt: null,
    score: 7,
    text: "오늘 산책을 다녀왔다.",
    emotion: "calm",
    keywords: ["산책", "하늘", "바람"],
    selectedKeywords: ["산책"],
    summary: "평온한 산책 시간",
    analysisSource: "ai",
    ...overrides,
  };
}

function buildTestRouter(initialEntries: string[] = ["/diary/d-guard-1"]) {
  const rootRoute = createRootRoute({
    component: () => <Outlet />,
  });
  const indexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    component: () => <LocationProbe label="home" />,
  });
  const calendarRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/calendar",
    component: () => <LocationProbe label="calendar" />,
  });
  const settingsRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/settings",
    component: () => <LocationProbe label="settings" />,
  });
  const diaryRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/diary/$id",
    component: DiaryDetail,
  });

  const routeTree = rootRoute.addChildren([indexRoute, calendarRoute, settingsRoute, diaryRoute]);
  const history = createMemoryHistory({ initialEntries });
  const router = createRouter({ routeTree, history });
  return { router, history };
}

describe("INT-09-2 diary.$id — unsaved edit leave protection (useBlocker + TopBar + Modal + history)", () => {
  beforeEach(() => {
    useStore.getState().resetDemo();
    const d1 = makeTodayDiary({ id: "d-guard-1" });
    const d2 = makeTodayDiary({
      id: "d-guard-2",
      text: "두 번째 일기 본문",
      keywords: ["커피", "휴식"],
      selectedKeywords: ["커피"],
    });
    useStore.setState({ diaries: [d1, d2], diaryOwnerId: "user-1" });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("hasUnsavedDiaryEdit accurately detects text, score, reanalysis & representative keyword changes, and clears when reverted", () => {
    const diary = makeTodayDiary();
    expect(
      hasUnsavedDiaryEdit({
        editing: false,
        diary,
        draftText: "다른 글",
        draftScore: 9,
        reanalysis: null,
      }),
    ).toBe(false);

    // Entering edit mode without changes -> false
    expect(
      hasUnsavedDiaryEdit({
        editing: true,
        diary,
        draftText: diary.text,
        draftScore: diary.score,
        reanalysis: null,
      }),
    ).toBe(false);

    // Body text changed -> true
    expect(
      hasUnsavedDiaryEdit({
        editing: true,
        diary,
        draftText: "수정된 본문",
        draftScore: diary.score,
        reanalysis: null,
      }),
    ).toBe(true);

    // Mood score changed -> true
    expect(
      hasUnsavedDiaryEdit({
        editing: true,
        diary,
        draftText: diary.text,
        draftScore: 9,
        reanalysis: null,
      }),
    ).toBe(true);

    // Unsaved reanalysis (including newly selected representative keyword) -> true
    expect(
      hasUnsavedDiaryEdit({
        editing: true,
        diary,
        draftText: diary.text,
        draftScore: diary.score,
        reanalysis: {
          forText: diary.text,
          forScore: diary.score,
          analysis: { emotion: "joy", keywords: ["산책", "노을"], summary: "새 요약", source: "ai" },
          selectedKeyword: "노을",
        },
      }),
    ).toBe(true);

    // Pending representative keyword changed -> true; same -> false
    expect(
      hasUnsavedDiaryEdit({
        editing: true,
        diary,
        draftText: diary.text,
        draftScore: diary.score,
        reanalysis: null,
        pendingRepresentativeKeyword: "바람",
      }),
    ).toBe(true);
    expect(
      hasUnsavedDiaryEdit({
        editing: true,
        diary,
        draftText: diary.text,
        draftScore: diary.score,
        reanalysis: null,
        pendingRepresentativeKeyword: "산책",
      }),
    ).toBe(false);
  });

  it("allows navigation without confirmation when entering edit mode with no changes or after reverting changes", async () => {
    const { router } = buildTestRouter(["/diary/d-guard-1"]);
    render(<RouterProvider router={router} />);

    const editBtn = await screen.findByRole("button", { name: /일기 수정/ });
    fireEvent.click(editBtn);

    // Change body then revert back to original text
    const textarea = screen.getByRole("textbox");
    fireEvent.change(textarea, { target: { value: "잠시 수정" } });
    fireEvent.change(textarea, { target: { value: "오늘 산책을 다녀왔다." } });

    // Click TopBar 홈 (처음으로) -> navigates directly without modal
    fireEvent.click(screen.getByRole("link", { name: "처음으로" }));

    await waitFor(() => {
      expect(screen.getByTestId("dest-label")).toHaveTextContent("home");
    });
    expect(screen.queryByText("수정 중인 내용이 있어요")).not.toBeInTheDocument();
  });

  it("blocks TopBar 처음으로/캘린더/설정, bottom calendar return button, and other diary navigation on unsaved body/score/keyword edits; shows restored top-right 이전 화면; preserves draft on cancel and goes to original destination on confirm", async () => {
    const today = dateKey();
    const { router } = buildTestRouter(["/diary/d-guard-1"]);
    render(<RouterProvider router={router} />);

    // Diary detail restores the top-right '이전 화면' button alongside 처음으로/캘린더/설정
    const editBtn = await screen.findByRole("button", { name: /일기 수정/ });
    const prevBtn = screen.getByRole("button", { name: "이전 화면" });
    expect(prevBtn).toBeInTheDocument();
    expect(prevBtn.closest("nav")).not.toBeNull();

    // Enter edit mode & change body text
    fireEvent.click(editBtn);
    const textarea = screen.getByRole("textbox");
    fireEvent.change(textarea, { target: { value: "미저장 수정 본문" } });

    // 1. Try TopBar 설정 -> blocked with single modal
    fireEvent.click(screen.getByRole("link", { name: "설정" }));
    await waitFor(() => {
      expect(screen.getAllByText("수정 중인 내용이 있어요")).toHaveLength(1);
    });

    // Click 계속 수정하기 -> cancels navigation, preserves draft & saved diary
    fireEvent.click(screen.getByRole("button", { name: "계속 수정하기" }));
    await waitFor(() => {
      expect(screen.queryByText("수정 중인 내용이 있어요")).not.toBeInTheDocument();
    });
    expect(screen.getByRole("textbox")).toHaveValue("미저장 수정 본문");
    expect(useStore.getState().diaries[0]!.text).toBe("오늘 산책을 다녀왔다.");

    // 2. Subsequent navigation attempt still blocks (no stuck blocker): click TopBar 처음으로 -> confirm 나가기 -> lands on `/` (NOT calendar)
    fireEvent.click(screen.getByRole("link", { name: "처음으로" }));
    await waitFor(() => {
      expect(screen.getByText("수정 중인 내용이 있어요")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: "나가기" }));

    await waitFor(() => {
      expect(screen.getByTestId("dest-label")).toHaveTextContent("home");
      expect(screen.getByTestId("dest-href")).toHaveTextContent("/");
    });
    expect(screen.queryByText("수정 중인 내용이 있어요")).not.toBeInTheDocument();
    expect(useStore.getState().diaries[0]!.text).toBe("오늘 산책을 다녀왔다.");

    // 3. Re-enter diary, change mood score only -> click 캘린더로 돌아가기 -> single modal (no duplicate) -> confirm -> lands on /calendar?date=TODAY
    await act(async () => {
      await router.navigate({ to: "/diary/$id", params: { id: "d-guard-1" } });
    });
    fireEvent.click(await screen.findByRole("button", { name: /일기 수정/ }));
    fireEvent.click(screen.getByRole("button", { name: "10" }));
    fireEvent.click(screen.getByRole("button", { name: /캘린더로 돌아가기/ }));

    await waitFor(() => {
      expect(screen.getAllByText("수정 중인 내용이 있어요")).toHaveLength(1);
    });
    fireEvent.click(screen.getByRole("button", { name: "나가기" }));

    await waitFor(() => {
      expect(screen.getByTestId("dest-label")).toHaveTextContent("calendar");
      expect(screen.getByTestId("dest-href")).toHaveTextContent(`/calendar?date=${today}`);
    });

    // 4. Re-enter diary, change body + run reanalysis + pick representative keyword -> navigate to another diary ID -> blocked -> confirm -> lands on /diary/d-guard-2
    vi.spyOn(activeAnalyzer, "analyze").mockResolvedValue({
      emotion: "joy",
      keywords: ["노을", "산책"],
      summary: "노을 아래 산책",
      source: "ai",
    });

    await act(async () => {
      await router.navigate({ to: "/diary/$id", params: { id: "d-guard-1" } });
    });
    fireEvent.click(await screen.findByRole("button", { name: /일기 수정/ }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "노을을 보며 산책했다." } });
    fireEvent.click(screen.getByRole("button", { name: /감정·키워드 다시 분석하기/ }));

    const newKwBtn = await screen.findByRole("radio", { name: "#노을" });
    fireEvent.click(newKwBtn);
    expect(newKwBtn).toHaveAttribute("aria-checked", "true");

    // Attempt navigation to another diary ID
    void router.navigate({ to: "/diary/$id", params: { id: "d-guard-2" } });
    await waitFor(() => {
      expect(screen.getByText("수정 중인 내용이 있어요")).toBeInTheDocument();
    });

    // Cancel keeps reanalysis + selected representative keyword
    fireEvent.click(screen.getByRole("button", { name: "계속 수정하기" }));
    await waitFor(() => {
      expect(screen.queryByText("수정 중인 내용이 있어요")).not.toBeInTheDocument();
    });
    expect(screen.getByRole("radio", { name: /#노을/ })).toHaveAttribute("aria-checked", "true");

    // TopBar 우측 캘린더 -> confirm -> goes to initial /calendar (no date query preserved)
    fireEvent.click(screen.getByRole("link", { name: "캘린더" }));
    await waitFor(() => {
      expect(screen.getAllByText("수정 중인 내용이 있어요")).toHaveLength(1);
    });
    fireEvent.click(screen.getByRole("button", { name: "나가기" }));
    await waitFor(() => {
      expect(screen.getByTestId("dest-label")).toHaveTextContent("calendar");
      expect(screen.getByTestId("dest-href")).toHaveTextContent("/calendar");
      expect(screen.getByTestId("dest-href").textContent).toBe("/calendar");
    });

    // Re-enter diary -> bottom 캘린더로 돌아가기 (without edits) -> restores /calendar?date=TODAY
    await act(async () => {
      await router.navigate({ to: "/diary/$id", params: { id: "d-guard-1" } });
    });
    fireEvent.click(await screen.findByRole("button", { name: /캘린더로 돌아가기/ }));
    await waitFor(() => {
      expect(screen.getByTestId("dest-href").textContent).toBe(`/calendar?date=${today}`);
    });
  });

  it("allows normal navigation after save succeeds, preserves leave guard after save fails, and hard-blocks internal navigation while saving is in flight", async () => {
    vi.spyOn(activeAnalyzer, "analyze").mockResolvedValue({
      emotion: "joy",
      keywords: ["노을", "산책"],
      summary: "노을 아래 산책",
      source: "ai",
    });

    let resolveSave!: (value: { ok: false; reason: "error"; message: string } | { ok: true; data: Diary }) => void;
    const updateSpy = vi.fn(
      () =>
        new Promise<{ ok: false; reason: "error"; message: string } | { ok: true; data: Diary }>((resolve) => {
          resolveSave = resolve;
        }),
    );

    const origConnected = diaryClient.connected;
    const origUpdate = diaryClient.updateDiary;
    Object.defineProperty(diaryClient, "connected", { value: true, configurable: true });
    diaryClient.updateDiary = updateSpy;

    try {
      const { router } = buildTestRouter(["/diary/d-guard-1"]);
      render(<RouterProvider router={router} />);

      fireEvent.click(await screen.findByRole("button", { name: /일기 수정/ }));
      fireEvent.change(screen.getByRole("textbox"), { target: { value: "저장 테스트 본문" } });
      fireEvent.click(screen.getByRole("button", { name: /감정·키워드 다시 분석하기/ }));
      fireEvent.click(await screen.findByRole("radio", { name: "#노을" }));

      // Start save (in flight)
      fireEvent.click(screen.getByRole("button", { name: "수정 완료" }));
      await waitFor(() => {
        expect(screen.getByRole("button", { name: "저장 중…" })).toBeDisabled();
      });

      // While saving is in flight: TopBar 설정 link is hard-blocked WITHOUT opening leave modal
      fireEvent.click(screen.getByRole("link", { name: "설정" }));
      await new Promise((r) => setTimeout(r, 20));
      expect(screen.queryByTestId("dest-page")).not.toBeInTheDocument();
      expect(screen.queryByText("수정 중인 내용이 있어요")).not.toBeInTheDocument();

      // Resolve save with FAILURE -> edit draft & leave guard remain active
      await act(async () => {
        resolveSave({ ok: false, reason: "error", message: "네트워크 오류" });
      });
      await waitFor(() => {
        expect(screen.getByRole("alert")).toHaveTextContent("네트워크 오류");
      });
      expect(screen.getByRole("textbox")).toHaveValue("저장 테스트 본문");

      // Navigating after failed save still triggers leave guard
      fireEvent.click(screen.getByRole("link", { name: "설정" }));
      await waitFor(() => {
        expect(screen.getByText("수정 중인 내용이 있어요")).toBeInTheDocument();
      });
      fireEvent.click(screen.getByRole("button", { name: "계속 수정하기" }));
      await waitFor(() => {
        expect(screen.queryByText("수정 중인 내용이 있어요")).not.toBeInTheDocument();
      });

      // Retry save and resolve with SUCCESS
      fireEvent.click(screen.getByRole("button", { name: "수정 완료" }));
      await waitFor(() => {
        expect(updateSpy).toHaveBeenCalledTimes(2);
      });
      await act(async () => {
        resolveSave({
          ok: true,
          data: {
            ...makeTodayDiary({ id: "d-guard-1" }),
            text: "저장 테스트 본문",
            emotion: "joy",
            keywords: ["노을", "산책"],
            selectedKeywords: ["노을"],
            summary: "노을 아래 산책",
            analysisSource: "ai",
          },
        });
      });

      await waitFor(() => {
        expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
      });

      // After successful save -> navigating to 설정 succeeds immediately without modal
      fireEvent.click(screen.getByRole("link", { name: "설정" }));
      await waitFor(() => {
        expect(screen.getByTestId("dest-label")).toHaveTextContent("settings");
      });
      expect(screen.queryByText("수정 중인 내용이 있어요")).not.toBeInTheDocument();
    } finally {
      Object.defineProperty(diaryClient, "connected", { value: origConnected, configurable: true });
      diaryClient.updateDiary = origUpdate;
    }
  });

  it("allows post-delete navigation to calendar with date preserved and without leave modal", async () => {
    const today = dateKey();
    const origConnected = diaryClient.connected;
    const origDelete = diaryClient.deleteDiary;
    Object.defineProperty(diaryClient, "connected", { value: true, configurable: true });
    diaryClient.deleteDiary = vi.fn(async () => ({ ok: true as const, data: undefined }));

    try {
      const { router } = buildTestRouter(["/diary/d-guard-1"]);
      render(<RouterProvider router={router} />);

      fireEvent.click(await screen.findByRole("button", { name: /일기 삭제/ }));
      fireEvent.click(await screen.findByRole("button", { name: "삭제하기" }));

      await waitFor(() => {
        expect(screen.getByTestId("dest-label")).toHaveTextContent("calendar");
        expect(screen.getByTestId("dest-href")).toHaveTextContent(`/calendar?date=${today}`);
      });
      expect(screen.queryByText("수정 중인 내용이 있어요")).not.toBeInTheDocument();
    } finally {
      Object.defineProperty(diaryClient, "connected", { value: origConnected, configurable: true });
      diaryClient.deleteDiary = origDelete;
    }
  });

  it("blocks browser popstate back navigation via createBrowserHistory when unsaved edits exist and restores history on cancel", async () => {
    window.history.replaceState(null, "", "/calendar");
    const browserHistory = createBrowserHistory();
    const rootRoute = createRootRoute({ component: () => <Outlet /> });
    const calendarRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: "/calendar",
      component: () => <LocationProbe label="calendar" />,
    });
    const diaryRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: "/diary/$id",
      component: DiaryDetail,
    });
    const router = createRouter({
      routeTree: rootRoute.addChildren([calendarRoute, diaryRoute]),
      history: browserHistory,
    });

    try {
      render(<RouterProvider router={router} />);
      await act(async () => {
        await router.navigate({ to: "/diary/$id", params: { id: "d-guard-1" } });
      });

      fireEvent.click(await screen.findByRole("button", { name: /일기 수정/ }));
      fireEvent.change(screen.getByRole("textbox"), { target: { value: "뒤로가기 차단 테스트" } });

      // Simulate clicking restored top-right '이전 화면' button (triggers browserHistory.back() -> popstate)
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "이전 화면" }));
      });

      await waitFor(() => {
        expect(screen.getByText("수정 중인 내용이 있어요")).toBeInTheDocument();
      });

      // Cancel keeps user on diary edit screen with draft intact
      fireEvent.click(screen.getByRole("button", { name: "계속 수정하기" }));
      await waitFor(() => {
        expect(screen.queryByText("수정 중인 내용이 있어요")).not.toBeInTheDocument();
      });
      expect(screen.getByRole("textbox")).toHaveValue("뒤로가기 차단 테스트");
    } finally {
      browserHistory.destroy();
    }
  });
});
