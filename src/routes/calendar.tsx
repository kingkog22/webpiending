import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { RoomView } from "@/components/room/RoomView";
import { EmotionFace, TopBar } from "@/components/ui-kit";
import type { EmotionId } from "@/lib/ai/analyzer";
import { authClient } from "@/lib/auth/client";
import { themeById, type ThemeId } from "@/lib/catalog";
import { syncUserDiariesWithSession } from "@/lib/diary/client";
import {
  dateKey,
  getCalendarKeywordsForDate,
  getRepresentativeKeyword,
  snapshotFor,
  useStore,
  type Diary,
  type Placement,
  type RoomSnapshot,
} from "@/lib/store";
import { resolvePersonalRoomColors } from "@/routes/personal-room";

/** Validates that a raw query value is a real calendar date in YYYY-MM-DD format. */
export function parseValidCalendarDate(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return undefined;
  const [y, m, d] = trimmed.split("-").map(Number);
  if (!y || !m || !d) return undefined;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    return undefined;
  }
  return trimmed;
}

export const MAX_CALENDAR_KEYWORDS = 3;

/**
 * Sorts diaries strictly by original creation timestamp (`createdAt` DESC) with a stable ID tie-breaker.
 * Never sorts by `updatedAt`, so editing a diary never changes its calendar/list order.
 */
export function sortDiariesByCreatedDesc(diaries: readonly Diary[]): Diary[] {
  return [...diaries].sort((a, b) => {
    if (b.createdAt !== a.createdAt) return b.createdAt - a.createdAt;
    return b.id.localeCompare(a.id);
  });
}

export interface CalendarCellTag {
  id: string;
  keyword: string;
}

export interface CalendarCellDisplay {
  tags: CalendarCellTag[];
  totalCount: number;
  showMore: boolean;
}

/**
 * Computes the calendar cell's representative keyword chips (up to 3 from the 3 latest diaries
 * by `createdAt`, preserving duplicates and never mutating legacy data) and "일기 더보기 (N)" visibility.
 */
export function getCalendarCellDisplay(diariesOnDate: readonly Diary[]): CalendarCellDisplay {
  const sorted = sortDiariesByCreatedDesc(diariesOnDate);
  const top = sorted.slice(0, MAX_CALENDAR_KEYWORDS);
  const tags: CalendarCellTag[] = [];
  for (const diary of top) {
    const rep = getRepresentativeKeyword(diary);
    if (rep !== null) {
      tags.push({ id: diary.id, keyword: rep });
    }
  }
  // Keep direct parity with shared store utility
  void getCalendarKeywordsForDate;
  return {
    tags,
    totalCount: diariesOnDate.length,
    showMore: diariesOnDate.length >= 2,
  };
}

/** Resolves initial month cursor and selected date from an optional validated `date` search param. */
export function resolveCalendarInitialState(
  searchDate: string | undefined,
  fallbackTodayKst: string = dateKey(),
): { year: number; monthIndex: number; picked: string | null } {
  const base = searchDate ?? fallbackTodayKst;
  const [y, m] = base.split("-").map(Number);
  return {
    year: y!,
    monthIndex: m! - 1,
    picked: searchDate ?? null,
  };
}

/**
 * Updates only the `date` search parameter while preserving any unrelated search params.
 * Passing `null` (or an invalid date) cleanly removes `date` from the URL.
 */
export function buildCalendarSearchWithDate(
  prev: Record<string, unknown>,
  nextDate: string | null,
): Record<string, unknown> {
  const rest: Record<string, unknown> = { ...prev };
  delete rest["date"];
  const valid = parseValidCalendarDate(nextDate);
  return valid ? { ...rest, date: valid } : rest;
}

/**
 * Decides whether a calendar date URL transition should replace history (`true`) or push (`false`).
 * - Opening a date modal from closed state (`null -> date`): push (`false`) so browser Back closes the modal.
 * - Switching dates while open (`dateA -> dateB`): replace (`true`) to avoid polluting history with every date click.
 * - Closing the modal (`date -> null`): replace (`true`) so reload never re-opens and Back doesn't re-open a closed modal.
 */
export function shouldReplaceCalendarHistory(
  currentDate: string | null,
  nextDate: string | null,
): boolean {
  if (nextDate === null) return true;
  return currentDate !== null;
}

