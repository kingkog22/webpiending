import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { Btn, TopBar } from "@/components/ui-kit";
import {
  ATTENDANCE_TIERS, attendanceCloversForStreak, grantedLabel, nextAttendanceTierInfo,
} from "@/lib/attendance";
import {
  DIARY_TIERS, STREAK_REWARDS, TICKET_MILESTONES, diaryCloversForStreak, furnitureById, nextDiaryTierInfo, type Reward,
} from "@/lib/catalog";
import { kstDateKey, useAttendanceStreak, useStore, useStreak, useTotalDiaryDays } from "@/lib/store";

export const Route = createFileRoute("/rewards")({
  head: () => ({
    meta: [
      { title: "나의 보상 — 웹피엔딩" },
      { name: "description", content: "접속 출석 달력과 일기 스트릭 보상 현황을 한눈에 확인해요." },
      { property: "og:title", content: "나의 보상 — 웹피엔딩" },
      { property: "og:description", content: "매일 접속 출석 보상과 일기 연속 작성 보상." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Rewards,
});

const pad = (n: number) => String(n).padStart(2, "0");

function Rewards() {
  const router = useRouter();
  const [tab, setTab] = useState<"att" | "streak">("att");
  return (
    <div className="min-h-screen bg-dots px-6 pb-16 pt-24">
      <TopBar title="🎁 나의 보상" />
      <div className="mx-auto max-w-3xl">
        <div className="mb-4 flex items-center justify-between">
          <Btn variant="ghost" onClick={() => router.history.back()}>← 돌아가기</Btn>
          <span className="rounded-full bg-card px-3 py-1.5 text-xs text-muted-foreground shadow-soft">개인 계정 보상 · 공유룸 지갑과 별개예요</span>
        </div>
        <div className="mb-5 flex gap-2 rounded-full bg-card p-1.5 shadow-soft">
          {([["att", "🍀 접속 출석"], ["streak", "🔥 일기·테마권 보상"]] as const).map(([id, l]) => (
            <button key={id} onClick={() => setTab(id)} className={`flex-1 rounded-full px-4 py-2 font-display transition ${tab === id ? "bg-pink" : "hover:bg-muted"}`}>{l}</button>
          ))}
        </div>
        {tab === "att" ? <Attendance /> : <Streak />}
      </div>
    </div>
  );
}

function Attendance() {
  const attendance = useStore((s) => s.attendance) ?? {};
  const attStreak = useAttendanceStreak();
  const today = kstDateKey();
  const todayRec = attendance[today];
  const todayClovers = todayRec ? todayRec.clovers : attendanceCloversForStreak(attStreak + 1);
  const nextTier = nextAttendanceTierInfo(attStreak);

  const [ym, setYm] = useState(() => ({ y: Number(today.slice(0, 4)), m: Number(today.slice(5, 7)) }));
  const [picked, setPicked] = useState<string | null>(today);
  const first = new Date(Date.UTC(ym.y, ym.m - 1, 1)).getUTCDay();
  const days = new Date(Date.UTC(ym.y, ym.m, 0)).getUTCDate();
  const cells: (number | null)[] = [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  const move = (d: number) => setYm(({ y, m }) => { const t = y * 12 + (m - 1) + d; return { y: Math.floor(t / 12), m: (t % 12) + 1 }; });
  const monthKey = `${ym.y}-${pad(ym.m)}`;
  const count = Object.keys(attendance).filter((k) => k.startsWith(monthKey)).length;
  const rec = picked ? attendance[picked] : undefined;

  return (
    <div className="flex flex-col gap-5">
      <section className="rounded-3xl bg-card p-6 text-center shadow-soft">
        <div className="text-4xl">🍀</div>
        <h2 className="mt-2 font-display text-2xl">현재 연속 출석 {attStreak}일</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          오늘 출석 보상: <b>🍀 {todayClovers}개</b> ·{" "}
          {todayRec ? <span className="text-clover font-display">오늘 수령 완료 ✓</span> : <span>미수령</span>}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          {nextTier
            ? `다음 단계(연속 ${nextTier.nextDay}일 · 하루 🍀 ${nextTier.nextClovers}개)까지 ${Math.max(0, nextTier.nextDay - attStreak)}일 남았어요 · 하루라도 빠지면 1일차부터 다시 시작해요.`
            : "최고 단계 달성! 매일 🍀 20개씩 받고 있어요."}
        </p>
      </section>

      <section className="rounded-3xl bg-card p-6 shadow-soft">
        <h3 className="font-display text-lg">📈 연속 출석 단계별 보상</h3>
        <p className="mt-1 text-xs text-muted-foreground">한국 시간(KST) 기준 매일 첫 접속 시 자동으로 지급돼요.</p>
        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
          {ATTENDANCE_TIERS.map((t) => {
            const active = attStreak >= t.minDay && attStreak <= t.maxDay;
            return (
              <div key={t.label} className={`rounded-2xl p-3 text-sm ${active ? "bg-mint ring-2 ring-primary" : "bg-muted"}`}>
                <div className="font-display">{t.label}</div>
                <div className="mt-1 text-base font-display text-clover">하루 🍀 {t.clovers}개</div>
                <div className="mt-0.5 text-xs text-muted-foreground">{active ? "현재 적용 중 ✓" : attStreak > t.maxDay ? "통과 완료" : `${t.minDay - attStreak}일 후 진입`}</div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="rounded-3xl bg-card p-6 shadow-soft">
        <div className="mb-4 flex items-center justify-between">
          <button onClick={() => move(-1)} className="rounded-full bg-muted px-3 py-1.5">◀</button>
          <div className="text-center">
            <h2 className="font-display text-xl">{ym.y}년 {ym.m}월 출석 달력</h2>
            <p className="text-xs text-muted-foreground">이번 달 출석 {count}일 · 한국 시간 기준</p>
          </div>
          <button onClick={() => move(1)} className="rounded-full bg-muted px-3 py-1.5">▶</button>
        </div>
        <div className="grid grid-cols-7 gap-1.5 text-center text-xs text-muted-foreground">
          {["일", "월", "화", "수", "목", "금", "토"].map((d) => <div key={d}>{d}</div>)}
        </div>
        <div className="mt-1.5 grid grid-cols-7 gap-1.5">
          {cells.map((d, i) => {
            if (!d) return <div key={i} />;
            const key = `${monthKey}-${pad(d)}`;
            const done = !!attendance[key];
            const future = key > today;
            const state = done ? "bg-mint" : key === today ? "bg-butter" : future ? "bg-muted/50 text-muted-foreground" : "bg-muted text-muted-foreground";
            return (
              <button key={i} onClick={() => setPicked(key)} className={`relative flex aspect-square flex-col items-center justify-center rounded-2xl text-sm transition hover:-translate-y-0.5 ${state} ${picked === key ? "ring-2 ring-primary" : ""}`}>
                <span className="font-display">{d}</span>
                <span className="text-[10px]">{done ? `✓ +${attendance[key]!.clovers}` : future ? "예정" : key === today ? "오늘" : "미출석"}</span>
              </button>
            );
          })}
        </div>
      </section>

      {picked && <DayDetail date={picked} today={today} rec={rec} />}
    </div>
  );
}

type Rec = NonNullable<ReturnType<typeof useStore.getState>["attendance"]>[string];

function DayDetail({ date, today, rec }: { date: string; today: string; rec: Rec | undefined }) {
  const status = rec
    ? `✓ 출석 완료${rec.streak ? ` (연속 ${rec.streak}일차)` : ""} · 보상 수령 완료`
    : date > today ? "아직 출석할 수 없는 날짜예요." : date === today ? "오늘 출석이 아직 기록되지 않았어요." : "미출석 · 지난 보상은 다시 받을 수 없어요.";
  return (
    <section className="rounded-3xl bg-card p-6 shadow-soft">
      <h3 className="font-display text-lg">{Number(date.slice(0, 4))}년 {Number(date.slice(5, 7))}월 {Number(date.slice(8))}일 출석 내역</h3>
      <ul className="mt-2 space-y-1 text-sm">
        <li>🍀 연속 출석 보상 · 1~7일 10개 / 8~21일 15개 / 22일 이후 20개</li>
        <li className="text-muted-foreground">획득 조건: 한국 시간 기준 이 날짜에 접속해 출석하기</li>
      </ul>
      <p className="mt-3 rounded-2xl bg-muted px-4 py-2 text-sm">
        {rec ? `${status} · 받은 보상: 🍀 +${rec.clovers}${rec.granted.map((g) => " · " + grantedLabel(g)).join("")}` : status}
      </p>
    </section>
  );
}

const rewardText = (r: Reward) =>
  r.kind === "clover" ? `🍀 클로버 +${r.amount}개` : r.kind === "ticket" ? `🎟️ 테마 교환권 +${r.amount}장` : r.kind === "furniture" ? `${furnitureById(r.id)?.emoji ?? ""} ${furnitureById(r.id)?.name ?? ""}` : "";

function Streak() {
  const streak = useStreak();
  const totalDiaryDays = useTotalDiaryDays();
  const claimed = useStore((s) => s.claimedStreaks);
  const claimedTickets = useStore((s) => s.claimedTicketMilestones ?? []);
  const initialGrantClaimed = useStore((s) => s.initialGrantClaimed ?? true);
  const currentDailyReward = diaryCloversForStreak(Math.max(1, streak));
  const nextTier = nextDiaryTierInfo(streak);

  return (
    <div className="flex flex-col gap-5">
      <section className="rounded-3xl bg-card p-6 text-center shadow-soft">
        <div className="text-5xl">🔥</div>
        <h2 className="mt-2 font-display text-2xl">현재 연속 일기 작성 {streak}일</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          누적 작성 일수 총 <b>{totalDiaryDays}일</b> · 현재 하루 첫 일기 보상 <b>🍀 {currentDailyReward}개</b>
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          {nextTier
            ? `다음 작성 보상 단계(연속 ${nextTier.nextDay}일 · 하루 🍀 ${nextTier.nextClovers}개)까지 ${Math.max(0, nextTier.nextDay - streak)}일 남았어요 · 하루라도 쉬면 연속 일수는 처음부터 다시 시작해요.`
            : "최고 단계 달성! 하루 첫 일기마다 🍀 35개씩 받고 있어요."}
        </p>
      </section>

      <section className="rounded-3xl bg-card p-6 shadow-soft">
        <h3 className="font-display text-lg">✏️ 연속 일기 작성 단계별 보상 (하루 첫 일기)</h3>
        <p className="mt-1 text-xs text-muted-foreground">하루에 여러 편을 써도 첫 번째 일기에만 지급돼요.</p>
        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
          {DIARY_TIERS.map((t) => {
            const active = streak >= t.minDay && streak <= t.maxDay;
            return (
              <div key={t.label} className={`rounded-2xl p-3 text-sm ${active ? "bg-mint ring-2 ring-primary" : "bg-muted"}`}>
                <div className="font-display">{t.label}</div>
                <div className="mt-1 text-base font-display text-clover">하루 🍀 {t.clovers}개</div>
                <div className="mt-0.5 text-xs text-muted-foreground">{active ? "현재 적용 중 ✓" : streak > t.maxDay ? "통과 완료" : `${t.minDay - streak}일 후 진입`}</div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="rounded-3xl bg-card p-6 shadow-soft">
        <h3 className="font-display text-lg">🏅 연속 작성 마일스톤 보상</h3>
        <p className="mt-1 text-xs text-muted-foreground">연속 7·14·21·28일 달성 시 그날의 기본 작성 보상에 추가로 지급되며, 각 단계마다 1회씩 받을 수 있어요.</p>
        <div className="mt-3 flex flex-col gap-2">
          {STREAK_REWARDS.map((r) => {
            const got = claimed.includes(r.days);
            return (
              <div key={r.days} className={`flex items-center justify-between gap-2 rounded-2xl p-3 text-sm ${got ? "bg-mint" : "bg-muted"}`}>
                <span className="font-display">연속 {r.days}일 달성</span>
                <span>{r.rewards.map(rewardText).join(" + ")}</span>
                <span className="text-xs">{got ? "수령 완료 ✓" : `${Math.max(0, r.days - streak)}일 남음`}</span>
              </div>
            );
          })}
        </div>
      </section>

      <section className="rounded-3xl bg-card p-6 shadow-soft">
        <h3 className="font-display text-lg">🎟️ 누적 일기 작성 테마 교환권 보상</h3>
        <p className="mt-1 text-xs text-muted-foreground">
          현재 누적 작성 <b>{totalDiaryDays}일(편)</b> · 연속 스트릭이 끊겨도 누적 일수는 그대로 유지돼요! (최대 5장 획득 가능)
        </p>
        <div className="mt-3 flex flex-col gap-2">
          <div className={`flex items-center justify-between gap-2 rounded-2xl p-3 text-sm ${initialGrantClaimed ? "bg-mint" : "bg-muted"}`}>
            <span className="font-display">최초 접속 보너스</span>
            <span>🎟️ 테마 교환권 +1장 · 🍀 클로버 +150개</span>
            <span className="text-xs">{initialGrantClaimed ? "수령 완료 ✓" : "미수령"}</span>
          </div>
          {TICKET_MILESTONES.map((m) => {
            const got = claimedTickets.includes(m.count);
            return (
              <div key={m.count} className={`flex items-center justify-between gap-2 rounded-2xl p-3 text-sm ${got ? "bg-mint" : "bg-muted"}`}>
                <span className="font-display">누적 일기 {m.count}편(일)</span>
                <span>🎟️ 테마 교환권 +{m.tickets}장</span>
                <span className="text-xs">{got ? "수령 완료 ✓" : `${Math.max(0, m.count - totalDiaryDays)}일 남음`}</span>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

