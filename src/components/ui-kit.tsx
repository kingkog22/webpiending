import { Link, useNavigate, useRouter, useRouterState } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import type { EmotionId } from "@/lib/ai/analyzer";
import { normalizePathname } from "@/lib/attendanceGuard";
import { EMOTIONS } from "@/lib/emotions";
import { useStore, useStreak } from "@/lib/store";

/** wallet: pass a shared room's own balance to show it instead of the personal one (never mixed). */
export function TopBar({
  title,
  wallet,
  hideWallet = false,
  showRewards,
  showBack = true,
  backLabel,
  onBack,
}: {
  title?: string;
  wallet?: { clovers: number; tickets?: number; label?: string; hideTickets?: boolean };
  hideWallet?: boolean;
  showRewards?: boolean;
  showBack?: boolean;
  backLabel?: string | undefined;
  onBack?: (() => void) | undefined;
}) {
  const router = useRouter();
  const nav = useNavigate();
  const rawPathname = useRouterState({ select: (s) => s.location.pathname });
  const pathname = normalizePathname(rawPathname);
  const myClovers = useStore((s) => s.clovers);
  const myTickets = useStore((s) => s.tickets);
  const clovers = wallet ? wallet.clovers : myClovers;
  const tickets = wallet ? (wallet.tickets ?? 0) : myTickets;
  const streak = useStreak();

  const isHome = pathname === "/";
  const isCalendar = pathname === "/calendar";
  const isSettings = pathname === "/settings";
  const isRewards = pathname === "/rewards";
  const isPersonalRoom = pathname === "/personal-room";

  const effectiveShowBack = showBack && !isHome;
  const showHomeLink = !isHome;
  const showCalendarLink = !isCalendar;
  const showPersonalRoomLink = (isCalendar || isSettings || isRewards) && !isPersonalRoom;
  const showSettingsLink = !isSettings;
  const showRewardsLink = Boolean(showRewards && !isRewards);

  const handleBack = () => {
    if (onBack) {
      onBack();
      return;
    }
    if (typeof router.history.canGoBack === "function" && router.history.canGoBack()) {
      router.history.back();
    } else {
      void nav({ to: "/" });
    }
  };

  return (
    <header className="fixed left-0 right-0 top-0 z-30 pointer-events-none px-3 py-3 sm:px-6 sm:py-4">
      <div className="relative flex items-center justify-between gap-2 whitespace-nowrap">
        <div className="pointer-events-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
          {!hideWallet && (
            <>
              {wallet?.label && <div className="hidden rounded-full border-2 border-border bg-mint px-3 py-2 text-xs font-display shadow-soft sm:block">{wallet.label}</div>}
              <div className="flex items-center gap-1.5 rounded-full border-2 border-border bg-card px-3 py-1.5 font-display text-base shadow-soft sm:px-4 sm:py-2 sm:text-lg" title={wallet ? "공유룸 네잎클로버" : "네잎클로버"}>
                <span>🍀</span><span className="text-clover">{clovers}</span>
              </div>
              {!wallet && <div className="rounded-full border-2 border-border bg-card px-2.5 py-1.5 text-sm shadow-soft sm:px-3 sm:py-2" title="연속 작성">🔥 {streak}일</div>}
              {(!wallet || !wallet.hideTickets) && (
                <div className="rounded-full border-2 border-border bg-card px-2.5 py-1.5 text-sm shadow-soft sm:px-3 sm:py-2" title="테마 변경권">🎟️ {tickets}</div>
              )}
            </>
          )}
        </div>
        {title && (
          <h1
            title={title}
            className="pointer-events-auto absolute left-1/2 top-1/2 hidden max-w-[min(22vw,11rem)] -translate-x-1/2 -translate-y-1/2 truncate text-center font-display text-2xl leading-tight md:block lg:max-w-[min(24vw,13rem)] xl:max-w-[min(32vw,22rem)]"
          >
            {title}
          </h1>
        )}
        <nav className="pointer-events-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
          {effectiveShowBack && (
            <button
              type="button"
              onClick={handleBack}
              aria-label={backLabel ?? "이전 화면"}
              className="rounded-full border-2 border-border bg-card px-3 py-1.5 text-sm shadow-soft transition hover:bg-secondary sm:px-4 sm:py-2"
            >
              ←<span className="hidden sm:inline"> {backLabel ?? "이전 화면"}</span>
            </button>
          )}
          {showRewardsLink && <Link to="/rewards" aria-label="나의 보상" className="rounded-full border-2 border-border bg-card px-3 py-1.5 text-sm shadow-soft hover:bg-mint sm:px-4 sm:py-2">🎁<span className="hidden sm:inline"> 나의 보상</span></Link>}
          {showHomeLink && <Link to="/" aria-label="처음으로" className="rounded-full border-2 border-border bg-card px-3 py-1.5 text-sm shadow-soft hover:bg-secondary sm:px-4 sm:py-2">🏠<span className="hidden sm:inline"> 처음으로</span></Link>}
          {showCalendarLink && <Link to="/calendar" aria-label="캘린더" className="rounded-full border-2 border-border bg-card px-3 py-1.5 text-sm shadow-soft hover:bg-accent sm:px-4 sm:py-2">📅<span className="hidden sm:inline"> 캘린더</span></Link>}
          {showPersonalRoomLink && <Link to="/personal-room" aria-label="개인룸으로 가기" className="rounded-full border-2 border-border bg-card px-3 py-1.5 text-sm shadow-soft hover:bg-pink sm:px-4 sm:py-2">🛋️<span className="hidden sm:inline"> 개인룸으로 가기</span></Link>}
          {showSettingsLink && <Link to="/settings" aria-label="설정" className="rounded-full border-2 border-border bg-card px-3 py-1.5 text-sm shadow-soft hover:bg-lavender sm:px-4 sm:py-2">⚙️</Link>}
        </nav>
      </div>
    </header>
  );
}

