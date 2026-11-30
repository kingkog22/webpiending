import { describe, expect, it } from "vitest";
import { judgeAttendance, settlePending, claimKey, type AttendanceRecord } from "./attendance";
import { limitedFor, seasonOf, type LimitedReward } from "./limitedRewards";
import { GACHA_POOL } from "./character";

const R = (o: Partial<LimitedReward>): LimitedReward => ({ id: "x", year: 2027, month: 3, season: "spring", day: 7, type: "fashion", name: "테스트", status: "ready", limited: true, itemId: "hat:test", ...o });
const list = [R({ id: "2027-03-f", itemId: "hat:a" }), R({ id: "2028-03-f", year: 2028, itemId: "hat:b" }), R({ id: "2027-03-u", day: 28, type: "furniture", status: "preparing", itemId: undefined })];

describe("monthly limited rewards", () => {
  it("different items per year+month, seasons", () => {
    expect(limitedFor("2027-03-07", list)?.itemId).toBe("hat:a");
    expect(limitedFor("2028-03-07", list)?.itemId).toBe("hat:b");
    expect([seasonOf(12), seasonOf(2), seasonOf(3), seasonOf(6), seasonOf(9)]).toEqual(["winter", "winter", "spring", "summer", "autumn"]);
  });
  it("grants ready item once on the 7th; dedupes by claim", () => {
    const r = judgeAttendance({}, "2027-03-07", 0, list)!;
    expect(r.granted).toEqual([expect.objectContaining({ kind: "limitedFashion", id: "hat:a", rewardId: "2027-03-f" })]);
    expect(judgeAttendance({ "2027-03-07": r }, "2027-03-07", 0, list)).toBeNull();
    expect(judgeAttendance({}, "2027-03-07", 0, list, { [claimKey("2027-03-07", "2027-03-f")]: { rewardId: "2027-03-f", date: "2027-03-07", itemId: "hat:a", at: 0 } })!.granted).toEqual([]);
  });
  it("preparing item: nothing given, eligibility kept, paid later once without clovers", () => {
    const r = judgeAttendance({}, "2027-03-28", 0, list)!;
    expect(r.granted).toEqual([]); expect(r.pending).toBe("limitedFurniture"); expect(r.clovers).toBe(10);
    const att: Record<string, AttendanceRecord> = { "2027-03-28": r };
    expect(settlePending(att, {}, list)).toEqual([]);
    const ready = list.map((x) => (x.id === "2027-03-u" ? { ...x, status: "ready" as const, itemId: "sofa2" } : x));
    const due = settlePending(att, {}, ready);
    expect(due).toHaveLength(1);
    expect(settlePending(att, { [claimKey("2027-03-28", "2027-03-u")]: { rewardId: "2027-03-u", date: "2027-03-28", itemId: "sofa2", at: 0 } }, ready)).toEqual([]);
    // never for unattended dates
    expect(settlePending({}, {}, ready)).toEqual([]);
  });
  it("gacha pool size matches active non-limited gacha catalog (39)", () => { expect(GACHA_POOL.length).toBe(39); });
});

describe("flexible categories", () => {
  it("non-seasonal monthly rows pay; non-attendance sources never pay via attendance", () => {
    const l: LimitedReward[] = [
      { id: "a", year: 2027, month: 12, day: 28, type: "furniture", itemId: "f1", name: "선물", status: "ready", limited: true, category: "special" },
      { id: "e", year: 2027, month: 3, day: 7, type: "fashion", itemId: "h1", name: "이벤트", status: "ready", limited: true, source: "event", category: "event" },
    ];
    expect(judgeAttendance({}, "2027-12-28", 0, l)!.granted[0]).toMatchObject({ id: "f1", rewardId: "a" });
    expect(limitedFor("2027-03-07", l)).toBeUndefined();
  });
});

import { LIMITED_REWARDS as REAL, limitedFor as lf, isReady as ir } from "./limitedRewards";
import { judgeAttendance as ja, settlePending as sp2 } from "./attendance";
describe("2026-10 autumn rewards", () => {
  it("registered on 7th / 28th", () => {
    expect(lf("2026-10-07", REAL)?.itemId).toBe("headband:mapleleaf");
    expect(lf("2026-10-28", REAL)?.itemId).toBe("acornsquirrel");
    expect(ir(lf("2026-10-07", REAL))).toBe(true);
    expect(lf("2026-11-07", REAL)).toBeUndefined();
  });
  it("Oct 7: only real attendees get late pay, once", () => {
    const rec = { date: "2026-10-07", clovers: 3, granted: [], pending: "limitedFashion" as const, popupSeen: true, at: 1 };
    expect(sp2({}, {}, REAL)).toHaveLength(0);
    const out = sp2({ "2026-10-07": rec }, {}, REAL);
    expect(out).toHaveLength(1);
    expect(sp2({ "2026-10-07": rec }, { "2026-10-07:2026-10-fashion": { rewardId: "2026-10-fashion", date: "2026-10-07", itemId: "headband:mapleleaf", at: 1 } }, REAL)).toHaveLength(0);
  });
  it("Oct 28 first visit pays figure; no second check-in", () => {
    const r = ja({}, "2026-10-28", 1, REAL)!;
    expect(r.granted.some((g) => g.kind === "limitedFurniture" && g.id === "acornsquirrel")).toBe(true);
    expect(ja({ "2026-10-28": r }, "2026-10-28", 2, REAL)).toBeNull();
  });
});
