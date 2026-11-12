import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { Btn, PinGate, TopBar } from "@/components/ui-kit";

export const Route = createFileRoute("/diary/mood")({
  head: () => ({
    meta: [
      { title: "오늘의 기분 — 웹피엔딩" },
      { name: "description", content: "일기를 쓰기 전에 오늘의 기분을 1~10점으로 골라보세요." },
      { property: "og:title", content: "오늘의 기분 — 웹피엔딩" },
      { property: "og:description", content: "오늘의 기분 점수를 고르고 일기를 시작해요." },
    ],
  }),
  component: () => <PinGate><Mood /></PinGate>,
});

const FACES = ["😭", "😢", "😞", "😕", "😐", "🙂", "😊", "😄", "😆", "🥰"];

function Mood() {
  const nav = useNavigate();
  const [score, setScore] = useState<number | null>(null);
  return (
    <div className="min-h-screen bg-dots px-4 pb-16 pt-28">
      <TopBar title="오늘의 기분" />
      <section className="panel mx-auto max-w-2xl px-5 py-8 text-center animate-float-up sm:px-10 sm:py-10" aria-label="감정 점수 선택">
        <div className="mb-6 flex justify-center gap-2 text-xs" aria-label="작성 단계"><span className="chip border-primary text-primary">① 기분</span><span className="chip text-muted-foreground">② 일기</span><span className="chip text-muted-foreground">③ 키워드</span></div>
        <div className="text-6xl" aria-live="polite">{score ? FACES[score - 1] : "🍀"}</div>
        <h1 className="mb-7 mt-5 font-display text-2xl sm:text-3xl">오늘 기분은 몇 점인가요?</h1>
        <p className="mt-1 text-sm text-muted-foreground">점수를 고르면 일기를 쓰러 가요</p>
        <div className="mt-6 grid grid-cols-5 gap-2 sm:gap-3" role="group" aria-label="1점부터 10점까지 감정 점수">
          {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
            <button
              key={n}
              onClick={() => setScore(n)}
              aria-pressed={n === score}
              className={`flex h-20 flex-col items-center justify-center gap-1 rounded-2xl border-2 font-display text-lg transition sm:h-24 ${n === score ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background hover:bg-muted"}`}
            >
              <span className="text-2xl sm:text-3xl">{FACES[n - 1]}</span><span>{n}</span>
            </button>
          ))}
        </div>
        <div className="mt-3 flex justify-between text-sm text-muted-foreground"><span>매우 좋지 않음</span><span>매우 좋음</span></div>
        <Btn className="mt-8 h-12 w-full text-lg" disabled={!score} onClick={() => score && nav({ to: "/diary/new", search: { score } })}>
          다음 → 일기 쓰기
        </Btn>
      </section>
    </div>
  );
}
