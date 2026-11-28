import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Btn } from "@/components/ui-kit";
import { AuthCard, Field, Notice } from "@/components/auth/AuthCard";
import { notifyNicknameUpdated } from "@/lib/attendanceGuard";
import { authClient } from "@/lib/auth/client";
import { validateNickname, NICKNAME_MAX, NICKNAME_MIN } from "@/lib/auth/validation";

export const Route = createFileRoute("/nickname")({
  head: () => ({
    meta: [
      { title: "닉네임 설정 — 웹피엔딩" },
      { name: "description", content: "공유룸 친구들에게 보일 나만의 닉네임을 정해요." },
      { property: "og:title", content: "닉네임 설정 — 웹피엔딩" },
      { property: "og:description", content: "처음 가입할 때 한 번만 정하는 닉네임." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Nickname,
});

type Check = { state: "idle" } | { state: "checking" } | { state: "available"; name: string } | { state: "taken" } | { state: "message"; text: string };

function Nickname() {
  const nav = useNavigate();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [check, setCheck] = useState<Check>({ state: "idle" });

  // first-signup only: once a nickname exists, never show this screen again
  useEffect(() => {
    authClient.currentNickname().then((n) => { if (n) nav({ to: "/", replace: true }); });
  }, [nav]);

  const onCheck = async () => {
    const err = validateNickname(name);
    setError(err);
    if (err) return;
    setCheck({ state: "checking" });
    const r = await authClient.checkNickname(name.trim());
    if (!r.ok) return setCheck({ state: "message", text: r.message });
    setCheck(r.data.available ? { state: "available", name: name.trim() } : { state: "taken" });
  };
  const confirmed = check.state === "available" && check.name === name.trim();
  const onConfirm = async () => {
    if (!confirmed) return;
    const trimmed = name.trim();
    const r = await authClient.setNickname(trimmed);
    if (r.ok) {
      notifyNicknameUpdated(trimmed);
      nav({ to: "/" });
    } else {
      setCheck(r.reason === "taken" ? { state: "taken" } : { state: "message", text: r.message });
    }
  };

  return (
    <AuthCard title="닉네임 설정" subtitle="공유룸 친구들에게 보일 이름이에요. 처음 한 번만 정해요.">
      <div className="flex flex-col gap-4">
        <div className="flex items-end gap-2">
          <div className="min-w-0 flex-1">
            <Field label="닉네임" value={name} maxLength={NICKNAME_MAX} onChange={(e) => { setName(e.target.value); setCheck({ state: "idle" }); }} placeholder={`${NICKNAME_MIN}~${NICKNAME_MAX}자`} />
          </div>
          <Btn type="button" variant="soft" onClick={onCheck} disabled={check.state === "checking"}>중복 확인</Btn>
        </div>
        <div aria-live="polite" className="min-h-6 text-sm">
          {error && <span className="text-destructive">{error}</span>}
          {!error && check.state === "checking" && <span className="text-muted-foreground">확인 중…</span>}
          {!error && check.state === "available" && <span className="text-clover">사용할 수 있는 닉네임이에요!</span>}
          {!error && check.state === "taken" && <span className="text-destructive">이미 사용 중인 닉네임이에요.</span>}
          {!error && check.state === "message" && <Notice>{check.text}</Notice>}
          {!error && check.state === "idle" && <span className="text-muted-foreground">한글, 영문, 숫자, 밑줄(_)을 쓸 수 있어요.</span>}
        </div>
        <Btn type="button" onClick={onConfirm} disabled={!confirmed}>닉네임 확정</Btn>
      </div>
    </AuthCard>
  );
}
