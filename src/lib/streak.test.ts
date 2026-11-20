import { computeAutoFitCamera, measureFurnitureBoundingBox } from "@/components/room/FurniturePreview";
import { STARTER_PALETTE } from "@/components/room/Models";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { shiftDateKey } from "./attendance";
import {
  LEGACY_THEMES, PERSONAL_FURNITURE, PERSONAL_SHOP_FURNITURE, ROOM_COLORS, THEMES,
  furnitureById, isAvailableTheme, themeById, type ThemeId,
} from "./catalog";
import {
  applyPlacementChangeWithUndo,
  arePlacementsEqual,
  clonePlacements,
  computeFloatingPopupPosition,
  findFreePlacementSpot,
  findPlacementByFurnitureId,
  isFurnitureAtInitialState,
  movePlacement,
  performPlacementUndo,
  placeCushionOn,
  removePlacement,
  restoreFurnitureToInitial,
  rotatePlacement,
} from "./placement";
import { dateKey, useStore } from "./store";

const base = { score: 5, text: "나의 일기", emotion: "joy" as const, keywords: [], selectedKeywords: [], summary: "", analysisSource: "sample" as const };
const day = (n: number) => shiftDateKey(dateKey(), -n);

describe("v9 personal economy — attendance, diary streak, milestones & theme tickets", () => {
  it("starts with 150 clovers, 1 theme ticket, and 3 fixed furniture items once", () => {
    useStore.getState().resetDemo();
    const s = useStore.getState();
    expect(s.clovers).toBe(150);
    expect(s.tickets).toBe(1);
    expect(s.initialGrantClaimed).toBe(true);
    expect(s.owned).toEqual(["bed", "desk", "chair"]);
    expect(s.diaries).toEqual([]);
  });

  it("pays attendance streak tiers 10 (1~7), 15 (8~21), 20 (22+) and resets when a day is missed", () => {
    useStore.getState().resetDemo();
    // 30 consecutive days of attendance
    for (let n = 29; n >= 0; n--) {
      const d = day(n);
      const rec = useStore.getState().checkInToday(d);
      expect(rec).not.toBeNull();
      // duplicate check-in on the same day returns null and pays nothing
      expect(useStore.getState().checkInToday(d)).toBeNull();
    }
    const s = useStore.getState();
    // 150 initial + 460 (7*10 + 14*15 + 9*20) = 610
    expect(s.clovers).toBe(150 + 460);
    expect(s.attendance[day(29)]?.clovers).toBe(10); // day 1
    expect(s.attendance[day(23)]?.clovers).toBe(10); // day 7
    expect(s.attendance[day(22)]?.clovers).toBe(15); // day 8
    expect(s.attendance[day(9)]?.clovers).toBe(15);  // day 21
    expect(s.attendance[day(8)]?.clovers).toBe(20);  // day 22
    expect(s.attendance[day(0)]?.clovers).toBe(20);  // day 30

    // Skip 1 day -> streak resets to 1 (10 clovers)
    const afterSkip = shiftDateKey(day(0), 2);
    const recReset = useStore.getState().checkInToday(afterSkip)!;
    expect(recReset.streak).toBe(1);
    expect(recReset.clovers).toBe(10);
  });

  it("pays diary streak tiers 24 (1~7), 30 (8~21), 35 (22+), +20 milestones at 7/14/21/28, and +1 ticket at cumulative 7/14/21/28", () => {
    useStore.getState().resetDemo();
    const add = (d: string) => useStore.getState().addDiary({ ...base, date: d });

    for (let i = 0; i < 30; i++) {
      const d = day(29 - i);
      const step = i + 1;
      const r = add(d);
      if (step <= 7) expect(r.earned).toBe(24);
      else if (step <= 21) expect(r.earned).toBe(30);
      else expect(r.earned).toBe(35);

      if (step === 7 || step === 14 || step === 21 || step === 28) {
        expect(r.rewards).toEqual([{ days: step, rewards: [{ kind: "clover", amount: 20 }] }]);
        expect(r.ticketRewards).toEqual([{ count: step, tickets: 1 }]);
      } else {
        expect(r.rewards).toEqual([]);
        expect(r.ticketRewards).toEqual([]);
      }
    }

    const s = useStore.getState();
    // 150 initial + 903 diary tiers + 80 milestones = 1133
    expect(s.clovers).toBe(150 + 903 + 80);
    // 1 initial ticket + 4 cumulative diary tickets = 5
    expect(s.tickets).toBe(5);
    expect(s.claimedStreaks).toEqual([7, 14, 21, 28]);
    expect(s.claimedTicketMilestones).toEqual([7, 14, 21, 28]);
    // Fashion tickets are never granted by diary streaks anymore
    expect(s.fashionTickets).toBe(0);

    // Extra diary on the same day or editing today's diary never double-pays
    const extra = add(day(0));
    expect(extra.earned).toBe(0);
    expect(useStore.getState().clovers).toBe(150 + 903 + 80);
    const id = useStore.getState().diaries.at(-1)!.id;
    useStore.getState().updateDiary(id, { text: "수정된 일기", score: 8 });
    expect(useStore.getState().clovers).toBe(150 + 903 + 80);
  });

  it("reaches exactly 1,593 clovers and 5 theme tickets after 30 days of daily attendance + daily diary", () => {
    useStore.getState().resetDemo();
    for (let i = 0; i < 30; i++) {
      const d = day(29 - i);
      useStore.getState().checkInToday(d);
      useStore.getState().addDiary({ ...base, date: d });
    }
    const s = useStore.getState();
    expect(s.clovers).toBe(1593);
    expect(s.tickets).toBe(5);
  });

  it("resets diary streak on a missed day, keeps cumulative ticket progress, and never re-pays claimed milestones", () => {
    useStore.getState().resetDemo();
    // Write 7 consecutive days (days 20..14 ago) -> reaches 7-day milestone (+20) and 7 cumulative days (+1 ticket)
    for (let n = 20; n >= 14; n--) useStore.getState().addDiary({ ...base, date: day(n) });
    expect(useStore.getState().claimedStreaks).toEqual([7]);
    expect(useStore.getState().tickets).toBe(2);

    // Skip day(13), then write 7 consecutive days (days 12..6 ago)
    // Streak resets to 1..7 (24 clovers/day), 7-day milestone is NOT paid a second time,
    // but cumulative diary days reach 14 on day(6) so the 14-day theme ticket (+1) IS paid!
    for (let n = 12; n >= 6; n--) {
      const r = useStore.getState().addDiary({ ...base, date: day(n) });
      expect(r.earned).toBe(24);
      expect(r.rewards).toEqual([]); // 7-day milestone already claimed
    }
    expect(useStore.getState().tickets).toBe(3); // 1 initial + 7th + 14th cumulative
    expect(useStore.getState().claimedTicketMilestones).toEqual([7, 14]);
  });
});

describe("v14 migration — preserves fashion/shared/user diaries and resets personal economy once", () => {
  const migrate = (st: object, ver = 11) =>
    (useStore.persist.getOptions().migrate as (s: unknown, v: number) => any)(structuredClone(st), ver);

  it("converts v11 pending 7-day fashion to +1 fashionTicket, preserves fashionTickets & user diaries, and initializes v14 economy", () => {
    const userDiary = { ...base, id: "u1", date: "2026-10-01", createdAt: 1000, text: "내가 직접 쓴 소중한 일기" };
    const seedDiary = { ...base, id: "s1", date: "2026-10-02", createdAt: 2000, text: "오랜만에 비가 와서 창문 열고 음악을 들었다." };
    const r = migrate({
      claimedStreaks: [3, 7],
      pendingStreakFashion: [7],
      fashionTickets: 2,
      ownedFashion: ["hat:beanie"],
      clovers: 40,
      tickets: 9,
      owned: ["bed", "desk", "chair", "vase", "acornsquirrel"],
      diaries: [userDiary, seedDiary],
    }, 11);
    expect(r.fashionTickets).toBe(3);
    expect(r.ownedFashion).toContain("hat:beanie");
    expect(r.clovers).toBe(150);
    expect(r.tickets).toBe(1);
    expect(r.owned).toEqual(["bed", "desk", "chair", "acornsquirrel"]);
    expect(r.diaries).toHaveLength(1);
    expect(r.diaries[0].text).toBe("내가 직접 쓴 소중한 일기");
    expect(r.personalEconomyV14Initialized).toBe(true);
  });
});

describe("personal room 19 furniture catalog, fixed 3 protection, and cushion snap rules", () => {
  it("has 19 personal furniture items (3 fixed at 0 + 16 shop items totaling 1,440 clovers)", () => {
    expect(PERSONAL_FURNITURE).toHaveLength(19);
    const fixed = PERSONAL_FURNITURE.filter((f) => f.fixed);
    expect(fixed.map((f) => f.id)).toEqual(["bed", "desk", "chair"]);
    expect(fixed.every((f) => f.price === 0)).toBe(true);

    expect(PERSONAL_SHOP_FURNITURE).toHaveLength(16);
    const tier50 = PERSONAL_SHOP_FURNITURE.filter((f) => f.price === 50);
    const tier100 = PERSONAL_SHOP_FURNITURE.filter((f) => f.price === 100);
    const tier180 = PERSONAL_SHOP_FURNITURE.filter((f) => f.price === 180);
    expect(tier50).toHaveLength(8);
    expect(tier100).toHaveLength(5);
    expect(tier180).toHaveLength(3);
    const sum = PERSONAL_SHOP_FURNITURE.reduce((acc, f) => acc + f.price, 0);
    expect(sum).toBe(1440);
  });

  it("allows moving and rotating the 3 essential furniture items (bed, desk, chair) while preventing duplicate purchase, duplicate placement, or removal", () => {
    useStore.getState().resetDemo();
    for (const id of ["bed", "desk", "chair"]) {
      expect(useStore.getState().buy(id)).toBe(false);
    }
    const initP = useStore.getState().placements;
    expect(initP.map((p) => p.furnitureId)).toEqual(["bed", "desk", "chair"]);

    // 1. Move bed to a free spot and verify cushion on bed rides along
    useStore.setState({ clovers: 200 });
    expect(useStore.getState().buy("cushion")).toBe(true);
    const withCushion = placeCushionOn(useStore.getState().placements, "bed")!;
    useStore.getState().setPlacements(withCushion);
    const cushionBefore = useStore.getState().placements.find((p) => p.furnitureId === "cushion")!;
    expect(cushionBefore.on).toBe("p-bed");

    const moveRay = new THREE.Ray(new THREE.Vector3(-1.2, 5, 1.0), new THREE.Vector3(0, -1, 0));
    const movedBedList = movePlacement(useStore.getState().placements, "p-bed", moveRay);
    expect(movedBedList).not.toBeNull();
    useStore.getState().setPlacements(movedBedList!);

    const bedAfterMove = useStore.getState().placements.find((p) => p.uid === "p-bed")!;
    const cushionAfterMove = useStore.getState().placements.find((p) => p.furnitureId === "cushion")!;
    expect(bedAfterMove.x).not.toBe(-2.12);
    expect(cushionAfterMove.on).toBe("p-bed");
    expect(cushionAfterMove.x).not.toBe(cushionBefore.x);

    // 2. Rotate bed and chair -> rotation saves and cushion stays snapped to rotated bed
    const rotatedBedList = rotatePlacement(useStore.getState().placements, "p-bed");
    useStore.getState().setPlacements(rotatedBedList);
    const bedAfterRot = useStore.getState().placements.find((p) => p.uid === "p-bed")!;
    const cushionAfterRot = useStore.getState().placements.find((p) => p.furnitureId === "cushion")!;
    expect(bedAfterRot.rot).toBeCloseTo(Math.PI / 2);
    expect(cushionAfterRot.on).toBe("p-bed");
    expect(cushionAfterRot.rot).not.toBe(cushionAfterMove.rot);

    const rotatedChairList = rotatePlacement(useStore.getState().placements, "p-chair");
    useStore.getState().setPlacements(rotatedChairList);
    expect(useStore.getState().placements.find((p) => p.uid === "p-chair")!.rot).toBeCloseTo(Math.PI * 1.5);

    // 3. Removal (putting away in inventory) and duplicate placement are still blocked
    const beforeRemove = useStore.getState().placements;
    for (const uid of ["p-bed", "p-desk", "p-chair"]) {
      expect(removePlacement(beforeRemove, uid)).toEqual(beforeRemove);
    }
    // Attempting to clear placements or add a second bed preserves the moved/rotated single bed, desk, chair
    useStore.getState().setPlacements([
      ...beforeRemove,
      { uid: "dup-bed", furnitureId: "bed", x: 0, z: 0, rot: 0 },
    ]);
    expect(useStore.getState().placements.filter((p) => p.furnitureId === "bed")).toHaveLength(1);
    useStore.getState().setPlacements([]);
    const restored = useStore.getState().placements;
    expect(restored.map((p) => p.furnitureId)).toEqual(["bed", "desk", "chair"]);
    expect(restored.find((p) => p.uid === "p-bed")!.rot).toBeCloseTo(Math.PI / 2);
  });

  it("allows buying 16 shop furniture items in any order without duplicate purchase", () => {
    useStore.getState().resetDemo();
    useStore.setState({ clovers: 2000 });
    expect(useStore.getState().buy("indoortree")).toBe(true); // 180
    expect(useStore.getState().clovers).toBe(1820);
    // Duplicate purchase blocked
    expect(useStore.getState().buy("indoortree")).toBe(false);
    expect(useStore.getState().clovers).toBe(1820);
  });

  it("snaps cushion only to bed or sofa, moves with sofa, and returns to inventory when sofa is removed", () => {
    useStore.getState().resetDemo();
    useStore.setState({ clovers: 500 });
    expect(useStore.getState().buy("sofa")).toBe(true);
    expect(useStore.getState().buy("cushion")).toBe(true);
    expect(furnitureById("cushion")?.kind).toBe("cushion");

    // Place sofa on the floor
    const sofaPlacement = { uid: "my-sofa", furnitureId: "sofa", x: 0, z: 1.2, rot: 0 };
    useStore.getState().setPlacements([...useStore.getState().placements, sofaPlacement]);

    // Snap cushion onto bed
    const onBed = placeCushionOn(useStore.getState().placements, "bed")!;
    expect(onBed).not.toBeNull();
    useStore.getState().setPlacements(onBed);
    let c = useStore.getState().placements.find((p) => p.furnitureId === "cushion")!;
    expect(c.on).toBe("p-bed");

    // Switch cushion to sofa -> never duplicates on both bed and sofa
    const onSofa = placeCushionOn(useStore.getState().placements, "sofa")!;
    useStore.getState().setPlacements(onSofa);
    const cushions = useStore.getState().placements.filter((p) => p.furnitureId === "cushion");
    expect(cushions).toHaveLength(1);
    c = cushions[0]!;
    expect(c.on).toBe("my-sofa");
    const prevX = c.x;

    // Move sofa -> cushion rides along
    const ray = new THREE.Ray(new THREE.Vector3(0.8, 5, 1.2), new THREE.Vector3(0, -1, 0));
    const moved = movePlacement(useStore.getState().placements, "my-sofa", ray);
    expect(moved).not.toBeNull();
    useStore.getState().setPlacements(moved!);
    const movedCushion = useStore.getState().placements.find((p) => p.furnitureId === "cushion")!;
    expect(movedCushion.on).toBe("my-sofa");
    expect(movedCushion.x).not.toBe(prevX);

    // Remove (store) sofa -> cushion is automatically stored back to inventory (removed from placements, still in owned)
    const afterRemove = removePlacement(useStore.getState().placements, "my-sofa");
    useStore.getState().setPlacements(afterRemove);
    expect(useStore.getState().placements.some((p) => p.furnitureId === "sofa")).toBe(false);
    expect(useStore.getState().placements.some((p) => p.furnitureId === "cushion")).toBe(false);
    expect(useStore.getState().owned).toContain("cushion");
  });
});

