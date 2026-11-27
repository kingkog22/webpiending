import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useAuthSession } from "@/lib/auth/client";
import { useStore } from "@/lib/store";
import { TopBar } from "@/components/ui-kit";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "웹피엔딩 — 시작하기" },
      { name: "description", content: "기본룸과 캘린더 중 하나를 골라 오늘을 시작해요." },
      { property: "og:title", content: "웹피엔딩 — 시작하기" },
      { property: "og:description", content: "감정 일기와 나만의 3D 방, 웹피엔딩." },
    ],
  }),
  component: Index,
});

function Logo({ className = "" }: { className?: string }) {
  return (
    <div className={`text-center ${className}`}>
      <span className="mb-4 block text-6xl" aria-hidden="true">🍀</span>
      <div className="font-display text-5xl tracking-tight text-primary sm:text-6xl">웹피엔딩</div>
      <div className="mt-1 text-sm tracking-[0.3em] text-muted-foreground">WEBPIENDING</div>
    </div>
  );
}

function Index() {
  const introSeen = useStore((s) => s.introSeen);
  const setIntroSeen = useStore((s) => s.setIntroSeen);
  const { user, loading } = useAuthSession();
  const [showIntro, setShowIntro] = useState(!introSeen);
  useEffect(() => {
    if (!showIntro) return;
    const t = setTimeout(() => { setShowIntro(false); setIntroSeen(); }, 1900);
    return () => clearTimeout(t);
  }, [showIntro, setIntroSeen]);

  if (showIntro)
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <Logo className="animate-logo-zoom" />
      </div>
    );

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-8 bg-dots px-6 pt-20 text-center">
      <TopBar />
      <div className="animate-float-up text-center">
        <Logo />
        <p className="mt-3 text-base text-muted-foreground">눈치 보지 않는 나만의 솔직한 공간, 매일 채워가는 나만의 방</p>
      </div>
      <div className="flex w-full max-w-xs flex-col gap-3">
        <Link to="/basic-room" className="animate-float-up flex h-14 flex-col items-center justify-center rounded-2xl border-2 border-transparent bg-primary font-display text-lg text-primary-foreground shadow-pop transition hover:-translate-y-0.5 active:translate-y-0.5" style={{ animationDelay: "0.1s" }}>
          <span>🏠 기본룸으로 가기</span>
          <span className="text-xs opacity-80">내 방에 들어가기</span>
        </Link>
        <Link to="/calendar" className="animate-float-up flex h-14 flex-col items-center justify-center rounded-2xl border-2 border-border bg-secondary font-display text-lg text-secondary-foreground shadow-soft transition hover:-translate-y-0.5" style={{ animationDelay: "0.2s" }}>
          <span>📅 캘린더 보기</span>
          <span className="text-xs text-muted-foreground">지난 감정과 방 둘러보기</span>
        </Link>
        {!loading && !user && (
          <Link to="/login" className="animate-float-up flex h-14 flex-col items-center justify-center rounded-2xl border-2 border-border bg-card font-display text-lg text-foreground shadow-soft transition hover:-translate-y-0.5 hover:bg-mint/60" style={{ animationDelay: "0.3s" }}>
            <span>🔑 로그인하기</span>
            <span className="text-xs text-muted-foreground">내 계정으로 방과 일기 이어가기</span>
          </Link>
        )}
      </div>
    </main>
  );
}
