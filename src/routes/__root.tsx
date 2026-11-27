import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { authClient } from "../lib/auth/client";
import { syncUserDiariesWithSession } from "../lib/diary/client";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { syncUserRoomWithSession } from "../lib/room/client";
import { syncSharedRoomsWithSession } from "../lib/sharedRoom/client";
import { useStore } from "../lib/store";
import { AttendancePopup } from "../components/AttendancePopup";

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
  const hydrated = useStore((s) => s.hydrated);
  useEffect(() => {
    let unsubAuth: (() => void) | undefined;
    const ensureOnboardingIfNeeded = async (uid: string | null) => {
      if (!uid || typeof window === "undefined") return;
      const path = window.location.pathname;
      if (path === "/nickname" || path === "/reset-password") return;
      const nick = await authClient.currentNickname();
      if (!nick) {
        void router.navigate({ to: "/nickname", replace: true });
      }
    };
    Promise.resolve(useStore.persist.rehydrate()).then(async () => {
      if (authClient.connected) {
        const sessionUser = await authClient.getSession();
        const userId = sessionUser?.id ?? null;
        await Promise.all([
          syncUserRoomWithSession(userId),
          syncUserDiariesWithSession(userId),
          syncSharedRoomsWithSession(userId),
        ]);
        if (userId) {
          useStore.getState().checkInToday();
          await ensureOnboardingIfNeeded(userId);
        }
        unsubAuth = authClient.onAuthStateChange((nextUser, event) => {
          const nextId = nextUser?.id ?? null;
          void Promise.all([
            syncUserRoomWithSession(nextId),
            syncUserDiariesWithSession(nextId),
            syncSharedRoomsWithSession(nextId),
          ]).then(async () => {
            if (nextId) {
              useStore.getState().checkInToday();
              if (event === "SIGNED_IN" || event === "INITIAL_SESSION") {
                await ensureOnboardingIfNeeded(nextId);
              }
            }
          });
        });
      } else {
        // common entry point in offline/demo mode
        useStore.getState().checkInToday();
      }
      useStore.setState({ hydrated: true });
    });
    return () => {
      unsubAuth?.();
    };
  }, [router]);
  return (
    <QueryClientProvider client={queryClient}>
      {hydrated ? <><Outlet /><AttendancePopup /></> : <div className="min-h-screen bg-background" />}
    </QueryClientProvider>
  );
}