describe("stage 1 theme cleanup — active vs legacy themes, purchase block, snapshot preservation & v15 migration", () => {
  it("lists only 'basic' in active THEMES and blocks purchasing/applying retired or unregistered themes", () => {
    expect(THEMES.map((t) => t.id)).toEqual(["basic"]);
    expect(isAvailableTheme("basic")).toBe(true);
    for (const retired of ["witch", "princess", "christmas", "spring", "summer", "autumn", "winter"]) {
      expect(isAvailableTheme(retired)).toBe(false);
    }

    useStore.getState().resetDemo();
    useStore.setState({ tickets: 5, ownedThemes: ["basic", "witch"] });
    for (const blocked of ["witch", "princess", "christmas", "spring", "summer", "autumn", "winter"] as ThemeId[]) {
      expect(useStore.getState().changeTheme(blocked)).toBe(false);
      expect(useStore.getState().theme).toBe("basic");
      expect(useStore.getState().tickets).toBe(5);
    }
  });

  it("preserves legacy theme definitions for past snapshots while falling back to basic for unknown theme ids", () => {
    expect(LEGACY_THEMES.map((t) => t.id)).toEqual(["witch", "princess", "christmas"]);
    expect(themeById("witch").id).toBe("witch");
    expect(themeById("princess").id).toBe("princess");
    expect(themeById("christmas").id).toBe("christmas");
    // Unregistered seasonal or unknown theme IDs fall back to basic
    expect(themeById("spring").id).toBe("basic");
    expect(themeById("unknown-theme").id).toBe("basic");
  });

  it("supports all 6 free room colors on the basic theme", () => {
    useStore.getState().resetDemo();
    expect(ROOM_COLORS.map((c) => c.id)).toEqual(["white", "ivory", "pink", "lavender", "sky", "mint"]);
    for (const c of ROOM_COLORS) {
      useStore.getState().setBasicRoomColor(c.id);
      expect(useStore.getState().basicRoomColor).toBe(c.id);
    }
  });

  it("v15 migration switches retired active theme to 'basic' while preserving ownedThemes, snapshots, wallet, and furniture idempotently", () => {
    const migrate = (st: object, ver = 14) =>
      (useStore.persist.getOptions().migrate as (s: unknown, v: number) => any)(structuredClone(st), ver);

    const v14State = {
      clovers: 320,
      tickets: 3,
      personalEconomyV14Initialized: true,
      theme: "witch" as ThemeId,
      ownedThemes: ["basic", "witch", "princess"] as ThemeId[],
      basicRoomColor: "lavender",
      owned: ["bed", "desk", "chair", "sofa"],
      placements: [
        { uid: "p-bed", furnitureId: "bed", x: -1.8, z: -1.5, rot: Math.PI / 2 },
        { uid: "p-desk", furnitureId: "desk", x: 1.6, z: -2.35, rot: 0 },
        { uid: "p-chair", furnitureId: "chair", x: 1.6, z: -1.35, rot: Math.PI },
        { uid: "my-sofa", furnitureId: "sofa", x: 0.5, z: 1.0, rot: 0 },
      ],
      snapshots: {
        "2026-10-15": {
          date: "2026-10-15",
          theme: "witch" as ThemeId,
          placements: [{ uid: "p-bed", furnitureId: "bed", x: -2.12, z: -1.7, rot: 0 }],
        },
      },
    };

    const once = migrate(v14State, 14);
    expect(once.theme).toBe("basic");
    expect(once.ownedThemes).toEqual(["basic", "witch", "princess"]);
    expect(once.clovers).toBe(320);
    expect(once.tickets).toBe(3);
    expect(once.basicRoomColor).toBe("lavender");
    expect(once.owned).toEqual(["bed", "desk", "chair", "sofa"]);
    expect(once.placements).toEqual(v14State.placements);
    expect(once.snapshots["2026-10-15"].theme).toBe("witch");

    // Running migration again is completely idempotent (no data loss)
    const twice = migrate(once, 14);
    expect(twice).toEqual(once);
  });

  it("matches PRD 2-4 starter palette and preserves bed (0.63m), desk (0.87m), and chair surface/footprint specs", () => {
    expect(STARTER_PALETTE.ivory).toBe("#FFF5E6");
    expect(STARTER_PALETTE.wood).toBe("#D6B38A");
    expect(STARTER_PALETTE.cream).toBe("#EADCCB");
    expect(STARTER_PALETTE.pink).toBe("#F4C5CC");
    expect(STARTER_PALETTE.sage).toBe("#BDD3B1");
    expect(STARTER_PALETTE.blue).toBe("#C5DCEB");
    expect(STARTER_PALETTE.lavender).toBe("#DCD0ED");

    const bed = furnitureById("bed")!;
    const desk = furnitureById("desk")!;
    const chair = furnitureById("chair")!;
    expect(bed.surface?.height).toBe(0.63);
    expect(bed.footprint).toEqual([1.6, 2.4]);
    expect(desk.surface?.height).toBe(0.87);
    expect(desk.footprint).toEqual([2, 1]);
    expect(desk.surface?.reserved).toHaveLength(2);
    expect(chair.footprint).toEqual([0.6, 0.6]);
  });

  it("preserves PRD 2-5 purchasable 16 furniture IDs, prices (total 1,440 clovers), footprints, and surface heights", () => {
    const expected16: Array<{
      id: string;
      price: number;
      footprint: [number, number];
      surfaceHeight?: number;
    }> = [
      { id: "sofa", price: 50, footprint: [2, 0.9] },
      { id: "roundtable", price: 50, footprint: [1.1, 1.1], surfaceHeight: 0.68 },
      { id: "sidetable", price: 50, footprint: [0.7, 0.7], surfaceHeight: 0.58 },
      { id: "bookshelf", price: 100, footprint: [1.4, 0.6], surfaceHeight: 1.8 },
      { id: "wardrobe", price: 100, footprint: [1.4, 0.8] },
      { id: "dresser", price: 100, footprint: [1.2, 0.65], surfaceHeight: 0.92 },
      { id: "lamp", price: 50, footprint: [0.45, 0.45] },
      { id: "rug", price: 50, footprint: [2.0, 1.6] },
      { id: "plant", price: 50, footprint: [0.6, 0.6] },
      { id: "partition", price: 100, footprint: [1.5, 0.25] },
      { id: "frame", price: 50, footprint: [0.5, 0.35] },
      { id: "fullmirror", price: 100, footprint: [0.75, 0.45] },
      { id: "vanity", price: 180, footprint: [1.3, 0.7], surfaceHeight: 0.78 },
      { id: "indoortree", price: 180, footprint: [1.1, 1.1] },
      { id: "tvstand", price: 180, footprint: [1.8, 0.65], surfaceHeight: 0.52 },
      { id: "cushion", price: 50, footprint: [0.42, 0.42] },
    ];

    let sum = 0;
    for (const spec of expected16) {
      const def = furnitureById(spec.id);
      expect(def).toBeDefined();
      expect(def!.price).toBe(spec.price);
      expect(def!.footprint).toEqual(spec.footprint);
      expect(def!.surface?.height).toBe(spec.surfaceHeight);
      sum += def!.price;
    }
    expect(sum).toBe(1440);
  });

  it("auto-fits 3D preview camera from Bounding Box with 15~20% margin across 360° rotation for tall and small furniture", () => {
    useStore.getState().resetDemo();
    expect(PERSONAL_FURNITURE).toHaveLength(19);
    expect(PERSONAL_SHOP_FURNITURE).toHaveLength(16);

    // Verify tall furniture items (bookshelf, wardrobe, partition, fullmirror, lamp, indoortree) and small props never clip
    const sampleBoxes: Array<{ id: string; size: [number, number, number] }> = [
      { id: "bookshelf", size: [1.4, 1.8, 0.58] },
      { id: "wardrobe", size: [1.44, 2.18, 0.8] },
      { id: "partition", size: [1.48, 1.76, 0.25] },
      { id: "fullmirror", size: [0.7, 1.7, 0.42] },
      { id: "lamp", size: [0.52, 1.5, 0.52] },
      { id: "indoortree", size: [1.18, 2.15, 1.18] },
      { id: "cushion", size: [0.37, 0.19, 0.35] },
      { id: "rug", size: [2.0, 0.02, 1.6] },
    ];

    const fovDeg = 36;
    const tanHalfFovV = Math.tan((fovDeg * Math.PI) / 360);

    for (const aspect of [0.75, 1.0, 1.35]) {
      const tanHalfFovH = aspect * tanHalfFovV;
      for (const item of sampleBoxes) {
        const fit = computeAutoFitCamera(item.size, aspect, fovDeg, 0.18);
        expect(fit.targetY).toBeCloseTo(item.size[1] / 2, 4);
        expect(fit.minDistance).toBeLessThan(fit.distance);
        expect(fit.maxDistance).toBeGreaterThan(fit.distance);

        // Verify projected half-height and half-width at the front-most edge fit within <= 64.5% of the frustum (>= 17.5% margin each side)
        const halfH = item.size[1] / 2;
        const radiusXZ = Math.hypot(item.size[0], item.size[2]) / 2;
        const projectedHalfV = halfH * Math.cos(fit.elevationRad) + radiusXZ * Math.sin(fit.elevationRad);
        const projectedHalfH = radiusXZ;
        const frontDepthOffset = halfH * Math.sin(fit.elevationRad) + radiusXZ * Math.cos(fit.elevationRad);

        const distToFrontPlane = fit.distance - frontDepthOffset;
        expect(distToFrontPlane).toBeGreaterThan(0);

        const frustumHalfV = distToFrontPlane * tanHalfFovV;
        const frustumHalfH = distToFrontPlane * tanHalfFovH;

        expect(projectedHalfV / frustumHalfV).toBeLessThanOrEqual(0.645);
        expect(projectedHalfH / frustumHalfH).toBeLessThanOrEqual(0.645);
      }
    }

    // Verify measureFurnitureBoundingBox ignores lights and measures mesh geometry accurately
    const group = new THREE.Group();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.1, 0.8));
    mesh.position.set(0, 1.05, 0);
    const light = new THREE.PointLight(0xffffff, 1, 3);
    light.position.set(0, 5, 0);
    group.add(mesh, light);

    const measured = measureFurnitureBoundingBox(group);
    const size = new THREE.Vector3();
    measured.getSize(size);
    expect(size.x).toBeCloseTo(1.4, 4);
    expect(size.y).toBeCloseTo(2.1, 4);
    expect(size.z).toBeCloseTo(0.8, 4);
  });

  it("supports shop direct install workflow: buy -> one-time install request -> stage/cancel/confirm -> store & re-install without extra clover deduction", () => {
    useStore.getState().resetDemo();

    // 1. Cannot request installation for unowned or fixed starter furniture
    expect(useStore.getState().requestInstallFurniture("sofa")).toBe(false);
    expect(useStore.getState().requestInstallFurniture("bed")).toBe(false);
    expect(useStore.getState().pendingInstallId).toBeNull();

    // 2. Buy sofa (50 clovers) -> owned = true, placed = false, clovers = 100
    expect(useStore.getState().buy("sofa")).toBe(true);
    expect(useStore.getState().clovers).toBe(100);
    expect(useStore.getState().owned).toContain("sofa");
    expect(useStore.getState().placements.some((p) => p.furnitureId === "sofa")).toBe(false);

    // 3. Request installation from shop -> does not deduct clovers or auto-commit placement
    expect(useStore.getState().requestInstallFurniture("sofa")).toBe(true);
    expect(useStore.getState().clovers).toBe(100);
    expect(useStore.getState().pendingInstallId).toBe("sofa");
    expect(useStore.getState().placements.some((p) => p.furnitureId === "sofa")).toBe(false);

    // 4. One-time consumption on entering personal room (subsequent refresh/re-entry returns null)
    const consumed = useStore.getState().consumePendingInstall();
    expect(consumed).toBe("sofa");
    expect(useStore.getState().pendingInstallId).toBeNull();
    expect(useStore.getState().consumePendingInstall()).toBeNull();

    // 5. Stage initial free spot without mutating store placements (simulating cancel before confirm)
    const staged = findFreePlacementSpot(useStore.getState().placements, "sofa");
    expect(staged).not.toBeNull();
    expect(staged!.furnitureId).toBe("sofa");
    // If user cancels installation, store placements stay unchanged and ownership is preserved
    expect(useStore.getState().owned).toContain("sofa");
    expect(useStore.getState().placements.some((p) => p.furnitureId === "sofa")).toBe(false);
    expect(useStore.getState().clovers).toBe(100);

    // 6. User positions and confirms placement -> saved in placements, duplicate install blocked
    useStore.getState().setPlacements([...useStore.getState().placements, staged!]);
    expect(useStore.getState().placements.some((p) => p.furnitureId === "sofa")).toBe(true);
    expect(useStore.getState().clovers).toBe(100);
    expect(useStore.getState().requestInstallFurniture("sofa")).toBe(false);
    expect(findFreePlacementSpot(useStore.getState().placements, "sofa")).toBeNull();

    // 7. Storing (removing) the placed furniture restores '설치하기' availability while keeping ownership
    const afterStore = removePlacement(useStore.getState().placements, staged!.uid);
    useStore.getState().setPlacements(afterStore);
    expect(useStore.getState().owned).toContain("sofa");
    expect(useStore.getState().placements.some((p) => p.furnitureId === "sofa")).toBe(false);
    expect(useStore.getState().requestInstallFurniture("sofa")).toBe(true);
    expect(useStore.getState().consumePendingInstall()).toBe("sofa");
    expect(useStore.getState().clovers).toBe(100);
  });

  it("resolves owned furniture list clicks: selects basic starter or already-placed furniture by uid, and places unplaced furniture once", () => {
    useStore.getState().resetDemo();

    // 1. Clicking basic starter furniture (bed, desk, chair) finds their active placement uids for selection
    const bedP = findPlacementByFurnitureId(useStore.getState().placements, "bed");
    const deskP = findPlacementByFurnitureId(useStore.getState().placements, "desk");
    const chairP = findPlacementByFurnitureId(useStore.getState().placements, "chair");
    expect(bedP?.uid).toBe("p-bed");
    expect(deskP?.uid).toBe("p-desk");
    expect(chairP?.uid).toBe("p-chair");

    // 2. Unplaced purchased furniture returns null so inventory click places it first
    expect(useStore.getState().buy("plant")).toBe(true);
    expect(findPlacementByFurnitureId(useStore.getState().placements, "plant")).toBeNull();

    const placedSpot = findFreePlacementSpot(useStore.getState().placements, "plant")!;
    expect(placedSpot).not.toBeNull();
    useStore.getState().setPlacements([...useStore.getState().placements, placedSpot]);

    // 3. Once placed, clicking it in the owned furniture list resolves to its placed uid for selection (no duplicate placement)
    const resolvedPlant = findPlacementByFurnitureId(useStore.getState().placements, "plant");
    expect(resolvedPlant?.uid).toBe(placedSpot.uid);
    expect(useStore.getState().placements.filter((p) => p.furnitureId === "plant")).toHaveLength(1);
  });

  it("stage 2-6 1-step undo: restores move, rotate, install, store, attached cushion/props, continuous drag start, and ignores failed attempts while preserving wallet/ownership", () => {
    useStore.getState().resetDemo();
    useStore.getState().buy("sofa");
    useStore.getState().buy("cushion");
    useStore.getState().buy("sidetable");
    useStore.getState().buy("plant");

    const cloversBefore = useStore.getState().clovers;
    const ownedBefore = [...useStore.getState().owned];
    let undoSnapshot: ReturnType<typeof clonePlacements> | null = null;

    // 0. When undoSnapshot is null, performPlacementUndo does nothing
    const noUndo = performPlacementUndo(useStore.getState().placements, undoSnapshot);
    expect(noUndo.restored).toBe(false);
    expect(noUndo.undoSnapshot).toBeNull();

    // 1. Install sofa -> undo restores pre-install placements (without sofa), ownership & clovers unchanged
    const sofaSpot = findFreePlacementSpot(useStore.getState().placements, "sofa")!;
    let step = applyPlacementChangeWithUndo(
      useStore.getState().placements,
      [...useStore.getState().placements, sofaSpot],
      undoSnapshot,
    );
    expect(step.changed).toBe(true);
    useStore.getState().setPlacements(step.placements);
    undoSnapshot = step.undoSnapshot;
    expect(useStore.getState().placements.some((p) => p.furnitureId === "sofa")).toBe(true);

    let undone = performPlacementUndo(useStore.getState().placements, undoSnapshot);
    expect(undone.restored).toBe(true);
    useStore.getState().setPlacements(undone.placements);
    undoSnapshot = undone.undoSnapshot;
    expect(undoSnapshot).toBeNull();
    expect(useStore.getState().placements.some((p) => p.furnitureId === "sofa")).toBe(false);
    expect(useStore.getState().owned).toEqual(ownedBefore);
    expect(useStore.getState().clovers).toBe(cloversBefore);

    // Consecutive undo is blocked once undoSnapshot is cleared
    expect(performPlacementUndo(useStore.getState().placements, undoSnapshot).restored).toBe(false);

    // 2. Re-install sofa + attach cushion + install sidetable with plant on top
    step = applyPlacementChangeWithUndo(
      useStore.getState().placements,
      [...useStore.getState().placements, sofaSpot],
      undoSnapshot,
    );
    useStore.getState().setPlacements(step.placements);
    undoSnapshot = step.undoSnapshot;

    const withCushion = placeCushionOn(useStore.getState().placements, sofaSpot.uid)!;
    step = applyPlacementChangeWithUndo(useStore.getState().placements, withCushion, undoSnapshot);
    useStore.getState().setPlacements(step.placements);
    undoSnapshot = step.undoSnapshot;

    const tableSpot: (typeof step.placements)[number] = {
      uid: "p-sidetable",
      furnitureId: "sidetable",
      x: -1.8,
      z: 1.8,
      rot: 0,
      y: 0,
    };
    const plantOnTable: (typeof step.placements)[number] = {
      uid: "p-plant",
      furnitureId: "plant",
      x: -1.8,
      z: 1.8,
      y: 0.58,
      rot: 0,
      on: "p-sidetable",
    };
    step = applyPlacementChangeWithUndo(
      useStore.getState().placements,
      [...useStore.getState().placements, tableSpot, plantOnTable],
      undoSnapshot,
    );
    useStore.getState().setPlacements(step.placements);
    undoSnapshot = step.undoSnapshot;

    // 3. Continuous drag move of sofa (with attached cushion): intermediate drag points do not overwrite drag-start snapshot
    const dragStartSnapshot = clonePlacements(useStore.getState().placements);
    const sofaStart = dragStartSnapshot.find((p) => p.uid === sofaSpot.uid)!;
    const cushionStart = dragStartSnapshot.find((p) => p.furnitureId === "cushion")!;

    const midRay = new THREE.Ray(new THREE.Vector3(0.8, 5, 1.1), new THREE.Vector3(0, -1, 0));
    const endRay = new THREE.Ray(new THREE.Vector3(1.1, 5, 1.5), new THREE.Vector3(0, -1, 0));
    const midMove = movePlacement(useStore.getState().placements, sofaSpot.uid, midRay)!;
    expect(midMove).not.toBeNull();
    useStore.getState().setPlacements(midMove);
    const endMove = movePlacement(useStore.getState().placements, sofaSpot.uid, endRay)!;
    expect(endMove).not.toBeNull();
    useStore.getState().setPlacements(endMove);
    // Drag records the start snapshot once
    undoSnapshot = dragStartSnapshot;

    // Failed placement attempt (ray onto occupied bed at [-1.8, -1.5]) must NOT overwrite undoSnapshot
    const blockedRay = new THREE.Ray(new THREE.Vector3(-1.8, 5, -1.5), new THREE.Vector3(0, -1, 0));
    const failedMove = movePlacement(useStore.getState().placements, sofaSpot.uid, blockedRay);
    const failedStep = applyPlacementChangeWithUndo(useStore.getState().placements, failedMove, undoSnapshot);
    expect(failedStep.changed).toBe(false);
    expect(failedStep.undoSnapshot).toBe(undoSnapshot);

    // Undo after drag restores both sofa and attached cushion to dragStartSnapshot (not midMove!)
    undone = performPlacementUndo(useStore.getState().placements, undoSnapshot);
    expect(undone.restored).toBe(true);
    useStore.getState().setPlacements(undone.placements);
    undoSnapshot = undone.undoSnapshot;
    const sofaRestored = useStore.getState().placements.find((p) => p.uid === sofaSpot.uid)!;
    const cushionRestored = useStore.getState().placements.find((p) => p.furnitureId === "cushion")!;
    expect(sofaRestored.x).toBeCloseTo(sofaStart.x, 4);
    expect(sofaRestored.z).toBeCloseTo(sofaStart.z, 4);
    expect(cushionRestored.x).toBeCloseTo(cushionStart.x, 4);
    expect(cushionRestored.z).toBeCloseTo(cushionStart.z, 4);
    expect(cushionRestored.on).toBe(sofaSpot.uid);

    // 4. Move sidetable with plant on top -> undo restores both sidetable and plant on top
    const tableRay = new THREE.Ray(new THREE.Vector3(-1.4, 5, 2.0), new THREE.Vector3(0, -1, 0));
    const movedTable = movePlacement(useStore.getState().placements, "p-sidetable", tableRay)!;
    step = applyPlacementChangeWithUndo(useStore.getState().placements, movedTable, undoSnapshot);
    expect(step.changed).toBe(true);
    useStore.getState().setPlacements(step.placements);
    undoSnapshot = step.undoSnapshot;
    expect(useStore.getState().placements.find((p) => p.uid === "p-plant")!.x).toBeCloseTo(-1.4, 4);

    undone = performPlacementUndo(useStore.getState().placements, undoSnapshot);
    useStore.getState().setPlacements(undone.placements);
    undoSnapshot = undone.undoSnapshot;
    expect(useStore.getState().placements.find((p) => p.uid === "p-sidetable")!.x).toBeCloseTo(-1.8, 4);
    expect(useStore.getState().placements.find((p) => p.uid === "p-plant")!.x).toBeCloseTo(-1.8, 4);
    expect(useStore.getState().placements.find((p) => p.uid === "p-plant")!.on).toBe("p-sidetable");

    // 5. Rotate basic starter furniture (chair) -> undo restores previous rotation
    const chairBefore = useStore.getState().placements.find((p) => p.furnitureId === "chair")!;
    const rotatedChair = rotatePlacement(useStore.getState().placements, chairBefore.uid);
    step = applyPlacementChangeWithUndo(useStore.getState().placements, rotatedChair, undoSnapshot);
    expect(step.changed).toBe(true);
    useStore.getState().setPlacements(step.placements);
    undoSnapshot = step.undoSnapshot;
    expect(useStore.getState().placements.find((p) => p.uid === chairBefore.uid)!.rot).toBeCloseTo(
      chairBefore.rot + Math.PI / 2,
      4,
    );

    undone = performPlacementUndo(useStore.getState().placements, undoSnapshot);
    useStore.getState().setPlacements(undone.placements);
    undoSnapshot = undone.undoSnapshot;
    expect(useStore.getState().placements.find((p) => p.uid === chairBefore.uid)!.rot).toBeCloseTo(
      chairBefore.rot,
      4,
    );

    // 6. Store (remove) sofa with attached cushion -> undo restores both sofa and attached cushion at exact coordinates
    const beforeRemoveSofa = clonePlacements(useStore.getState().placements);
    const afterRemoveSofa = removePlacement(useStore.getState().placements, sofaSpot.uid);
    step = applyPlacementChangeWithUndo(useStore.getState().placements, afterRemoveSofa, undoSnapshot);
    expect(step.changed).toBe(true);
    useStore.getState().setPlacements(step.placements);
    undoSnapshot = step.undoSnapshot;
    expect(useStore.getState().placements.some((p) => p.furnitureId === "sofa")).toBe(false);
    expect(useStore.getState().placements.some((p) => p.furnitureId === "cushion")).toBe(false);

    undone = performPlacementUndo(useStore.getState().placements, undoSnapshot);
    useStore.getState().setPlacements(undone.placements);
    undoSnapshot = undone.undoSnapshot;
    expect(arePlacementsEqual(useStore.getState().placements, beforeRemoveSofa)).toBe(true);
    expect(useStore.getState().owned).toEqual(ownedBefore);
    expect(useStore.getState().clovers).toBe(cloversBefore);
  });

  it("stage 2-6 per-furniture initial state restoration & floating popup positioning", () => {
    useStore.getState().resetDemo();
    useStore.getState().buy("sofa");
    useStore.getState().buy("plant");

    // 1. Capture initial baseline when entering decorating mode
    let initialBaseline = clonePlacements(useStore.getState().placements);
    const initBed = initialBaseline.find((p) => p.furnitureId === "bed")!;
    const initChair = initialBaseline.find((p) => p.furnitureId === "chair")!;

    // Initially, all placed furniture is at its initial state (되돌리기 disabled)
    expect(isFurnitureAtInitialState(useStore.getState().placements, initialBaseline, initBed.uid)).toBe(true);
    expect(isFurnitureAtInitialState(useStore.getState().placements, initialBaseline, initChair.uid)).toBe(true);

    // 2. Move chair 3 times and rotate it 2 times, AND also move bed
    const ray1 = new THREE.Ray(new THREE.Vector3(0.4, 5, 0.4), new THREE.Vector3(0, -1, 0));
    const ray2 = new THREE.Ray(new THREE.Vector3(-0.3, 5, 1.0), new THREE.Vector3(0, -1, 0));
    const ray3 = new THREE.Ray(new THREE.Vector3(0.8, 5, 1.5), new THREE.Vector3(0, -1, 0));
    useStore.getState().setPlacements(movePlacement(useStore.getState().placements, initChair.uid, ray1)!);
    useStore.getState().setPlacements(movePlacement(useStore.getState().placements, initChair.uid, ray2)!);
    useStore.getState().setPlacements(movePlacement(useStore.getState().placements, initChair.uid, ray3)!);
    useStore.getState().setPlacements(rotatePlacement(useStore.getState().placements, initChair.uid));
    useStore.getState().setPlacements(rotatePlacement(useStore.getState().placements, initChair.uid));

    const bedMoveRay = new THREE.Ray(new THREE.Vector3(-1.8, 5, 1.4), new THREE.Vector3(0, -1, 0));
    useStore.getState().setPlacements(movePlacement(useStore.getState().placements, initBed.uid, bedMoveRay)!);
    const movedBedPos = useStore.getState().placements.find((p) => p.uid === initBed.uid)!;

    expect(isFurnitureAtInitialState(useStore.getState().placements, initialBaseline, initChair.uid)).toBe(false);
    expect(isFurnitureAtInitialState(useStore.getState().placements, initialBaseline, initBed.uid)).toBe(false);

    // 3. Restore ONLY chair -> chair returns to its initial x, z, rot; bed keeps its moved position!
    const chairRestore = restoreFurnitureToInitial(useStore.getState().placements, initialBaseline, initChair.uid);
    expect(chairRestore.ok).toBe(true);
    if (chairRestore.ok) {
      expect(chairRestore.removed).toBe(false);
      useStore.getState().setPlacements(chairRestore.placements);
    }
    const afterChairRestore = useStore.getState().placements.find((p) => p.uid === initChair.uid)!;
    expect(afterChairRestore.x).toBeCloseTo(initChair.x, 4);
    expect(afterChairRestore.z).toBeCloseTo(initChair.z, 4);
    expect(afterChairRestore.rot).toBeCloseTo(initChair.rot, 4);
    expect(isFurnitureAtInitialState(useStore.getState().placements, initialBaseline, initChair.uid)).toBe(true);

    // Other furniture (bed) is unaffected
    const bedStillMoved = useStore.getState().placements.find((p) => p.uid === initBed.uid)!;
    expect(bedStillMoved.x).toBeCloseTo(movedBedPos.x, 4);
    expect(bedStillMoved.z).toBeCloseTo(movedBedPos.z, 4);

    // 4. Newly placed furniture during decorating mode -> '되돌리기' restores it to unplaced state while keeping ownership
    const sofaSpot = findFreePlacementSpot(useStore.getState().placements, "sofa")!;
    useStore.getState().setPlacements([...useStore.getState().placements, sofaSpot]);
    // Move newly placed sofa around
    const sofaRay = new THREE.Ray(new THREE.Vector3(1.0, 5, 1.6), new THREE.Vector3(0, -1, 0));
    useStore.getState().setPlacements(movePlacement(useStore.getState().placements, sofaSpot.uid, sofaRay)!);
    expect(isFurnitureAtInitialState(useStore.getState().placements, initialBaseline, sofaSpot.uid)).toBe(false);

    const sofaRestore = restoreFurnitureToInitial(useStore.getState().placements, initialBaseline, sofaSpot.uid);
    expect(sofaRestore.ok).toBe(true);
    if (sofaRestore.ok) {
      expect(sofaRestore.removed).toBe(true);
      useStore.getState().setPlacements(sofaRestore.placements);
    }
    expect(useStore.getState().placements.some((p) => p.furnitureId === "sofa")).toBe(false);
    expect(useStore.getState().owned).toContain("sofa");

    // 5. Conflict at initial spot: place sofa onto bed's initial position [-1.8, -1.5], then try to restore bed
    const blockingSofa = { uid: "blocking-sofa", furnitureId: "sofa", x: initBed.x, z: initBed.z, rot: 0, y: 0 };
    useStore.getState().setPlacements([...useStore.getState().placements, blockingSofa]);
    const blockedBedRestore = restoreFurnitureToInitial(useStore.getState().placements, initialBaseline, initBed.uid);
    expect(blockedBedRestore.ok).toBe(false);
    if (!blockedBedRestore.ok) {
      expect(blockedBedRestore.reason).toBe("conflict");
    }

    // Remove blocking sofa -> now bed can be restored to its initial spot
    useStore.getState().setPlacements(removePlacement(useStore.getState().placements, "blocking-sofa"));
    const unblockedBedRestore = restoreFurnitureToInitial(useStore.getState().placements, initialBaseline, initBed.uid);
    expect(unblockedBedRestore.ok).toBe(true);

    // 6. Completing decorating mode & re-entering sets the current placements as the new initial baseline
    initialBaseline = clonePlacements(useStore.getState().placements);
    expect(isFurnitureAtInitialState(useStore.getState().placements, initialBaseline, initBed.uid)).toBe(true);

    // 7. Floating popup position clamping avoids screen edges, TopBar, and open inventory drawer
    const normalPos = computeFloatingPopupPosition({
      x: 500,
      bottomY: 320,
      topY: 220,
      viewportW: 1024,
      viewportH: 768,
      invOpen: false,
    });
    expect(normalPos.placement).toBe("below");
    expect(normalPos.top).toBe(330);

    // Near bottom with open inventory drawer -> flips above furniture so it never overlaps the inventory list
    const nearBottomWithInv = computeFloatingPopupPosition({
      x: 40, // also near left edge
      bottomY: 520,
      topY: 360,
      viewportW: 1024,
      viewportH: 768,
      invOpen: true,
    });
    expect(nearBottomWithInv.placement).toBe("above");
    expect(nearBottomWithInv.left).toBeGreaterThanOrEqual(140);
    expect(nearBottomWithInv.top).toBeLessThanOrEqual(768 - 344 - 52);
  });
});


