import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  useLocation,
} from "@tanstack/react-router";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AttendancePopup, type AttendanceAuthGate } from "@/components/AttendancePopup";
import { AuthCard } from "@/components/auth/AuthCard";
import { TopBar } from "@/components/ui-kit";
import {
  isAttendanceSuppressedPath,
  isServiceScreenPath,
  shouldGrantAttendanceToday,
  shouldShowAttendancePopup,
} from "@/lib/attendanceGuard";
import { authClient } from "@/lib/auth/client";
import { kstDateKey, useStore } from "@/lib/store";
import { Index } from "@/routes/index";
import { DEFAULT_PERSONAL_ROOM_TITLE, formatPersonalRoomTitle } from "@/routes/personal-room";
import { Settings } from "@/routes/settings";

function RouteProbe({
  label,
  title,
  showRewards,
  showBack = true,
  wallet,
  authGate,
}: {
  label: string;
  title?: string | undefined;
  showRewards?: boolean | undefined;
  showBack?: boolean | undefined;
  wallet?: { clovers: number; tickets: number; label: string } | undefined;
  authGate?: AttendanceAuthGate | undefined;
}) {
  const loc = useLocation();
  return (
    <div>
      <TopBar
        {...(title !== undefined ? { title } : {})}
        {...(showRewards !== undefined ? { showRewards } : {})}
        {...(wallet !== undefined ? { wallet } : {})}
        showBack={showBack}
      />
      <div data-testid="route-label">{label}</div>
      <div data-testid="route-href">{loc.href}</div>
      <AttendancePopup authGate={authGate} />
    </div>
  );
}

function buildTopBarTestRouter(
  initialEntries: string[],
  authGate?: AttendanceAuthGate,
) {
  const rootRoute = createRootRoute({ component: () => <Outlet /> });
  const indexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    component: () => (
      <>
        <Index />
        <div data-testid="route-label">home</div>
        <AttendancePopup authGate={authGate} />
      </>
    ),
  });
  const basicRoomRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/basic-room",
    component: () => <RouteProbe label="basic-room" title="기본룸" showRewards authGate={authGate} />,
  });
  const personalRoomRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/personal-room",
    component: () => <RouteProbe label="personal-room" title="나의 개인룸" showRewards authGate={authGate} />,
  });
  const calendarRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/calendar",
    component: () => <RouteProbe label="calendar" title="캘린더" showRewards authGate={authGate} />,
  });
  const rewardsRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/rewards",
    component: () => <RouteProbe label="rewards" title="🎁 나의 보상" authGate={authGate} />,
  });
  const sharedRoomRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/shared-room",
    component: () => (
      <RouteProbe
        label="shared-room"
        title="공유룸"
        wallet={{ clovers: 50, tickets: 1, label: "우리 셋 비밀기지" }}
        authGate={authGate}
      />
    ),
  });
  const settingsRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/settings",
    component: () => (
      <>
        <Settings />
        <div data-testid="route-label">settings</div>
        <AttendancePopup authGate={authGate} />
      </>
    ),
  });
  const loginRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/login",
    component: () => (
      <>
        <AuthCard title="로그인" showHomeBack>
          <div>로그인 폼</div>
        </AuthCard>
        <AttendancePopup authGate={authGate} />
      </>
    ),
  });
  const signupRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/signup",
    component: () => (
      <>
        <AuthCard title="회원가입" showHomeBack>
          <div>회원가입 폼</div>
        </AuthCard>
        <AttendancePopup authGate={authGate} />
      </>
    ),
  });
  const nicknameRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/nickname",
    component: () => (
      <>
        <AuthCard title="닉네임 설정">
          <div>닉네임 폼</div>
        </AuthCard>
        <AttendancePopup authGate={authGate} />
      </>
    ),
  });

  const routeTree = rootRoute.addChildren([
    indexRoute,
    basicRoomRoute,
    personalRoomRoute,
    calendarRoute,
    rewardsRoute,
    sharedRoomRoute,
    settingsRoute,
    loginRoute,
    signupRoute,
    nicknameRoute,
  ]);
  const history = createMemoryHistory({ initialEntries });
  const router = createRouter({ routeTree, history });
  return { router, history };
}

