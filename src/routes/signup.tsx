import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Btn } from "@/components/ui-kit";
import { AuthCard, Field, Notice } from "@/components/auth/AuthCard";
import { authClient } from "@/lib/auth/client";
import { validateEmail, validatePassword, validatePasswordConfirm, PASSWORD_MIN } from "@/lib/auth/validation";

export const Route = createFileRoute("/signup")({
  head: () => ({
    meta: [
      { title: "회원가입 — 웹피엔딩" },
      { name: "description", content: "웹피엔딩 계정을 만들고 매일 채워가는 나만의 방을 시작해요." },
      { property: "og:title", content: "회원가입 — 웹피엔딩" },
      { property: "og:description", content: "이메일로 웹피엔딩 계정을 만들어요." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Signup,
});

function Signup() {
  const nav = useNavigate();
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [errors, setErrors] = useState<{ email?: string | null; pw?: string | null; pw2?: string | null }>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setBusy(false);
    const resetBusyOnRestore = () => setBusy(false);
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") setBusy(false);
    };
    window.addEventListener("pageshow", resetBusyOnRestore);
    window.addEventListener("popstate", resetBusyOnRestore);
    window.addEventListener("focus", resetBusyOnRestore);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      window.removeEventListener("pageshow", resetBusyOnRestore);
      window.removeEventListener("popstate", resetBusyOnRestore);
      window.removeEventListener("focus", resetBusyOnRestore);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const next = { email: validateEmail(email), pw: validatePassword(pw), pw2: validatePasswordConfirm(pw, pw2) };
    setErrors(next);
    if (next.email || next.pw || next.pw2) return;
    setBusy(true);
    setNotice(null);
    const r = await authClient.signUp(email.trim(), pw);
    if (!r.ok) {
      setBusy(false);
      setNotice(r.message);
      return;
    }
    if (!r.data.needsEmailConfirm) {
      const currentNick = await authClient.currentNickname();
      setBusy(false);
      await nav({ to: currentNick ? "/" : "/nickname", replace: true });
      return;
    }
    setBusy(false);
    setNotice("인증 메일을 보냈어요. 메일의 링크를 누른 뒤 닉네임을 정해 주세요.");
  };

  const google = async () => {
    setBusy(true);
    setNotice(null);
    const unlockTimer = window.setTimeout(() => setBusy(false), 3000);
    const r = await authClient.signInWithGoogle();
    if (!r.ok) {
      window.clearTimeout(unlockTimer);
      setBusy(false);
      setNotice(r.message);
    }
  };

  return (
    <AuthCard title="회원가입" subtitle="나만의 방을 만들어 볼까요?" showHomeBack>
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <Field label="이메일" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" error={errors.email} />
        <Field label="비밀번호" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder={`영문+숫자 ${PASSWORD_MIN}자 이상`} error={errors.pw} />
        <Field label="비밀번호 확인" type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} error={errors.pw2} />
        {notice && <Notice>{notice}</Notice>}
        <Btn type="submit" disabled={busy}>회원가입</Btn>
        <Btn type="button" variant="soft" disabled={busy} onClick={google}>G Google로 계속하기</Btn>
      </form>
      <p className="mt-6 text-center text-sm">
        이미 계정이 있나요? <Link to="/login" className="font-display text-clover underline">로그인으로 돌아가기</Link>
      </p>
    </AuthCard>
  );
}
