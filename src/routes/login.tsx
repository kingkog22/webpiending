import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { Btn } from "@/components/ui-kit";
import { AuthCard, Field, Notice } from "@/components/auth/AuthCard";
import { authClient } from "@/lib/auth/client";
import { validateEmail } from "@/lib/auth/validation";

export const Route = createFileRoute("/login")({
  head: () => ({
    meta: [
      { title: "로그인 — 웹피엔딩" },
      { name: "description", content: "웹피엔딩 계정으로 로그인해 나만의 방과 일기를 이어가요." },
      { property: "og:title", content: "로그인 — 웹피엔딩" },
      { property: "og:description", content: "이메일 또는 Google 계정으로 로그인해요." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Login,
});

function Login() {
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [show, setShow] = useState(false);
  const [errors, setErrors] = useState<{ email?: string | null; pw?: string | null }>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const next = { email: validateEmail(email), pw: pw ? null : "비밀번호를 입력해 주세요." };
    setErrors(next);
    if (next.email || next.pw) return;
    setBusy(true);
    const r = await authClient.signIn(email.trim(), pw);
    setBusy(false);
    setNotice(r.ok ? null : r.message);
  };
  const google = async () => {
    const r = await authClient.signInWithGoogle();
    setNotice(r.ok ? null : r.message);
  };

  return (
    <AuthCard title="로그인" subtitle="다시 만나서 반가워요!">
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <Field label="이메일" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" error={errors.email} />
        <Field label="비밀번호" type={show ? "text" : "password"} autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} error={errors.pw}
          right={<button type="button" onClick={() => setShow((v) => !v)} className="shrink-0 text-xs text-muted-foreground" aria-label={show ? "비밀번호 숨기기" : "비밀번호 표시"}>{show ? "숨기기" : "표시"}</button>} />
        <div className="text-right"><Link to="/reset-password" className="text-xs text-muted-foreground underline">비밀번호를 잊으셨나요?</Link></div>
        {notice && <Notice>{notice}</Notice>}
        <Btn type="submit" disabled={busy}>로그인</Btn>
        <Btn type="button" variant="soft" onClick={google}>G Google로 계속하기</Btn>
      </form>
      <p className="mt-6 text-center text-sm">
        아직 계정이 없나요? <Link to="/signup" className="font-display text-clover underline">회원가입</Link>
      </p>
    </AuthCard>
  );
}
