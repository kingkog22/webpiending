import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { EmotionFace, PinGate, TopBar } from "@/components/ui-kit";
import { diaryClient } from "@/lib/diary/client";
import { EMOTIONS } from "@/lib/emotions";
import { dateKey, useStore } from "@/lib/store";

export const Route = createFileRoute("/diary/$id")({
  head: () => ({
    meta: [
      { title: "일기 보기 — 웹피엔딩" },
      { name: "description", content: "그날의 감정과 키워드, 솔직한 기록." },
      { property: "og:title", content: "일기 보기 — 웹피엔딩" },
      { property: "og:description", content: "그날의 감정과 키워드, 솔직한 기록." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: () => <PinGate><DiaryDetail /></PinGate>,
});

function DiaryDetail() {
  const { id } = Route.useParams();
  const nav = useNavigate();
  const diary = useStore((s) => s.diaries.find((d) => d.id === id));
  const toggle = useStore((s) => s.updateDiaryKeywords);
  const updateDiary = useStore((s) => s.updateDiary);
  const deleteDiary = useStore((s) => s.deleteDiary);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [score, setScore] = useState(5);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [keywordNotice, setKeywordNotice] = useState<string | null>(null);

  if (!diary)
    return (
      <div className="flex min-h-screen items-center justify-center bg-dots px-4">
        <TopBar />
        <div className="panel p-8 text-center"><div className="text-5xl">🍀</div><p className="mt-3 font-display text-xl">일기를 찾을 수 없어요.</p><Link to="/calendar" className="chip mt-4 hover:bg-muted">📅 캘린더로 가기</Link></div>
      </div>
    );

  const [y, m, d] = diary.date.split("-");
  const isToday = diary.date === dateKey();
  const time = new Date(diary.createdAt).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" });

  const handleSaveEdit = async () => {
    if (!draft.trim()) return setErr("내용을 입력해주세요");
    if (!isToday) return setErr("오늘 쓴 일기만 수정할 수 있어요");
    setErr(null);

    if (diaryClient.connected) {
      setBusy(true);
      const res = await diaryClient.updateDiary(diary.id, { text: draft.trim(), score });
      setBusy(false);
      if (!res.ok) {
        setErr(res.message);
        return;
      }
    }

    if (!updateDiary(diary.id, { text: draft, score })) {
      setErr("오늘 쓴 일기만 수정할 수 있어요");
      return;
    }
    setEditing(false);
  };

  const handleToggleKeyword = async (k: string) => {
    if (!isToday) return;
    const on = diary.selectedKeywords.includes(k);
    if (on && diary.selectedKeywords.length <= 1) {
      setKeywordNotice("최소 1개 이상의 키워드를 선택해야 해요.");
      return;
    }
    setKeywordNotice(null);
    const nextKeywords = on
      ? diary.selectedKeywords.filter((x) => x !== k)
      : [...diary.selectedKeywords, k].slice(0, 3);
    toggle(diary.id, nextKeywords);
    if (diaryClient.connected) {
      const res = await diaryClient.updateDiary(diary.id, { selectedKeywords: nextKeywords });
      if (!res.ok) {
        setErr(res.message);
      }
    }
  };

  const handleDelete = async () => {
    if (!confirm("이 일기를 정말 삭제할까요?")) return;
    setErr(null);
    if (diaryClient.connected) {
      setBusy(true);
      const res = await diaryClient.deleteDiary(diary.id);
      setBusy(false);
      if (!res.ok) {
        setErr(res.message);
        return;
      }
    }
    deleteDiary(diary.id);
    await nav({ to: "/calendar", replace: true });
  };

  return (
    <div className="min-h-screen bg-dots px-4 pb-16 pt-28">
      <TopBar />
      <article className="panel mx-auto max-w-2xl p-5 animate-float-up sm:p-8">
        <div className="flex flex-wrap items-center gap-4">
          <EmotionFace emotion={diary.emotion} size={64} />
          <div>
            <div className="font-display text-2xl">{y}년 {Number(m)}월 {Number(d)}일</div>
            <div className="mt-1 flex flex-wrap gap-2 text-sm"><span className="chip">{time}</span><span className="chip">기분 {diary.score}/10</span><span className="chip text-primary">{EMOTIONS[diary.emotion].name}</span></div>
          </div>
        </div>
        {editing ? (
          <div className="mt-6 space-y-3">
            <div className="flex flex-wrap gap-1">
              {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                <button key={n} onClick={() => setScore(n)} className={`h-10 w-10 rounded-full border-2 font-display text-sm ${score === n ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background"}`}>{n}</button>
              ))}
            </div>
            <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={8} className="w-full rounded-2xl border-2 border-input bg-background p-4 text-lg leading-8 outline-none focus:border-ring" />
            {err && <p className="text-sm text-destructive">{err}</p>}
            <div className="flex gap-2">
              <button
                disabled={busy}
                onClick={handleSaveEdit}
                className="rounded-2xl bg-primary px-5 py-2.5 font-display text-primary-foreground shadow-pop transition hover:-translate-y-0.5 disabled:opacity-50"
              >{busy ? "저장 중…" : "저장하기"}</button>
              <button onClick={() => { setEditing(false); setErr(null); }} className="rounded-2xl border-2 border-border bg-background px-5 py-2.5 font-display hover:bg-muted">취소</button>
            </div>
            <p className="text-xs text-muted-foreground">수정해도 네잎클로버나 연속 작성 보상은 다시 지급되지 않아요.</p>
          </div>
        ) : (
          <>
            <p className="mt-6 whitespace-pre-wrap break-words text-lg leading-8">{diary.text}</p>
            {err && <p className="mt-3 text-sm text-destructive">{err}</p>}
          </>
        )}
        <h3 className="mt-8 border-t border-border pt-6 text-lg">캘린더에 남길 키워드</h3>
        <div className="mt-3 flex flex-wrap gap-2">
          {diary.keywords.slice(0, 3).map((k) => {
            const on = diary.selectedKeywords.includes(k);
            if (!isToday)
              return (
                <span
                  key={k}
                  className={`rounded-full border-2 px-4 py-1.5 text-base ${
                    on
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-secondary/80 text-secondary-foreground"
                  }`}
                >
                  {on ? `✓ #${k}` : `#${k}`}
                </span>
              );
            return (
              <button
                key={k}
                type="button"
                onClick={() => handleToggleKeyword(k)}
                aria-pressed={on}
                className={`h-10 rounded-full border-2 px-4 text-base transition ${
                  on
                    ? "border-primary bg-primary text-primary-foreground shadow-soft"
                    : "border-border bg-secondary/80 text-secondary-foreground hover:bg-secondary"
                }`}
              >
                {on ? `✓ #${k}` : `#${k}`}
              </button>
            );
          })}
        </div>
        {keywordNotice && (
          <p className="mt-2 text-xs text-muted-foreground" role="status">
            {keywordNotice}
          </p>
        )}
        <div className="mt-8 flex flex-wrap gap-3">
          <Link to="/calendar" className="grow rounded-2xl bg-primary px-5 py-3 text-center font-display text-primary-foreground shadow-pop transition hover:-translate-y-0.5">📅 캘린더로 돌아가기</Link>
          {isToday && !editing && (
            <>
              <button onClick={() => { setDraft(diary.text); setScore(diary.score); setEditing(true); }} className="rounded-2xl border-2 border-border bg-background px-5 py-3 font-display hover:bg-muted">📝 일기 수정</button>
              <button
                disabled={busy}
                onClick={handleDelete}
                className="rounded-2xl border-2 border-border bg-background px-5 py-3 font-display text-destructive hover:bg-destructive/10 disabled:opacity-50"
              >
                🗑️ 일기 삭제
              </button>
            </>
          )}
        </div>
      </article>
    </div>
  );
}