/** Builds a descriptive accessible label for a calendar day cell's primary selection button. */
export function buildCalendarCellAriaLabel(
  year: number,
  month: number,
  day: number,
  diaryCount: number,
  isToday: boolean,
): string {
  const datePart = `${year}년 ${month}월 ${day}일${isToday ? " (오늘)" : ""}`;
  return diaryCount > 0
    ? `${datePart}, 일기 ${diaryCount}편 보기`
    : `${datePart}, 작성된 일기 없음`;
}

/** Formats a diary's original creation timestamp in KST (Asia/Seoul) as HH:mm. */
export function formatDiaryTimeKst(createdAt: number): string {
  if (!Number.isFinite(createdAt)) return "";
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(createdAt));
}

/** Normalizes multiline diary text into a single-line preview string. */
export function getDiaryPreviewText(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export interface DiaryListCardItem {
  id: string;
  date: string;
  emotion: EmotionId;
  createdAt: number;
  timeKst: string;
  representativeKeyword: string | null;
  preview: string;
  detailTo: "/diary/$id";
  detailParams: { id: string };
}

export interface DateDiaryListResult {
  items: DiaryListCardItem[];
  totalCount: number;
}

/**
 * Returns ALL diaries belonging strictly to `targetDate`, sorted by `createdAt` DESC
 * (with stable ID tie-breaker; never `updatedAt`), without the calendar cell's 3-item cap.
 */
export function getDateDiaryList(
  diaries: readonly Diary[],
  targetDate: string,
): DateDiaryListResult {
  const onDate = diaries.filter((d) => d.date === targetDate);
  const sorted = sortDiariesByCreatedDesc(onDate);
  const items: DiaryListCardItem[] = sorted.map((d) => ({
    id: d.id,
    date: d.date,
    emotion: d.emotion,
    createdAt: d.createdAt,
    timeKst: formatDiaryTimeKst(d.createdAt),
    representativeKeyword: getRepresentativeKeyword(d),
    preview: getDiaryPreviewText(d.text),
    detailTo: "/diary/$id",
    detailParams: { id: d.id },
  }));
  return {
    items,
    totalCount: items.length,
  };
}

/** Returns true only when `targetDate` matches the live KST today date (`currentTodayKst`). */
export function canWriteDiaryForDate(
  targetDate: string | null,
  currentTodayKst: string = dateKey(),
): boolean {
  return Boolean(targetDate && targetDate === currentTodayKst);
}

export interface LivePersonalRoomFallback {
  theme: ThemeId;
  placements: Placement[];
  basicRoomColor: string;
}

export type CalendarSnapshotSource = "exact" | "previous" | "live_today" | "none";

export interface CalendarRoomSnapshotResolution {
  source: CalendarSnapshotSource;
  snapshot: RoomSnapshot | null;
  /** The YYYY-MM-DD date of the saved snapshot being displayed (null when "none" or "live_today"). */
  sourceDate: string | null;
}

/**
 * Pure KST date-based personal room snapshot lookup for the calendar detail view.
 * Priority:
 * 1. Exact snapshot for `selectedDate`
 * 2. Latest saved snapshot strictly before `selectedDate` (never after `selectedDate`)
 * 3. Only when `selectedDate === todayKst` and no prior snapshot exists: read-only fallback to `liveTodayRoom`
 * Future dates (`selectedDate > todayKst`) and invalid dates always resolve to `none`.
 * Never mutates `snapshots` or creates/saves a snapshot.
 */
export function resolveCalendarRoomSnapshot(
  selectedDate: string | null | undefined,
  snapshots: Record<string, RoomSnapshot> | null | undefined,
  todayKst: string = dateKey(),
  liveTodayRoom?: LivePersonalRoomFallback | null,
): CalendarRoomSnapshotResolution {
  const validSelected = parseValidCalendarDate(selectedDate);
  const validToday = parseValidCalendarDate(todayKst) ?? dateKey();
  if (!validSelected || validSelected > validToday) {
    return { source: "none", snapshot: null, sourceDate: null };
  }

  const safeSnapshots = snapshots ?? {};

  // Priority 1: exact date snapshot
  const exact = snapshotFor(validSelected, safeSnapshots);
  if (exact) {
    return { source: "exact", snapshot: exact, sourceDate: validSelected };
  }

  // Priority 2: latest snapshot strictly before selectedDate (never future snapshots)
  let bestDate: string | null = null;
  let bestSnap: RoomSnapshot | null = null;
  for (const [k, snap] of Object.entries(safeSnapshots)) {
    if (!snap) continue;
    const validKey = parseValidCalendarDate(k);
    if (!validKey || validKey !== k) continue;
    if (validKey < validSelected && (bestDate === null || validKey > bestDate)) {
      bestDate = validKey;
      bestSnap = snap;
    }
  }
  if (bestSnap && bestDate) {
    return { source: "previous", snapshot: bestSnap, sourceDate: bestDate };
  }

  // Priority 3: live today room fallback ONLY on KST today when no saved snapshot exists at all
  if (validSelected === validToday && liveTodayRoom) {
    return {
      source: "live_today",
      snapshot: {
        date: validToday,
        theme: liveTodayRoom.theme,
        placements: liveTodayRoom.placements,
        basicRoomColor: liveTodayRoom.basicRoomColor,
      },
      sourceDate: null,
    };
  }

  return { source: "none", snapshot: null, sourceDate: null };
}

/**
 * Resolves 3D room colors strictly from a snapshot's own `theme` and `basicRoomColor`
 * using the shared `resolvePersonalRoomColors` utility.
 * Never mixes current live room colors into legacy snapshots missing `basicRoomColor`.
 */
export function resolveCalendarSnapshotRoomColors(snapshot: RoomSnapshot) {
  return resolvePersonalRoomColors(themeById(snapshot.theme), snapshot.basicRoomColor);
}

export const Route = createFileRoute("/calendar")({
  validateSearch: (s: Record<string, unknown>): { date?: string; [key: string]: unknown } => {
    const valid = parseValidCalendarDate(s["date"]);
    const rest: Record<string, unknown> = { ...s };
    delete rest["date"];
    return valid ? { ...rest, date: valid } : rest;
  },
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

function dominant(ds: Diary[]): EmotionId {
  const c: Record<string, number> = {};
  ds.forEach((d) => (c[d.emotion] = (c[d.emotion] ?? 0) + 1));
  return Object.entries(c).sort((a, b) => b[1] - a[1])[0]![0] as EmotionId;
}

const pad2 = (n: number) => String(n).padStart(2, "0");

function Calendar() {
  const nav = useNavigate();
  const { date: rawSearchDate } = Route.useSearch();
  const searchDate = parseValidCalendarDate(rawSearchDate);
  const picked: string | null = searchDate ?? null;

  const diaries = useStore((s) => s.diaries);
  const snapshots = useStore((s) => s.snapshots);
  const liveTheme = useStore((s) => s.theme);
  const livePlacements = useStore((s) => s.placements);
  const liveBasicRoomColor = useStore((s) => s.basicRoomColor);
  const attendance = useStore((s) => s.attendance);
  const [today, setToday] = useState(() => dateKey());
  const [writeBlockedNotice, setWriteBlockedNotice] = useState<string | null>(null);
  const diaryListRef = useRef<HTMLDivElement | null>(null);

  const [cursor, setCursor] = useState(() => {
    const init = resolveCalendarInitialState(searchDate, today);
    return new Date(init.year, init.monthIndex, 1);
  });

  useEffect(() => {
    if (!searchDate) return;
    const [sy, sm] = searchDate.split("-").map(Number);
    setCursor((prev) =>
      prev.getFullYear() === sy && prev.getMonth() === sm! - 1
        ? prev
        : new Date(sy!, sm! - 1, 1),
    );
  }, [searchDate]);

  const setPickedDate = useCallback(
    (nextDate: string | null) => {
      const normalized = parseValidCalendarDate(nextDate) ?? null;
      if (normalized === picked) return;
      void nav({
        to: "/calendar",
        search: (prev) => buildCalendarSearchWithDate(prev as Record<string, unknown>, normalized),
        replace: shouldReplaceCalendarHistory(picked, normalized),
      });
    },
    [nav, picked],
  );

  useEffect(() => {
    if (diaryListRef.current) {
      diaryListRef.current.scrollTop = 0;
    }
    setWriteBlockedNotice(null);
  }, [picked]);

  useEffect(() => {
    if (!authClient.connected) return;
    void authClient.getSession().then((u) => syncUserDiariesWithSession(u?.id ?? null));
  }, []);

  const byDate = useMemo(() => {
    const m: Record<string, Diary[]> = {};
    diaries.forEach((d) => (m[d.date] ??= []).push(d));
    for (const k of Object.keys(m)) {
      m[k] = sortDiariesByCreatedDesc(m[k]!);
    }
    return m;
  }, [diaries]);

  const y = cursor.getFullYear(), mo = cursor.getMonth();
  const first = new Date(y, mo, 1).getDay();
  const days = new Date(y, mo + 1, 0).getDate();
  const cells: (number | null)[] = [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  const resolvedSnap = useMemo(
    () =>
      resolveCalendarRoomSnapshot(picked, snapshots, today, {
        theme: liveTheme,
        placements: livePlacements,
        basicRoomColor: liveBasicRoomColor,
      }),
    [picked, snapshots, today, liveTheme, livePlacements, liveBasicRoomColor],
  );
  const snap = resolvedSnap.snapshot;
  const snapColors = useMemo(
    () => (snap ? resolveCalendarSnapshotRoomColors(snap) : null),
    [snap],
  );
  const pickedDiaryList = useMemo(
    () => (picked ? getDateDiaryList(byDate[picked] ?? [], picked) : { items: [], totalCount: 0 }),
    [byDate, picked],
  );
  const isPickedToday = canWriteDiaryForDate(picked, today);

  const handleWriteDiaryClick = (e: MouseEvent<HTMLAnchorElement>) => {
    const liveToday = dateKey();
    if (liveToday !== today) {
      setToday(liveToday);
    }
    if (!canWriteDiaryForDate(picked, liveToday)) {
      e.preventDefault();
      setWriteBlockedNotice("날짜가 변경되어 지난 날짜에는 일기를 작성할 수 없어요.");
    }
  };

  return (
    <div className="min-h-screen bg-background px-3 pb-16 pt-24 sm:px-6">
      <TopBar title="캘린더" />
      <div className="mx-auto max-w-5xl">
        {picked && (
          <section className="panel mb-6 overflow-hidden animate-float-up">
            <div className="flex items-center justify-between gap-2 px-6 pt-4 pb-2">
              <div className="min-w-0">
                <h2 className="truncate font-display text-xl">🏠 {Number(picked.slice(5, 7))}월 {Number(picked.slice(8))}일의 나의 방</h2>
                <p className="truncate text-xs text-muted-foreground">
                  드래그로 둘러보기 (보기 전용)
                  {resolvedSnap.source === "previous" && resolvedSnap.sourceDate
                    ? ` · ${Number(resolvedSnap.sourceDate.slice(5, 7))}월 ${Number(resolvedSnap.sourceDate.slice(8))}일 저장된 개인룸 기록`
                    : ""}
                </p>
              </div>
              <button type="button" onClick={() => setPickedDate(null)} className="chip shrink-0 text-muted-foreground hover:bg-muted">닫기 ✕</button>
            </div>
            <div className="grid md:grid-cols-[1fr_280px]">
              <div className="h-80 shrink-0" style={{ background: snapColors ? snapColors.bg : undefined }}>
                {snap && snapColors ? (
                  <RoomView
                    key={`${picked}:${resolvedSnap.source}:${resolvedSnap.sourceDate ?? "live"}`}
                    colors={snapColors}
                    placements={snap.placements}
                    showCharacter
                  />
                ) : (
                  <div className="flex h-full items-center justify-center text-muted-foreground">이 날짜에는 방 기록이 없어요 🌙</div>
                )}
              </div>
              <div className="flex min-w-0 flex-col border-t border-border p-3 md:h-80 md:border-l md:border-t-0">
                <div className="mb-2 flex shrink-0 items-center justify-between gap-2">
                  <h3 className="font-display text-base">이 날의 일기</h3>
                  <span className="chip shrink-0 px-2 py-0.5 text-xs text-muted-foreground">
                    총 {pickedDiaryList.totalCount}편
                  </span>
                </div>
                <div
                  ref={diaryListRef}
                  className="flex min-h-0 max-h-[224px] flex-1 flex-col gap-1.5 overflow-y-auto overflow-x-hidden pr-0.5 md:max-h-none"
                >
                  {pickedDiaryList.items.length === 0 ? (
                    <div className="flex flex-1 items-center justify-center rounded-2xl border-2 border-dashed border-border/80 bg-muted/30 px-3 py-6 text-center text-sm text-muted-foreground">
                      아직 작성된 일기가 없어요.
                    </div>
                  ) : (
                    pickedDiaryList.items.map((item) => (
                      <Link
                        key={item.id}
                        to={item.detailTo}
                        params={item.detailParams}
                        aria-label={`${item.timeKst} 작성 일기${item.representativeKeyword ? `, 대표 키워드 ${item.representativeKeyword}` : ""} 상세 보기`}
                        className="group flex shrink-0 items-center gap-2 rounded-2xl border-2 border-border bg-background px-2.5 py-2 text-left transition hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      >
                        <div className="shrink-0">
                          <EmotionFace emotion={item.emotion} size={24} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span className="shrink-0 text-[11px] font-medium text-muted-foreground">
                              {item.timeKst}
                            </span>
                            {item.representativeKeyword && (
                              <span
                                title={`#${item.representativeKeyword}`}
                                className="min-w-0 truncate rounded-md bg-primary/10 px-1.5 py-0.5 text-[11px] leading-tight text-primary"
                              >
                                #{item.representativeKeyword}
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 truncate text-xs text-foreground/85">
                            {item.preview || "(내용 없음)"}
                          </p>
                        </div>
                        <span
                          aria-hidden="true"
                          className="shrink-0 text-base leading-none text-muted-foreground transition group-hover:translate-x-0.5 group-hover:text-primary"
                        >
                          ›
                        </span>
                      </Link>
                    ))
                  )}
                </div>
                <div className="mt-2 shrink-0">
                  {writeBlockedNotice && (
                    <p role="alert" className="mb-1.5 text-center text-[11px] text-destructive">
                      {writeBlockedNotice}
                    </p>
                  )}
                  {isPickedToday ? (
                    <Link
                      to="/diary/mood"
                      onClick={handleWriteDiaryClick}
                      className="block w-full rounded-2xl bg-primary py-2.5 text-center font-display text-base text-primary-foreground shadow-pop transition hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      ✏️ 오늘의 일기 쓰기
                    </Link>
                  ) : picked < today ? (
                    <p className="py-1 text-center text-xs text-muted-foreground">
                      지난 일기는 읽기만 할 수 있어요
                    </p>
                  ) : (
                    <p className="py-1 text-center text-xs text-muted-foreground">
                      아직 오지 않은 날이에요
                    </p>
                  )}
                </div>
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
              const key = `${y}-${pad2(mo + 1)}-${pad2(n)}`;
              const ds = byDate[key] ?? [];
              const cell = getCalendarCellDisplay(ds);
              return (
                <div
                  key={i}
                  className={`relative flex h-36 min-w-0 flex-col items-center overflow-hidden rounded-xl border-2 px-1 pb-1 pt-1.5 transition hover:-translate-y-0.5 sm:h-40 sm:px-1.5 ${picked === key ? "border-primary bg-primary/10" : key === today ? "border-accent bg-accent/30" : "border-transparent bg-muted/60"}`}
                >
                  <button
                    type="button"
                    aria-label={buildCalendarCellAriaLabel(y, mo + 1, n, cell.totalCount, key === today)}
                    aria-pressed={picked === key}
                    onClick={() => setPickedDate(key)}
                    className="absolute inset-0 z-0 cursor-pointer rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
                  />
                  <span className="pointer-events-none relative z-10 shrink-0 font-display text-sm leading-none sm:text-base">{n}</span>
                  <div className="pointer-events-none relative z-10 flex h-7 shrink-0 items-center justify-center">
                    {ds.length > 0 ? <EmotionFace emotion={dominant(ds)} size={26} /> : attendance[key] ? <span className="text-lg sm:text-xl" title="출석">🍀</span> : null}
                  </div>
                  <div className="pointer-events-none relative z-10 mt-0.5 flex min-h-0 w-full min-w-0 flex-1 flex-col gap-[3px] overflow-hidden sm:gap-1">
                    {cell.tags.map((t) => (
                      <Link
                        key={t.id}
                        to="/diary/$id"
                        params={{ id: t.id }}
                        title={`#${t.keyword}`}
                        onClick={(e) => e.stopPropagation()}
                        className="pointer-events-auto block w-full min-w-0 shrink-0 truncate rounded-md bg-mint/95 px-1.5 py-0.5 text-center text-[11px] font-medium leading-tight text-foreground transition hover:bg-primary hover:text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:py-[3px] sm:text-[13px]"
                      >
                        #{t.keyword}
                      </Link>
                    ))}
                    {cell.showMore && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setPickedDate(key);
                        }}
                        className="pointer-events-auto mt-auto block w-full min-w-0 shrink-0 truncate rounded-md bg-background/90 px-1.5 py-0.5 text-center text-[11px] font-display leading-tight text-foreground/80 transition hover:bg-primary/15 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:py-[3px] sm:text-xs"
                      >
                        일기 더보기 ({cell.totalCount})
                      </button>
                    )}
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
