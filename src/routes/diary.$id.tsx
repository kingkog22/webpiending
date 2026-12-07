import { createFileRoute, Link, useBlocker, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { EmotionFace, Modal, PinGate, TopBar } from "@/components/ui-kit";
import { activeAnalyzer, type AnalysisResult, type DiaryAnalyzer } from "@/lib/ai/analyzer";
import {
  diaryClient,
  getRepresentativeKeyword,
  validateRepresentativeKeyword,
  type DiaryClient,
} from "@/lib/diary/client";
import { EMOTIONS } from "@/lib/emotions";
import { dateKey, useStore, type Diary, type LocalDiaryUpdatePatch } from "@/lib/store";
import { isSupabaseConfigured } from "@/lib/supabase";
import {
  addCustomKeywordToCandidates,
  CUSTOM_KEYWORD_MAX_LENGTH,
  selectSingleRepresentativeKeyword,
} from "@/routes/diary.new";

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

export const DIARY_DELETE_CONFIRM_MESSAGE =
  "이 일기를 삭제할까요? 삭제한 일기는 복구할 수 없어요.";

/** Returns true only when `diaryDate` matches the current KST date (`todayKst`). */
export function isDiaryEditableToday(diaryDate: string, todayKst: string = dateKey()): boolean {
  return diaryDate === todayKst;
}

/** Builds the calendar return URL carrying the diary's KST date query parameter. */
export function buildCalendarReturnHref(diaryDate: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(diaryDate) ? `/calendar?date=${diaryDate}` : "/calendar";
}

export type LoadDiaryByIdResult =
  | { status: "ready"; diary: Diary }
  | { status: "unauthorized"; message: string }
  | { status: "not_found"; message: string }
  | { status: "error"; message: string };

/** Loads a single diary by unique ID when not yet present in local store (direct URL / refresh). */
export async function loadDiaryById(
  id: string,
  client: DiaryClient,
): Promise<LoadDiaryByIdResult> {
  if (!client.connected) {
    return { status: "not_found", message: "일기를 찾을 수 없어요." };
  }
  const res = await client.getDiaryById(id);
  if (!res.ok) {
    if (res.reason === "unauthorized") {
      return { status: "unauthorized", message: res.message };
    }
    if (res.reason === "not_found") {
      return { status: "not_found", message: res.message };
    }
    return { status: "error", message: res.message };
  }
  if (!res.data) {
    return { status: "not_found", message: "일기를 찾을 수 없어요." };
  }
  return { status: "ready", diary: res.data };
}

export interface EditReanalysisState {
  forText: string;
  forScore: number;
  analysis: AnalysisResult;
  selectedKeyword: string | null;
}

/** Returns true when edited text or mood score differs from the saved diary. */
export function hasDiaryContentChanged(diary: Diary, draftText: string, draftScore: number): boolean {
  return draftText.trim() !== diary.text.trim() || draftScore !== diary.score;
}

/**
 * Returns true when an active diary edit has unsaved changes compared to the persisted diary:
 * - edited body text or mood score
 * - unsaved AI re-analysis result (including newly picked representative keyword)
 * - pending representative keyword different from the persisted representative keyword
 * Entering edit mode without changes, or reverting all edits back to saved values, returns false.
 */
export function hasUnsavedDiaryEdit(params: {
  editing: boolean;
  diary: Diary | null;
  draftText: string;
  draftScore: number;
  reanalysis: EditReanalysisState | null;
  pendingRepresentativeKeyword?: string | null;
}): boolean {
  const { editing, diary, draftText, draftScore, reanalysis, pendingRepresentativeKeyword } = params;
  if (!editing || !diary) return false;
  if (hasDiaryContentChanged(diary, draftText, draftScore)) return true;
  if (reanalysis !== null) return true;
  if (
    pendingRepresentativeKeyword != null &&
    pendingRepresentativeKeyword.trim() !== (getRepresentativeKeyword(diary) ?? "")
  ) {
    return true;
  }
  return false;
}

/** Returns true only when `reanalysis` matches the exact current trimmed text and mood score. */
export function isEditReanalysisValid(
  reanalysis: EditReanalysisState | null,
  draftText: string,
  draftScore: number,
): reanalysis is EditReanalysisState {
  if (!reanalysis) return false;
  return reanalysis.forText === draftText.trim() && reanalysis.forScore === draftScore;
}

export type RunEditReanalysisResult =
  | { ok: true; state: EditReanalysisState }
  | { ok: false; message: string };

export const EDIT_REANALYSIS_AI_FAILED_MESSAGE =
  "AI 분석에 실패했어요. 잠시 후 다시 시도해 주세요. 기존에 저장된 일기와 분석 결과는 그대로 유지돼요.";

/**
 * Runs AI re-analysis for an edited diary without mutating saved data or fabricating keywords.
 * Strengthened Option B:
 * - In connected Supabase environments (`requireRemoteAi = true`), real remote AI success is mandatory;
 *   any remote failure or `sample` fallback is rejected so existing diary & analysis remain untouched.
 * - Only explicit offline dev environments (`requireRemoteAi = false`) permit `sample` re-analysis.
 */
export async function runDiaryEditReanalysis(params: {
  draftText: string;
  draftScore: number;
  analyzer?: DiaryAnalyzer;
  requireRemoteAi?: boolean;
}): Promise<RunEditReanalysisResult> {
  const {
    draftText,
    draftScore,
    analyzer = activeAnalyzer,
    requireRemoteAi = isSupabaseConfigured,
  } = params;
  const trimmed = draftText.trim();
  if (!trimmed) {
    return { ok: false, message: "일기 내용을 입력해 주세요." };
  }
  if (!Number.isInteger(draftScore) || draftScore < 1 || draftScore > 10) {
    return { ok: false, message: "기분 점수는 1~10점 사이여야 해요." };
  }
  try {
    const r = await analyzer.analyze(trimmed, draftScore, { requireRemoteAi });
    if (requireRemoteAi && r.source === "sample") {
      return {
        ok: false,
        message: EDIT_REANALYSIS_AI_FAILED_MESSAGE,
      };
    }
    const cleanedKeywords = Array.isArray(r.keywords)
      ? r.keywords.map((k) => (typeof k === "string" ? k.trim() : "")).filter(Boolean)
      : [];
    if (cleanedKeywords.length === 0) {
      return {
        ok: false,
        message: requireRemoteAi
          ? EDIT_REANALYSIS_AI_FAILED_MESSAGE
          : "대표 키워드를 추출하지 못했어요. 내용을 조금 더 적거나 다시 분석해 주세요.",
      };
    }
    return {
      ok: true,
      state: {
        forText: trimmed,
        forScore: draftScore,
        analysis: { ...r, keywords: cleanedKeywords },
        // Require explicit re-selection of 1 representative keyword from the newly extracted list
        selectedKeyword: null,
      },
    };
  } catch {
    return {
      ok: false,
      message: EDIT_REANALYSIS_AI_FAILED_MESSAGE,
    };
  }
}

export type SaveDiaryEditResult =
  | { ok: true; skipped?: boolean | undefined; diary?: Diary | undefined }
  | { ok: false; message: string };

/**
 * Edits a KST-today diary atomically with mandatory AI re-analysis whenever text or score changed:
 * - Re-validates KST today at invocation time (guards against midnight rollover during editing/re-analysis).
 * - If text and score are unchanged, skips unnecessary AI re-analysis and server writes.
 * - If changed, requires a matching `reanalysis` and 1 valid representative keyword, then submits all
 *   7 fields (`text`, `score`, `emotion`, `keywords`, `selectedKeywords`, `summary`, `analysisSource`)
 *   in a single atomic update request.
 * - Preserves unique ID and original `createdAt`; never creates a new diary or touches rewards/snapshots.
 * - On connected backend, updates local store ONLY after server update succeeds (using server data).
 */
export async function saveDiaryEdit(params: {
  diary: Diary;
  draftText: string;
  draftScore: number;
  reanalysis: EditReanalysisState | null;
  client: DiaryClient;
  updateDiaryLocal: (id: string, patch: LocalDiaryUpdatePatch) => boolean;
  todayKst?: string;
  requireRemoteAi?: boolean;
}): Promise<SaveDiaryEditResult> {
  const {
    diary,
    draftText,
    draftScore,
    reanalysis,
    client,
    updateDiaryLocal,
    todayKst = dateKey(),
    requireRemoteAi = isSupabaseConfigured || client.connected,
  } = params;

  if (!isDiaryEditableToday(diary.date, todayKst)) {
    return { ok: false, message: "오늘 쓴 일기만 수정할 수 있어요." };
  }
  const trimmed = draftText.trim();
  if (!trimmed) {
    return { ok: false, message: "내용을 입력해 주세요." };
  }
  if (!Number.isInteger(draftScore) || draftScore < 1 || draftScore > 10) {
    return { ok: false, message: "기분 점수는 1~10점 사이여야 해요." };
  }

  if (!hasDiaryContentChanged(diary, trimmed, draftScore)) {
    return { ok: true, skipped: true };
  }

  if (!isEditReanalysisValid(reanalysis, trimmed, draftScore)) {
    return {
      ok: false,
      message: "본문이나 기분 점수를 수정했어요. 저장 전에 AI 다시 분석하기를 먼저 실행해 주세요.",
    };
  }

  if (requireRemoteAi && reanalysis.analysis.source === "sample") {
    return {
      ok: false,
      message: EDIT_REANALYSIS_AI_FAILED_MESSAGE,
    };
  }

  const pickedList = reanalysis.selectedKeyword ? [reanalysis.selectedKeyword] : [];
  const kwCheck = validateRepresentativeKeyword(reanalysis.analysis.keywords, pickedList);
  if (!kwCheck.ok) {
    return { ok: false, message: kwCheck.message };
  }

  const normalizedKeywords = reanalysis.analysis.keywords.map((k) => k.trim());
  const fullPatch: LocalDiaryUpdatePatch = {
    text: trimmed,
    score: draftScore,
    emotion: reanalysis.analysis.emotion,
    keywords: normalizedKeywords,
    selectedKeywords: [kwCheck.keyword],
    summary: reanalysis.analysis.summary,
    analysisSource: reanalysis.analysis.source,
  };

  if (client.connected) {
    const res = await client.updateDiary(diary.id, {
      text: trimmed,
      score: draftScore,
      emotion: reanalysis.analysis.emotion,
      keywords: normalizedKeywords,
      selectedKeywords: [kwCheck.keyword],
      summary: reanalysis.analysis.summary,
      analysisSource: reanalysis.analysis.source,
    });
    if (!res.ok) {
      return { ok: false, message: res.message };
    }
    const serverDiary = res.data;
    updateDiaryLocal(diary.id, {
      text: serverDiary.text,
      score: serverDiary.score,
      emotion: serverDiary.emotion,
      keywords: serverDiary.keywords,
      selectedKeywords: serverDiary.selectedKeywords,
      summary: serverDiary.summary,
      analysisSource: serverDiary.analysisSource,
    });
    return { ok: true, diary: serverDiary };
  }

  if (!updateDiaryLocal(diary.id, fullPatch)) {
    return { ok: false, message: "오늘 쓴 일기만 수정할 수 있어요." };
  }
  return { ok: true };
}

export type SaveRepresentativeKeywordResult =
  | { ok: true; keyword: string; diary?: Diary | undefined }
  | { ok: false; message: string };

/**
 * Updates a KST-today diary's single representative keyword:
 * - Enforces KST today at invocation time and validates via `validateRepresentativeKeyword`.
 * - On connected backend, waits for server confirmation BEFORE mutating local store (no optimistic drift).
 */
export async function saveDiaryRepresentativeKeyword(params: {
  diary: Diary;
  candidateKeyword: string;
  updatedKeywords?: string[] | undefined;
  client: DiaryClient;
  updateDiaryKeywordsLocal: (id: string, kws: string[], allKeywords?: string[]) => void;
  todayKst?: string;
}): Promise<SaveRepresentativeKeywordResult> {
  const {
    diary,
    candidateKeyword,
    updatedKeywords,
    client,
    updateDiaryKeywordsLocal,
    todayKst = dateKey(),
  } = params;

  if (!isDiaryEditableToday(diary.date, todayKst)) {
    return { ok: false, message: "오늘 쓴 일기의 대표 키워드만 변경할 수 있어요." };
  }

  const effectiveKeywords = Array.isArray(updatedKeywords)
    ? updatedKeywords.map((k) => k.trim()).filter(Boolean)
    : diary.keywords;

  const kwCheck = validateRepresentativeKeyword(effectiveKeywords, [candidateKeyword]);
  if (!kwCheck.ok) {
    return { ok: false, message: kwCheck.message };
  }

  const currentRep = getRepresentativeKeyword(diary);
  const keywordsChanged =
    Array.isArray(updatedKeywords) &&
    (effectiveKeywords.length !== diary.keywords.length ||
      effectiveKeywords.some((k, idx) => k !== diary.keywords[idx]));
  if (!keywordsChanged && currentRep === kwCheck.keyword && diary.selectedKeywords.length === 1) {
    return { ok: true, keyword: kwCheck.keyword };
  }

  if (client.connected) {
    const res = await client.updateDiary(diary.id, {
      ...(keywordsChanged ? { keywords: effectiveKeywords } : {}),
      selectedKeywords: [kwCheck.keyword],
    });
    if (!res.ok) {
      return { ok: false, message: res.message };
    }
    updateDiaryKeywordsLocal(
      diary.id,
      [kwCheck.keyword],
      keywordsChanged ? effectiveKeywords : undefined,
    );
    return { ok: true, keyword: kwCheck.keyword, diary: res.data };
  }

  updateDiaryKeywordsLocal(
    diary.id,
    [kwCheck.keyword],
    keywordsChanged ? effectiveKeywords : undefined,
  );
  return { ok: true, keyword: kwCheck.keyword };
}

export type DeletePersonalDiaryResult =
  | { ok: true; deletedDate: string }
  | { ok: false; message: string };

/**
 * Deletes a single KST-today diary by unique ID:
 * - Re-validates KST today at invocation time.
 * - On connected backend, deletes locally ONLY after server confirms deletion.
 * - Preserves reward ledgers, clovers, tickets, room snapshots, and other diaries on the same date.
 */
export async function deletePersonalDiary(params: {
  diary: Diary;
  client: DiaryClient;
  deleteDiaryLocal: (id: string) => boolean;
  todayKst?: string;
}): Promise<DeletePersonalDiaryResult> {
  const { diary, client, deleteDiaryLocal, todayKst = dateKey() } = params;
  if (!isDiaryEditableToday(diary.date, todayKst)) {
    return { ok: false, message: "오늘 쓴 일기만 삭제할 수 있어요." };
  }

  if (client.connected) {
    const res = await client.deleteDiary(diary.id);
    if (!res.ok) {
      return { ok: false, message: res.message };
    }
    deleteDiaryLocal(diary.id);
    return { ok: true, deletedDate: diary.date };
  }

  if (!deleteDiaryLocal(diary.id)) {
    return { ok: false, message: "오늘 쓴 일기만 삭제할 수 있어요." };
  }
  return { ok: true, deletedDate: diary.date };
}

export function DiaryDetail() {
  const { id } = Route.useParams();
  const nav = useNavigate();
  const cachedDiary = useStore((s) => s.diaries.find((d) => d.id === id));
  const diaryOwnerId = useStore((s) => s.diaryOwnerId) ?? null;
  const updateDiaryKeywords = useStore((s) => s.updateDiaryKeywords);
  const updateDiary = useStore((s) => s.updateDiary);
  const deleteDiary = useStore((s) => s.deleteDiary);

  const [remoteDiary, setRemoteDiary] = useState<Diary | null>(null);
  const [loadingRemote, setLoadingRemote] = useState(!cachedDiary && diaryClient.connected);
  const [loadFailure, setLoadFailure] = useState<{ status: "unauthorized" | "not_found" | "error"; message: string } | null>(null);

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [score, setScore] = useState(5);
  const [editKeywords, setEditKeywords] = useState<string[]>([]);
  const [editSelectedKeyword, setEditSelectedKeyword] = useState<string | null>(null);
  const [reanalysis, setReanalysis] = useState<EditReanalysisState | null>(null);
  const [customKeywordInput, setCustomKeywordInput] = useState("");
  const [analyzing, setAnalyzing] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const busyRef = useRef(false);
  const hasUnsavedEditRef = useRef(false);
  const analyzeSeqRef = useRef(0);

  // Reset edit/re-analysis draft cleanly if account switches or diary ID changes
  useEffect(() => {
    analyzeSeqRef.current += 1;
    hasUnsavedEditRef.current = false;
    setEditing(false);
    setEditKeywords([]);
    setEditSelectedKeyword(null);
    setCustomKeywordInput("");
    setReanalysis(null);
    setAnalyzing(false);
    setConfirmDeleteOpen(false);
    setErr(null);
  }, [id, diaryOwnerId]);

  // Direct URL entry or refresh: load single diary by ID when not yet cached in store
  useEffect(() => {
    let cancelled = false;
    if (cachedDiary) {
      setRemoteDiary(null);
      setLoadingRemote(false);
      setLoadFailure(null);
      return;
    }
    if (!diaryClient.connected) {
      setLoadingRemote(false);
      setLoadFailure({ status: "not_found", message: "일기를 찾을 수 없어요." });
      return;
    }

    setLoadingRemote(true);
    setLoadFailure(null);
    void loadDiaryById(id, diaryClient).then((outcome) => {
      if (cancelled) return;
      setLoadingRemote(false);
      if (outcome.status === "ready") {
        setRemoteDiary(outcome.diary);
      } else {
        setRemoteDiary(null);
        setLoadFailure({ status: outcome.status, message: outcome.message });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [id, cachedDiary]);

  const diary = cachedDiary ?? remoteDiary;

  const hasUnsavedEdit = hasUnsavedDiaryEdit({
    editing,
    diary,
    draftText: draft,
    draftScore: score,
    reanalysis,
    pendingRepresentativeKeyword:
      editing && diary && !hasDiaryContentChanged(diary, draft, score) ? editSelectedKeyword : null,
  });
  hasUnsavedEditRef.current = hasUnsavedEdit;

  // Hard-block internal SPA navigation & browser back/forward while a save/delete request is in flight
  const shouldHardBlockNavigation = useCallback(() => busyRef.current, []);
  useBlocker({
    shouldBlockFn: shouldHardBlockNavigation,
    enableBeforeUnload: false,
    withResolver: false,
  });

  // Prompt confirmation modal on any SPA navigation or browser back/forward with unsaved edits
  const shouldPromptUnsavedLeave = useCallback(
    ({
      current,
      next,
    }: {
      current: { pathname: string; search: unknown };
      next: { pathname: string; search: unknown };
    }) => {
      if (busyRef.current) return false;
      if (!hasUnsavedEditRef.current) return false;
      if (
        current.pathname === next.pathname &&
        JSON.stringify(current.search) === JSON.stringify(next.search)
      ) {
        return false;
      }
      return true;
    },
    [],
  );
  const leaveBlocker = useBlocker({
    shouldBlockFn: shouldPromptUnsavedLeave,
    enableBeforeUnload: false,
    withResolver: true,
  });

  // Browser tab/reload/external navigation guard while there are unsaved diary edits or an active save
  useEffect(() => {
    if ((!hasUnsavedEdit && !busy) || typeof window === "undefined") return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [hasUnsavedEdit, busy]);

  if (loadingRemote) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-dots px-4">
        <TopBar />
        <div className="panel p-8 text-center">
          <div className="text-4xl animate-pulse">📔</div>
          <p className="mt-3 font-display text-lg text-muted-foreground">일기를 불러오는 중…</p>
        </div>
      </div>
    );
  }

  if (!diary) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-dots px-4">
        <TopBar />
        <div className="panel p-8 text-center">
          <div className="text-5xl">{loadFailure?.status === "unauthorized" ? "🔒" : "🍀"}</div>
          <p className="mt-3 font-display text-xl">
            {loadFailure?.message ?? "일기를 찾을 수 없어요."}
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {loadFailure?.status === "unauthorized" && (
              <Link to="/login" className="chip border-primary text-primary hover:bg-primary hover:text-primary-foreground">
                🔑 로그인하러 가기
              </Link>
            )}
            <Link to="/calendar" className="chip hover:bg-muted">📅 캘린더로 가기</Link>
          </div>
        </div>
      </div>
    );
  }

  const [y, m, d] = diary.date.split("-");
  const isToday = isDiaryEditableToday(diary.date);
  const time = new Date(diary.createdAt).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" });
  const representativeKeyword = getRepresentativeKeyword(diary);
  const summaryText = typeof diary.summary === "string" ? diary.summary.trim() : "";
  const calendarReturnHref = buildCalendarReturnHref(diary.date);

  const contentChanged = hasDiaryContentChanged(diary, draft, score);
  const reanalysisReady = isEditReanalysisValid(reanalysis, draft, score);
  const reanalysisKwValid = Boolean(
    reanalysisReady &&
      reanalysis.selectedKeyword &&
      validateRepresentativeKeyword(reanalysis.analysis.keywords, [reanalysis.selectedKeyword]).ok,
  );
  const canConfirmEdit = Boolean(
    !busy &&
      !analyzing &&
      draft.trim().length > 0 &&
      (!contentChanged || (reanalysisReady && reanalysisKwValid)),
  );

  const invalidateEditAnalysis = () => {
    analyzeSeqRef.current += 1;
    setAnalyzing(false);
    setReanalysis(null);
    setErr(null);
  };

  const handleRunReanalysis = async () => {
    if (busyRef.current || busy || analyzing) return;
    if (!isDiaryEditableToday(diary.date)) {
      setErr("오늘 쓴 일기만 수정할 수 있어요.");
      setEditing(false);
      return;
    }
    if (!contentChanged) return;
    setErr(null);
    setAnalyzing(true);
    const reqSeq = ++analyzeSeqRef.current;
    const targetText = draft;
    const targetScore = score;
    try {
      const res = await runDiaryEditReanalysis({
        draftText: targetText,
        draftScore: targetScore,
      });
      // Ignore stale responses if the user edited text/score or canceled while analysis was running
      if (analyzeSeqRef.current !== reqSeq) return;
      if (!isDiaryEditableToday(diary.date)) {
        setErr("오늘 쓴 일기만 수정할 수 있어요.");
        setReanalysis(null);
        return;
      }
      if (!res.ok) {
        setReanalysis(null);
        setErr(res.message);
        return;
      }
      setReanalysis(res.state);
    } finally {
      if (analyzeSeqRef.current === reqSeq) {
        setAnalyzing(false);
      }
    }
  };

  const handleSaveEdit = async () => {
    if (busyRef.current || busy || analyzing) return;
    setErr(null);
    busyRef.current = true;
    setBusy(true);
    try {
      if (!contentChanged) {
        const targetKw = editSelectedKeyword ?? representativeKeyword;
        if (targetKw) {
          const kwOutcome = await saveDiaryRepresentativeKeyword({
            diary,
            candidateKeyword: targetKw,
            updatedKeywords: editKeywords.length > 0 ? editKeywords : diary.keywords,
            client: diaryClient,
            updateDiaryKeywordsLocal: updateDiaryKeywords,
          });
          if (!kwOutcome.ok) {
            setErr(kwOutcome.message);
            if (!isDiaryEditableToday(diary.date)) {
              setEditing(false);
              setReanalysis(null);
            }
            return;
          }
          if (kwOutcome.diary && !cachedDiary) {
            setRemoteDiary(kwOutcome.diary);
          }
        }
        hasUnsavedEditRef.current = false;
        setEditing(false);
        setEditKeywords([]);
        setEditSelectedKeyword(null);
        setCustomKeywordInput("");
        setReanalysis(null);
        return;
      }

      const outcome = await saveDiaryEdit({
        diary,
        draftText: draft,
        draftScore: score,
        reanalysis,
        client: diaryClient,
        updateDiaryLocal: updateDiary,
      });
      if (!outcome.ok) {
        setErr(outcome.message);
        if (!isDiaryEditableToday(diary.date)) {
          setEditing(false);
          setReanalysis(null);
        }
        return;
      }
      if (outcome.diary && !cachedDiary) {
        setRemoteDiary(outcome.diary);
      }
      hasUnsavedEditRef.current = false;
      setEditing(false);
      setEditKeywords([]);
      setEditSelectedKeyword(null);
      setCustomKeywordInput("");
      setReanalysis(null);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const handleCancelEdit = () => {
    if (busyRef.current || busy) return;
    hasUnsavedEditRef.current = false;
    analyzeSeqRef.current += 1;
    setAnalyzing(false);
    setEditing(false);
    setEditKeywords([]);
    setEditSelectedKeyword(null);
    setCustomKeywordInput("");
    setReanalysis(null);
    setErr(null);
  };

  const handleReturnToCalendar = () => {
    if (busyRef.current || busy) return;
    void nav({ href: calendarReturnHref });
  };

  const handleConfirmLeave = () => {
    if (busyRef.current || busy) return;
    hasUnsavedEditRef.current = false;
    analyzeSeqRef.current += 1;
    setAnalyzing(false);
    setEditing(false);
    setReanalysis(null);
    setErr(null);
    leaveBlocker.proceed?.();
  };

  const handleStayEditing = () => {
    leaveBlocker.reset?.();
  };

  const handleAddReanalysisCustomKeyword = () => {
    if (!reanalysis || busy) return;
    const outcome = addCustomKeywordToCandidates(reanalysis.analysis.keywords, customKeywordInput);
    if (!outcome.ok) {
      setErr(outcome.message);
      return;
    }
    setErr(null);
    setReanalysis({
      ...reanalysis,
      analysis: {
        ...reanalysis.analysis,
        keywords: outcome.keywords,
      },
      selectedKeyword: outcome.selectedKeywords[0],
    });
    setCustomKeywordInput("");
  };

  const handleAddEditCustomKeyword = () => {
    if (!isToday || busy) return;
    const baseKeywords = editKeywords.length > 0 ? editKeywords : diary.keywords;
    const outcome = addCustomKeywordToCandidates(baseKeywords, customKeywordInput);
    if (!outcome.ok) {
      setErr(outcome.message);
      return;
    }
    setErr(null);
    setEditKeywords(outcome.keywords);
    setEditSelectedKeyword(outcome.selectedKeywords[0]);
    setCustomKeywordInput("");
  };

  const handleConfirmDelete = async () => {
    if (busyRef.current || busy) return;
    setErr(null);
    busyRef.current = true;
    setBusy(true);
    try {
      const outcome = await deletePersonalDiary({
        diary,
        client: diaryClient,
        deleteDiaryLocal: deleteDiary,
      });
      if (!outcome.ok) {
        setConfirmDeleteOpen(false);
        setErr(outcome.message);
        return;
      }
      setConfirmDeleteOpen(false);
      hasUnsavedEditRef.current = false;
      busyRef.current = false;
      setBusy(false);
      await nav({ href: buildCalendarReturnHref(outcome.deletedDate), replace: true });
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-dots px-4 pb-16 pt-28">
      <TopBar />
      <article className="panel mx-auto max-w-2xl p-5 animate-float-up sm:p-8">
        <div className="flex flex-wrap items-center gap-4">
          <EmotionFace emotion={diary.emotion} size={64} />
          <div>
            <div className="font-display text-2xl">{y}년 {Number(m)}월 {Number(d)}일</div>
            <div className="mt-1 flex flex-wrap gap-2 text-sm">
              <span className="chip">{time}</span>
              <span className="chip">기분 {diary.score}/10</span>
              <span className="chip text-primary">{EMOTIONS[diary.emotion].name}</span>
              {diary.analysisSource === "gemini" || diary.analysisSource === "ai" ? (
                <span className="chip text-xs text-primary">AI 분석</span>
              ) : (
                <span className="chip text-xs text-muted-foreground">기본 분석</span>
              )}
              {representativeKeyword && (
                <span className="chip border-primary/40 bg-primary/10 text-primary">
                  #{representativeKeyword}
                </span>
              )}
            </div>
          </div>
        </div>

        {editing ? (
          <div className="mt-6 space-y-4">
            <div className="flex flex-wrap gap-1">
              {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                <button
                  key={n}
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    if (n === score) return;
                    setScore(n);
                    invalidateEditAnalysis();
                  }}
                  className={`h-10 w-10 rounded-full border-2 font-display text-sm disabled:opacity-50 ${
                    score === n ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background"
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
            <textarea
              value={draft}
              disabled={busy}
              onChange={(e) => {
                setDraft(e.target.value);
                invalidateEditAnalysis();
              }}
              rows={8}
              className="w-full rounded-2xl border-2 border-input bg-background p-4 text-lg leading-8 outline-none focus:border-ring disabled:opacity-60"
            />
            {err && <p className="rounded-2xl bg-destructive/10 px-4 py-2.5 text-sm text-destructive" role="alert">{err}</p>}

            {!contentChanged && (
              <div className="space-y-3 rounded-2xl border border-border bg-muted/30 p-4">
                <div>
                  <div className="font-display text-sm">캘린더에 남길 대표 키워드</div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    기존 추천 키워드에서 대표 키워드 1개를 선택하거나 직접 추가할 수 있어요.
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2" role="radiogroup" aria-label="대표 키워드 선택">
                    {(editKeywords.length > 0 ? editKeywords : diary.keywords).map((k) => {
                      const on = (editSelectedKeyword ?? representativeKeyword) === k.trim();
                      return (
                        <button
                          key={k}
                          type="button"
                          role="radio"
                          aria-checked={on}
                          disabled={busy}
                          onClick={() => {
                            setErr(null);
                            const base = editKeywords.length > 0 ? editKeywords : diary.keywords;
                            const picked = selectSingleRepresentativeKeyword(base, k);
                            setEditSelectedKeyword(picked[0] ?? null);
                          }}
                          className={`h-10 rounded-full border-2 px-4 text-base transition disabled:opacity-50 ${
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
                        type="search"
                        value={customKeywordInput}
                        maxLength={CUSTOM_KEYWORD_MAX_LENGTH + 1}
                        disabled={busy}
                        onChange={(e) => setCustomKeywordInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                            e.preventDefault();
                            handleAddEditCustomKeyword();
                          }
                        }}
                        placeholder="직접 키워드 입력 (최대 12자)"
                        aria-label="직접 키워드 입력"
                        className="h-10 w-full rounded-full border-2 border-input bg-background pl-8 pr-4 text-sm outline-none transition focus:border-primary disabled:opacity-60"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={busy || !customKeywordInput.replace(/^#+/, "").trim()}
                      onClick={handleAddEditCustomKeyword}
                      className="h-10 shrink-0 rounded-full border-2 border-primary/40 bg-primary/10 px-4 font-display text-sm text-primary transition hover:bg-primary hover:text-primary-foreground disabled:opacity-50"
                    >
                      + 추가
                    </button>
                  </div>
                </div>
              </div>
            )}

            {contentChanged && !reanalysisReady && (
              <div className="space-y-2 rounded-2xl border border-border bg-muted/40 p-4">
                <p className="text-xs text-muted-foreground">
                  본문이나 기분 점수가 바뀌었어요. AI 다시 분석 후 대표 키워드 1개를 선택하면 수정 완료할 수 있어요.
                </p>
                <button
                  type="button"
                  disabled={!draft.trim() || analyzing || busy}
                  onClick={handleRunReanalysis}
                  className="w-full rounded-2xl bg-primary px-5 py-3 font-display text-base text-primary-foreground shadow-pop transition hover:-translate-y-0.5 disabled:opacity-50"
                >
                  {analyzing ? "분석 중…" : "✨ 감정·키워드 다시 분석하기"}
                </button>
              </div>
            )}

            {contentChanged && reanalysisReady && (
              <div className="space-y-3 rounded-2xl border-2 border-border bg-background p-4 animate-float-up">
                <div className="flex items-center gap-3">
                  <EmotionFace emotion={reanalysis.analysis.emotion} size={48} />
                  <div className="font-display text-base">{EMOTIONS[reanalysis.analysis.emotion].name}</div>
                  {reanalysis.analysis.source === "gemini" || reanalysis.analysis.source === "ai" ? (
                    <span className="chip ml-auto text-xs text-primary">AI 분석</span>
                  ) : (
                    <span className="chip ml-auto text-xs text-muted-foreground">기본 분석</span>
                  )}
                </div>
                {reanalysis.analysis.summary.trim() && (
                  <div className="rounded-xl bg-muted/50 px-3 py-2 text-xs">
                    <div className="font-display text-muted-foreground">✨ 새 AI 요약</div>
                    <p className="mt-0.5 text-foreground">{reanalysis.analysis.summary.trim()}</p>
                  </div>
                )}
                <div>
                  <div className="font-display text-sm">새로운 대표 키워드 1개를 선택해 주세요.</div>
                  <div className="mt-2 flex flex-wrap gap-2" role="radiogroup" aria-label="새 대표 키워드 선택">
                    {reanalysis.analysis.keywords.map((k) => {
                      const on = reanalysis.selectedKeyword === k;
                      return (
                        <button
                          key={k}
                          type="button"
                          role="radio"
                          aria-checked={on}
                          disabled={busy}
                          onClick={() => {
                            setErr(null);
                            const picked = selectSingleRepresentativeKeyword(reanalysis.analysis.keywords, k);
                            setReanalysis({
                              ...reanalysis,
                              selectedKeyword: picked[0] ?? null,
                            });
                          }}
                          className={`h-10 rounded-full border-2 px-4 text-base transition disabled:opacity-50 ${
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
                        type="search"
                        value={customKeywordInput}
                        maxLength={CUSTOM_KEYWORD_MAX_LENGTH + 1}
                        disabled={busy}
                        onChange={(e) => setCustomKeywordInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                            e.preventDefault();
                            handleAddReanalysisCustomKeyword();
                          }
                        }}
                        placeholder="직접 키워드 입력 (최대 12자)"
                        aria-label="새 대표 키워드 직접 입력"
                        className="h-10 w-full rounded-full border-2 border-input bg-background pl-8 pr-4 text-sm outline-none transition focus:border-primary disabled:opacity-60"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={busy || !customKeywordInput.replace(/^#+/, "").trim()}
                      onClick={handleAddReanalysisCustomKeyword}
                      className="h-10 shrink-0 rounded-full border-2 border-primary/40 bg-primary/10 px-4 font-display text-sm text-primary transition hover:bg-primary hover:text-primary-foreground disabled:opacity-50"
                    >
                      + 추가
                    </button>
                  </div>
                </div>
              </div>
            )}

            <div className="flex gap-2">
              <button
                type="button"
                disabled={!canConfirmEdit}
                onClick={handleSaveEdit}
                className="rounded-2xl bg-primary px-5 py-2.5 font-display text-primary-foreground shadow-pop transition hover:-translate-y-0.5 disabled:opacity-50"
              >
                {busy ? "저장 중…" : "수정 완료"}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleCancelEdit}
                className="rounded-2xl border-2 border-border bg-background px-5 py-2.5 font-display hover:bg-muted disabled:opacity-50"
              >
                취소
              </button>
            </div>
            <p className="text-xs text-muted-foreground">수정해도 네잎클로버나 연속 작성 보상은 다시 지급되지 않아요.</p>
          </div>
        ) : (
          <>
            <p className="mt-6 whitespace-pre-wrap break-words text-lg leading-8">{diary.text}</p>
            {summaryText && (
              <div className="mt-6 rounded-2xl border border-border bg-muted/50 px-4 py-3 text-sm">
                <div className="font-display text-xs text-muted-foreground">✨ AI 요약</div>
                <p className="mt-1 leading-relaxed text-foreground">{summaryText}</p>
              </div>
            )}
            {err && <p className="mt-3 text-sm text-destructive" role="alert">{err}</p>}
          </>
        )}
        {!editing && representativeKeyword && (
          <>
            <h3 className="mt-8 border-t border-border pt-6 text-lg">캘린더에 남길 대표 키워드</h3>
            <div className="mt-3 flex flex-wrap gap-2" aria-label="대표 키워드">
              <span className="rounded-full border-2 border-primary bg-primary px-4 py-1.5 text-base text-primary-foreground">
                #{representativeKeyword}
              </span>
            </div>
          </>
        )}

        <div className="mt-8 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={handleReturnToCalendar}
            className="grow rounded-2xl bg-primary px-5 py-3 text-center font-display text-primary-foreground shadow-pop transition hover:-translate-y-0.5"
          >
            📅 캘린더로 돌아가기
          </button>
          {isToday && !editing && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setErr(null);
                setDraft(diary.text);
                setScore(diary.score);
                setEditKeywords(diary.keywords);
                setEditSelectedKeyword(representativeKeyword);
                setCustomKeywordInput("");
                setReanalysis(null);
                setEditing(true);
              }}
              className="rounded-2xl border-2 border-border bg-background px-5 py-3 font-display hover:bg-muted disabled:opacity-50"
            >
              📝 일기 수정
            </button>
          )}
          {isToday && !editing && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setErr(null);
                setConfirmDeleteOpen(true);
              }}
              className="rounded-2xl border-2 border-border bg-background px-5 py-3 font-display text-destructive hover:bg-destructive/10 disabled:opacity-50"
            >
              🗑️ 일기 삭제
            </button>
          )}
        </div>
      </article>

      <Modal open={leaveBlocker.status === "blocked"} onClose={handleStayEditing}>
        <div className="text-center">
          <div className="text-4xl">📝</div>
          <h2 className="mt-2 font-display text-xl">수정 중인 내용이 있어요</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            저장하지 않고 나가면 수정한 내용이 사라져요. 이 페이지를 나갈까요?
          </p>
          <div className="mt-6 flex gap-2">
            <button
              type="button"
              onClick={handleStayEditing}
              className="flex-1 rounded-2xl border-2 border-border bg-background py-3 font-display text-sm hover:bg-muted"
            >
              계속 수정하기
            </button>
            <button
              type="button"
              onClick={handleConfirmLeave}
              className="flex-1 rounded-2xl bg-primary py-3 font-display text-sm text-primary-foreground transition hover:opacity-95"
            >
              나가기
            </button>
          </div>
        </div>
      </Modal>

      <Modal open={confirmDeleteOpen} onClose={() => !busy && setConfirmDeleteOpen(false)}>
        <div className="text-center">
          <div className="text-4xl">🗑️</div>
          <h2 className="mt-2 font-display text-xl">일기를 삭제할까요?</h2>
          <p className="mt-2 text-sm text-muted-foreground">{DIARY_DELETE_CONFIRM_MESSAGE}</p>
          <div className="mt-6 flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirmDeleteOpen(false)}
              className="flex-1 rounded-2xl border-2 border-border bg-background py-3 font-display text-sm hover:bg-muted disabled:opacity-50"
            >
              취소
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleConfirmDelete}
              className="flex-1 rounded-2xl bg-destructive py-3 font-display text-sm text-destructive-foreground transition hover:opacity-95 disabled:opacity-50"
            >
              {busy ? "삭제 중…" : "삭제하기"}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