describe("INT-10-2E — Main UI removal, unified right-nav TopBar, Settings auth guard, personal room title & attendance guard", () => {
  beforeEach(() => {
    useStore.getState().resetDemo();
    useStore.setState({ introSeen: true });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("removes the entire TopBar on main (/) while keeping central logo and main menu links", async () => {
    const origConnected = authClient.connected;
    Object.defineProperty(authClient, "connected", { value: false, configurable: true });
    try {
      const { router } = buildTopBarTestRouter(["/"]);
      render(<RouterProvider router={router} />);

      expect(await screen.findByText("웹피엔딩")).toBeInTheDocument();
      // No TopBar header or nav buttons at all on main screen
      expect(screen.queryByRole("banner")).not.toBeInTheDocument();
      expect(screen.queryByTitle("네잎클로버")).not.toBeInTheDocument();
      expect(screen.queryByTitle("연속 작성")).not.toBeInTheDocument();
      expect(screen.queryByTitle("테마 변경권")).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "이전 화면" })).not.toBeInTheDocument();
      expect(screen.queryByRole("link", { name: "처음으로" })).not.toBeInTheDocument();
      expect(screen.queryByRole("link", { name: "설정" })).not.toBeInTheDocument();

      // Central main menu preserved
      expect(screen.getByRole("link", { name: /기본룸으로 가기/ })).toHaveAttribute("href", "/basic-room");
      expect(screen.getByRole("link", { name: /캘린더 보기/ })).toHaveAttribute("href", "/calendar");
      expect(screen.getByRole("link", { name: /로그인하기/ })).toHaveAttribute("href", "/login");
    } finally {
      Object.defineProperty(authClient, "connected", { value: origConnected, configurable: true });
    }
  });

  it("places '← 이전 화면' as the leftmost button in right-top nav, keeps exact per-screen button order, and preserves shared-room wallet display", async () => {
    const { router } = buildTopBarTestRouter(["/", "/basic-room"]);
    render(<RouterProvider router={router} />);

    // Basic room: ← 이전 화면, 나의 보상, 처음으로, 캘린더, 설정
    expect(await screen.findByRole("heading", { name: "기본룸" })).toBeInTheDocument();
    const nav = screen.getByRole("navigation");
    const labels = Array.from(nav.children).map((el) => el.getAttribute("aria-label"));
    expect(labels).toEqual(["이전 화면", "나의 보상", "처음으로", "캘린더", "설정"]);

    // Clicking '이전 화면' navigates back in history to `/`
    fireEvent.click(screen.getByRole("button", { name: "이전 화면" }));
    await waitFor(() => {
      expect(screen.getByTestId("route-label")).toHaveTextContent("home");
    });

    // Calendar: ← 이전 화면, 나의 보상, 처음으로, 개인룸으로 가기(🛋️), 설정 (no duplicate calendar button)
    await act(async () => {
      await router.navigate({ to: "/calendar" });
    });
    expect(await screen.findByRole("heading", { name: "캘린더" })).toBeInTheDocument();
    const calLabels = Array.from(screen.getByRole("navigation").children).map((el) => el.getAttribute("aria-label"));
    expect(calLabels).toEqual(["이전 화면", "나의 보상", "처음으로", "개인룸으로 가기", "설정"]);
    const calPersonalRoomLink = screen.getByRole("link", { name: "개인룸으로 가기" });
    expect(calPersonalRoomLink).toHaveAttribute("href", "/personal-room");
    expect(calPersonalRoomLink.textContent).toContain("🛋️");
    expect(screen.getByRole("link", { name: "처음으로" }).textContent).toContain("🏠");

    // Clicking '나의 보상' from calendar navigates directly to /rewards (no duplicate 나의 보상, includes 🛋️ 개인룸으로 가기)
    fireEvent.click(screen.getByRole("link", { name: "나의 보상" }));
    await waitFor(() => {
      expect(screen.getByTestId("route-label")).toHaveTextContent("rewards");
      expect(screen.getByTestId("route-href")).toHaveTextContent("/rewards");
    });
    expect(screen.queryByRole("link", { name: "나의 보상" })).not.toBeInTheDocument();
    const rewLabels = Array.from(screen.getByRole("navigation").children).map((el) => el.getAttribute("aria-label"));
    expect(rewLabels).toEqual(["이전 화면", "처음으로", "캘린더", "개인룸으로 가기", "설정"]);
    expect(screen.getByRole("link", { name: "개인룸으로 가기" }).textContent).toContain("🛋️");

    // Clicking '개인룸으로 가기' from /rewards navigates directly to /personal-room
    fireEvent.click(screen.getByRole("link", { name: "개인룸으로 가기" }));
    await waitFor(() => {
      expect(screen.getByTestId("route-label")).toHaveTextContent("personal-room");
      expect(screen.getByTestId("route-href")).toHaveTextContent("/personal-room");
    });
    const prLabels = Array.from(screen.getByRole("navigation").children).map((el) => el.getAttribute("aria-label"));
    expect(prLabels).toEqual(["이전 화면", "나의 보상", "처음으로", "캘린더", "설정"]);

    // Shared room wallet display unaffected (no unintended 개인룸으로 가기 button)
    await act(async () => {
      await router.navigate({ to: "/shared-room" });
    });
    expect(await screen.findByText("우리 셋 비밀기지")).toBeInTheDocument();
    expect(screen.getByTitle("공유룸 네잎클로버")).toBeInTheDocument();
    expect(screen.queryByTitle("연속 작성")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "개인룸으로 가기" })).not.toBeInTheDocument();
  });

  it("falls back safely to main (/) when '이전 화면' is clicked with no in-app history and shows unified Settings nav", async () => {
    const origConnected = authClient.connected;
    Object.defineProperty(authClient, "connected", { value: false, configurable: true });
    try {
      const { router } = buildTopBarTestRouter(["/settings"]);
      render(<RouterProvider router={router} />);

      expect(await screen.findByTestId("route-label")).toHaveTextContent("settings");
      const setLabels = Array.from(screen.getByRole("navigation").children).map((el) => el.getAttribute("aria-label"));
      expect(setLabels).toEqual(["이전 화면", "나의 보상", "처음으로", "캘린더", "개인룸으로 가기"]);
      expect(screen.getByRole("link", { name: "개인룸으로 가기" })).toHaveAttribute("href", "/personal-room");
      expect(screen.getByRole("link", { name: "개인룸으로 가기" }).textContent).toContain("🛋️");
      expect(screen.getByRole("link", { name: "나의 보상" })).toHaveAttribute("href", "/rewards");

      fireEvent.click(screen.getByRole("button", { name: "이전 화면" }));
      await waitFor(() => {
        expect(screen.getByTestId("route-label")).toHaveTextContent("home");
      });
    } finally {
      Object.defineProperty(authClient, "connected", { value: origConnected, configurable: true });
    }
  });

  it("places '← 메인 화면으로' at right-top on login and signup, and omits it on nickname onboarding", async () => {
    const { router } = buildTopBarTestRouter(["/login"]);
    render(<RouterProvider router={router} />);

    const homeLink = await screen.findByRole("link", { name: "메인 화면으로" });
    expect(homeLink).toHaveAttribute("href", "/");
    expect(homeLink.className).toContain("right-4");
    fireEvent.click(homeLink);
    await waitFor(() => {
      expect(screen.getByTestId("route-label")).toHaveTextContent("home");
    });

    await act(async () => {
      await router.navigate({ to: "/signup" });
    });
    const signupHomeLink = await screen.findByRole("link", { name: "메인 화면으로" });
    expect(signupHomeLink).toHaveAttribute("href", "/");
    expect(signupHomeLink.className).toContain("right-4");

    await act(async () => {
      await router.navigate({ to: "/nickname" });
    });
    expect(await screen.findByRole("heading", { name: "닉네임 설정" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "메인 화면으로" })).not.toBeInTheDocument();
  });

  it("restricts /settings for unauthenticated users in connected Supabase mode and preserves full access & coupon redemption in offline mode", async () => {
    const origConnected = authClient.connected;
    const origGetSession = authClient.getSession;
    const origOnAuth = authClient.onAuthStateChange;

    // 1. Connected + unauthenticated -> login prompt only, no PIN/coupon controls
    Object.defineProperty(authClient, "connected", { value: true, configurable: true });
    authClient.getSession = vi.fn(async () => null);
    authClient.onAuthStateChange = vi.fn(() => () => {});

    try {
      const { router } = buildTopBarTestRouter(["/settings"]);
      render(<RouterProvider router={router} />);

      expect(await screen.findByText("로그인하고 나만의 방과 일기를 이어가세요!")).toBeInTheDocument();
      expect(screen.getByRole("link", { name: /로그인하기/ })).toHaveAttribute("href", "/login");
      expect(screen.getByRole("link", { name: /메인 화면으로/ })).toHaveAttribute("href", "/");
      expect(screen.queryByLabelText("쿠폰 코드")).not.toBeInTheDocument();
      expect(screen.queryByPlaceholderText("숫자 4자리")).not.toBeInTheDocument();
    } finally {
      cleanup();
      Object.defineProperty(authClient, "connected", { value: origConnected, configurable: true });
      authClient.getSession = origGetSession;
      authClient.onAuthStateChange = origOnAuth;
    }

    // 2. Offline mode -> full settings access including webpiending coupon
    Object.defineProperty(authClient, "connected", { value: false, configurable: true });
    try {
      const { router } = buildTopBarTestRouter(["/settings"]);
      render(<RouterProvider router={router} />);

      const couponInput = await screen.findByLabelText("쿠폰 코드");
      const cloversBefore = useStore.getState().clovers;
      const ticketsBefore = useStore.getState().tickets;

      fireEvent.change(couponInput, { target: { value: "webpiending" } });
      fireEvent.click(screen.getByRole("button", { name: "등록" }));

      expect(await screen.findByRole("status")).toHaveTextContent("10,000");
      expect(useStore.getState().clovers).toBe(cloversBefore + 10000);
      expect(useStore.getState().tickets).toBe(ticketsBefore + 4);
    } finally {
      Object.defineProperty(authClient, "connected", { value: origConnected, configurable: true });
    }
  });

  it("formatPersonalRoomTitle covers authenticated nickname, offline, guest, loading, empty nickname, nickname change, logout, and mismatched owner", () => {
    expect(
      formatPersonalRoomTitle({
        connected: true,
        loading: false,
        user: { id: "u1" },
        nickname: "몽글이",
        nicknameOwnerId: "u1",
      }),
    ).toBe("몽글이의 개인룸");

    expect(
      formatPersonalRoomTitle({
        connected: false,
        loading: false,
        user: { id: "u1" },
        nickname: "몽글이",
        nicknameOwnerId: "u1",
      }),
    ).toBe(DEFAULT_PERSONAL_ROOM_TITLE);

    expect(
      formatPersonalRoomTitle({
        connected: true,
        loading: false,
        user: null,
        nickname: "몽글이",
        nicknameOwnerId: "u1",
      }),
    ).toBe(DEFAULT_PERSONAL_ROOM_TITLE);

    expect(
      formatPersonalRoomTitle({
        connected: true,
        loading: true,
        user: { id: "u1" },
        nickname: "몽글이",
        nicknameOwnerId: "u1",
      }),
    ).toBe(DEFAULT_PERSONAL_ROOM_TITLE);

    expect(
      formatPersonalRoomTitle({
        connected: true,
        loading: false,
        user: { id: "u1" },
        nickname: "   ",
        nicknameOwnerId: "u1",
      }),
    ).toBe(DEFAULT_PERSONAL_ROOM_TITLE);

    expect(
      formatPersonalRoomTitle({
        connected: true,
        loading: false,
        user: { id: "u2" },
        nickname: "이전사용자",
        nicknameOwnerId: "u1",
      }),
    ).toBe(DEFAULT_PERSONAL_ROOM_TITLE);

    expect(
      formatPersonalRoomTitle({
        connected: true,
        loading: false,
        user: { id: "u2" },
        nickname: "클로버",
        nicknameOwnerId: "u2",
      }),
    ).toBe("클로버의 개인룸");
  });

  it("attendance guard blocks grants on start, auth, and /settings screens, grants once on first service screen, and enforces strict connected auth/data/owner checks", () => {
    const today = "2026-11-28";

    for (const p of ["/", "/login", "/signup", "/nickname", "/reset-password", "/settings", "/auth/callback"]) {
      expect(isAttendanceSuppressedPath(p)).toBe(true);
      expect(isServiceScreenPath(p)).toBe(false);
      expect(
        shouldGrantAttendanceToday({
          connected: false,
          pathname: p,
          today,
          attendance: {},
        }),
      ).toBe(false);
    }

    // Offline service screen -> grants once, never twice
    expect(
      shouldGrantAttendanceToday({
        connected: false,
        pathname: "/basic-room",
        today,
        attendance: {},
      }),
    ).toBe(true);

    const grantedRec = useStore.getState().checkInToday(today);
    expect(grantedRec).not.toBeNull();
    expect(
      shouldGrantAttendanceToday({
        connected: false,
        pathname: "/calendar",
        today,
        attendance: useStore.getState().attendance,
      }),
    ).toBe(false);
    expect(useStore.getState().checkInToday(today)).toBeNull();

    // Connected mode: guest -> blocked
    expect(
      shouldGrantAttendanceToday({
        connected: true,
        pathname: "/basic-room",
        today,
        attendance: {},
        userId: null,
        roomOwnerId: null,
        roomLoaded: false,
        nicknameReady: false,
      }),
    ).toBe(false);

    // Connected mode: room load failed / not loaded -> blocked
    expect(
      shouldGrantAttendanceToday({
        connected: true,
        pathname: "/basic-room",
        today,
        attendance: {},
        userId: "u1",
        roomOwnerId: "u1",
        roomLoaded: false,
        nicknameReady: true,
      }),
    ).toBe(false);

    // Connected mode: owner mismatch -> blocked
    expect(
      shouldGrantAttendanceToday({
        connected: true,
        pathname: "/basic-room",
        today,
        attendance: {},
        userId: "u2",
        roomOwnerId: "u1",
        roomLoaded: true,
        nicknameReady: true,
      }),
    ).toBe(false);

    // Connected mode: new user before nickname onboarding -> blocked
    expect(
      shouldGrantAttendanceToday({
        connected: true,
        pathname: "/basic-room",
        today,
        attendance: {},
        userId: "u1",
        roomOwnerId: "u1",
        roomLoaded: true,
        nicknameReady: false,
      }),
    ).toBe(false);

    // Connected mode: authenticated + room loaded for owner + nickname ready + service screen -> allowed
    expect(
      shouldGrantAttendanceToday({
        connected: true,
        pathname: "/basic-room",
        today,
        attendance: {},
        userId: "u1",
        roomOwnerId: "u1",
        roomLoaded: true,
        nicknameReady: true,
      }),
    ).toBe(true);

    // Connected mode: never grants on /settings even when authenticated
    expect(
      shouldGrantAttendanceToday({
        connected: true,
        pathname: "/settings",
        today,
        attendance: {},
        userId: "u1",
        roomOwnerId: "u1",
        roomLoaded: true,
        nicknameReady: true,
      }),
    ).toBe(false);
  });

  it("AttendancePopup never appears on /, /login, /signup, /nickname, or /settings and appears once on service screens", async () => {
    const today = kstDateKey();
    useStore.getState().checkInToday(today);

    const origConnected = authClient.connected;
    Object.defineProperty(authClient, "connected", { value: false, configurable: true });

    try {
      for (const suppressed of ["/", "/login", "/signup", "/nickname", "/settings"]) {
        expect(
          shouldShowAttendancePopup({
            connected: false,
            pathname: suppressed,
            today,
            attendance: useStore.getState().attendance,
          }),
        ).toBe(false);
      }

      const { router } = buildTopBarTestRouter(["/settings"]);
      render(<RouterProvider router={router} />);

      expect(await screen.findByTestId("route-label")).toHaveTextContent("settings");
      expect(screen.queryByText("오늘의 출석 완료!")).not.toBeInTheDocument();

      await act(async () => {
        await router.navigate({ to: "/basic-room" });
      });
      expect(await screen.findByText("오늘의 출석 완료!")).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: "확인" }));
      await waitFor(() => {
        expect(screen.queryByText("오늘의 출석 완료!")).not.toBeInTheDocument();
      });
      expect(useStore.getState().attendance[today]?.popupSeen).toBe(true);
    } finally {
      Object.defineProperty(authClient, "connected", { value: origConnected, configurable: true });
    }
  });
});
