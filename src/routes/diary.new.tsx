import { createFileRoute, Navigate, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { Btn, EmotionFace, Modal, PinGate, TopBar } from "@/components/ui-kit";
import { activeAnalyzer, type AnalysisResult } from "@/lib/ai/analyzer";
import { furnitureById, type Reward } from "@/lib/catalog";
import {
  diaryClient,
  validateRepresentativeKeyword,
  type DiaryClient,
  type DiaryFailureReason,
} from "@/lib/diary/client";
import { EMOTIONS } from "@/lib/emotions";
import { dateKey, useStore, type AddDiaryResult, type Diary } from "@/lib/store";
import { isSupabaseConfigured } from "@/lib/supabase";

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
  r.kind === "clover"
    ? `🍀 클로버 ${r.amount}개`
    : r.kind === "ticket"
      ? `🎟️ 테마 교환권 ${r.amount}장`
      : r.kind === "furniture"
        ? `${furnitureById(r.id)?.emoji ?? ""} ${furnitureById(r.id)?.name ?? ""}`
        : "";

export function generateDiaryRequestId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/** Picks the first valid non-empty AI keyword as the single default representative keyword. */
export function pickDefaultRepresentativeKeyword(keywords: readonly string[]): string[] {
  if (!Array.isArray(keywords)) return [];
  const first = keywords.find((k) => typeof k === "string" && k.trim().length > 0);
  return first ? [first.trim()] : [];
}

/** Single-select representative keyword handler: selects exactly 1 keyword belonging to AI keywords. */
export function selectSingleRepresentativeKeyword(
  keywords: readonly string[],
  candidate: string,
): string[] {
  const picked = typeof candidate === "string" ? candidate.trim() : "";
  if (!picked || !Array.isArray(keywords)) return [];
  const valid = keywords.map((k) => (typeof k === "string" ? k.trim() : "")).filter(Boolean);
  return valid.includes(picked) ? [picked] : [];
}

export const CUSTOM_KEYWORD_MAX_LENGTH = 12;
export const DIARY_MAX_KEYWORDS = 5;

export type NormalizeCustomKeywordResult =
  | { ok: true; keyword: string }
  | { ok: false; message: string };

/**
 * Normalizes a user-typed custom keyword:
 * - Strips leading '#' characters and collapses internal whitespace
 * - Rejects empty strings or keywords exceeding 12 characters
 */
export function normalizeCustomKeyword(rawInput: string): NormalizeCustomKeywordResult {
  const raw = typeof rawInput === "string" ? rawInput : "";
  const cleaned = raw.trim().replace(/^#+/, "").replace(/\s+/g, " ").trim();
  if (!cleaned) {
    return { ok: false, message: "추가할 키워드를 입력해 주세요." };
  }
  if (Array.from(cleaned).length > CUSTOM_KEYWORD_MAX_LENGTH) {
    return { ok: false, message: `키워드는 최대 ${CUSTOM_KEYWORD_MAX_LENGTH}자까지 입력할 수 있어요.` };
  }
  return { ok: true, keyword: cleaned };
}

export type AddCustomKeywordResult =
  | {
      ok: true;
      keyword: string;
      keywords: string[];
      selectedKeywords: [string];
      alreadyExisted: boolean;
    }
  | { ok: false; message: string };

/**
 * Adds a user-typed custom keyword to the candidate keywords list (respecting the DB max of 5 keywords)
 * and automatically selects it as the single representative keyword (`selectedKeywords: [keyword]`).
 * If the normalized keyword already exists in the candidate list, prevents duplicate chips and selects it.
 */
export function addCustomKeywordToCandidates(
  existingKeywords: readonly string[],
  rawInput: string,
  maxKeywords: number = DIARY_MAX_KEYWORDS,
): AddCustomKeywordResult {
  const norm = normalizeCustomKeyword(rawInput);
  if (!norm.ok) return norm;

  const normalizedExisting: string[] = [];
  if (Array.isArray(existingKeywords)) {
    for (const item of existingKeywords) {
      if (typeof item === "string") {
        const trimmed = item.replace(/^#+/, "").replace(/\s+/g, " ").trim();
        if (trimmed && !normalizedExisting.includes(trimmed)) {
          normalizedExisting.push(trimmed);
        }
      }
    }
  }

  const safeMax = Math.max(1, Math.min(DIARY_MAX_KEYWORDS, Math.floor(maxKeywords)));
  if (normalizedExisting.includes(norm.keyword)) {
    return {
      ok: true,
      keyword: norm.keyword,
      keywords: normalizedExisting.slice(0, safeMax),
      selectedKeywords: [norm.keyword],
      alreadyExisted: true,
    };
  }

  const nextKeywords =
    normalizedExisting.length >= safeMax
      ? [...normalizedExisting.slice(0, safeMax - 1), norm.keyword]
      : [...normalizedExisting, norm.keyword];

  return {
    ok: true,
    keyword: norm.keyword,
    keywords: nextKeywords,
    selectedKeywords: [norm.keyword],
    alreadyExisted: false,
  };
}

export interface DiaryDraftPayload {
  date: string;
  score: number;
  text: string;
  emotion: AnalysisResult["emotion"];
  keywords: string[];
  selectedKeywords: string[];
  summary: string;
  analysisSource: AnalysisResult["source"];
}

export interface PendingDiaryRequest {
  id: string;
  /** Exact normalized payload sent with `id`; preserved immutably while outcome is uncertain. */
  payload: DiaryDraftPayload;
  status: "uncertain";
  /** KST date when the request was initiated. */
  date: string;
  /** Authenticated session owner when the request was initiated (null for guest/local). */
  ownerId: string | null;
}

/**
 * Failure reasons where the server/client definitely rejected the request BEFORE committing a diary row.
 * For all other reasons (e.g. network drop / lost response `"error"`), the outcome is uncertain and
 * the original UUID + payload MUST be preserved for idempotent retry.
 */
const DEFINITE_CREATE_FAILURE_REASONS = new Set<DiaryFailureReason>([
  "not_connected",
  "unauthorized",
  "past_date",
  "invalid_keyword",
  "invalid",
]);

export function isDefiniteCreateFailure(reason: DiaryFailureReason): boolean {
  return DEFINITE_CREATE_FAILURE_REASONS.has(reason);
}

/** Checks whether an uncertain pending request still belongs to the active KST date and user session. */
export function isPendingRequestApplicable(
  pending: PendingDiaryRequest | null,
  currentDate: string,
  currentOwnerId: string | null,
): pending is PendingDiaryRequest {
  if (!pending || pending.status !== "uncertain") return false;
  return pending.date === currentDate && pending.ownerId === currentOwnerId;
}

export interface DiarySaveDisplayResult {
  diary: Diary;
  earned: number;
  rewards: { days: number; rewards: Reward[] }[];
  ticketRewards: { count: number; tickets: number }[];
  hasReward: boolean;
}

/** Formats completion modal copy distinguishing first-of-day rewarded entries from extra entries. */
export function getDiaryCompletionCopy(res: DiarySaveDisplayResult): {
  title: string;
  subtitle: string | null;
  showCloverChip: boolean;
} {
  if (res.hasReward) {
    return {
      title: "일기를 저장했어요!",
      subtitle: null,
      showCloverChip: res.earned > 0,
    };
  }
  return {
    title: "오늘의 마음이 하나 더 기록되었어요!",
    subtitle: "오늘의 일기 작성 보상은 이미 받았어요.",
    showCloverChip: false,
  };
}

export type SubmitPersonalDiaryOutcome =
  | { ok: true; data: DiarySaveDisplayResult; nextPending: null }
  | {
      ok: false;
      reason: DiaryFailureReason;
      uncertain: boolean;
      message: string;
      nextPending: PendingDiaryRequest | null;
    };

/**
 * Pure-boundary submission orchestrator shared by NewDiary and unit tests:
 * - If an uncertain pending request exists (for the same KST date & owner), ALWAYS retries with the
 *   exact original UUID (`p_id`) and original payload — never discards it or mints a new UUID.
 * - On definite pre-commit rejection (`invalid`, `invalid_keyword`, `past_date`, `unauthorized`, `not_connected`),
 *   clears `nextPending` to `null` so the user can freely edit and start a new request.
 * - On uncertain failure (e.g. network drop / lost response `"error"`), preserves `nextPending` with
 *   `status: "uncertain"` and never falls back to direct INSERT or local success.
 * - Uses server-authoritative reward results when connected without double-granting.
 */
export async function submitPersonalDiary(params: {
  draft: DiaryDraftPayload;
  pending: PendingDiaryRequest | null;
  client: DiaryClient;
  addDiaryLocal: (input: Omit<Diary, "id" | "createdAt"> & { id?: string; createdAt?: number }) => AddDiaryResult;
  ownerId?: string | null;
  todayKst?: string;
  idFactory?: () => string;
}): Promise<SubmitPersonalDiaryOutcome> {
  const {
    draft,
    pending,
    client,
    addDiaryLocal,
    ownerId = null,
    todayKst = dateKey(),
    idFactory = generateDiaryRequestId,
  } = params;

  const activePending = isPendingRequestApplicable(pending, todayKst, ownerId) ? pending : null;

  let requestId: string;
  let normalizedDraft: DiaryDraftPayload;

  if (activePending) {
    // Uncertain request in progress: strictly reuse original UUID and original payload (prevents duplicate A + B)
    requestId = activePending.id;
    normalizedDraft = activePending.payload;
  } else {
    if (draft.date !== todayKst) {
      return {
        ok: false,
        reason: "past_date",
        uncertain: false,
        message:
          "날짜가 변경되어 이전 날짜에는 일기를 저장할 수 없어요. 작성 중인 내용은 유지되니 오늘 날짜로 다시 확인해 주세요.",
        nextPending: null,
      };
    }

    const trimmedText = draft.text.trim();
    if (!trimmedText) {
      return {
        ok: false,
        reason: "invalid",
        uncertain: false,
        message: "일기 내용을 입력해 주세요.",
        nextPending: null,
      };
    }

    const kwCheck = validateRepresentativeKeyword(draft.keywords, draft.selectedKeywords);
    if (!kwCheck.ok) {
      return {
        ok: false,
        reason: "invalid_keyword",
        uncertain: false,
        message: kwCheck.message,
        nextPending: null,
      };
    }

    normalizedDraft = {
      ...draft,
      text: trimmedText,
      keywords: draft.keywords.map((k) => k.trim()),
      selectedKeywords: [kwCheck.keyword],
    };
    requestId = idFactory();
  }

  if (client.connected) {
    const dbRes = await client.createDiary({
      id: requestId,
      date: normalizedDraft.date,
      score: normalizedDraft.score,
      text: normalizedDraft.text,
      emotion: normalizedDraft.emotion,
      keywords: normalizedDraft.keywords,
      selectedKeywords: normalizedDraft.selectedKeywords,
      summary: normalizedDraft.summary,
      analysisSource: normalizedDraft.analysisSource,
    });

    if (!dbRes.ok) {
      // Only clear pending when this was the FIRST attempt (`!activePending`) and the server definitely rejected it before commit.
      // If `activePending` was already uncertain, NEVER discard it on a subsequent error (e.g. expired session / unauthorized).
      if (!activePending && isDefiniteCreateFailure(dbRes.reason)) {
        return {
          ok: false,
          reason: dbRes.reason,
          uncertain: false,
          message: dbRes.message,
          nextPending: null,
        };
      }
      const nextPending: PendingDiaryRequest = activePending ?? {
        id: requestId,
        payload: normalizedDraft,
        status: "uncertain",
        date: normalizedDraft.date,
        ownerId,
      };
      const message =
        activePending && dbRes.reason === "unauthorized"
          ? "로그인 세션이 만료되어 이전 저장 요청의 결과를 확인하지 못했어요. 다시 로그인한 뒤 같은 요청을 다시 시도하거나 캘린더에서 저장 여부를 확인해 주세요."
          : dbRes.message;
      return {
        ok: false,
        reason: dbRes.reason,
        uncertain: true,
        message,
        nextPending,
      };
    }

    // Reconcile idempotently with store (consumes settledServerDiaryResults without double-granting)
    const settled = addDiaryLocal({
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

    const serverReward = dbRes.data.reward;
    const earned = serverReward ? serverReward.earned : settled.earned;
    const rewards = serverReward ? serverReward.rewards : settled.rewards;
    const ticketRewards = serverReward ? serverReward.ticketRewards : (settled.ticketRewards ?? []);
    const hasReward =
      (serverReward ? serverReward.firstOfDay : false) ||
      earned > 0 ||
      rewards.length > 0 ||
      ticketRewards.length > 0;

    return {
      ok: true,
      data: {
        diary: dbRes.data,
        earned,
        rewards,
        ticketRewards,
        hasReward,
      },
      nextPending: null,
    };
  }

  const localRes = addDiaryLocal({
    id: requestId,
    date: normalizedDraft.date,
    score: normalizedDraft.score,
    text: normalizedDraft.text,
    emotion: normalizedDraft.emotion,
    keywords: normalizedDraft.keywords,
    selectedKeywords: normalizedDraft.selectedKeywords,
    summary: normalizedDraft.summary,
    analysisSource: normalizedDraft.analysisSource,
  });

  const ticketRewards = localRes.ticketRewards ?? [];
  const hasReward = localRes.earned > 0 || localRes.rewards.length > 0 || ticketRewards.length > 0;

  return {
    ok: true,
    data: {
      diary: localRes.diary,
      earned: localRes.earned,
      rewards: localRes.rewards,
      ticketRewards,
      hasReward,
    },
    nextPending: null,
  };
}

function NewDiary() {
  const nav = useNavigate();
  const { score } = Route.useSearch();
  const addDiary = useStore((s) => s.addDiary);
  const diaryOwnerId = useStore((s) => s.diaryOwnerId) ?? null;
  // Lock the KST date when this writing session started so a midnight rollover never silently saves under the wrong date
  const [startedDate] = useState(() => dateKey());
  const date = startedDate;

  const [text, setText] = useState("");
  const [analysis, setAnalysis] = useState<AnalysisResult | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [customKeywordInput, setCustomKeywordInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pendingRequest, setPendingRequest] = useState<PendingDiaryRequest | null>(null);
  const [result, setResult] = useState<DiarySaveDisplayResult | null>(null);

  const pendingRequestRef = useRef<PendingDiaryRequest | null>(null);
  const savingRef = useRef(false);

  // Clear stale uncertain request if KST date rolls over or authenticated account changes
  useEffect(() => {
    if (
      pendingRequestRef.current &&
      !isPendingRequestApplicable(pendingRequestRef.current, date, diaryOwnerId)
    ) {
      pendingRequestRef.current = null;
      setPendingRequest(null);
      setErrorMsg(null);
    }
  }, [date, diaryOwnerId]);

  if (!score) return <Navigate to="/diary/mood" replace />;

  const isUncertain = isPendingRequestApplicable(pendingRequest, date, diaryOwnerId);
  const validKeywords = analysis
    ? analysis.keywords.map((k) => (typeof k === "string" ? k.trim() : "")).filter(Boolean)
    : [];
  const kwValidation = analysis
    ? validateRepresentativeKeyword(validKeywords, selected)
    : null;
  const canSave = Boolean((isUncertain || (analysis && kwValidation?.ok)) && !saving);

  const analyze = async () => {
    if (loading || saving || isUncertain || !text.trim()) return;
    setErrorMsg(null);
    setCustomKeywordInput("");
    setLoading(true);
    try {
      const r = await activeAnalyzer.analyze(text, score);
      const cleanedKeywords = Array.isArray(r.keywords)
        ? r.keywords.map((k) => (typeof k === "string" ? k.trim() : "")).filter(Boolean)
        : [];
      if (cleanedKeywords.length === 0) {
        setAnalysis(null);
        setSelected([]);
        setErrorMsg("대표 키워드를 추출하지 못했어요. 내용을 조금 더 적거나 다시 분석해 주세요.");
        return;
      }
      setAnalysis({ ...r, keywords: cleanedKeywords });
      setSelected(pickDefaultRepresentativeKeyword(cleanedKeywords));
    } catch {
      setAnalysis(null);
      setSelected([]);
      setErrorMsg("일기 분석 중 문제가 발생했어요. 다시 분석하기를 눌러 주세요.");
    } finally {
      setLoading(false);
    }
  };

  const handleAddCustomKeyword = () => {
    if (!analysis || saving || isUncertain) return;
    const outcome = addCustomKeywordToCandidates(validKeywords, customKeywordInput);
    if (!outcome.ok) {
      setErrorMsg(outcome.message);
      return;
    }
    setErrorMsg(null);
    setAnalysis({ ...analysis, keywords: outcome.keywords });
    setSelected(outcome.selectedKeywords);
    setCustomKeywordInput("");
  };

  const save = async () => {
    if (savingRef.current || saving) return;
    const liveToday = dateKey();
    const activePending = isPendingRequestApplicable(pendingRequestRef.current, liveToday, diaryOwnerId)
      ? pendingRequestRef.current
      : null;
    if (!activePending && !analysis) return;

    setErrorMsg(null);

    if (!activePending) {
      const check = validateRepresentativeKeyword(validKeywords, selected);
      if (!check.ok) {
        setErrorMsg(check.message);
        return;
      }
    }

    savingRef.current = true;
    setSaving(true);
    try {
      const draft: DiaryDraftPayload = activePending
        ? activePending.payload
        : {
            date,
            score,
            text,
            emotion: analysis!.emotion,
            keywords: validKeywords,
            selectedKeywords: selected,
            summary: analysis!.summary,
            analysisSource: analysis!.source,
          };

      const outcome = await submitPersonalDiary({
        draft,
        pending: activePending,
        client: diaryClient,
        addDiaryLocal: addDiary,
        ownerId: diaryOwnerId,
        todayKst: liveToday,
      });

      pendingRequestRef.current = outcome.nextPending;
      setPendingRequest(outcome.nextPending);
      if (!outcome.ok) {
        setErrorMsg(outcome.message);
        return;
      }
      setResult(outcome.data);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const completionCopy = result ? getDiaryCompletionCopy(result) : null;

  return (
    <div className="min-h-screen bg-dots px-4 pb-16 pt-28">
      <TopBar title="일기 쓰기" />
      <section className="panel mx-auto max-w-2xl p-5 animate-float-up sm:p-8" aria-label="일기 작성">
        <div className="mb-5 flex justify-center gap-2 text-xs" aria-label="작성 단계">
          <span className="chip text-muted-foreground">① 기분 {score}점</span>
          <span className={`chip ${!analysis ? "border-primary text-primary" : "text-muted-foreground"}`}>② 일기</span>
          <span className={`chip ${analysis ? "border-primary text-primary" : "text-muted-foreground"}`}>③ 키워드</span>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-display text-lg">📔 오늘 · {Number(date.slice(5, 7))}월 {Number(date.slice(8))}일</span>
          <span className="text-sm text-muted-foreground">오늘의 마음을 자유롭게 기록해요.</span>
        </div>

        <textarea
          value={text}
          disabled={saving || isUncertain}
          onChange={(e) => {
            if (isUncertain) return;
            setText(e.target.value);
            setAnalysis(null);
            setSelected([]);
            setCustomKeywordInput("");
            setErrorMsg(null);
          }}
          placeholder="오늘 있었던 일, 솔직한 마음을 적어보세요…"
          aria-label="나의 일기 내용"
          className="mt-5 min-h-72 w-full resize-none rounded-2xl border-2 border-input bg-background p-4 text-lg leading-8 outline-none focus:border-ring disabled:opacity-60 sm:min-h-80"
        />

        {isUncertain && (
          <div className="mt-3 rounded-2xl border-2 border-border bg-butter/80 px-4 py-3 text-sm" role="status">
            <p className="font-display text-foreground">
              이전 저장 요청의 처리 결과를 아직 확인하지 못했어요.
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              중복 저장을 방지하기 위해 현재 작성 내용과 대표 키워드가 잠겨 있어요. 아래 버튼으로 같은 요청을 다시 시도해 주세요.
            </p>
          </div>
        )}

        {errorMsg && (
          <p className="mt-3 rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive" role="alert">
            {errorMsg}
          </p>
        )}

        {!analysis ? (
          <Btn className="mt-5 h-12 w-full text-lg" disabled={!text.trim() || loading || saving || isUncertain} onClick={analyze}>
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
                <span className="chip ml-auto text-xs text-muted-foreground">샘플 분석 (대체 분석)</span>
              )}
            </div>
            {isSupabaseConfigured && analysis.source === "sample" && (
              <p className="mt-3 rounded-2xl border border-border bg-butter/70 px-3.5 py-2.5 text-xs text-foreground/85" role="status">
                AI 분석 서버와 연결되지 않아 대체(샘플) 분석 결과를 표시하고 있어요. 그대로 저장하거나 내용을 다듬어 다시 분석할 수 있어요.
              </p>
            )}
            <h3 className="mt-5 text-lg">캘린더에 남길 대표 키워드</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              오늘의 일기를 대표하는 키워드 1개를 선택해 주세요.
            </p>
            <div className="mt-3 flex flex-wrap gap-2" role="radiogroup" aria-label="대표 키워드 선택">
              {validKeywords.map((k) => {
                const on = selected.length === 1 && selected[0] === k;
                return (
                  <button
                    key={k}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    disabled={saving || isUncertain}
                    onClick={() => {
                      if (isUncertain) return;
                      setErrorMsg(null);
                      setSelected(selectSingleRepresentativeKeyword(validKeywords, k));
                    }}
                    className={`h-10 rounded-full border-2 px-4 text-base transition disabled:opacity-60 ${
                      on
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-background hover:bg-muted"
                    }`}
                  >
                    {on && "✓ "}#{k}
                  </button>
                );
              })}
            </div>
            <div className="mt-3 flex items-center gap-2">
              <div className="relative flex-1">
                <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 font-display text-sm text-muted-foreground">
                  #
                </span>
                <input
                  type="text"
                  value={customKeywordInput}
                  maxLength={CUSTOM_KEYWORD_MAX_LENGTH + 1}
                  disabled={saving || isUncertain}
                  onChange={(e) => setCustomKeywordInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      handleAddCustomKeyword();
                    }
                  }}
                  placeholder="직접 키워드 입력 (최대 12자)"
                  aria-label="직접 키워드 입력"
                  className="h-10 w-full rounded-full border-2 border-input bg-background pl-8 pr-4 text-sm outline-none transition focus:border-primary disabled:opacity-60"
                />
              </div>
              <button
                type="button"
                disabled={saving || isUncertain || !customKeywordInput.replace(/^#+/, "").trim()}
                onClick={handleAddCustomKeyword}
                className="h-10 shrink-0 rounded-full border-2 border-primary/40 bg-primary/10 px-4 font-display text-sm text-primary transition hover:bg-primary hover:text-primary-foreground disabled:opacity-50"
              >
                + 추가
              </button>
            </div>
            <Btn className="mt-6 h-12 w-full text-lg" disabled={!canSave} onClick={save}>
              {saving
                ? "저장 중…"
                : isUncertain
                  ? "🔄 같은 요청 다시 시도하기"
                  : "💾 일기 저장하기"}
            </Btn>
          </div>
        )}
      </section>

      <Modal open={!!result} onClose={() => result && nav({ to: "/diary/$id", params: { id: result.diary.id } })}>
        {result && completionCopy && (
          <div className="text-center">
            <div className="text-5xl animate-wiggle">
              {result.rewards.length || result.ticketRewards.length ? "🎁" : "🍀"}
            </div>
            <h2 className="mt-2 font-display text-2xl">{completionCopy.title}</h2>
            {completionCopy.showCloverChip && (
              <p className="mt-3">
                <span className="chip text-primary">🍀 클로버 +{result.earned}</span>
              </p>
            )}
            {completionCopy.subtitle && (
              <p className="mt-3 text-sm text-muted-foreground">{completionCopy.subtitle}</p>
            )}
            {result.rewards.map((r) => (
              <div key={r.days} className="mt-4 rounded-2xl border-2 border-border bg-accent/40 p-4">
                <div className="font-display">🔥 {r.days}일 연속 작성 마일스톤 보상!</div>
                <div className="mt-1 text-sm">{r.rewards.map(rewardText).join(" · ")}</div>
              </div>
            ))}
            {result.ticketRewards.map((t) => (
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
