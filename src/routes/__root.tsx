import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, useRef, useState, type ReactNode } from "react";

import appCss from "../styles.css?url";
import {
  NICKNAME_UPDATED_EVENT,
  shouldGrantAttendanceToday,
} from "../lib/attendanceGuard";
import { authClient } from "../lib/auth/client";
import { syncUserDiariesWithSession } from "../lib/diary/client";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { syncUserRoomWithSession } from "../lib/room/client";
import { sharedRoomClient, syncSharedRoomsWithSession } from "../lib/sharedRoom/client";
import { kstDateKey, useStore } from "../lib/store";
import { AttendancePopup, type AttendanceAuthGate } from "../components/AttendancePopup";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="font-display text-7xl text-foreground">404</h1>
        <p className="mt-2 text-sm text-muted-foreground">이 방은 존재하지 않아요.</p>
        <Link to="/" className="mt-6 inline-flex rounded-2xl bg-primary px-4 py-2 text-sm text-primary-foreground">처음으로</Link>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="font-display text-xl text-foreground">페이지를 불러오지 못했어요</h1>
        <div className="mt-6 flex justify-center gap-2">
          <button onClick={() => { router.invalidate(); reset(); }} className="rounded-2xl bg-primary px-4 py-2 text-sm text-primary-foreground">다시 시도</button>
          <a href="/" className="rounded-2xl border px-4 py-2 text-sm">처음으로</a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "웹피엔딩 — 매일 채워가는 나만의 방" },
      { name: "description", content: "눈치 보지 않는 나만의 솔직한 공간. 감정 일기를 쓰고 3D 방을 꾸며보세요." },
      { property: "og:title", content: "웹피엔딩 — 매일 채워가는 나만의 방" },
      { property: "og:description", content: "감정 일기, 연속 작성 보상, 나만의 3D 방 꾸미기." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "icon", href: "/favicon.ico", type: "image/x-icon" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      { rel: "stylesheet", href: "https://fonts.googleapis.com/css2?family=Gowun+Dodum&family=Jua&display=swap" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="ko">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const router = useRouter();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const hydrated = useStore((s) => s.hydrated);
  const [authGate, setAuthGate] = useState<AttendanceAuthGate>({
    userId: null,
    roomLoaded: false,
    nicknameReady: false,
  });
  const syncSeqRef = useRef(0);

  // One-time store hydration & auth subscription (never re-subscribes on route changes)
  useEffect(() => {
    let cancelled = false;
    let unsubAuth: (() => void) | undefined;

    const syncSessionAndGate = async (
      uid: string | null,
      redirectOnboarding: boolean,
    ) => {
      const seq = ++syncSeqRef.current;
      // Immediately clear previous account readiness so stale popups/grants can never leak
      setAuthGate({ userId: uid, roomLoaded: false, nicknameReady: false });

      let nickResult: { ok: true; value: string | null } | { ok: false } = {
        ok: true,
        value: null,
      };

      await Promise.all([
        syncUserRoomWithSession(uid),
        syncUserDiariesWithSession(uid),
        syncSharedRoomsWithSession(uid),
        uid
          ? authClient
              .currentNickname()
              .then((v) => {
                nickResult = { ok: true, value: v };
              })
              .catch(() => {
                nickResult = { ok: false };
              })
          : Promise.resolve(),
      ]);
      if (cancelled || syncSeqRef.current !== seq) return;

      if (!uid) {
        setAuthGate({ userId: null, roomLoaded: false, nicknameReady: false });
        return;
      }

      const roomLoaded = useStore.getState().roomOwnerId === uid;
      let nicknameReady = false;
      if (nickResult.ok) {
        const trimmed = typeof nickResult.value === "string" ? nickResult.value.trim() : "";
        if (trimmed) {
          nicknameReady = true;
        } else if (redirectOnboarding && typeof window !== "undefined") {
          const curPath = window.location.pathname;
          if (curPath !== "/nickname" && curPath !== "/reset-password") {
            void router.navigate({ to: "/nickname", replace: true });
          }
        }
      }

      setAuthGate({ userId: uid, roomLoaded, nicknameReady });
    };

    const onNicknameUpdated = () => {
      if (!authClient.connected) return;
      void (async () => {
        const seq = ++syncSeqRef.current;
        const sessionUser = await authClient.getSession();
        if (cancelled || syncSeqRef.current !== seq) return;
        const uid = sessionUser?.id ?? null;
        if (!uid) {
          setAuthGate({ userId: null, roomLoaded: false, nicknameReady: false });
          return;
        }
        if (useStore.getState().roomOwnerId !== uid) {
          await syncUserRoomWithSession(uid);
          if (cancelled || syncSeqRef.current !== seq) return;
        }
        let nicknameReady = false;
        try {
          const nick = await authClient.currentNickname();
          if (cancelled || syncSeqRef.current !== seq) return;
          nicknameReady = Boolean(typeof nick === "string" && nick.trim());
        } catch {
          if (cancelled || syncSeqRef.current !== seq) return;
          nicknameReady = false;
        }
        const roomLoaded = useStore.getState().roomOwnerId === uid;
        setAuthGate({ userId: uid, roomLoaded, nicknameReady });
      })();
    };

    if (typeof window !== "undefined") {
      window.addEventListener(NICKNAME_UPDATED_EVENT, onNicknameUpdated);
    }

    const onBeforeUnload = () => {
      sharedRoomClient.leaveLiveSession?.();
    };
    if (typeof window !== "undefined") {
      window.addEventListener("beforeunload", onBeforeUnload);
    }

    Promise.resolve(useStore.persist.rehydrate()).then(async () => {
      if (cancelled) return;
      // Render persisted local cache immediately without blocking initial screen on network round-trips
      useStore.setState({ hydrated: true });

      if (authClient.connected) {
        const sessionUser = await authClient.getSession();
        if (cancelled) return;
        let lastSyncedUserId = sessionUser?.id ?? null;
        void syncSessionAndGate(lastSyncedUserId, true);
        unsubAuth = authClient.onAuthStateChange((nextUser, event) => {
          const nextId = nextUser?.id ?? null;
          if (event === "INITIAL_SESSION" && nextId === lastSyncedUserId) {
            return;
          }
          lastSyncedUserId = nextId;
          const shouldRedirect =
            event === "SIGNED_IN" || event === "INITIAL_SESSION";
          void syncSessionAndGate(nextId, shouldRedirect);
        });
      }
    });

    return () => {
      cancelled = true;
      syncSeqRef.current += 1;
      unsubAuth?.();
      if (typeof window !== "undefined") {
        window.removeEventListener(NICKNAME_UPDATED_EVENT, onNicknameUpdated);
        window.removeEventListener("beforeunload", onBeforeUnload);
      }
      sharedRoomClient.leaveLiveSession?.();
    };
  }, [router]);

  // Keep shared-room Presence alive across sub-routes (/shared-room/$id, /shared-room/$id/diary, /shop, /memories)
  // and untrack/close the channel only when navigating outside that shared room.
  useEffect(() => {
    const match = pathname.match(/^\/shared-room\/([^/]+)(?:\/([^/]+))?$/);
    if (!match || !match[1]) {
      sharedRoomClient.leaveLiveSession?.();
      return;
    }
    const activeRoomId = match[1];
    const subSegment = match[2];
    const subPage =
      subSegment === "diary"
        ? "diary"
        : subSegment === "shop"
          ? "shop"
          : subSegment === "memories"
            ? "memories"
            : "room";
    sharedRoomClient.setLiveSubPage?.(activeRoomId, subPage);
  }, [pathname]);

  // Single common attendance grant evaluation path on route/readiness transitions
  useEffect(() => {
    if (!hydrated) return;
    const state = useStore.getState();
    const today = kstDateKey();
    if (
      shouldGrantAttendanceToday({
        connected: authClient.connected,
        pathname,
        today,
        attendance: state.attendance,
        userId: authGate.userId,
        roomOwnerId: state.roomOwnerId ?? null,
        roomLoaded: authGate.roomLoaded,
        nicknameReady: authGate.nicknameReady,
      })
    ) {
      state.checkInToday(today);
    }
  }, [hydrated, pathname, authGate]);

  return (
    <QueryClientProvider client={queryClient}>
      {hydrated ? (
        <>
          <Outlet />
          <AttendancePopup authGate={authGate} />
        </>
      ) : (
        <div className="min-h-screen bg-background" />
      )}
    </QueryClientProvider>
  );
}
