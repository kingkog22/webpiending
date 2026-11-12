import { describe, expect, it } from "vitest";
import { newlyEarned, questProgress, type QuestInput } from "./quests";
const base: QuestInput = { diaries: [], comments: [], memberDays: {}, level: 1, today: "2026-10-13" };
const d = (n: number, a = "me", date = "2026-10-13") => Array.from({ length: n }, (_, i) => ({ id: `d${a}${i}${date}`, authorId: a, date }));
const P = (i: Partial<QuestInput>, id: string) => questProgress({ ...base, ...i }).find((p) => p.id === id)!;
describe("co-op quests", () => {
  it("10 diaries earns first page; fewer lowers progress", () => {
    expect(P({ diaries: d(10) }, "firstpage").done).toBe(true);
    expect(P({ diaries: d(9) }, "firstpage")).toMatchObject({ current: 9, done: false });
  });
  it("earned badge kept & never re-granted", () => {
    const pr = questProgress({ ...base, diaries: d(10) });
    expect(newlyEarned(pr, {})).toContain("firstpage");
    expect(newlyEarned(pr, { firstpage: { at: 1, date: "x", notified: true } })).not.toContain("firstpage");
    expect(newlyEarned(questProgress(base), { firstpage: { at: 1, date: "x", notified: true } })).toEqual([]);
  });
  it("only comments on others' diaries count", () => {
    const diaries = [{ id: "a", authorId: "me", date: "x" }, { id: "b", authorId: "u", date: "x" }];
    const comments = [{ diaryId: "a", authorId: "me" }, { diaryId: "b", authorId: "me" }, { diaryId: "b", authorId: "me" }, { diaryId: "a", authorId: "u" }];
    expect(P({ diaries, comments }, "kindtalk").current).toBe(3);
    expect(P({ diaries, comments: comments.slice(0, 2) }, "kindtalk").current).toBe(1);
  });
  it("30 days only with a known creation date", () => {
    expect(P({}, "days30").unknown).toBeTruthy();
    expect(P({ createdDate: "2026-09-13" }, "days30").done).toBe(true);
    expect(P({ createdDate: "2026-09-14" }, "days30")).toMatchObject({ current: 29, done: false });
  });
  it("Lv.3 earns hideout", () => {
    expect(P({ level: 3 }, "hideout").done).toBe(true);
    expect(P({ level: 2 }, "hideout").done).toBe(false);
  });
  it("together day: needs recorded members, ≥2, all wrote (dupes count once)", () => {
    const diaries = [...d(3, "me"), ...d(1, "u")];
    expect(P({ diaries }, "togetherday").unknown).toBeTruthy();
    expect(P({ diaries, memberDays: { "2026-10-13": ["me"] } }, "togetherday").done).toBe(false);
    expect(P({ diaries, memberDays: { "2026-10-13": ["me", "u"] } }, "togetherday").done).toBe(true);
    expect(P({ diaries: d(3, "me"), memberDays: { "2026-10-13": ["me", "u"] } }, "togetherday")).toMatchObject({ current: 1, goal: 2, done: false });
    expect(P({ diaries, memberDays: { "2026-10-12": ["me", "u"] } }, "togetherday").done).toBe(false);
  });
});