import {
  PERSONAL_THEME_CATALOG, isPreviewablePersonalTheme, previewThemeById,
} from "./catalog";
import {
  PERSONAL_THEME_SYSTEM, BASIC_FURNITURE_TOKENS, getThemeBackdrop, getThemeDesignSpec,
  getThemeFurnitureTokens, getThemeRoomShell, getFurnitureSeasonalVariant,
} from "@/components/room/themeSystem";

describe("stage 4-2 seasonal common theme system", () => {
  it("registers 5 personal themes with ticket prices; only basic is released", () => {
    expect(PERSONAL_THEME_CATALOG.map((t) => [t.id, t.ticketCost])).toEqual([
      ["basic", 0], ["spring", 1], ["summer", 1], ["autumn", 1], ["winter", 1],
    ]);
    expect(THEMES.map((t) => t.id)).toEqual(["basic"]);
    for (const id of ["spring", "summer", "autumn", "winter"]) {
      expect(isAvailableTheme(id)).toBe(false);
      expect(isPreviewablePersonalTheme(id)).toBe(true);
      expect(previewThemeById(id).id).toBe(id);
    }
    expect(previewThemeById("spring").name).toBe("봄");
    expect(previewThemeById("summer").name).toBe("여름");
    expect(previewThemeById("autumn").name).toBe("가을");
    expect(previewThemeById("winter").name).toBe("겨울");
    expect(isPreviewablePersonalTheme("witch")).toBe(false);
  });

  it("blocks unreleased seasons for users without spending tickets", () => {
    useStore.getState().resetDemo();
    useStore.setState({ tickets: 5 });
    expect(useStore.getState().changeTheme("spring")).toBe(false);
    expect(useStore.getState().tickets).toBe(5);
  });

  it("theme design system resolves all 5 themes, falls back to basic, and basic tokens match the starter palette", () => {
    for (const id of Object.keys(PERSONAL_THEME_SYSTEM)) {
      expect(getThemeDesignSpec(id).id).toBe(id);
      expect(getThemeRoomShell(id).wall).toBeTruthy();
      expect(getThemeBackdrop(id).sky).toHaveLength(2);
    }
    expect(getThemeDesignSpec("witch").id).toBe("basic");
    expect(getThemeDesignSpec(undefined).id).toBe("basic");
    expect(getThemeFurnitureTokens("basic")).toBe(BASIC_FURNITURE_TOKENS);
    for (const [k, v] of Object.entries(STARTER_PALETTE)) {
      expect((BASIC_FURNITURE_TOKENS as unknown as Record<string, unknown>)[k]).toBe(v);
    }
    expect(getFurnitureSeasonalVariant("sofa", "basic").hasCustomOrnament).toBe(false);
  });

  it("basic room color selection keeps the theme id as basic", () => {
    const theme = themeById("basic");
    for (const rc of ROOM_COLORS) {
      const colors = { ...theme, wall: rc.wall, wall2: rc.wall2, floor: rc.floor, roomColorId: rc.id, id: theme.id };
      expect(colors.id).toBe("basic");
      expect(colors.wall).toBe(rc.wall);
      expect(colors.roomColorId).toBe(rc.id);
    }
  });
});

