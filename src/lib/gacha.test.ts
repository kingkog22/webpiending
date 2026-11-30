import { describe, expect, it } from "vitest";
import { GACHA_POOL } from "./character";
import { effectiveRates, performDraw, pickItem, unownedPool } from "./gacha";

const ids = (r: string) => GACHA_POOL.filter((f) => f.rarity === r).map((f) => f.id);
const w = (o: Partial<{ clovers: number; fashionTickets: number; ownedFashion: string[] }> = {}) =>
  ({ clovers: 100, fashionTickets: 3, ownedFashion: [] as string[], ...o });

describe("fashion gacha", () => {
  it("pool is 13/19/7 and excludes defaults + eyepatch", () => {
    expect([ids("common").length, ids("rare").length, ids("very_rare").length]).toEqual([13, 19, 7]);
    for (const x of ["glasses:round", "glasses:square", "neck:scarf", "glasses:eyepatch"]) expect(GACHA_POOL.some((f) => f.id === x)).toBe(false);
  });
  it("never returns owned items", () => {
    const owned = [...ids("common"), ...ids("rare").slice(0, 6), "back:angelwings"];
    for (let i = 0; i < 500; i++) expect(owned.includes(pickItem(owned)!.id)).toBe(false);
  });
  it("redistributes rates", () => {
    const r = effectiveRates(ids("common"));
    expect(r.common).toBe(0);
    expect(r.rare).toBeCloseTo(25 / 30);
    expect(r.very_rare).toBeCloseTo(5 / 30);
    expect(effectiveRates([...ids("common"), ...ids("very_rare")]).rare).toBe(1);
  });
  it("stops when everything is owned", () => {
    const all = GACHA_POOL.map((f) => f.id);
    expect(unownedPool(all).length).toBe(0);
    expect(performDraw(w({ ownedFashion: all }), "clover")).toEqual({ ok: false, reason: "complete" });
  });
  it("clover pay deducts only clovers; ticket pay only tickets", () => {
    const a = performDraw(w(), "clover");
    expect(a.ok && [a.next.clovers, a.next.fashionTickets, a.next.ownedFashion.length]).toEqual([70, 3, 1]);
    const b = performDraw(w(), "ticket");
    expect(b.ok && [b.next.clovers, b.next.fashionTickets]).toEqual([100, 2]);
    expect(b.ok && b.record.payment).toBe("ticket");
  });
  it("insufficient funds changes nothing", () => {
    expect(performDraw(w({ clovers: 29 }), "clover")).toEqual({ ok: false, reason: "funds" });
    expect(performDraw(w({ fashionTickets: 0 }), "ticket")).toEqual({ ok: false, reason: "funds" });
  });
  it("collects all 39 without duplicates", () => {
    const total = GACHA_POOL.length;
    let s = w({ clovers: 30 * total });
    for (let i = 0; i < total; i++) { const r = performDraw(s, "clover"); expect(r.ok).toBe(true); if (r.ok) s = r.next; }
    expect(new Set(s.ownedFashion).size).toBe(total);
    expect(s.clovers).toBe(0);
  });
});
