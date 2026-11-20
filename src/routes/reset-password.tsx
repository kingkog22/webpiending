import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { Btn } from "@/components/ui-kit";
import { AuthCard, Field, Notice } from "@/components/auth/AuthCard";
import { authClient, useAuthSession } from "@/lib/auth/client";
import {
  PASSWORD_MIN,
  validateEmail,
  validatePassword,
  validatePasswordConfirm,
} from "@/lib/auth/validation";

export const Route = createFileRoute("/reset-password")({
  head: () => ({
    meta: [
      { title: "비밀번호 재설정 — 웹피엔딩" },
      { name: "description", content: "가입한 이메일로 비밀번호 재설정 링크를 받아요." },
      { property: "og:title", content: "비밀번호 재설정 — 웹피엔딩" },
      { property: "og:description", content: "이메일로 비밀번호 재설정 링크를 받아요." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ResetPassword,
});

function ResetPassword() {
  const nav = useNavigate();
  const { isPasswordRecovery } = useAuthSession();

  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [newPw, setNewPw] = useState("");
  const [newPw2, setNewPw2] = useState("");
  const [pwErrors, setPwErrors] = useState<{ pw?: string | null; pw2?: string | null }>({});

  const submitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    const err = validateEmail(email);
    setError(err);
    if (err) return;
    setBusy(true);
    setNotice(null);
    const r = await authClient.requestPasswordReset(email.trim());
    setBusy(false);
    setNotice(r.ok ? "재설정 링크를 메일로 보냈어요." : r.message);
  };

  const submitUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    const next = {
      pw: validatePassword(newPw),
      pw2: validatePasswordConfirm(newPw, newPw2),
    };
    setPwErrors(next);
    if (next.pw || next.pw2) return;
    setBusy(true);
    setNotice(null);
    const r = await authClient.updatePassword(newPw);
    setBusy(false);
    if (!r.ok) {
      setNotice(r.message);
      return;
    }
    setNotice("비밀번호가 변경되었어요. 새 비밀번호로 로그인해 주세요.");
    await authClient.signOut();
    setTimeout(() => {
      void nav({ to: "/login", replace: true });
    }, 1200);
  };

  if (isPasswordRecovery) {
    return (
      <AuthCard title="새 비밀번호 설정" subtitle="앞으로 사용할 새로운 비밀번호를 입력해 주세요.">
        <form onSubmit={submitUpdatePassword} className="flex flex-col gap-4" noValidate>
          <Field
            label="새 비밀번호"
            type="password"
            autoComplete="new-password"
            value={newPw}
            onChange={(e) => setNewPw(e.target.value)}
            placeholder={`영문+숫자 ${PASSWORD_MIN}자 이상`}
            error={pwErrors.pw}
          />
          <Field
            label="새 비밀번호 확인"
            type="password"
            autoComplete="new-password"
            value={newPw2}
            onChange={(e) => setNewPw2(e.target.value)}
            error={pwErrors.pw2}
          />
          {notice && <Notice>{notice}</Notice>}
          <Btn type="submit" disabled={busy}>비밀번호 변경하기</Btn>
        </form>
        <p className="mt-6 text-center text-sm">
          <Link to="/login" className="font-display text-clover underline">로그인으로 돌아가기</Link>
        </p>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="비밀번호 재설정" subtitle="가입한 이메일로 재설정 링크를 보내 드려요.">
      <form onSubmit={submitRequest} className="flex flex-col gap-4" noValidate>
        <Field label="이메일" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" error={error} />
        {notice && <Notice>{notice}</Notice>}
        <Btn type="submit" disabled={busy}>재설정 링크 받기</Btn>
      </form>
      <p className="mt-6 text-center text-sm"><Link to="/login" className="font-display text-clover underline">로그인으로 돌아가기</Link></p>
    </AuthCard>
  );
}
