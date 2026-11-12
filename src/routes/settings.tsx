import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Btn, TopBar } from "@/components/ui-kit";
import { STREAK_REWARDS, furnitureById } from "@/lib/catalog";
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

function Settings() {
  const pin = useStore((s) => s.pin);
  const setPin = useStore((s) => s.setPin);
  const claimed = useStore((s) => s.claimedStreaks);
  const reset = useStore((s) => s.resetDemo);
  const streak = useStreak();
  const [v, setV] = useState("");
  const [msg, setMsg] = useState<string | null>(null);

  return (
    <div className="min-h-screen bg-dots px-6 pb-16 pt-28">
      <TopBar title="설정" />
      <div className="mx-auto flex max-w-2xl flex-col gap-5">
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

        <section className="rounded-3xl bg-card p-6 shadow-soft">
          <h2 className="font-display text-xl">🔥 연속 작성 보상 · 현재 {streak}일</h2>
          <p className="mt-1 text-sm text-muted-foreground">하루라도 쓰지 않으면 처음부터 다시 시작해요.</p>
          <div className="mt-4 flex flex-col gap-2">
            {STREAK_REWARDS.map((r) => (
              <div key={r.days} className={`flex items-center justify-between rounded-2xl p-3 ${claimed.includes(r.days) ? "bg-mint" : "bg-muted"}`}>
                <span className="font-display">{r.days}일</span>
                <span className="text-sm">
                  {r.rewards.map((x) => (x.kind === "clover" ? `🍀${x.amount}` : x.kind === "ticket" ? `🎟️${x.amount}` : x.kind === "fashionTicket" ? `🎰 패션 뽑기권${x.amount}` : x.kind === "fashion" ? "👒 패션(준비 중)" : furnitureById(x.id)?.emoji + " " + furnitureById(x.id)?.name)).join(" · ")}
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
