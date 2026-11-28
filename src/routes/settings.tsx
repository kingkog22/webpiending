import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { Btn, TopBar } from "@/components/ui-kit";
import { authClient, useAuthSession } from "@/lib/auth/client";
import { STREAK_REWARDS, furnitureById } from "@/lib/catalog";
import { roomClient } from "@/lib/room/client";
import { useStore, useStreak } from "@/lib/store";

export const Route = createFileRoute("/settings")({
  head: () => ({
    meta: [
      { title: "설정 · 보안 — 웹피엔딩" },
      { name: "description", content: "4자리 PIN으로 일기와 개인룸을 잠그고, 연속 작성 보상을 확인해요." },
      { property: "og:title", content: "설정 · 보안 — 웹피엔딩" },
      { property: "og:description", content: "PIN 잠금과 연속 작성 보상." },
    ],
  }),
  component: Settings,
});

export function Settings() {
  const { user, nickname, loading, signOut } = useAuthSession();
  const pin = useStore((s) => s.pin);
  const setPin = useStore((s) => s.setPin);
  const claimed = useStore((s) => s.claimedStreaks);
  const reset = useStore((s) => s.resetDemo);
  const streak = useStreak();
  const [v, setV] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [authMsg, setAuthMsg] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [couponInput, setCouponInput] = useState("");
  const [couponBusy, setCouponBusy] = useState(false);
  const [couponFeedback, setCouponFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const redeemLocalCoupon = useStore((s) => s.redeemCoupon);

  // Connected Supabase mode: require authentication before exposing personal settings
  if (authClient.connected && loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-dots px-6 pb-16 pt-28">
        <TopBar title="설정" showRewards />
        <div className="panel w-full max-w-md p-8 text-center">
          <div className="text-4xl animate-pulse">⚙️</div>
          <p className="mt-3 font-display text-lg text-muted-foreground">로그인 상태를 확인하고 있어요…</p>
        </div>
      </div>
    );
  }

  if (authClient.connected && !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-dots px-6 pb-16 pt-28">
        <TopBar title="설정" showRewards />
        <div className="panel animate-float-up w-full max-w-md p-8 text-center">
          <div className="text-5xl">🔑</div>
          <h2 className="mt-3 font-display text-2xl">로그인이 필요해요</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            로그인하고 나만의 방과 일기를 이어가세요!
          </p>
          <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
            <Link
              to="/login"
              className="flex-1 rounded-2xl bg-primary px-5 py-3 text-center font-display text-base text-primary-foreground shadow-pop transition hover:-translate-y-0.5"
            >
              🔑 로그인하기
            </Link>
            <Link
              to="/"
              className="flex-1 rounded-2xl border-2 border-border bg-secondary px-5 py-3 text-center font-display text-base text-secondary-foreground transition hover:bg-pink"
            >
              🏠 메인 화면으로
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const handleRedeemCoupon = async () => {
    if (couponBusy) return;
    setCouponFeedback(null);

    if (roomClient.connected && user) {
      setCouponBusy(true);
      const res = await roomClient.redeemCoupon(couponInput);
      setCouponBusy(false);
      setCouponFeedback({ ok: res.ok, text: res.message });
      if (res.ok) setCouponInput("");
      return;
    }

    const res = redeemLocalCoupon(couponInput);
    setCouponFeedback({ ok: res.ok, text: res.message });
    if (res.ok) setCouponInput("");
  };

  const handleLogout = async () => {
    setAuthBusy(true);
    setAuthMsg(null);
    const r = await signOut();
    setAuthBusy(false);
    if (r.ok) {
      useStore.setState({ unlocked: false });
      setAuthMsg("로그아웃되었어요.");
    } else {
      setAuthMsg(r.message);
    }
  };

  return (
    <div className="min-h-screen bg-dots px-6 pb-16 pt-28">
      <TopBar title="설정" showRewards />
      <div className="mx-auto flex max-w-2xl flex-col gap-5">
        <section className="rounded-3xl bg-card p-6 shadow-soft">
          <h2 className="font-display text-xl">👤 계정</h2>
          {loading ? (
            <p className="mt-2 text-sm text-muted-foreground">로그인 상태를 확인하고 있어요…</p>
          ) : user ? (
            <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="text-sm">
                <div>이메일: <b>{user.email ?? "-"}</b></div>
                <div className="mt-0.5 text-muted-foreground">
                  닉네임: <b>{nickname ?? "미설정"}</b>
                  {!nickname && (
                    <Link to="/nickname" className="ml-2 text-xs font-display text-clover underline">
                      닉네임 설정하기
                    </Link>
                  )}
                </div>
              </div>
              <Btn variant="soft" disabled={authBusy} onClick={handleLogout}>로그아웃</Btn>
            </div>
          ) : (
            <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-muted-foreground">현재 로그인되어 있지 않아요.</p>
              <div className="flex gap-2">
                <Link to="/login" className="rounded-2xl bg-primary px-5 py-2.5 font-display text-sm text-primary-foreground shadow-pop transition hover:-translate-y-0.5">로그인</Link>
                <Link to="/signup" className="rounded-2xl border-2 border-border bg-secondary px-5 py-2.5 font-display text-sm text-secondary-foreground transition hover:bg-pink">회원가입</Link>
              </div>
            </div>
          )}
          {authMsg && <p className="mt-2 text-sm text-clover">{authMsg}</p>}
        </section>

        <section className="rounded-3xl bg-card p-6 shadow-soft">
          <h2 className="font-display text-xl">🔒 2차 비밀번호 (PIN)</h2>
          <p className="mt-1 text-sm text-muted-foreground">설정하면 일기와 개인룸에 들어갈 때 PIN을 물어봐요. (이 기기에만 저장돼요)</p>
          <div className="mt-4 flex gap-2">
            <input value={v} onChange={(e) => setV(e.target.value.replace(/\D/g, "").slice(0, 4))} inputMode="numeric" placeholder="숫자 4자리" type="password" className="min-w-0 flex-1 rounded-2xl bg-muted px-4 py-3 tracking-[0.5em] outline-none" />
            <Btn disabled={v.length !== 4} onClick={() => { setPin(v); setV(""); setMsg("PIN이 설정됐어요"); }}>{pin ? "변경" : "설정"}</Btn>
            {pin && <Btn variant="ghost" onClick={() => { setPin(null); setMsg("PIN을 해제했어요"); }}>해제</Btn>}
          </div>
          {msg && <p className="mt-2 text-sm text-clover">{msg}</p>}
        </section>

        <section className="rounded-3xl bg-card p-6 shadow-soft" aria-label="쿠폰 입력">
          <h2 className="font-display text-xl">🎟️ 쿠폰 입력</h2>
          <p className="mt-1 text-sm text-muted-foreground">이벤트 쿠폰 코드를 입력하면 클로버와 테마 선택권을 받을 수 있어요.</p>
          <div className="mt-4 flex gap-2">
            <input
              value={couponInput}
              onChange={(e) => {
                setCouponInput(e.target.value);
                if (couponFeedback) setCouponFeedback(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void handleRedeemCoupon();
                }
              }}
              placeholder="쿠폰 코드를 입력하세요"
              aria-label="쿠폰 코드"
              className="min-w-0 flex-1 rounded-2xl bg-muted px-4 py-3 text-base outline-none"
            />
            <Btn disabled={couponBusy || !couponInput.trim()} onClick={handleRedeemCoupon}>
              {couponBusy ? "확인 중…" : "등록"}
            </Btn>
          </div>
          {couponFeedback && (
            <p
              className={`mt-2 text-sm ${couponFeedback.ok ? "text-clover" : "text-destructive"}`}
              role="status"
            >
              {couponFeedback.text}
            </p>
          )}
        </section>

        <section className="rounded-3xl bg-card p-6 shadow-soft">
          <h2 className="font-display text-xl">🔥 연속 작성 마일스톤 · 현재 {streak}일</h2>
          <p className="mt-1 text-sm text-muted-foreground">연속 7·14·21·28일 달성 시 기본 작성 보상에 추가로 클로버를 받아요.</p>
          <div className="mt-4 flex flex-col gap-2">
            {STREAK_REWARDS.map((r) => (
              <div key={r.days} className={`flex items-center justify-between rounded-2xl p-3 ${claimed.includes(r.days) ? "bg-mint" : "bg-muted"}`}>
                <span className="font-display">연속 {r.days}일</span>
                <span className="text-sm">
                  {r.rewards.map((x) => (x.kind === "clover" ? `🍀 +${x.amount}` : x.kind === "ticket" ? `🎟️ +${x.amount}` : x.kind === "furniture" ? `${furnitureById(x.id)?.emoji ?? ""} ${furnitureById(x.id)?.name ?? ""}` : "")).filter(Boolean).join(" · ")}
                </span>
                <span className="text-xs">{claimed.includes(r.days) ? "받음 ✓" : `${Math.max(0, r.days - streak)}일 남음`}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-3xl bg-card p-6 shadow-soft">
          <h2 className="font-display text-xl">🧹 데모 초기화</h2>
          <p className="mt-1 text-sm text-muted-foreground">모든 기록을 처음 상태로 되돌려요.</p>
          <Btn variant="soft" className="mt-3" onClick={() => confirm("정말 초기화할까요?") && reset()}>초기화하기</Btn>
        </section>
      </div>
    </div>
  );
}
