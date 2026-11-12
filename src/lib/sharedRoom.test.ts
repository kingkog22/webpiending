import { describe, expect, it } from "vitest";
import { ROOM_COLORS } from "./catalog";
import type { Placement } from "./store";
import { ROOM_LEVELS, SHARED_FREE_FURNITURE, boundsForLevel, canExpand, defaultSharedState, levelOf, sharedLimitOf, permsOf, sharedAvailableFurniture, validateSharedPlacements } from "./sharedRoom";

const room = { id: "r", name: "r", code: "AAAAAA", hostId: "h", members: [{ id: "h" }, { id: "m" }, { id: "n" }] } as never;

describe("shared room stage 1", () => {
  it("free set = basic non-limited furniture only", () => {
    expect(SHARED_FREE_FURNITURE).toContain("sofa");
    expect(SHARED_FREE_FURNITURE).not.toContain("acornsquirrel");
    expect(SHARED_FREE_FURNITURE).not.toContain("tree");
  });
  it("keeps previously purchased items usable", () => {
    const st = { ...defaultSharedState(), owned: ["tree"] };
    expect(sharedAvailableFurniture(st)).toContain("tree");
  });
  it("places free furniture without clovers, caps additions, keeps over-cap rows", () => {
    const st = { ...defaultSharedState(), clovers: 0, placements: [] as Placement[] };
    const one: Placement[] = [{ uid: "a", furnitureId: "beanbag", x: 0, z: 0, rot: 0 }];
    expect(validateSharedPlacements(st, one)).toBe(true);
    const three: Placement[] = ["a", "b", "c"].map((uid) => ({ uid, furnitureId: "beanbag", x: 0, z: 0, rot: 0 }));
    expect(validateSharedPlacements(st, three)).toBe(false);
    const over = { ...st, placements: [{ uid: "x", furnitureId: "sofa", x: 0, z: 0, rot: 0 }, { uid: "y", furnitureId: "sofa", x: 1, z: 0, rot: 0 }] };
    expect(validateSharedPlacements(over, over.placements.map((p) => ({ ...p, rot: 1 })))).toBe(true);
    expect(validateSharedPlacements(over, [...over.placements, { uid: "z", furnitureId: "sofa", x: 2, z: 0, rot: 0 }])).toBe(false);
    expect(validateSharedPlacements(st, [{ uid: "q", furnitureId: "acornsquirrel", x: 0, z: 0, rot: 0 }])).toBe(false);
  });
  it("host always decorates, new members don't, granted members do", () => {
    expect(permsOf(room, {}, "h").decorate).toBe(true);
    expect(permsOf(room, {}, "n").decorate).toBe(false);
    expect(permsOf(room, { m: { decorate: true, purchase: false } }, "m").decorate).toBe(true);
  });
  it("uses the same 6 room colors as the personal room", () => {
    expect(ROOM_COLORS.map((c) => c.id)).toEqual(["white", "ivory", "pink", "lavender", "sky", "mint"]);
  });
});

describe("shared room expansion (2-A)", () => {
  const mk = (n: number) => ({ id: "r", name: "r", code: "A", hostId: "h", members: Array.from({ length: n }, (_, i) => ({ id: i ? `m${i}` : "h" })) }) as never;
  it("starts at Lv.1 and keeps existing rooms at original size", () => {
    expect(levelOf(defaultSharedState())).toBe(1);
    expect(boundsForLevel(1)).toEqual({ minX: -3, maxX: 3, minZ: -3, maxZ: 3 });
  });
  it("needs 3 / 5 members, host only, one step at a time", () => {
    const st = defaultSharedState();
    expect(canExpand(mk(2), st, "h").ok).toBe(false);
    expect(canExpand(mk(3), st, "h")).toEqual({ ok: true, next: 2 });
    expect(canExpand(mk(5), st, "m1").ok).toBe(false);
    expect(canExpand(mk(5), st, "h")).toEqual({ ok: true, next: 2 });
    expect(canExpand(mk(4), { ...st, level: 2 }, "h").ok).toBe(false);
    expect(canExpand(mk(5), { ...st, level: 2 }, "h")).toEqual({ ok: true, next: 3 });
    expect(canExpand(mk(9), { ...st, level: 3 }, "h").ok).toBe(false);
  });
  it("area ratios ≈ 1.4x / 1.8x and per-level caps grow but stay limited", () => {
    const area = (l: 1 | 2 | 3) => ROOM_LEVELS[l - 1]!.side ** 2 / 36;
    expect(area(2)).toBeCloseTo(1.4, 1);
    expect(area(3)).toBeCloseTo(1.8, 1);
    expect(sharedLimitOf("sofa", 1)).toBe(1);
    expect(sharedLimitOf("sofa", 2)).toBe(2);
    expect(sharedLimitOf("acornsquirrel", 3)).toBe(1);
    const st = { ...defaultSharedState(), level: 2 as const, placements: [] as Placement[] };
    const three = ["a", "b", "c"].map((uid) => ({ uid, furnitureId: "beanbag", x: 0, z: 0, rot: 0 }));
    expect(validateSharedPlacements(st, three)).toBe(true);
  });
});
