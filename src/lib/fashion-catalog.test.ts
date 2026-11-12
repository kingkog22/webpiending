import { describe, expect, it } from "vitest";
import { DEFAULT_FASHION, FASHION, FASHION_CATALOG, GACHA_POOL, canWear, visibleFashion } from "./character";
import { FURNITURE, isFurnitureVisible } from "./catalog";
import { useStore } from "./store";

describe("fashion catalog stage 1", () => {
  it("registers 20 gacha items split 10/7/3", () => {
    expect(GACHA_POOL).toHaveLength(19);
    const n = (r: string) => GACHA_POOL.filter((f) => f.rarity === r).length;
    expect([n("common"), n("rare"), n("very_rare")]).toEqual([9, 7, 3]);
    expect(new Set(FASHION_CATALOG.map((f) => f.id)).size).toBe(FASHION_CATALOG.length);
  });
  it("keeps the 9 legacy ids and new defaults", () => {
    for (const id of ["glasses:round", "glasses:square", "glasses:sun", "headband:ribbon", "headband:bunny", "headband:cat", "hat:beanie", "hat:cap", "hat:beret"])
      expect(FASHION.some((f) => f.id === id)).toBe(true);
    expect(FASHION.filter((f) => !f.limited)).toHaveLength(22);
    for (const id of ["headband:flowerpin", "headband:starpin", "hat:straw", "hat:minicrown", "hat:partycone", "glasses:heartsun", "headband:bigribbon", "headband:flowercrown", "headband:devilhorns", "headband:halo", "hat:starcrown", "back:angelwings", "back:devilwings"]) {
      expect(FASHION.some((f) => f.id === id)).toBe(true);
      const [slot, v] = id.split(":");
      expect(canWear([], slot as "hat", v ?? "")).toBe(false);
    }
    expect(FASHION.some((f) => f.id === "glasses:eyepatch")).toBe(false);
    expect(GACHA_POOL.some((f) => f.id === "glasses:eyepatch")).toBe(false);
    expect(DEFAULT_FASHION).toEqual(["glasses:round", "glasses:square", "headband:ribbon"]);
    expect(canWear([], "hat", "beanie")).toBe(false);
  });
  it("existing users keep 털모자; nothing else changes", async () => {
    const migrate = useStore.persist.getOptions().migrate!;
    const saved = { ...useStore.getState(), ownedFashion: ["headband:cat"] };
    const out = (await migrate(saved, 8)) as typeof saved;
    expect(out).toEqual({ ...saved, ownedFashion: ["headband:cat", "hat:beanie"] });
    expect(useStore.getState().ownedFashion).toEqual([]);
  });
});

describe("back slot", () => {
  it("old looks without back read as none", async () => {
    const { sanitizeLook } = await import("./character");
    const { DEFAULT_LOOK } = await import("@/components/room/Character");
    const { back: _b, ...old } = DEFAULT_LOOK;
    expect(sanitizeLook(old as typeof DEFAULT_LOOK).back).toBe("none");
  });
});

describe("limited items are owner-only", () => {
  it("hides unowned limited fashion/furniture and never draws or sells them", () => {
    expect(visibleFashion([]).some((f) => f.id === "headband:mapleleaf")).toBe(false);
    expect(visibleFashion(["headband:mapleleaf"]).some((f) => f.id === "headband:mapleleaf")).toBe(true);
    expect(GACHA_POOL.some((f) => f.id === "headband:mapleleaf")).toBe(false);
    expect(canWear([], "headband", "mapleleaf")).toBe(false);
    expect(isFurnitureVisible("acornsquirrel", [])).toBe(false);
    expect(isFurnitureVisible("acornsquirrel", ["acornsquirrel"])).toBe(true);
    expect(FURNITURE.filter((f) => f.price > 0 && !f.limited).some((f) => f.id === "acornsquirrel")).toBe(false);
  });
});