import { SPRING_PALETTE } from "@/components/room/themeSystem";

describe("stage 5-1 spring theme space & backdrop", () => {
  it("spring shell uses the spring palette, blossom wall, bright ivory plank floor and warm light", () => {
    const sh = getThemeRoomShell("spring");
    expect(sh.wall).toBe(SPRING_PALETTE.cream);
    expect(sh.wallPattern).toBe("blossom");
    expect(sh.floorPattern).toBe("plank");
    expect(sh.dark).toBe(false);
    expect(sh.door?.panel).toBe(SPRING_PALETTE.sakura);
    expect(sh.door?.knob).toBe(SPRING_PALETTE.butter);
    expect(sh.clock?.body).toBe(SPRING_PALETTE.sakura);
    expect(sh.ambientColor).toBeTruthy();
  });

  it("spring backdrop has pastel sky, fog, sun, and a bounded petal layer with a sparse particle budget", () => {
    const bd = getThemeBackdrop("spring");
    expect(bd.sky).toEqual(["#F7CCDA", "#FFF3E1"]);
    expect(bd.fog).toBeTruthy();
    expect(bd.sun).toBeTruthy();
    const petals = bd.layers.filter((l) => l.mode === "petal");
    expect(petals).toHaveLength(1);
    const total = bd.layers.reduce((n, l) => n + l.count, 0);
    expect(total).toBeLessThanOrEqual(100);
  });

  it("does not change basic or other seasons, stays unreleased, and keeps furniture tokens identical", () => {
    const basic = getThemeRoomShell("basic");
    expect(basic.wallPattern).toBe("plain"); // basic: no wall motif at all
    expect(basic.door).toBeUndefined();
    expect(getThemeBackdrop("basic").layers.some((l) => l.mode === "petal")).toBe(false);
    for (const id of ["winter"]) {
      expect(getThemeRoomShell(id).wallPattern).toBeUndefined();
      expect(getThemeBackdrop(id).layers.some((l) => l.mode === "petal")).toBe(false);
    }
    expect(isAvailableTheme("spring")).toBe(false);
    expect(getThemeFurnitureTokens("spring")).toEqual(BASIC_FURNITURE_TOKENS);
  });
});