export function Modal({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/30 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="panel animate-float-up w-full max-w-md p-7" onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>
  );
}

export function EmotionFace({ emotion, size = 40 }: { emotion: EmotionId; size?: number }) {
  const e = EMOTIONS[emotion];
  const mouth: Record<EmotionId, string> = {
    joy: "M14 25 Q20 32 26 25",
    calm: "M15 26 Q20 28 25 26",
    excited: "M14 24 Q20 34 26 24 Z",
    sad: "M15 29 Q20 24 25 29",
    angry: "M15 28 Q20 25 25 28",
    tired: "M16 27 L24 27",
  };
  const eyes: Record<EmotionId, ReactNode> = {
    joy: <><path d="M12 18 Q14.5 15 17 18" /><path d="M23 18 Q25.5 15 28 18" /></>,
    calm: <><path d="M12 18 Q14.5 20 17 18" /><path d="M23 18 Q25.5 20 28 18" /></>,
    excited: <><circle cx="14.5" cy="17.5" r="2" fill="#4a3a30" /><circle cx="25.5" cy="17.5" r="2" fill="#4a3a30" /></>,
    sad: <><circle cx="14.5" cy="18" r="1.6" fill="#4a3a30" /><circle cx="25.5" cy="18" r="1.6" fill="#4a3a30" /><path d="M26 21 q1 3 0 4" stroke="#7fb2e8" /></>,
    angry: <><path d="M11 14 L17 16.5" /><path d="M29 14 L23 16.5" /><circle cx="14.5" cy="19" r="1.5" fill="#4a3a30" /><circle cx="25.5" cy="19" r="1.5" fill="#4a3a30" /></>,
    tired: <><path d="M12 18.5 L17 18.5" /><path d="M23 18.5 L28 18.5" /></>,
  };
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-label={e.name}>
      <circle cx="20" cy="21" r="17" fill={e.face} stroke="#4a3a30" strokeOpacity="0.15" strokeWidth="1.5" />
      <circle cx="11" cy="24" r="3" fill={e.cheek} opacity="0.7" />
      <circle cx="29" cy="24" r="3" fill={e.cheek} opacity="0.7" />
      <g stroke="#4a3a30" strokeWidth="1.8" fill="none" strokeLinecap="round">{eyes[emotion]}</g>
      <path d={mouth[emotion]} stroke="#4a3a30" strokeWidth="1.8" fill={emotion === "excited" ? "#ff8fa3" : "none"} strokeLinecap="round" />
    </svg>
  );
}

export function PinGate({ children }: { children: ReactNode }) {
  const pin = useStore((s) => s.pin);
  const unlocked = useStore((s) => s.unlocked);
  const unlock = useStore((s) => s.unlock);
  const [v, setV] = useState("");
  const [err, setErr] = useState(false);
  useEffect(() => {
    if (v.length === 4) {
      if (v === pin) unlock();
      else { setErr(true); setV(""); }
    }
  }, [v, pin, unlock]);
  if (!pin || unlocked) return <>{children}</>;
  return (
    <div className="flex min-h-screen items-center justify-center bg-dots">
      <div className="panel animate-float-up w-80 p-8 text-center">
        <div className="text-4xl">🔒</div>
        <h2 className="mt-2 font-display text-2xl">비밀번호를 입력하세요</h2>
        <p className="mt-1 text-sm text-muted-foreground">나만의 공간은 PIN으로 보호돼요</p>
        <div className="my-5 flex justify-center gap-3">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className={`h-4 w-4 rounded-full ${i < v.length ? "bg-primary" : "bg-muted"}`} />
          ))}
        </div>
        {err && <p className="mb-2 text-sm text-destructive">PIN이 맞지 않아요</p>}
        <div className="grid grid-cols-3 gap-2">
          {["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "⌫"].map((k) => (
            <button
              key={k}
              disabled={!k}
              onClick={() => { setErr(false); setV((p) => (k === "⌫" ? p.slice(0, -1) : (p + k).slice(0, 4))); }}
              className="h-12 rounded-2xl border-2 border-border bg-muted font-display text-xl hover:bg-pink disabled:invisible"
            >{k}</button>
          ))}
        </div>
        <Link to="/" className="mt-4 inline-block text-sm text-muted-foreground underline">돌아가기</Link>
      </div>
    </div>
  );
}

export function Btn({ variant = "primary", className = "", ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "soft" | "ghost" }) {
  const v = {
    primary: "border-2 border-transparent bg-primary text-primary-foreground shadow-pop hover:-translate-y-0.5 active:translate-y-0.5",
    soft: "border-2 border-border bg-secondary text-secondary-foreground hover:bg-pink",
    ghost: "border-2 border-transparent bg-transparent text-muted-foreground hover:bg-muted",
  }[variant];
  return <button {...p} className={`rounded-2xl px-5 py-2.5 shrink-0 whitespace-nowrap font-display text-base transition disabled:opacity-40 ${v} ${className}`} />;
}
