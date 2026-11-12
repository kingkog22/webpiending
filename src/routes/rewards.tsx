import { ClientOnly, createFileRoute, useRouter } from "@tanstack/react-router";
import { lazy, Suspense, useState } from "react";
import { DEFAULT_LOOK } from "@/components/room/Character";
import { FASHION, sanitizeLook } from "@/lib/character";
import type { LimitedReward } from "@/lib/limitedRewards";
import { Btn, TopBar } from "@/components/ui-kit";
import { ATTENDANCE_BASE_CLOVERS, SPECIAL_DAYS, grantedLabel, specialFor } from "@/lib/attendance";
import { isReady, limitedFor } from "@/lib/limitedRewards";
import { kstDateKey, useMyLook, useStore, useStreak } from "@/lib/store";

const CharacterPreview = lazy(() => import("@/components/room/CharacterPreview"));
const FurniturePreview = lazy(() => import("@/components/room/FurniturePreview"));
import { STREAK_REWARDS, furnitureById, type Reward } from "@/lib/catalog";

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
          {([["att", "🍀 접속 출석"], ["streak", "🔥 일기 스트릭"]] as const).map(([id, l]) => (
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
  const fashionTickets = useStore((s) => s.fashionTickets ?? 0);
  const today = kstDateKey();
  const [ym, setYm] = useState(() => ({ y: Number(today.slice(0, 4)), m: Number(today.slice(5, 7)) }));
  const [picked, setPicked] = useState<string | null>(today);
  const first = new Date(Date.UTC(ym.y, ym.m - 1, 1)).getUTCDay();
  const days = new Date(Date.UTC(ym.y, ym.m, 0)).getUTCDate();
  const cells: (number | null)[] = [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  const move = (d: number) => setYm(({ y, m }) => { const t = y * 12 + (m - 1) + d; return { y: Math.floor(t / 12), m: (t % 12) + 1 }; });
  const monthKey = `${ym.y}-${pad(ym.m)}`;
  const count = Object.keys(attendance).filter((k) => k.startsWith(monthKey)).length;
  const rec = picked ? attendance[picked] : undefined;
  const pSp = picked ? specialFor(Number(picked.slice(8, 10))) : undefined;
  const isLimited = (kind: string) => kind === "limitedFashion" || kind === "limitedFurniture";
  const limitedReady = (kind: string, month: string, day: number) => !isLimited(kind) || isReady(limitedFor(`${month}-${pad(day)}`));
  const limitedName = (kind: string, month: string, day: number) => (isLimited(kind) ? limitedFor(`${month}-${pad(day)}`)?.name : undefined);

  return (
    <div className="flex flex-col gap-5">
      <section className="rounded-3xl bg-card p-6 shadow-soft">
        <div className="mb-4 flex items-center justify-between">
          <button onClick={() => move(-1)} className="rounded-full bg-muted px-3 py-1.5">◀</button>
          <div className="text-center">
            <h2 className="font-display text-xl">{ym.y}년 {ym.m}월</h2>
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
            const sp = specialFor(d);
            const state = done ? "bg-mint" : key === today ? "bg-butter" : future ? "bg-muted/50 text-muted-foreground" : "bg-muted text-muted-foreground";
            return (
              <button key={i} onClick={() => setPicked(key)} className={`relative flex aspect-square flex-col items-center justify-center rounded-2xl text-sm transition hover:-translate-y-0.5 ${state} ${picked === key ? "ring-2 ring-primary" : ""}`}>
                <span className="font-display">{d}</span>
                <span className="text-[10px]">{done ? "✓ 출석" : future ? `🍀${ATTENDANCE_BASE_CLOVERS}` : key === today ? "오늘" : "미출석"}</span>
                {sp && <span className="absolute right-1 top-0.5 text-xs">{sp.emoji}</span>}
              </button>
            );
          })}
        </div>
      </section>

      {picked && <DayDetail date={picked} today={today} rec={rec} />}

      <section className="rounded-3xl bg-card p-6 shadow-soft">
        <h3 className="font-display text-lg">✨ 매월 특별 출석일</h3>
        <p className="mt-1 text-xs text-muted-foreground">그 날짜에 접속해야 받을 수 있어요. 놓쳐도 다음 특별일에는 영향이 없어요.</p>
        <div className="mt-3 grid grid-cols-2 gap-2">
          {SPECIAL_DAYS.map((s) => (
            <div key={s.day} className="rounded-2xl bg-muted p-3 text-sm">
              <div className="font-display">{s.emoji} {s.day}일</div>
              <div>{limitedName(s.kind, monthKey, s.day) ?? s.label}{!limitedReady(s.kind, monthKey, s.day) && <span className="text-muted-foreground"> · 아이템 준비 중</span>}{isLimited(s.kind) && attendance[`${monthKey}-${pad(s.day)}`]?.granted.some((g) => g.kind === s.kind) && <span> · 획득 완료</span>}{isLimited(s.kind) && attendance[`${monthKey}-${pad(s.day)}`]?.pending && <span className="text-muted-foreground"> · 획득 예정</span>}</div>
            </div>
          ))}
        </div>
        <p className="mt-3 text-sm">🎰 보유한 패션 랜덤 뽑기권: <b>{fashionTickets}장</b> <span className="text-xs text-muted-foreground">(뽑기 기능은 준비 중)</span></p>
      </section>
    </div>
  );
}