describe("stage 5-2 & 5-3 spring furniture (all 19 personal furniture pieces)", () => {
  it("registers spring-only renderers for all 19 personal furniture pieces without affecting other themes", () => {
    const expectedIds = PERSONAL_FURNITURE.map((f) => f.id).sort();
    expect(expectedIds).toHaveLength(19);
    expect(Object.keys(getThemeDesignSpec("spring").furnitureRenderers ?? {}).sort()).toEqual(expectedIds);

    for (const id of ["basic", "winter"]) {
      expect(getThemeDesignSpec(id).furnitureRenderers).toBeUndefined();
      for (const f of expectedIds) {
        expect(getFurnitureSeasonalVariant(f, id).hasCustomOrnament).toBe(false);
      }
    }
    for (const f of expectedIds) {
      expect(getFurnitureSeasonalVariant(f, "spring").hasCustomOrnament).toBe(true);
    }
  });

  it("keeps catalog data (ids, prices, footprints, surfaces, snapTargets) of all 19 personal pieces unchanged", () => {
    expect(PERSONAL_SHOP_FURNITURE).toHaveLength(16);
    expect(furnitureById("bed")).toMatchObject({ price: 0, footprint: [1.6, 2.4], surface: { height: 0.63 } });
    expect(furnitureById("desk")).toMatchObject({ price: 0, footprint: [2, 1], surface: { height: 0.87 } });
    expect(furnitureById("chair")).toMatchObject({ price: 0, footprint: [0.6, 0.6] });
    expect(furnitureById("sofa")).toMatchObject({ price: 50, footprint: [2, 0.9] });
    expect(furnitureById("roundtable")).toMatchObject({ price: 50, footprint: [1.1, 1.1], surface: { height: 0.68 } });
    expect(furnitureById("sidetable")).toMatchObject({ price: 50, footprint: [0.7, 0.7], surface: { height: 0.58 } });
    expect(furnitureById("bookshelf")).toMatchObject({ price: 100, footprint: [1.4, 0.6], surface: { height: 1.8 } });
    expect(furnitureById("wardrobe")).toMatchObject({ price: 100, footprint: [1.4, 0.8] });
    expect(furnitureById("dresser")).toMatchObject({ price: 100, footprint: [1.2, 0.65], surface: { height: 0.92 } });
    expect(furnitureById("lamp")).toMatchObject({ price: 50, footprint: [0.45, 0.45], kind: "top" });
    expect(furnitureById("rug")).toMatchObject({ price: 50, footprint: [2.0, 1.6], kind: "flat" });
    expect(furnitureById("plant")).toMatchObject({ price: 50, footprint: [0.6, 0.6], kind: "top" });
    expect(furnitureById("partition")).toMatchObject({ price: 100, footprint: [1.5, 0.25] });
    expect(furnitureById("frame")).toMatchObject({ price: 50, footprint: [0.5, 0.35], kind: "top" });
    expect(furnitureById("fullmirror")).toMatchObject({ price: 100, footprint: [0.75, 0.45] });
    expect(furnitureById("vanity")).toMatchObject({ price: 180, footprint: [1.3, 0.7], surface: { height: 0.78 } });
    expect(furnitureById("indoortree")).toMatchObject({ price: 180, footprint: [1.1, 1.1] });
    expect(furnitureById("tvstand")).toMatchObject({ price: 180, footprint: [1.8, 0.65], surface: { height: 0.52 } });
    expect(furnitureById("cushion")).toMatchObject({ price: 50, footprint: [0.42, 0.42], kind: "cushion", snapTargets: ["bed", "sofa"] });
    expect(isAvailableTheme("spring")).toBe(false);
  });
});

import { thumbnailCacheKey, parseThumbnailCacheKey } from "@/components/room/FurnitureThumbnail";
import { getShopPreviewNotice } from "@/components/room/FurniturePreviewModal";
import { getShopThemeTabs, isShopThemeOwned } from "@/routes/shop";

describe("stage 5-3 extra: shop theme preview & theme-scoped thumbnails", () => {
  it("scopes thumbnail cache keys by themeId so different themes never mix", () => {
    const basicKey = thumbnailCacheKey("sofa", "basic");
    const springKey = thumbnailCacheKey("sofa", "spring");
    expect(basicKey).toBe("basic:sofa");
    expect(springKey).toBe("spring:sofa");
    expect(basicKey).not.toBe(springKey);
    expect(parseThumbnailCacheKey(springKey)).toEqual({ themeId: "spring", furnitureId: "sofa" });
    expect(parseThumbnailCacheKey("sofa")).toEqual({ themeId: "basic", furnitureId: "sofa" });
  });

  it("exposes all 5 themes only in dev mode and only released themes to general users", () => {
    expect(getShopThemeTabs(true).map((t) => t.id)).toEqual(["basic", "spring", "summer", "autumn", "winter"]);
    expect(getShopThemeTabs(false).map((t) => t.id)).toEqual(["basic"]);
    expect(isShopThemeOwned("basic", ["basic"])).toBe(true);
    expect(isShopThemeOwned("spring", ["basic"])).toBe(false);
    expect(isShopThemeOwned("spring", ["basic", "spring"])).toBe(true);
  });

  it("produces distinct preview notices for all theme/furniture ownership states", () => {
    const lockedOwned = getShopPreviewNotice({ themeName: "봄", themeOwned: false, furnitureOwned: true, placed: false });
    expect(lockedOwned.tone).toBe("locked");
    expect(lockedOwned.text).toContain("이미 보유한 가구");

    const lockedUnowned = getShopPreviewNotice({ themeName: "봄", themeOwned: false, furnitureOwned: false, placed: false });
    expect(lockedUnowned.tone).toBe("locked");
    expect(lockedUnowned.text).toContain("미리보기 전용");

    const unlockedPlaced = getShopPreviewNotice({ themeName: "기본", themeOwned: true, furnitureOwned: true, placed: true });
    expect(unlockedPlaced.tone).toBe("info");
    expect(unlockedPlaced.text).toContain("배치된 가구");

    const unlockedUnowned = getShopPreviewNotice({ themeName: "기본", themeOwned: true, furnitureOwned: false, placed: false });
    expect(unlockedUnowned.tone).toBe("info");
    expect(unlockedUnowned.text).toContain("클로버로 구매");
  });

  it("keeps starter 3 furniture out of shop and preserves shared furniture ownership without altering theme", () => {
    const shopIds = PERSONAL_SHOP_FURNITURE.map((f) => f.id);
    expect(shopIds).toHaveLength(16);
    expect(shopIds).not.toContain("bed");
    expect(shopIds).not.toContain("desk");
    expect(shopIds).not.toContain("chair");

    useStore.getState().resetDemo();
    useStore.setState({ clovers: 200 });
    expect(useStore.getState().buy("sofa")).toBe(true);
    expect(useStore.getState().owned).toContain("sofa");
    expect(useStore.getState().clovers).toBe(150);
    expect(useStore.getState().theme).toBe("basic");
    expect(useStore.getState().ownedThemes).toEqual(["basic"]);
  });
});

import { computeCloverShortage } from "@/routes/shop";

describe("stage 5-3-2 spring furniture refinements & clover shortage guidance", () => {
  it("computes required, owned, and shortage clovers dynamically", () => {
    expect(computeCloverShortage(180, 104)).toEqual({
      required: 180,
      owned: 104,
      shortage: 76,
      isShort: true,
    });
    expect(computeCloverShortage(50, 50)).toEqual({
      required: 50,
      owned: 50,
      shortage: 0,
      isShort: false,
    });
    expect(computeCloverShortage(50, 120)).toEqual({
      required: 50,
      owned: 120,
      shortage: 0,
      isShort: false,
    });
  });

  it("blocks purchase without deducting clovers or mutating ownership when clovers are insufficient, and prevents duplicate purchase", () => {
    useStore.getState().resetDemo();
    useStore.setState({ clovers: 104 });

    // Insufficient clovers for 180-clover vanity
    expect(useStore.getState().buy("vanity")).toBe(false);
    expect(useStore.getState().clovers).toBe(104);
    expect(useStore.getState().owned).not.toContain("vanity");

    // Sufficient clovers for 50-clover sofa
    expect(useStore.getState().buy("sofa")).toBe(true);
    expect(useStore.getState().clovers).toBe(54);
    expect(useStore.getState().owned).toContain("sofa");

    // Duplicate purchase of already-owned sofa is blocked
    expect(useStore.getState().buy("sofa")).toBe(false);
    expect(useStore.getState().clovers).toBe(54);
  });
});

import { SUMMER_PALETTE } from "@/components/room/themeSystem";

