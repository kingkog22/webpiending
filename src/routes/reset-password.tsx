import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { Btn } from "@/components/ui-kit";
import { AuthCard, Field, Notice } from "@/components/auth/AuthCard";
import { authClient } from "@/lib/auth/client";
import { validateEmail } from "@/lib/auth/validation";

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
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const err = validateEmail(email);
    setError(err);
    if (err) return;
    const r = await authClient.requestPasswordReset(email.trim());
    setNotice(r.ok ? "재설정 링크를 메일로 보냈어요." : r.message);
  };
  return (
    <AuthCard title="비밀번호 재설정" subtitle="가입한 이메일로 재설정 링크를 보내 드려요.">
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <Field label="이메일" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" error={error} />
        {notice && <Notice>{notice}</Notice>}
        <Btn type="submit">재설정 링크 받기</Btn>
      </form>
      <p className="mt-6 text-center text-sm"><Link to="/login" className="font-display text-clover underline">로그인으로 돌아가기</Link></p>
    </AuthCard>
  );
}
