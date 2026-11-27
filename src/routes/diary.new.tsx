import { createFileRoute, Navigate, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { Btn, EmotionFace, Modal, PinGate, TopBar } from "@/components/ui-kit";
import { activeAnalyzer, type AnalysisResult } from "@/lib/ai/analyzer";
import { furnitureById, type Reward } from "@/lib/catalog";
import { diaryClient } from "@/lib/diary/client";
import { EMOTIONS } from "@/lib/emotions";
import { dateKey, useStore, type Diary } from "@/lib/store";

export const Route = createFileRoute("/diary/new")({
  validateSearch: (s: Record<string, unknown>): { score?: number } => {
    const n = Number(s["score"]);
    return Number.isInteger(n) && n >= 1 && n <= 10 ? { score: n } : {};
  },
  head: () => ({
    meta: [
      { title: "일기 쓰기 — 웹피엔딩" },
      { name: "description", content: "오늘 하루를 솔직하게 적어보세요." },
      { property: "og:title", content: "일기 쓰기 — 웹피엔딩" },
      { property: "og:description", content: "감정과 키워드로 기록하는 오늘." },
    ],
  }),
  component: () => <PinGate><NewDiary /></PinGate>,
});

const rewardText = (r: Reward) =>
  r.kind === "clover" ? `🍀 클로버 ${r.amount}개` : r.kind === "ticket" ? `🎟️ 테마 교환권 ${r.amount}장` : r.kind === "furniture" ? `${furnitureById(r.id)?.emoji ?? ""} ${furnitureById(r.id)?.name ?? ""}` : "";

function NewDiary() {
  const nav = useNavigate();
  const { score } = Route.useSearch();
  const diaries = useStore((s) => s.diaries);
  const addDiary = useStore((s) => s.addDiary);
  const date = dateKey(); // diaries can only be written for today (KST)
  const todayCount = diaries.filter((d) => d.date === date).length;

  const [text, setText] = useState("");
  const [analysis, setAnalysis] = useState<AnalysisResult | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [keywordNotice, setKeywordNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<{
    diary: Diary;
    earned: number;
    rewards: { days: number; rewards: Reward[] }[];
    ticketRewards?: { count: number; tickets: number }[];
  } | null>(null);

  if (!score) return <Navigate to="/diary/mood" replace />;

  const analyze = async () => {
    setErrorMsg(null);
    setKeywordNotice(null);
    setLoading(true);
    const r = await activeAnalyzer.analyze(text, score);
    const candidateKeywords = r.keywords.slice(0, 3);
    setAnalysis({ ...r, keywords: candidateKeywords });
    setSelected(candidateKeywords.slice(0, 1));
    setLoading(false);
  };

  const toggleKeyword = (k: string) => {
    const on = selected.includes(k);
    if (on) {
      if (selected.length <= 1) {
        setKeywordNotice("최소 1개 이상의 키워드를 선택해야 해요.");
        return;
      }
      setKeywordNotice(null);
      setSelected(selected.filter((x) => x !== k));
      return;
    }
    setKeywordNotice(null);
    setSelected([...selected, k]);
  };

  const save = async () => {
    if (!analysis || saving) return;
    setErrorMsg(null);

    if (selected.length === 0) {
      setErrorMsg("최소 1개 이상의 키워드를 선택해야 해요.");
      return;
    }

    if (diaryClient.connected) {
      setSaving(true);
      const dbRes = await diaryClient.createDiary({
        date,
        score,
        text,
        emotion: analysis.emotion,
        keywords: analysis.keywords,
        selectedKeywords: selected,
        summary: analysis.summary,
        analysisSource: analysis.source,
      });
      setSaving(false);

      if (!dbRes.ok) {
        setErrorMsg(dbRes.message);
        return;
      }

      const res = addDiary({
        id: dbRes.data.id,
        createdAt: dbRes.data.createdAt,
        date: dbRes.data.date,
        score: dbRes.data.score,
        text: dbRes.data.text,
        emotion: dbRes.data.emotion,
        keywords: dbRes.data.keywords,
        selectedKeywords: dbRes.data.selectedKeywords,
        summary: dbRes.data.summary,
        analysisSource: dbRes.data.analysisSource,
      });
      setResult(res);
      return;
    }

    const res = addDiary({
      date,
      score,
      text,
      emotion: analysis.emotion,
      keywords: analysis.keywords,
      selectedKeywords: selected,
      summary: analysis.summary,
      analysisSource: analysis.source,
    });
    setResult(res);
  };

  return (
    <div className="min-h-screen bg-dots px-4 pb-16 pt-28">
      <TopBar title="일기 쓰기" />
      <section className="panel mx-auto max-w-2xl p-5 animate-float-up sm:p-8" aria-label="일기 작성">
        <div className="mb-5 flex justify-center gap-2 text-xs" aria-label="작성 단계"><span className="chip text-muted-foreground">① 기분 {score}점</span><span className={`chip ${!analysis ? "border-primary text-primary" : "text-muted-foreground"}`}>② 일기</span><span className={`chip ${analysis ? "border-primary text-primary" : "text-muted-foreground"}`}>③ 키워드</span></div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-display text-lg">📔 오늘 · {Number(date.slice(5, 7))}월 {Number(date.slice(8))}일</span>
          <span className="text-sm text-muted-foreground">
            {todayCount > 0 ? `오늘 ${todayCount + 1}번째 일기를 기록해요` : "오늘의 마음을 자유롭게 기록해요"}
          </span>
        </div>

        <textarea
          value={text}
          onChange={(e) => { setText(e.target.value); setAnalysis(null); setErrorMsg(null); }}
          placeholder="오늘 있었던 일, 솔직한 마음을 적어보세요…"
          aria-label="나의 일기 내용"
          className="mt-5 min-h-72 w-full resize-none rounded-2xl border-2 border-input bg-background p-4 text-lg leading-8 outline-none focus:border-ring sm:min-h-80"
        />

        {errorMsg && (
          <p className="mt-3 rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive" role="alert">
            {errorMsg}
          </p>
        )}

        {!analysis ? (
          <Btn className="mt-5 h-12 w-full text-lg" disabled={!text.trim() || loading} onClick={analyze}>
            {loading ? "분석 중…" : "✨ 감정·키워드 분석하기"}
          </Btn>
        ) : (
          <div className="mt-8 border-t border-border pt-6 animate-float-up">
            <div className="flex items-center gap-3">
              <EmotionFace emotion={analysis.emotion} size={52} />
              <div className="font-display text-lg">{EMOTIONS[analysis.emotion].name}</div>
              {analysis.source === "gemini" ? (
                <span className="chip ml-auto text-xs text-primary">✨ Gemini AI 분석</span>
              ) : (
                <span className="chip ml-auto text-xs text-muted-foreground">샘플 분석 (폴백)</span>
              )}
            </div>
            <h3 className="mt-5 text-lg">캘린더에 남길 키워드</h3>
            <div className="mt-3 flex flex-wrap gap-2">
              {analysis.keywords.slice(0, 3).map((k) => {
                const on = selected.includes(k);
                return (
                  <button
                    key={k}
                    type="button"
                    onClick={() => toggleKeyword(k)}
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
            <Btn className="mt-6 h-12 w-full text-lg" disabled={saving || selected.length === 0} onClick={save}>
              {saving ? "저장 중…" : "💾 일기 저장하기"}
            </Btn>
          </div>
        )}
      </section>

      <Modal open={!!result} onClose={() => result && nav({ to: "/calendar" })}>
        {result && (
          <div className="text-center">
            <div className="text-5xl animate-wiggle">{result.rewards.length || result.ticketRewards?.length ? "🎁" : result.earned > 0 ? "🍀" : "📔"}</div>
            <h2 className="mt-2 font-display text-2xl">일기를 저장했어요!</h2>
            {result.earned > 0 ? (
              <p className="mt-3"><span className="chip text-primary">🍀 클로버 +{result.earned}</span></p>
            ) : (
              <p className="mt-3 text-sm text-muted-foreground">
                오늘의 추가 일기가 기록되었어요.<br />
                (일기 작성 보상은 하루 첫 번째 일기에만 지급돼요)
              </p>
            )}
            {result.rewards.map((r) => (
              <div key={r.days} className="mt-4 rounded-2xl border-2 border-border bg-accent/40 p-4">
                <div className="font-display">🔥 {r.days}일 연속 작성 마일스톤 보상!</div>
                <div className="mt-1 text-sm">{r.rewards.map(rewardText).join(" · ")}</div>
              </div>
            ))}
            {result.ticketRewards?.map((t) => (
              <div key={t.count} className="mt-3 rounded-2xl border-2 border-border bg-butter p-4">
                <div className="font-display">🎟️ 누적 {t.count}일 일기 작성 달성!</div>
                <div className="mt-1 text-sm">테마 교환권 +{t.tickets}장</div>
              </div>
            ))}
            <div className="mt-6 flex gap-2">
              <Btn variant="soft" className="flex-1" onClick={() => nav({ to: "/calendar" })}>📅 캘린더로 가기</Btn>
              <Btn className="flex-1" onClick={() => nav({ to: "/diary/$id", params: { id: result.diary.id } })}>일기 보기</Btn>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