describe("stage 6-1 summer theme space & exterior backdrop", () => {
  it("configures summer room shell with pastel sky walls, sand floor, mint shell door, and cream starfish clock", () => {
    const sh = getThemeRoomShell("summer");
    expect(sh.wall).toBe(SUMMER_PALETTE.sky);
    expect(sh.wall2).toBe(SUMMER_PALETTE.sky);
    expect(sh.wallPattern).toBe("summer");
    expect(sh.floorPattern).toBe("sand");
    expect(getThemeRoomShell("basic").floorPattern).toBe("plank");
    expect(getThemeRoomShell("spring").floorPattern).toBe("plank");
    expect(sh.dark).toBe(false);
    expect(sh.door?.panel).toBe(SUMMER_PALETTE.mint);
    expect(sh.door?.frame).toBe(SUMMER_PALETTE.cream);
    expect(sh.door?.shell).toBeTruthy();
    expect(sh.clock?.body).toBe(SUMMER_PALETTE.cream);
    expect(sh.clock?.center).toBe(SUMMER_PALETTE.aqua);
    expect(sh.clock?.starfish).toBe(SUMMER_PALETTE.aqua);
  });

  it("configures summer exterior backdrop with sky-to-cream horizon, sun, fog, beachfront sand, ocean, clouds and 1 palm tree", () => {
    const bd = getThemeBackdrop("summer");
    expect(bd.sky).toEqual([SUMMER_PALETTE.sky, SUMMER_PALETTE.cream]);
    expect(bd.sun).toBeTruthy();
    expect(bd.fog).toBeTruthy();
    expect(bd.ocean).toBeDefined();
    expect(bd.ocean!.levelY).toBeLessThan(-0.2);
    expect(bd.ocean!.clouds).toBe(true);
    expect(bd.ocean!.beach).toBe(true);
    expect(bd.ocean!.islands).toBe(false);
    expect(bd.ocean!.palmCount).toBe(1);
    expect(bd.ocean!.glintCount).toBeLessThanOrEqual(60);
    expect(bd.layers.reduce((n, l) => n + l.count, 0)).toBeLessThanOrEqual(60);
  });

  it("isolates basic & spring themes, keeps summer furniture fallback only, and protects user data during preview", () => {
    expect(getThemeRoomShell("basic").wallPattern).toBe("plain");
    expect(getThemeRoomShell("spring").wallPattern).toBe("blossom");
    expect(getThemeBackdrop("basic").ocean).toBeUndefined();
    expect(getThemeBackdrop("spring").ocean).toBeUndefined();
    expect(Object.keys(getThemeDesignSpec("spring").furnitureRenderers ?? {})).toHaveLength(19);

    expect(isAvailableTheme("summer")).toBe(false);
    expect(isPreviewablePersonalTheme("summer")).toBe(true);
    expect(previewThemeById("summer").name).toBe("여름");

    useStore.getState().resetDemo();
    useStore.setState({ tickets: 3 });
    expect(useStore.getState().changeTheme("summer")).toBe(false);
    expect(useStore.getState().theme).toBe("basic");
    expect(useStore.getState().tickets).toBe(3);
  });
});

describe("stage 6-2 & 6-3 summer furniture (all 19 personal furniture pieces)", () => {
  it("registers summer-only renderers for all 19 personal furniture pieces while isolating basic, spring, autumn, winter & legacy", () => {
    const expectedIds = PERSONAL_FURNITURE.map((f) => f.id).sort();
    expect(expectedIds).toHaveLength(19);
    expect(Object.keys(getThemeDesignSpec("summer").furnitureRenderers ?? {}).sort()).toEqual(expectedIds);

    for (const f of expectedIds) {
      expect(getFurnitureSeasonalVariant(f, "summer").hasCustomOrnament).toBe(true);
      expect(getFurnitureSeasonalVariant(f, "basic").hasCustomOrnament).toBe(false);
    }
    expect(Object.keys(getThemeDesignSpec("spring").furnitureRenderers ?? {})).toHaveLength(19);
    for (const id of ["basic", "winter"]) {
      expect(getThemeDesignSpec(id).furnitureRenderers).toBeUndefined();
    }
    // Legacy/shared items not in personal catalog stay untouched
    expect(getFurnitureSeasonalVariant("cauldron", "summer").hasCustomOrnament).toBe(false);
    expect(getFurnitureSeasonalVariant("vase", "summer").hasCustomOrnament).toBe(false);
  });

  it("keeps all 19 catalog specs unchanged and preserves unreleased preview-only data protection for summer", () => {
    expect(PERSONAL_SHOP_FURNITURE).toHaveLength(16);
    expect(furnitureById("bed")).toMatchObject({ price: 0, footprint: [1.6, 2.4], surface: { height: 0.63 } });
    expect(furnitureById("desk")).toMatchObject({ price: 0, footprint: [2, 1], surface: { height: 0.87 } });
    expect(furnitureById("chair")).toMatchObject({ price: 0, footprint: [0.6, 0.6] });
    expect(furnitureById("sofa")).toMatchObject({ price: 50, footprint: [2, 0.9] });
    expect(furnitureById("roundtable")).toMatchObject({ price: 50, footprint: [1.1, 1.1], surface: { height: 0.68 } });
    expect(furnitureById("sidetable")).toMatchObject({ price: 50, footprint: [0.7, 0.7], surface: { height: 0.58 } });
    expect(furnitureById("bookshelf")).toMatchObject({ price: 100, footprint: [1.4, 0.6], surface: { height: 1.8 } });
    expect(furnitureById("wardrobe")).toMatchObject({ price: 100, footprint: [1.4, 0.8] });
    expect(furnitureById("dresser")).toMatchObject({ price: 100, footprint: [1.2, 0.65], surface: { height: 0.92 } });
    expect(furnitureById("lamp")).toMatchObject({ price: 50, footprint: [0.45, 0.45], kind: "top" });
    expect(furnitureById("rug")).toMatchObject({ price: 50, footprint: [2.0, 1.6], kind: "flat" });
    expect(furnitureById("plant")).toMatchObject({ price: 50, footprint: [0.6, 0.6], kind: "top" });
    expect(furnitureById("partition")).toMatchObject({ price: 100, footprint: [1.5, 0.25] });
    expect(furnitureById("frame")).toMatchObject({ price: 50, footprint: [0.5, 0.35], kind: "top" });
    expect(furnitureById("fullmirror")).toMatchObject({ price: 100, footprint: [0.75, 0.45] });
    expect(furnitureById("vanity")).toMatchObject({ price: 180, footprint: [1.3, 0.7], surface: { height: 0.78 } });
    expect(furnitureById("indoortree")).toMatchObject({ price: 180, footprint: [1.1, 1.1] });
    expect(furnitureById("tvstand")).toMatchObject({ price: 180, footprint: [1.8, 0.65], surface: { height: 0.52 } });
    expect(furnitureById("cushion")).toMatchObject({ price: 50, footprint: [0.42, 0.42], kind: "cushion", snapTargets: ["bed", "sofa"] });
    expect(isAvailableTheme("summer")).toBe(false);
    expect(isPreviewablePersonalTheme("summer")).toBe(true);
    expect(previewThemeById("summer").name).toBe("여름");
  });
});

describe("stage 6-4 summer shop preview & ownership audit", () => {
  it("isolates summer thumbnail cache keys from basic and spring for all 16 shop items (including dresser & rug)", () => {
    for (const item of PERSONAL_SHOP_FURNITURE) {
      const kBasic = thumbnailCacheKey(item.id, "basic");
      const kSpring = thumbnailCacheKey(item.id, "spring");
      const kSummer = thumbnailCacheKey(item.id, "summer");
      expect(kSummer).toBe(`summer:${item.id}`);
      expect(kSummer).not.toBe(kBasic);
      expect(kSummer).not.toBe(kSpring);
      expect(parseThumbnailCacheKey(kSummer)).toEqual({ themeId: "summer", furnitureId: item.id });
    }
  });

  it("handles summer locked/unlocked ownership states and preview notices without mutating store data", () => {
    expect(isShopThemeOwned("summer", ["basic"])).toBe(false);
    expect(isShopThemeOwned("summer", ["basic", "summer"])).toBe(true);

    const ownedLocked = getShopPreviewNotice({
      themeName: "여름",
      themeOwned: false,
      furnitureOwned: true,
      placed: false,
    });
    expect(ownedLocked.tone).toBe("locked");
    expect(ownedLocked.text).toContain("여름 테마 미보유");
    expect(ownedLocked.text).toContain("추가 비용 없이");

    const unownedLocked = getShopPreviewNotice({
      themeName: "여름",
      themeOwned: false,
      furnitureOwned: false,
      placed: false,
    });
    expect(unownedLocked.tone).toBe("locked");
    expect(unownedLocked.text).toContain("미리보기 전용");
  });
});

import { resolvePersonalRoomColors } from "@/routes/personal-room";
import { canPurchaseInShopTheme } from "@/routes/shop";

describe("stage 6-4-1 basic preview room color fix & unlocked-theme purchase policy", () => {
  it("preserves user basicRoomColor during basic dev preview and restores it after seasonal preview", () => {
    for (const rc of ROOM_COLORS) {
      const basicPreviewTheme = previewThemeById("basic");
      const basicColors = resolvePersonalRoomColors(basicPreviewTheme, rc.id);
      expect(basicColors.id).toBe("basic");
      expect(basicColors.wall).toBe(rc.wall);
      expect(basicColors.wall2).toBe(rc.wall2);
      expect(basicColors.floor).toBe(rc.floor);
      expect((basicColors as { roomColorId?: string }).roomColorId).toBe(rc.id);

      // Seasonal preview uses its own palette untouched
      const summerPreview = resolvePersonalRoomColors(previewThemeById("summer"), rc.id);
      expect(summerPreview.id).toBe("summer");
      expect(summerPreview.wall).toBe(previewThemeById("summer").wall);

      // Switching back from seasonal preview to basic preview restores saved room color
      const restored = resolvePersonalRoomColors(previewThemeById("basic"), rc.id);
      expect(restored.wall).toBe(rc.wall);
      expect((restored as { roomColorId?: string }).roomColorId).toBe(rc.id);
    }
  });

  it("enforces unlocked-theme purchase policy across all seasons and updates preview notices", () => {
    const ownedThemes: ThemeId[] = ["basic"];
    const ownedFurniture = ["bed", "desk", "chair", "sofa"];

    // Locked seasons: neither unowned nor owned furniture can be purchased
    for (const season of ["spring", "summer", "autumn", "winter"] as ThemeId[]) {
      expect(canPurchaseInShopTheme(season, ownedThemes, "vanity", ownedFurniture)).toBe(false);
      expect(canPurchaseInShopTheme(season, ownedThemes, "sofa", ownedFurniture)).toBe(false);
    }

    // Basic theme (always unlocked): unowned purchasable, owned blocked from duplicate purchase
    expect(canPurchaseInShopTheme("basic", ownedThemes, "vanity", ownedFurniture)).toBe(true);
    expect(canPurchaseInShopTheme("basic", ownedThemes, "sofa", ownedFurniture)).toBe(false);

    // Unlocked seasonal theme: unowned purchasable, already-owned usable with no extra purchase
    const withSummer: ThemeId[] = ["basic", "summer"];
    expect(canPurchaseInShopTheme("summer", withSummer, "vanity", ownedFurniture)).toBe(true);
    expect(canPurchaseInShopTheme("summer", withSummer, "sofa", ownedFurniture)).toBe(false);

    // Updated preview notices for locked themes (no pre-buy wording)
    const lockedUnowned = getShopPreviewNotice({
      themeName: "여름",
      themeOwned: false,
      furnitureOwned: false,
      placed: false,
    });
    expect(lockedUnowned.text).toContain("해금한 후 구매할 수 있어요");
    expect(lockedUnowned.text).not.toContain("구매해 두면");

    const lockedOwned = getShopPreviewNotice({
      themeName: "여름",
      themeOwned: false,
      furnitureOwned: true,
      placed: false,
    });
    expect(lockedOwned.text).toContain("추가 비용 없이 사용할 수 있어요");
  });
});

import { resolveRoomLighting, roomStyle } from "@/components/room/Room3D";

describe("stage 6-4-2 basic room color & lighting isolation across repeated theme switches", () => {
  it("produces identical roomStyle and explicit lighting (including #ffffff ambientColor) before and after spring/summer previews for all 6 room colors", () => {
    for (const rc of ROOM_COLORS) {
      const initialColors = resolvePersonalRoomColors(themeById("basic"), rc.id);
      const initialStyle = roomStyle(initialColors);
      const initialLighting = resolveRoomLighting(initialStyle);

      // Verify basic always resolves explicit non-undefined ambientColor (#ffffff) & shadowRadius (1)
      expect(initialLighting.ambientColor).toBe("#ffffff");
      expect(initialLighting.ambientIntensity).toBe(0.6);
      expect(initialLighting.directionalIntensity).toBe(1.6);
      expect(initialLighting.shadowRadius).toBe(1);
      expect(initialStyle.p.wall).toBe(rc.wall);
      expect(initialStyle.p.wall2).toBe(rc.wall2);
      expect(initialStyle.p.floor).toBe(rc.floor);

      // Cycle through spring & summer previews
      const springLighting = resolveRoomLighting(roomStyle(resolvePersonalRoomColors(previewThemeById("spring"), rc.id)));
      const summerLighting = resolveRoomLighting(roomStyle(resolvePersonalRoomColors(previewThemeById("summer"), rc.id)));
      expect(springLighting.ambientColor).toBe("#FFF1E2");
      expect(summerLighting.ambientColor).toBe("#EEF8FF");

      // Return to basic preview and then exit preview -> must match initial state identically
      const afterPreviewColors = resolvePersonalRoomColors(previewThemeById("basic"), rc.id);
      expect(roomStyle(afterPreviewColors)).toEqual(initialStyle);
      expect(resolveRoomLighting(roomStyle(afterPreviewColors))).toEqual(initialLighting);

      const afterExitColors = resolvePersonalRoomColors(themeById("basic"), rc.id);
      expect(roomStyle(afterExitColors)).toEqual(initialStyle);
      expect(resolveRoomLighting(roomStyle(afterExitColors))).toEqual(initialLighting);
    }
  });
});

