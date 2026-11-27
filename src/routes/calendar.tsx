import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { RoomView } from "@/components/room/RoomView";
import { EmotionFace, TopBar } from "@/components/ui-kit";
import type { EmotionId } from "@/lib/ai/analyzer";
import { authClient } from "@/lib/auth/client";
import { themeById } from "@/lib/catalog";
import { syncUserDiariesWithSession } from "@/lib/diary/client";
import { dateKey, useStore, type Diary } from "@/lib/store";

export const Route = createFileRoute("/calendar")({
  head: () => ({
    meta: [
      { title: "감정 캘린더 — 웹피엔딩" },
      { name: "description", content: "날짜별 감정과 키워드, 그리고 그날의 내 방을 다시 만나보세요." },
      { property: "og:title", content: "감정 캘린더 — 웹피엔딩" },
      { property: "og:description", content: "날짜별 감정, 키워드, 그날의 3D 방 기록." },
    ],
  }),
  component: Calendar,
});

const MAX_TAGS = 3;

function dominant(ds: Diary[]): EmotionId {
  return ds[0]?.emotion ?? "calm";
}

function Calendar() {
  const diaries = useStore((s) => s.diaries);
  const snapshots = useStore((s) => s.snapshots);
  const liveTheme = useStore((s) => s.theme);
  const livePlacements = useStore((s) => s.placements);
  const attendance = useStore((s) => s.attendance);
  const [cursor, setCursor] = useState(() => { const d = new Date(); d.setDate(1); return d; });
  const [picked, setPicked] = useState<string | null>(null);

  useEffect(() => {
    if (!authClient.connected) return;
    void authClient.getSession().then((u) => syncUserDiariesWithSession(u?.id ?? null));
  }, []);

  const byDate = useMemo(() => {
    const m: Record<string, Diary[]> = {};
    diaries.forEach((d) => (m[d.date] ??= []).push(d));
    Object.values(m).forEach((l) => l.sort((a, b) => b.createdAt - a.createdAt));
    return m;
  }, [diaries]);

  const y = cursor.getFullYear(), mo = cursor.getMonth();
  const first = new Date(y, mo, 1).getDay();
  const days = new Date(y, mo + 1, 0).getDate();
  const cells: (number | null)[] = [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  const today = dateKey();
  // only that exact day's record; today falls back to the current room
  const snap = !picked ? null : snapshots[picked] ?? (picked === today ? { date: today, theme: liveTheme, placements: livePlacements } : null);
  const pickedDiaries = picked ? byDate[picked] ?? [] : [];

  return (
    <div className="min-h-screen bg-background px-3 pb-16 pt-24 sm:px-6">
      <TopBar title="캘린더" />
      <div className="mx-auto max-w-5xl">
        {picked && (
          <section className="panel mb-6 overflow-hidden animate-float-up">
            <div className="flex items-center justify-between px-6 pt-4">
              <h2 className="font-display text-xl">🏠 {Number(picked.slice(5, 7))}월 {Number(picked.slice(8))}일의 나의 방</h2>
              <button onClick={() => setPicked(null)} className="chip text-muted-foreground hover:bg-muted">닫기 ✕</button>
            </div>
            <div className="grid md:grid-cols-[1fr_280px]">
              <div className="h-80" style={{ background: snap ? themeById(snap.theme).bg : undefined }}>
                {snap ? (
                  <RoomView key={picked} colors={themeById(snap.theme)} placements={snap.placements} showCharacter />
                ) : (
                  <div className="flex h-full items-center justify-center text-muted-foreground">이 날짜에는 방 기록이 없어요 🌙</div>
                )}
              </div>
              <div className="flex flex-col gap-2 border-t border-border p-4 md:border-l md:border-t-0">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>드래그로 둘러보기 (보기 전용)</span>
                  {pickedDiaries.length > 0 && <span>총 {pickedDiaries.length}편 (최신순)</span>}
                </div>
                {pickedDiaries.length === 0 ? (
                  <p className="text-sm text-muted-foreground">이 날의 일기가 없어요.</p>
                ) : (
                  <div className="flex max-h-56 flex-col gap-2 overflow-y-auto pr-1">
                    {pickedDiaries.map((d) => (
                      <Link
                        key={d.id}
                        to="/diary/$id"
                        params={{ id: d.id }}
                        className="flex flex-col gap-1.5 rounded-2xl border-2 border-border bg-background p-2.5 text-sm transition hover:border-primary"
                      >
                        <div className="flex items-center gap-2">
                          <EmotionFace emotion={d.emotion} size={26} />
                          <span className="chip shrink-0 px-2 py-0 text-xs">{d.score}점</span>
                          <span className="ml-auto text-xs text-muted-foreground">
                            {new Date(d.createdAt).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" })}
                          </span>
                        </div>
                        {d.selectedKeywords.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {d.selectedKeywords.slice(0, 3).map((k) => (
                              <span key={k} className="rounded-md bg-primary/10 px-1.5 py-0.5 text-xs text-primary">
                                #{k}
                              </span>
                            ))}
                          </div>
                        )}
                        <p className="truncate text-xs text-foreground/90">{d.text}</p>
                      </Link>
                    ))}
                  </div>
                )}
                {picked === today ? (
                  <div className="mt-auto flex flex-col gap-1.5 pt-1">
                    {pickedDiaries.length > 0 && (
                      <p className="text-center text-xs text-muted-foreground">일기를 눌러 개별 수정·삭제할 수 있어요</p>
                    )}
                    <Link
                      to="/diary/mood"
                      className="rounded-2xl bg-primary py-3 text-center font-display text-lg text-primary-foreground shadow-pop transition hover:-translate-y-0.5"
                    >
                      ✏️ {pickedDiaries.length > 0 ? "오늘의 일기 추가 쓰기" : "오늘의 일기 쓰기"}
                    </Link>
                  </div>
                ) : picked < today ? (
                  <p className="mt-auto text-center text-xs text-muted-foreground">지난 일기는 읽기만 할 수 있어요</p>
                ) : (
                  <p className="mt-auto text-center text-xs text-muted-foreground">아직 오지 않은 날이에요</p>
                )}
              </div>
            </div>
          </section>
        )}

        <div className="panel p-3 sm:p-6">
          <div className="mb-4 flex items-center justify-between">
            <button onClick={() => setCursor(new Date(y, mo - 1, 1))} aria-label="이전 달" className="rounded-full px-4 py-2 text-xl hover:bg-muted">‹</button>
            <h2 className="font-display text-2xl sm:text-3xl">{y}년 {mo + 1}월</h2>
            <button onClick={() => setCursor(new Date(y, mo + 1, 1))} aria-label="다음 달" className="rounded-full px-4 py-2 text-xl hover:bg-muted">›</button>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center sm:gap-2">
            {["일", "월", "화", "수", "목", "금", "토"].map((d) => <div key={d} className="pb-2 font-display text-base text-muted-foreground">{d}</div>)}
          </div>
          <div className="grid grid-cols-7 gap-1 sm:gap-2">
            {cells.map((n, i) => {
              if (!n) return <div key={i} />;
              const key = dateKey(new Date(y, mo, n));
              const ds = byDate[key] ?? [];
              const tags = ds.flatMap((d) => d.selectedKeywords.map((k) => ({ k, id: d.id })));
              return (
                <div
                  key={i}
                  onClick={() => setPicked(key)}
                  className={`flex min-h-28 min-w-0 cursor-pointer flex-col items-center rounded-xl border-2 px-0.5 pb-2 pt-1.5 transition hover:-translate-y-0.5 sm:min-h-32 ${picked === key ? "border-primary bg-primary/10" : key === today ? "border-accent bg-accent/30" : "border-transparent bg-muted/60"}`}
                >
                  <span className="font-display text-base">{n}</span>
                  <div className="flex h-9 items-center justify-center">
                    {ds.length > 0 ? <EmotionFace emotion={dominant(ds)} size={30} /> : attendance[key] ? <span className="text-xl" title="출석">🍀</span> : null}
                  </div>
                  <div className="mt-auto flex w-full min-w-0 flex-col gap-1 sm:px-1">
                    {tags.slice(0, MAX_TAGS).map((t, j) => (
                      <Link key={j} to="/diary/$id" params={{ id: t.id }} onClick={(e) => e.stopPropagation()} className="min-w-0 break-all rounded-md bg-primary/10 px-0.5 py-1 text-center text-xs leading-tight text-primary hover:bg-primary hover:text-primary-foreground">
                        #{t.k}
                      </Link>
                    ))}
                    {tags.length > MAX_TAGS && <span className="text-center text-xs text-muted-foreground">+{tags.length - MAX_TAGS}</span>}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