type Rec = NonNullable<ReturnType<typeof useStore.getState>["attendance"]>[string];

/** Detail for any date; limited items come from the registry, so new rows show up here automatically. */
function DayDetail({ date, today, rec }: { date: string; today: string; rec: Rec | undefined }) {
  const sp = specialFor(Number(date.slice(8, 10)));
  const isLim = sp?.kind === "limitedFashion" || sp?.kind === "limitedFurniture";
  const reg = isLim ? limitedFor(date) : undefined;
  const lr = reg && reg.type === (sp!.kind === "limitedFashion" ? "fashion" : "furniture") ? reg : undefined;
  const ready = isLim && isReady(lr);
  const gotLimited = rec?.granted.some((g) => g.kind === sp?.kind);
  const status = rec
    ? isLim ? (gotLimited ? "✓ 출석 완료 · 한정 아이템 획득 완료" : ready ? "✓ 출석 완료 · 획득 예정 (다음 접속 때 지급돼요)" : "✓ 출석 완료 · 아이템 준비 중 (준비되면 지급돼요)") : "✓ 출석 완료 · 보상 획득 완료"
    : date > today ? "아직 출석할 수 없는 날짜예요." : date === today ? "오늘 출석이 아직 기록되지 않았어요." : "미출석 · 지난 보상은 다시 받을 수 없어요.";
  return (
    <section className="rounded-3xl bg-card p-6 shadow-soft">
      <h3 className="font-display text-lg">{Number(date.slice(0, 4))}년 {Number(date.slice(5, 7))}월 {Number(date.slice(8))}일 보상</h3>
      <ul className="mt-2 space-y-1 text-sm">
        <li>🍀 기본 출석 보상 · 개인 클로버 {ATTENDANCE_BASE_CLOVERS}개</li>
        {sp && <li>{sp.emoji} 특별 보상 · {lr?.name ?? sp.label} <span className="text-muted-foreground">({sp.kind === "limitedFashion" ? "한정 패션" : sp.kind === "limitedFurniture" ? "한정 가구" : sp.kind === "themeTickets" ? "테마 변경권" : "패션 뽑기권"})</span>{isLim && !ready && <span className="text-muted-foreground"> · 아이템 준비 중</span>}</li>}
        {isLim && <li>🏷️ 한정 아이템 · 일반 상점과 뽑기에서는 얻을 수 없어요</li>}
        <li className="text-muted-foreground">획득 조건: 한국 시간 기준 이 날짜에 접속해 출석하기</li>
      </ul>
      <p className="mt-3 rounded-2xl bg-muted px-4 py-2 text-sm">
        {rec ? `${status} · 받은 보상: 🍀 +${rec.clovers}${rec.granted.map((g) => " · " + grantedLabel(g)).join("")}` : status}
      </p>
      {ready && lr && <LimitedPreview reward={lr} />}
    </section>
  );
}