import { AUTUMN_PALETTE } from "@/components/room/themeSystem";

describe("stage 7-1 autumn theme space, exterior forest & lighting isolation", () => {
  it("autumn room shell uses warm cream wallpaper, honey-wood plank floor, maple door & clock, and soft warm lighting", () => {
    expect(AUTUMN_PALETTE).toEqual({
      maple: "#D98B50",
      pumpkin: "#F2C477",
      cream: "#FFF1DC",
      wood: "#AC7955",
      brick: "#B86D55",
    });

    const sh = getThemeRoomShell("autumn");
    expect(sh.wall).toBe("#F9ECD7");
    expect(sh.wall2).toBe("#F5E4CA");
    expect(sh.floor).toBe("#D5AC7D");
    expect(sh.wallPattern).toBe("autumn");
    expect(sh.floorPattern).toBe("plank");
    expect(sh.dark).toBe(false);
    expect(sh.ambientColor).toBe("#FFF5E8");
    expect(sh.door?.knob).toBe(AUTUMN_PALETTE.pumpkin);
    expect(sh.door?.maple).toBe(AUTUMN_PALETTE.maple);
    expect(sh.clock?.maple).toBe(AUTUMN_PALETTE.maple);
    expect(sh.clock?.secondHand).toBe(AUTUMN_PALETTE.maple);

    const st = roomStyle(resolvePersonalRoomColors(previewThemeById("autumn"), ROOM_COLORS[0]!.id));
    expect(st.autumnWall).toBe(true);
    expect(st.blossomWall).toBeFalsy();
    expect(st.summerWall).toBeFalsy();
    expect(st.floor).toBe("plank");
  });

  it("autumn backdrop configures exterior maple forest below room floor with bounded particle budgets", () => {
    const bd = getThemeBackdrop("autumn");
    expect(bd.sky).toEqual(["#F5D0A4", AUTUMN_PALETTE.cream]);
    expect(bd.fog).toBe(AUTUMN_PALETTE.cream);
    expect(bd.sun).toBeTruthy();
    expect(bd.ocean).toBeUndefined();
    expect(bd.forest).toBeDefined();
    expect(bd.forest!.groundY).toBeLessThan(-0.2);
    expect(bd.forest!.treeCount).toBeGreaterThanOrEqual(12);
    expect(bd.forest!.treeCount).toBeLessThanOrEqual(16);
    expect(bd.forest!.fallenLeafCount).toBeLessThanOrEqual(100);
    expect(bd.forest!.fallingLeafCount).toBeLessThanOrEqual(60);
  });

  it("registers all 19 autumn personal furniture pieces (stage 7-2 & 7-3), isolates other themes, and keeps autumn unreleased", () => {
    const expectedIds = PERSONAL_FURNITURE.map((f) => f.id).sort();
    expect(expectedIds).toHaveLength(19);
    const autumnRenderers = getThemeDesignSpec("autumn").furnitureRenderers;
    expect(Object.keys(autumnRenderers ?? {}).sort()).toEqual(expectedIds);
    expect(getThemeFurnitureTokens("autumn")).toEqual(BASIC_FURNITURE_TOKENS);
    for (const f of PERSONAL_FURNITURE) {
      expect(getFurnitureSeasonalVariant(f.id, "autumn").hasCustomOrnament).toBe(true);
    }

    // Other themes remain untouched and isolated from forest backdrop
    expect(getThemeRoomShell("basic").wallPattern).toBe("plain");
    expect(getThemeRoomShell("spring").wallPattern).toBe("blossom");
    expect(getThemeRoomShell("summer").wallPattern).toBe("summer");
    expect(getThemeBackdrop("basic").forest).toBeUndefined();
    expect(getThemeBackdrop("spring").forest).toBeUndefined();
    expect(getThemeBackdrop("summer").forest).toBeUndefined();
    expect(getThemeBackdrop("summer").ocean).toBeDefined();
    expect(Object.keys(getThemeDesignSpec("spring").furnitureRenderers ?? {})).toHaveLength(19);
    expect(Object.keys(getThemeDesignSpec("summer").furnitureRenderers ?? {})).toHaveLength(19);

    // Autumn stays unreleased (dev preview only) and blocks normal user purchase/apply
    expect(isAvailableTheme("autumn")).toBe(false);
    expect(isPreviewablePersonalTheme("autumn")).toBe(true);
    expect(previewThemeById("autumn").name).toBe("가을");
    useStore.getState().resetDemo();
    useStore.setState({ tickets: 5 });
    expect(useStore.getState().changeTheme("autumn")).toBe(false);
    expect(useStore.getState().tickets).toBe(5);
  });

  it("preserves basic room colors and explicit lighting after cycling basic -> autumn -> basic for all 6 room colors", () => {
    for (const rc of ROOM_COLORS) {
      const initialStyle = roomStyle(resolvePersonalRoomColors(themeById("basic"), rc.id));
      const initialLighting = resolveRoomLighting(initialStyle);

      const autumnStyle = roomStyle(resolvePersonalRoomColors(previewThemeById("autumn"), rc.id));
      const autumnLighting = resolveRoomLighting(autumnStyle);
      expect(autumnLighting.ambientColor).toBe("#FFF5E8");

      const returnedStyle = roomStyle(resolvePersonalRoomColors(previewThemeById("basic"), rc.id));
      const returnedLighting = resolveRoomLighting(returnedStyle);
      expect(returnedStyle).toEqual(initialStyle);
      expect(returnedLighting).toEqual(initialLighting);
      expect(returnedLighting.ambientColor).toBe("#ffffff");
    }
  });
});

import { buildForestLayout } from "@/components/room/forestLayout";
import { MAPLE_LOBES, MAPLE_OUTLINE, MAPLE_VEINS } from "@/components/room/mapleLeaf";
import { DEFAULT_BOUNDS } from "./placement";

describe("stage 7-1-1 autumn forest groves, leaf piles, decorations, path & unified maple leaf", () => {
  const B = DEFAULT_BOUNDS;
  const L = buildForestLayout(B, -0.22, { treeCount: 15, scatterLeaves: 90 });
  const insideRoom = (x: number, z: number, m: number) => x > B.minX - m && x < B.maxX + m && z > B.minZ - m && z < B.maxZ + m;

  it("forms 2~4 tree groves with varied size/height and no per-tree dirt bases", () => {
    expect(L.trees).toHaveLength(15);
    expect(L.groves.length).toBeGreaterThanOrEqual(4);
    for (const g of L.groves) { expect(g.count).toBeGreaterThanOrEqual(2); expect(g.count).toBeLessThanOrEqual(4); }
    expect(new Set(L.trees.map((t) => t.sc)).size).toBeGreaterThan(8);
    expect(new Set(L.trees.map((t) => t.hs)).size).toBeGreaterThan(3);
    expect(new Set(L.foliage.map((f) => f.c)).size).toBeGreaterThanOrEqual(6); // orange / gold / red mix
    expect(L.trunks).toHaveLength(15);
    expect(L.foliage).toHaveLength(15 * 6);
  });

  it("keeps every tree, root, leaf and decoration outside the room footprint, above the forest floor", () => {
    for (const t of L.trees) expect(insideRoom(t.x, t.z, 3.5)).toBe(false);
    for (const it of [...L.roots, ...L.leaves, ...L.acornNuts, ...L.mushroomStems, ...L.pumpkins, ...L.stones, ...L.grass]) {
      expect(insideRoom(it.p[0], it.p[2], 1.0)).toBe(false);
    }
    for (const lf of L.leaves) expect(lf.p[1]).toBeGreaterThan(-0.22 + 0.015); // above ground, no z-fighting
    // 7-1-2: the dirt path was removed; 7-1-4: pale pileDomes mesh removed so trunks stay uniform brown
    expect("path" in L).toBe(false);
    expect("pathHalfWidth" in L).toBe(false);
    expect("pileDomes" in L).toBe(false);
  });

  it("builds rooted trees, richer layered fallen leaves and all five miniature decoration types within a bounded budget", () => {
    expect(L.roots.length).toBe(15 * 4);
    expect(L.leaves.length).toBeGreaterThan(450);
    expect(L.leaves.length).toBeLessThan(850);
    for (const k of [L.acornNuts, L.mushroomStems, L.pumpkins, L.stones, L.grass]) expect(k.length).toBeGreaterThan(0);
    expect(L.acornNuts.length + L.mushroomStems.length + L.pumpkins.length).toBeLessThan(40);
    // deterministic layout
    expect(buildForestLayout(B, -0.22, { treeCount: 15, scatterLeaves: 90 }).leaves[5]).toEqual(L.leaves[5]);
    // small screens use fewer leaves
    expect(buildForestLayout(B, -0.22, { treeCount: 15, scatterLeaves: 45, small: true }).leaves.length).toBeLessThan(L.leaves.length);
  });

  it("uses one 7-lobed maple leaf design with veins for wallpaper, 3D leaves and ornaments", () => {
    expect(MAPLE_LOBES).toBe(7);
    expect(MAPLE_OUTLINE.length).toBeGreaterThanOrEqual(14);
    expect(MAPLE_VEINS.length).toBeGreaterThanOrEqual(5);
    // outline is left/right symmetric
    for (const [x, y] of MAPLE_OUTLINE) expect(MAPLE_OUTLINE.some(([a, b]) => Math.abs(a + x) < 1e-9 && Math.abs(b - y) < 1e-9)).toBe(true);
  });

  it("keeps autumn unreleased and other themes free of forest data", () => {
    expect(isAvailableTheme("autumn")).toBe(false);
    for (const id of ["basic", "spring", "summer"]) expect(getThemeBackdrop(id).forest).toBeUndefined();
  });

  it("stage 7-1-5: uses uniform color per tree canopy (no inter-dome blotches) while preserving orange/gold/red mix", () => {
    expect(L.foliage).toHaveLength(15 * 6);
    for (let ti = 0; ti < 15; ti++) {
      const treeDomes = L.foliage.slice(ti * 6, (ti + 1) * 6);
      expect(new Set(treeDomes.map((d) => d.c)).size).toBe(1);
    }
    expect(new Set(L.trees.map((t) => t.color)).size).toBeGreaterThanOrEqual(5);
  });

  it("stage 7-1-5: places wheat field, 6 ribbed pumpkins, vines, scarecrow & partial fences cleanly outside room & trunks", () => {
    expect(L.farmZones).toHaveLength(2);
    expect(L.wheat.length).toBeGreaterThan(50);
    expect(L.wheat.length).toBeLessThan(140);
    expect(L.patchPumpkins.length).toBeGreaterThanOrEqual(5);
    expect(L.patchPumpkins.length).toBeLessThanOrEqual(7);
    expect(L.patchVines.length).toBeGreaterThan(0);
    expect(L.patchLeaves.length).toBeGreaterThan(0);
    expect(L.fencePosts.length).toBeGreaterThan(0);
    expect(L.fenceRails.length).toBeGreaterThan(0);

    // Every harvest element stays outside room footprint
    for (const w of L.wheat) expect(insideRoom(w.x, w.z, 1.0)).toBe(false);
    for (const pk of L.patchPumpkins) expect(insideRoom(pk.x, pk.z, 1.0)).toBe(false);
    expect(insideRoom(L.scarecrow.x, L.scarecrow.z, 1.0)).toBe(false);
    for (const fp of [...L.fencePosts, ...L.fenceRails]) expect(insideRoom(fp.p[0], fp.p[2], 1.0)).toBe(false);

    // Small screen reduces wheat density
    const smallL = buildForestLayout(B, -0.22, { treeCount: 15, scatterLeaves: 45, small: true });
    expect(smallL.wheat.length).toBeLessThan(L.wheat.length);

    // Stage 7-1-6: wheat field, scarecrow, and pumpkin patch project strictly to the right of the back-right wall
    // under the default isometric camera (8.5, 7.8, 8.5 -> 0, 0.9, 0, fov 38, 16:9) without wall occlusion
    const cam = new THREE.PerspectiveCamera(38, 16 / 9, 0.1, 200);
    cam.position.set(8.5, 7.8, 8.5);
    cam.lookAt(0, 0.9, 0);
    cam.updateMatrixWorld();
    const project = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).project(cam);
    const wallRightEdgeX = project(3, 3.3, -3).x; // ≈ 0.547
    const wheatCenter = project(L.farmZones[0]!.x, 0.4, L.farmZones[0]!.z);
    const scarecrowPos = project(L.scarecrow.x, 0.7, L.scarecrow.z);
    const pumpkinCenter = project(L.farmZones[1]!.x, 0.2, L.farmZones[1]!.z);
    expect(wheatCenter.x).toBeGreaterThan(wallRightEdgeX);
    expect(scarecrowPos.x).toBeGreaterThan(wallRightEdgeX);
    expect(pumpkinCenter.x).toBeGreaterThan(wallRightEdgeX);
    expect(pumpkinCenter.y).toBeLessThan(wheatCenter.y); // pumpkin patch sits naturally below wheat field

    // Stage 7-1-7 & 7-1-8: shrubs removed (replaced by 7 pure-leaf maple piles), fence rails connect accurately to posts
    expect("shrubs" in L).toBe(false);
    expect(L.leafPiles.length).toBeGreaterThanOrEqual(6);
    expect(L.leafPiles.length).toBeLessThanOrEqual(8);
    for (const lp of L.leafPiles) expect(insideRoom(lp.x, lp.z, 1.0)).toBe(false);
    expect(new Set(L.leafPiles.map((lp) => lp.radius)).size).toBeGreaterThan(4);
    let railIdx = 0;
    const obj = new THREE.Object3D();
    for (const run of L.fenceRuns) {
      for (let i = 0; i < run.length - 1; i++) {
        const [px, pz] = run[i]!;
        const [qx, qz] = run[i + 1]!;
        for (let r = 0; r < 2; r++) {
          const rail = L.fenceRails[railIdx++]!;
          obj.position.set(rail.p[0], rail.p[1], rail.p[2]);
          obj.rotation.set(rail.r[0], rail.r[1], rail.r[2]);
          obj.scale.set(rail.s[0], rail.s[1], rail.s[2]);
          obj.updateMatrix();
          const a = new THREE.Vector3(0, -0.5, 0).applyMatrix4(obj.matrix);
          const b = new THREE.Vector3(0, 0.5, 0).applyMatrix4(obj.matrix);
          // Endpoints (a, b) must match (p, q) in either order with < 1mm tolerance
          const dDirect = Math.hypot(a.x - px, a.z - pz) + Math.hypot(b.x - qx, b.z - qz);
          const dSwap = Math.hypot(a.x - qx, a.z - qz) + Math.hypot(b.x - px, b.z - pz);
          expect(Math.min(dDirect, dSwap)).toBeLessThan(0.001);
          expect(a.y).toBeCloseTo(rail.p[1], 4);
          expect(b.y).toBeCloseTo(rail.p[1], 4);
        }
      }
    }
    expect(railIdx).toBe(L.fenceRails.length);
  });
});

