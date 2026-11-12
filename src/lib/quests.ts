// Shared-room co-op quests & memory badges — pure rules (can move to a server function unchanged).
// Progress is always recomputed from current diaries/comments/members/level; only earned badges are stored.

export type BadgeId = "firstpage" | "togetherday" | "days30" | "kindtalk" | "hideout";
export interface BadgeRecord { at: number; date: string; notified: boolean }
/** Members of a room on a KST date, recorded only when actually observed in this browser. */
export type MemberDays = Record<string, string[]>;

export interface QuestDef { id: BadgeId; icon: string; quest: string; badge: string; condition: string; desc: string; goal: number }
export const QUESTS: QuestDef[] = [
  { id: "firstpage", icon: "📖", quest: "우리의 첫 페이지", badge: "첫 페이지", goal: 10, condition: "공유 일기 10개 모으기 (누가 써도 인정)", desc: "우리 방에 함께 쓴 일기가 열 장이 되었어요." },
  { id: "togetherday", icon: "🤝", quest: "모두가 남긴 하루", badge: "함께한 하루", goal: 1, condition: "한국 시간 같은 날, 그날의 멤버 전원(2명 이상)이 각자 일기 쓰기", desc: "모두가 같은 하루를 기록한 날이에요." },
  { id: "days30", icon: "🌷", quest: "함께한 30일", badge: "30일의 추억", goal: 30, condition: "공유룸을 만든 날부터 30일 지나기", desc: "이 방과 함께한 지 30일이 되었어요." },
  { id: "kindtalk", icon: "💌", quest: "마음을 나눈 순간", badge: "다정한 대화", goal: 30, condition: "다른 멤버의 일기에 댓글 30개 남기기 (내 일기에 단 댓글 제외)", desc: "서로의 하루에 다정한 말을 서른 번 건넸어요." },
  { id: "hideout", icon: "🏡", quest: "우리의 아지트", badge: "우리의 아지트", goal: 3, condition: "공유룸을 Lv.3까지 확장하기", desc: "방이 가장 넓은 아지트가 되었어요." },
];

export interface QuestInput {
  diaries: { id: string; authorId: string; date: string }[];
  comments: { diaryId: string; authorId: string }[];
  memberDays: MemberDays;
  createdDate?: string | undefined; // KST date, undefined = unknown
  level: number;
  today: string;
}
export interface QuestProgress { id: BadgeId; current: number; goal: number; done: boolean; unknown?: string | undefined; achievedDate?: string | undefined }

const dayDiff = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400_000);

/** Best "모두가 남긴 하루" day: only dates with a recorded member list (≥2) count. */
export function togetherDay(diaries: QuestInput["diaries"], memberDays: MemberDays) {
  let best: { date: string; wrote: number; need: number } | null = null;
  for (const [date, members] of Object.entries(memberDays).sort()) {
    if (members.length < 2) continue;
    const wrote = new Set(diaries.filter((d) => d.date === date && members.includes(d.authorId)).map((d) => d.authorId)).size;
    if (wrote >= members.length) return { date, wrote, need: members.length, done: true };
    if (!best || wrote / members.length > best.wrote / best.need) best = { date, wrote, need: members.length };
  }
  return best ? { ...best, done: false } : null;
}

export function questProgress(i: QuestInput): QuestProgress[] {
  const authorOf = new Map(i.diaries.map((d) => [d.id, d.authorId]));
  const kind = i.comments.filter((c) => { const a = authorOf.get(c.diaryId); return a !== undefined && a !== c.authorId; }).length;
  const t = togetherDay(i.diaries, i.memberDays);
  const elapsed = i.createdDate ? Math.max(0, dayDiff(i.createdDate, i.today)) : 0;
  return [
    { id: "firstpage", current: i.diaries.length, goal: 10, done: i.diaries.length >= 10 },
    t
      ? { id: "togetherday", current: t.wrote, goal: t.need, done: t.done, achievedDate: t.done ? t.date : undefined }
      : { id: "togetherday", current: 0, goal: 0, done: false, unknown: "기록 확인 필요 — 멤버 구성이 기록된 날부터 판정해요" },
    i.createdDate
      ? { id: "days30", current: Math.min(elapsed, 30), goal: 30, done: elapsed >= 30 }
      : { id: "days30", current: 0, goal: 30, done: false, unknown: "생성일 확인 필요 — 생성일이 기록되지 않은 방이에요" },
    { id: "kindtalk", current: kind, goal: 30, done: kind >= 30 },
    { id: "hideout", current: i.level, goal: 3, done: i.level >= 3 },
  ];
}

/** Badges to add now: done quests not yet earned. Never removes or re-grants. */
export function newlyEarned(progress: QuestProgress[], earned: Partial<Record<BadgeId, BadgeRecord>>): BadgeId[] {
  return progress.filter((p) => p.done && !earned[p.id]).map((p) => p.id);
}
