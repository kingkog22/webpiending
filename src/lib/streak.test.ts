import { describe, expect, it } from "vitest";
import { dateKey, useStore } from "./store";

const base = { score: 5, text: "t", emotion: "joy" as const, keywords: [], selectedKeywords: [], summary: "", analysisSource: "sample" as const };
const day = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return dateKey(d); };

describe("personal diary streak rewards", () => {
  it("pays 5 once per day, tier bonuses once, fashion pending", () => {
    useStore.setState({ diaries: [], diaryRewardDates: [], claimedStreaks: [], pendingStreakFashion: [], streakTicketPaid: [], fashionTickets: 0, clovers: 0, tickets: 0 } as never);
    const add = (n: number) => useStore.getState().addDiary({ ...base, date: day(n) } as never);
    for (let n = 14; n >= 1; n--) add(n);
    let s = useStore.getState();
    expect(s.clovers).toBe(14 * 5 + 10 + 25);
    expect(s.claimedStreaks).toEqual([3, 7]);
    expect(s.pendingStreakFashion).toEqual([]);
    expect(s.fashionTickets).toBe(1);
    expect(s.ownedFashion).toEqual([]);
    const r = add(0); // day 15
    expect(r.earned).toBe(5);
    s = useStore.getState();
    expect(s.clovers).toBe(15 * 5 + 10 + 25 + 50);
    expect(s.tickets).toBe(2);
    add(0); // same day again
    expect(useStore.getState().clovers).toBe(s.clovers);
    // delete today's diaries and rewrite: no second base reward
    useStore.setState({ diaries: useStore.getState().diaries.filter((d) => d.date !== day(0)) });
    add(0);
    expect(useStore.getState().clovers).toBe(s.clovers);
    const id = useStore.getState().diaries.at(-1)!.id;
    useStore.getState().updateDiary(id, { text: "edit", score: 3 });
    expect(useStore.getState().clovers).toBe(s.clovers);
  });
  it("does not re-pay tiers already claimed under old rules", () => {
    useStore.setState({ diaries: [], diaryRewardDates: [], claimedStreaks: [3, 7], pendingStreakFashion: [], streakTicketPaid: [], fashionTickets: 0, clovers: 0, tickets: 0 } as never);
    for (let n = 6; n >= 0; n--) useStore.getState().addDiary({ ...base, date: day(n) } as never);
    expect(useStore.getState().clovers).toBe(35);
    expect(useStore.getState().pendingStreakFashion).toEqual([]);
    expect(useStore.getState().fashionTickets).toBe(0);
  });
});

describe("v12 migration", () => {
  const migrate = (st: object) => (useStore.persist.getOptions().migrate as (s: unknown, v: number) => any)(structuredClone(st), 11);
  it("converts explicit unpaid 7-day fashion to 1 ticket once, no clovers", () => {
    const r = migrate({ claimedStreaks: [3, 7], pendingStreakFashion: [7], fashionTickets: 2, clovers: 40 });
    expect(r.fashionTickets).toBe(3); expect(r.clovers).toBe(40); expect(r.pendingStreakFashion).toEqual([]); expect(r.streakTicketPaid).toEqual([7]);
    expect(migrate({ ...r }).fashionTickets).toBe(3);
  });
  it("does not guess without a pending record", () => {
    expect(migrate({ claimedStreaks: [3, 7], pendingStreakFashion: [], fashionTickets: 0 }).fashionTickets).toBe(0);
    expect(migrate({ claimedStreaks: [], pendingStreakFashion: [], fashionTickets: 0 }).fashionTickets).toBe(0);
  });
});