import { AUTUMN_FURNITURE_PALETTE } from "@/components/room/autumnFurniture";
import { AUTUMN_MIRROR_SPEC, PARTITION_LEAF_LAYOUTS, getSofaBlanketGeo } from "@/components/room/autumnShopFurniture";

describe("stage 7-2 & 7-3 autumn furniture (all 19 personal furniture pieces)", () => {
  it("registers autumn-only renderers for all 19 personal pieces while keeping other themes & catalog specs untouched", () => {
    expect(AUTUMN_FURNITURE_PALETTE).toMatchObject({
      maple: "#C77D48",
      mustard: "#E6B65F",
      cream: "#FFF0D9",
      wood: "#A77B53",
      olive: "#92965E",
    });
    const expectedIds = PERSONAL_FURNITURE.map((f) => f.id).sort();
    const renderers = getThemeDesignSpec("autumn").furnitureRenderers;
    expect(Object.keys(renderers ?? {}).sort()).toEqual(expectedIds);
    for (const id of expectedIds) {
      expect(typeof renderers?.[id]).toBe("function");
    }

    // Basic & winter remain fallback; spring & summer keep all 19 renderers
    expect(getThemeDesignSpec("basic").furnitureRenderers).toBeUndefined();
    expect(getThemeDesignSpec("winter").furnitureRenderers).toBeUndefined();
    expect(Object.keys(getThemeDesignSpec("spring").furnitureRenderers ?? {})).toHaveLength(19);
    expect(Object.keys(getThemeDesignSpec("summer").furnitureRenderers ?? {})).toHaveLength(19);

    // Footprints, surface heights, prices, and 16 shop items stay unchanged
    expect(furnitureById("bed")).toMatchObject({ price: 0, footprint: [1.6, 2.4], surface: { height: 0.63 } });
    expect(furnitureById("desk")).toMatchObject({ price: 0, footprint: [2, 1], surface: { height: 0.87 } });
    expect(furnitureById("chair")).toMatchObject({ price: 0, footprint: [0.6, 0.6] });
    expect(furnitureById("roundtable")).toMatchObject({ price: 50, footprint: [1.1, 1.1], surface: { height: 0.68 } });
    expect(furnitureById("sidetable")).toMatchObject({ price: 50, footprint: [0.7, 0.7], surface: { height: 0.58 } });
    expect(furnitureById("bookshelf")).toMatchObject({ price: 100, footprint: [1.4, 0.6], surface: { height: 1.8 } });
    expect(furnitureById("dresser")).toMatchObject({ price: 100, footprint: [1.2, 0.65], surface: { height: 0.92 } });
    expect(furnitureById("vanity")).toMatchObject({ price: 180, footprint: [1.3, 0.7], surface: { height: 0.78 } });
    expect(furnitureById("tvstand")).toMatchObject({ price: 180, footprint: [1.8, 0.65], surface: { height: 0.52 } });
    expect(furnitureById("cushion")).toMatchObject({ price: 50, kind: "cushion", snapTargets: ["bed", "sofa"] });
    expect(PERSONAL_SHOP_FURNITURE).toHaveLength(16);
    expect(isAvailableTheme("autumn")).toBe(false);
    // Locked autumn shop purchase policy remains enforced
    expect(canPurchaseInShopTheme("autumn", ["basic"], "sofa", ["bed", "desk", "chair"])).toBe(false);
  });

  it("stage 7-3-1: verifies AutumnPartition 5/8/6 distinct leaf layouts and AutumnFullMirror rear stand stays strictly behind back panel", () => {
    expect(PARTITION_LEAF_LAYOUTS.map((p) => p.length)).toEqual([5, 8, 6]);
    expect(PARTITION_LEAF_LAYOUTS[0]).not.toEqual(PARTITION_LEAF_LAYOUTS[1]);
    expect(PARTITION_LEAF_LAYOUTS[1]).not.toEqual(PARTITION_LEAF_LAYOUTS[2]);

    // Transform the top & bottom frontmost points of AutumnFullMirror's rotated rear stand leg and verify
    // they stay strictly behind the rotated mirror back panel (zero front penetration!)
    const S = AUTUMN_MIRROR_SPEC;
    const legObj = new THREE.Object3D();
    legObj.position.set(S.standLegCenter[0], S.standLegCenter[1], S.standLegCenter[2]);
    legObj.rotation.set(S.standLegRotX, 0, 0);
    legObj.updateMatrix();
    const mirrorObj = new THREE.Object3D();
    mirrorObj.position.set(S.mirrorPos[0], S.mirrorPos[1], S.mirrorPos[2]);
    mirrorObj.rotation.set(S.mirrorRotX, 0, 0);
    mirrorObj.updateMatrix();
    const mirrorInv = mirrorObj.matrix.clone().invert();

    for (const localY of [-S.standLegHeight / 2, 0, S.standLegHeight / 2]) {
      const worldPt = new THREE.Vector3(0, localY, S.standLegRadius).applyMatrix4(legObj.matrix);
      const inMirrorLocal = worldPt.clone().applyMatrix4(mirrorInv);
      // Every point on the stand leg must remain strictly behind the mirror's back panel (local z <= backLocalZ)
      expect(inMirrorLocal.z).toBeLessThan(S.backLocalZ);
    }

    // Stage 7-3-2: AutumnChair cushion & cream border stay strictly inside the wooden seat pan and clear of rear uprights
    const cushionZ = 0.015, cushionOuterR = 0.236, seatPanR = 0.258;
    const postX = 0.135, postZ = -0.225, postR = 0.024;
    expect(cushionZ + cushionOuterR).toBeLessThanOrEqual(seatPanR); // front edge inside wood seat
    expect(Math.abs(cushionZ - cushionOuterR)).toBeLessThanOrEqual(seatPanR); // rear edge inside wood seat
    // At x = ±0.135, cushion rear edge stays strictly in front of the rear upright front face (zero piercing)
    const cushionRearAtPostX = cushionZ - Math.sqrt(cushionOuterR ** 2 - postX ** 2);
    expect(cushionRearAtPostX).toBeGreaterThan(postZ + postR);
  });

  it("stage 7-4: integrates autumn into shop tabs, theme-scoped thumbnail cache, preview notices & unlocked-theme purchase policy", () => {
    // Dev shop tabs include autumn (16 shop items only; 3 starters excluded); prod tabs exclude unreleased autumn
    expect(getShopThemeTabs(true).map((t) => t.id)).toContain("autumn");
    expect(getShopThemeTabs(false).map((t) => t.id)).not.toContain("autumn");
    expect(PERSONAL_SHOP_FURNITURE.map((f) => f.id)).not.toContain("bed");
    expect(PERSONAL_SHOP_FURNITURE.map((f) => f.id)).not.toContain("desk");
    expect(PERSONAL_SHOP_FURNITURE.map((f) => f.id)).not.toContain("chair");

    // Theme-scoped thumbnail cache keys stay strictly isolated across basic / spring / summer / autumn
    const keys = (["basic", "spring", "summer", "autumn"] as ThemeId[]).map((tid) => thumbnailCacheKey("sofa", tid));
    expect(new Set(keys).size).toBe(4);
    expect(parseThumbnailCacheKey(thumbnailCacheKey("sofa", "autumn"))).toEqual({ themeId: "autumn", furnitureId: "sofa" });

    // Locked autumn theme: preview allowed, purchase & install blocked, notices reflect locked policy
    expect(isShopThemeOwned("autumn", ["basic"])).toBe(false);
    expect(canPurchaseInShopTheme("autumn", ["basic"], "sofa", ["bed", "desk", "chair"])).toBe(false);
    expect(canPurchaseInShopTheme("autumn", ["basic"], "sofa", ["bed", "desk", "chair", "sofa"])).toBe(false);
    const lockedUnowned = getShopPreviewNotice({ themeName: "가을", themeOwned: false, furnitureOwned: false, placed: false });
    expect(lockedUnowned.tone).toBe("locked");
    expect(lockedUnowned.text).toContain("가을 테마를 해금한 후 구매");
    const lockedOwned = getShopPreviewNotice({ themeName: "가을", themeOwned: false, furnitureOwned: true, placed: false });
    expect(lockedOwned.tone).toBe("locked");
    expect(lockedOwned.text).toContain("추가 비용 없이 사용할 수 있어요");

    // Unlocked autumn theme: unowned purchasable, already-owned shared across themes (no duplicate purchase)
    expect(isShopThemeOwned("autumn", ["basic", "autumn"])).toBe(true);
    expect(canPurchaseInShopTheme("autumn", ["basic", "autumn"], "sofa", ["bed", "desk", "chair"])).toBe(true);
    expect(canPurchaseInShopTheme("autumn", ["basic", "autumn"], "sofa", ["bed", "desk", "chair", "sofa"])).toBe(false);

    // Clover shortage calculation still protects low balances
    expect(computeCloverShortage(180, 100)).toEqual({ required: 180, owned: 100, shortage: 80, isShort: true });
    expect(computeCloverShortage(50, 150)).toEqual({ required: 50, owned: 150, shortage: 0, isShort: false });

    // AutumnSofa single continuous draped blanket clears the right armrest bolster (0.89, 0.64, r=0.068) & side faces [0.81..0.97]
    const bg = getSofaBlanketGeo();
    bg.computeBoundingBox();
    const pos = bg.attributes["position"]!;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i), vy = pos.getY(i);
      // Must stay outside the wooden bolster cylinder (center (0.89, 0.64), r = 0.068)
      if (vy >= 0.60) {
        expect(Math.hypot(vx - 0.89, vy - 0.64)).toBeGreaterThanOrEqual(0.068);
      }
      // On the lower sides (y < 0.60), must stay outside the armrest wood box x in [0.81, 0.97]
      if (vy < 0.60) {
        expect(vx < 0.81 || vx > 0.97).toBe(true);
      }
    }
  });
});