/** Read-only 3D preview of any registered limited item; never writes to the store. */
function LimitedPreview({ reward }: { reward: LimitedReward }) {
  const myLook = useMyLook();
  const fashion = reward.type === "fashion" ? FASHION.find((f) => f.id === reward.itemId) : undefined;
  const look = fashion ? sanitizeLook({ ...DEFAULT_LOOK, ...myLook, [fashion.slot]: fashion.value }) : null;
  if (reward.type === "fashion" && !look) return null;
  return (
    <div className="mt-4">
      <div className="h-72 overflow-hidden rounded-2xl bg-cream">
        <ClientOnly fallback={<div className="flex h-full items-center justify-center text-5xl">🎁</div>}>
          <Suspense fallback={<div className="flex h-full items-center justify-center text-muted-foreground">불러오는 중…</div>}>
            {look ? <CharacterPreview look={look} /> : <FurniturePreview id={reward.itemId!} />}
          </Suspense>
        </ClientOnly>
      </div>
      <p className="mt-2 text-center text-xs text-muted-foreground">드래그해서 돌려 보세요 · 미리보기 전용이라 착용·배치되지 않아요</p>
    </div>
  );
}

const rewardText = (r: Reward) =>
  r.kind === "clover" ? `🍀 클로버 ${r.amount}개` : r.kind === "ticket" ? `🎟️ 테마 변경권 ${r.amount}장` : r.kind === "fashionTicket" ? `🎰 패션 뽑기권 ${r.amount}장` : r.kind === "fashion" ? (r.id ? "👒 패션 아이템" : "👒 패션 아이템 (준비 중)") : `${furnitureById(r.id)?.emoji ?? ""} ${furnitureById(r.id)?.name ?? ""}`;

function Streak() {
  const streak = useStreak();
  const claimed = useStore((s) => s.claimedStreaks);
  const pendingFashion = useStore((s) => s.pendingStreakFashion);
  const diaryDays = useStore((s) => new Set(s.diaries.map((d) => d.date)).size);
  return (
    <div className="flex flex-col gap-5">
      <section className="rounded-3xl bg-card p-6 text-center shadow-soft">
        <div className="text-5xl">🔥</div>
        <h2 className="mt-2 font-display text-2xl">현재 연속 {streak}일</h2>
        <p className="mt-1 text-sm text-muted-foreground">개인 일기를 쓴 날 총 {diaryDays}일 · 하루라도 쉬면 처음부터 다시 시작해요.</p>
      </section>
      <section className="rounded-3xl bg-card p-6 shadow-soft">
        <h3 className="font-display text-lg">보상 달성 현황</h3>
        <div className="mt-3 flex flex-col gap-2">
          <div className="flex items-center justify-between rounded-2xl bg-muted p-3 text-sm">
            <span className="font-display">하루 첫 개인 일기</span><span>🍀 5 (하루 한 번)</span><span className="text-xs">매일</span>
          </div>
          {STREAK_REWARDS.map((r) => {
            const got = claimed.includes(r.days);
            const owed = (pendingFashion ?? []).includes(r.days);
            return (
              <div key={r.days} className={`flex items-center justify-between gap-2 rounded-2xl p-3 text-sm ${got ? "bg-mint" : "bg-muted"}`}>
                <span className="font-display">연속 {r.days}일</span>
                <span>{r.rewards.map(rewardText).join(" + ")}</span>
                <span className="text-xs">{got ? (owed ? "수령 완료 · 패션 아이템은 준비 중" : "수령 완료 ✓") : `${Math.max(0, r.days - streak)}일 남음`}</span>
              </div>
            );
          })}
        </div>
        <p className="mt-3 text-xs text-muted-foreground">연속 보상은 달성한 날의 첫 일기 보상과 별도로 지급되며, 각 단계마다 한 번만 받을 수 있어요.</p>
      </section>
    </div>
  );
}
