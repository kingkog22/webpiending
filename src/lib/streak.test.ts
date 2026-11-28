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
import { computeStreak, dateKey, eligibleDiaries, useStore } from "./store";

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
  it("lists all 5 personal themes in active THEMES and blocks purchasing/applying retired legacy or unregistered themes", () => {
    expect(THEMES.map((t) => t.id)).toEqual(["basic", "spring", "summer", "autumn", "winter"]);
    for (const active of ["basic", "spring", "summer", "autumn", "winter"]) {
      expect(isAvailableTheme(active)).toBe(true);
    }
    for (const retired of ["witch", "princess", "christmas"]) {
      expect(isAvailableTheme(retired)).toBe(false);
    }

    useStore.getState().resetDemo();
    useStore.setState({ tickets: 5, ownedThemes: ["basic", "witch"] });
    for (const blocked of ["witch", "princess", "christmas"] as ThemeId[]) {
      expect(useStore.getState().changeTheme(blocked)).toBe(false);
      expect(useStore.getState().purchasePersonalTheme(blocked).ok).toBe(false);
      expect(useStore.getState().applyPersonalTheme(blocked)).toBe(false);
      expect(useStore.getState().theme).toBe("basic");
      expect(useStore.getState().tickets).toBe(5);
    }
  });

  it("preserves legacy theme definitions for past snapshots while falling back to basic for unknown theme ids", () => {
    expect(LEGACY_THEMES.map((t) => t.id)).toEqual(["witch", "princess", "christmas"]);
    expect(themeById("witch").id).toBe("witch");
    expect(themeById("princess").id).toBe("princess");
    expect(themeById("christmas").id).toBe("christmas");
    // Released seasonal themes resolve directly; unknown theme IDs fall back to basic
    expect(themeById("spring").id).toBe("spring");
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
  it("registers all 5 personal themes with ticket prices and releases them to general users (excluding legacy)", () => {
    expect(PERSONAL_THEME_CATALOG.map((t) => [t.id, t.ticketCost])).toEqual([
      ["basic", 0], ["spring", 1], ["summer", 1], ["autumn", 1], ["winter", 1],
    ]);
    expect(THEMES.map((t) => t.id)).toEqual(["basic", "spring", "summer", "autumn", "winter"]);
    for (const id of ["spring", "summer", "autumn", "winter"]) {
      expect(isAvailableTheme(id)).toBe(true);
      expect(isPreviewablePersonalTheme(id)).toBe(true);
      expect(previewThemeById(id).id).toBe(id);
    }
    expect(previewThemeById("spring").name).toBe("봄");
    expect(previewThemeById("summer").name).toBe("여름");
    expect(previewThemeById("autumn").name).toBe("가을");
    expect(previewThemeById("winter").name).toBe("겨울");
    expect(isPreviewablePersonalTheme("witch")).toBe(false);
  });

  it("blocks direct application of unowned seasons and blocks purchasing without sufficient tickets", () => {
    useStore.getState().resetDemo();
    useStore.setState({ tickets: 0 });
    expect(useStore.getState().applyPersonalTheme("spring")).toBe(false);
    expect(useStore.getState().purchasePersonalTheme("spring")).toMatchObject({ ok: false, reason: "insufficient_tickets" });
    expect(useStore.getState().tickets).toBe(0);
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
      expect(getThemeRoomShell(id).wallPattern).toBe("winter");
      expect(getThemeBackdrop(id).layers.some((l) => l.mode === "petal")).toBe(false);
    }
    expect(isAvailableTheme("spring")).toBe(true);
    expect(getThemeFurnitureTokens("spring")).toEqual(BASIC_FURNITURE_TOKENS);
  });
});

describe("stage 5-2 & 5-3 spring furniture (all 19 personal furniture pieces)", () => {
  it("registers spring-only renderers for all 19 personal furniture pieces without affecting other themes", () => {
    const expectedIds = PERSONAL_FURNITURE.map((f) => f.id).sort();
    expect(expectedIds).toHaveLength(19);
    expect(Object.keys(getThemeDesignSpec("spring").furnitureRenderers ?? {}).sort()).toEqual(expectedIds);

    expect(getThemeDesignSpec("basic").furnitureRenderers).toBeUndefined();
    for (const f of expectedIds) {
      expect(getFurnitureSeasonalVariant(f, "basic").hasCustomOrnament).toBe(false);
    }
    // Stage 8-3: winter registers all 19 personal furniture pieces
    expect(Object.keys(getThemeDesignSpec("winter").furnitureRenderers ?? {}).sort()).toEqual(expectedIds);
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
    expect(isAvailableTheme("spring")).toBe(true);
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

  it("exposes all 5 released themes in shop tabs for all users and tracks theme ownership", () => {
    expect(getShopThemeTabs(true).map((t) => t.id)).toEqual(["basic", "spring", "summer", "autumn", "winter"]);
    expect(getShopThemeTabs(false).map((t) => t.id)).toEqual(["basic", "spring", "summer", "autumn", "winter"]);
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

    expect(isAvailableTheme("summer")).toBe(true);
    expect(isPreviewablePersonalTheme("summer")).toBe(true);
    expect(previewThemeById("summer").name).toBe("여름");

    useStore.getState().resetDemo();
    useStore.setState({ tickets: 0 });
    expect(useStore.getState().applyPersonalTheme("summer")).toBe(false);
    expect(useStore.getState().changeTheme("summer")).toBe(false);
    expect(useStore.getState().theme).toBe("basic");
    expect(useStore.getState().tickets).toBe(0);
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
    expect(getThemeDesignSpec("basic").furnitureRenderers).toBeUndefined();
    expect(Object.keys(getThemeDesignSpec("winter").furnitureRenderers ?? {})).toHaveLength(19);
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
    expect(isAvailableTheme("summer")).toBe(true);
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

    // Stage 9: Autumn is released; unowned direct apply and 0-ticket purchase are still blocked
    expect(isAvailableTheme("autumn")).toBe(true);
    expect(isPreviewablePersonalTheme("autumn")).toBe(true);
    expect(previewThemeById("autumn").name).toBe("가을");
    useStore.getState().resetDemo();
    useStore.setState({ tickets: 0 });
    expect(useStore.getState().applyPersonalTheme("autumn")).toBe(false);
    expect(useStore.getState().changeTheme("autumn")).toBe(false);
    expect(useStore.getState().tickets).toBe(0);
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

  it("releases autumn and keeps other themes free of forest data", () => {
    expect(isAvailableTheme("autumn")).toBe(true);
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

    // Basic remains fallback; all 4 seasonal themes register all 19 personal renderers (Stage 8-3)
    expect(getThemeDesignSpec("basic").furnitureRenderers).toBeUndefined();
    expect(Object.keys(getThemeDesignSpec("winter").furnitureRenderers ?? {})).toHaveLength(19);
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
    expect(isAvailableTheme("autumn")).toBe(true);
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
    // Stage 9: all 5 released themes appear in shop tabs for all users (16 shop items only; 3 starters excluded)
    expect(getShopThemeTabs(true).map((t) => t.id)).toContain("autumn");
    expect(getShopThemeTabs(false).map((t) => t.id)).toContain("autumn");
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

import { WINTER_PALETTE } from "@/components/room/themeSystem";
import { CHIMNEY_SMOKE_CONFIG, SNOWFALL_SPEED_RANGE, getCabinGableGeo, getSnowDriftGeo, getSnowmanScarfGeos } from "@/components/room/WinterVillageProps";
import { buildWinterLayout } from "@/components/room/winterLayout";

describe("stage 8-1 winter theme interior, snow village exterior & lighting isolation", () => {
  it("defines winter room shell (ice-blue snowflake walls, warm wood floor, arched snowflake door, snowflake clock & cozy lighting)", () => {
    expect(WINTER_PALETTE.snow).toBe("#F7F5EF");
    expect(WINTER_PALETTE.ice).toBe("#C5DEEF");
    expect(WINTER_PALETTE.dusty).toBe("#9CAEC9");
    expect(WINTER_PALETTE.silver).toBe("#DCDDE3");
    expect(WINTER_PALETTE.wood).toBe("#DFCCB5");

    const sh = getThemeRoomShell("winter");
    expect(sh.wallPattern).toBe("winter");
    expect(sh.floorPattern).toBe("plank");
    expect(sh.door?.arch).toBe(true);
    expect(sh.door?.snowflake).toBe("#F7F5EF");
    expect(sh.clock?.snowflake).toBe("#F7F5EF");
    expect(sh.clock?.faceColor).toBe("#DCECF7");
    expect(sh.ambientColor).toBe("#F5FAFF");
    expect(sh.ambientIntensity).toBeGreaterThanOrEqual(0.65);
    expect(sh.directionalIntensity).toBeGreaterThanOrEqual(1.4);

    // Stage 8-3 / 9: winter registers all 19 personal furniture renderers & is released (locked until purchased)
    expect(Object.keys(getThemeDesignSpec("winter").furnitureRenderers ?? {})).toHaveLength(19);
    expect(isAvailableTheme("winter")).toBe(true);

    // Unowned winter theme cannot be directly applied or purchased with 0 tickets
    useStore.getState().resetDemo();
    useStore.setState({ tickets: 0 });
    expect(useStore.getState().applyPersonalTheme("winter")).toBe(false);
    expect(useStore.getState().changeTheme("winter")).toBe(false);
    expect(useStore.getState().tickets).toBe(0);
    expect(useStore.getState().theme).toBe("basic");
  });

  it("places all winter village props outside the room, relocates Christmas tree upper-right, removes fences/pinecones, and adds Stage 8-1-1 props cleanly", () => {
    const bd = getThemeBackdrop("winter");
    expect(bd.winter).toBeDefined();
    expect(bd.winter!.groundY).toBeLessThan(-0.2);
    expect(bd.winter!.treeCount).toBe(16);
    // Stage 8-1-3: snowfall count ~1.4x (64 -> 90) & speed ~1.3x ([0.24, 0.50] -> [0.31, 0.65])
    expect(bd.winter!.snowCount).toBe(90);
    expect(SNOWFALL_SPEED_RANGE[0]).toBeCloseTo(0.31, 2);
    expect(SNOWFALL_SPEED_RANGE[1]).toBeCloseTo(0.65, 2);

    const layout = buildWinterLayout(DEFAULT_BOUNDS, bd.winter!.groundY, { treeCount: bd.winter!.treeCount });
    expect(layout.coniferTrunks).toHaveLength(16);
    expect(layout.coniferTiers.length).toBeGreaterThanOrEqual(48);
    expect(layout.coniferSnowCaps.length).toBeGreaterThanOrEqual(48);
    // Stage 8-1-1: fences & pinecones removed from winter layout
    expect("fencePosts" in layout).toBe(false);
    expect("fenceRails" in layout).toBe(false);
    expect("pinecones" in layout).toBe(false);
    // Stage 8-1-3: 2 lanterns (cabin & pond only; tree lantern removed), 4~6 branches, 5~7 shrubs, alternating footprints
    expect(layout.lanterns).toHaveLength(2);
    expect(layout.lanterns.map((l) => l.anchor).sort()).toEqual(["cabin", "pond"]);
    expect(layout.lanterns.some((l) => l.anchor === "tree")).toBe(false);
    expect(layout.branches.length).toBeGreaterThanOrEqual(4);
    expect(layout.branches.length).toBeLessThanOrEqual(6);
    expect(layout.shrubs.length).toBeGreaterThanOrEqual(5);
    expect(layout.shrubs.length).toBeLessThanOrEqual(7);
    expect(layout.footprints.length).toBeGreaterThanOrEqual(7);
    for (let i = 1; i < layout.footprints.length; i++) {
      expect(layout.footprints[i]!.side).not.toBe(layout.footprints[i - 1]!.side);
    }

    const outsideRoom = (x: number, z: number, pad = 0.25) =>
      x < DEFAULT_BOUNDS.minX - pad || x > DEFAULT_BOUNDS.maxX + pad ||
      z < DEFAULT_BOUNDS.minZ - pad || z > DEFAULT_BOUNDS.maxZ + pad;

    for (const t of layout.coniferTrunks) expect(outsideRoom(t.p[0], t.p[2], 0.9)).toBe(true);
    for (const dr of layout.snowDrifts) expect(outsideRoom(dr.x, dr.z, 0.35)).toBe(true);
    for (const rk of layout.snowRocks) expect(outsideRoom(rk.p[0], rk.p[2], 0.4)).toBe(true);
    for (const b of layout.benches) expect(outsideRoom(b.x, b.z, 0.6)).toBe(true);
    for (const l of layout.lanterns) expect(outsideRoom(l.x, l.z, 0.6)).toBe(true);
    for (const br of layout.branches) expect(outsideRoom(br.x, br.z, 0.9)).toBe(true);
    for (const sh of layout.shrubs) expect(outsideRoom(sh.x, sh.z, 0.9)).toBe(true);
    for (const fp of layout.footprints) expect(outsideRoom(fp.x, fp.z, 0.6)).toBe(true);

    // Every landmark is outside room; wooden sled & signpost sit outside the frozen pond radius
    expect(outsideRoom(layout.pond.x, layout.pond.z, 1.5)).toBe(true);
    expect(outsideRoom(layout.sled.x, layout.sled.z, 1.0)).toBe(true);
    expect(outsideRoom(layout.signpost.x, layout.signpost.z, 1.0)).toBe(true);
    expect(outsideRoom(layout.snowman.x, layout.snowman.z, 1.0)).toBe(true);
    expect(outsideRoom(layout.cabin.x, layout.cabin.z, 1.5)).toBe(true);
    expect(outsideRoom(layout.campfire.x, layout.campfire.z, 1.0)).toBe(true);
    expect(outsideRoom(layout.christmasTree.x, layout.christmasTree.z, 1.5)).toBe(true);
    expect(layout.christmasTree.y).toBeGreaterThanOrEqual(bd.winter!.groundY);
    expect(Math.hypot(layout.sled.x - layout.pond.x, layout.sled.z - layout.pond.z)).toBeGreaterThan(2.1);
    expect(Math.hypot(layout.signpost.x - layout.pond.x, layout.signpost.z - layout.pond.z)).toBeGreaterThan(2.0);
    // Stage 8-1-2 relocated Christmas tree sits clearly away from cabin, campfire & all conifer trunks
    expect(Math.hypot(layout.christmasTree.x - layout.cabin.x, layout.christmasTree.z - layout.cabin.z)).toBeGreaterThan(2.35);
    expect(Math.hypot(layout.christmasTree.x - layout.campfire.x, layout.christmasTree.z - layout.campfire.z)).toBeGreaterThan(2.6);
    for (const tr of layout.conifers) {
      expect(Math.hypot(layout.christmasTree.x - tr.x, layout.christmasTree.z - tr.z)).toBeGreaterThan(2.5);
    }
    // Cabin & pond lanterns remain grounded above or at snow floor
    for (const l of layout.lanterns) {
      expect(l.y ?? bd.winter!.groundY).toBeGreaterThanOrEqual(bd.winter!.groundY);
    }

    // Default camera NDC framing check: pond/sled/snowman on screen-left, cabin/campfire/christmasTree on right without cabin occlusion
    const cam = new THREE.PerspectiveCamera(38, 16 / 9, 0.1, 100);
    cam.position.set(8.5, 7.8, 8.5);
    cam.lookAt(0, 0.9, 0);
    cam.updateMatrixWorld();
    cam.updateProjectionMatrix();
    const project = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).project(cam);
    expect(project(layout.pond.x, bd.winter!.groundY, layout.pond.z).x).toBeLessThan(-0.55);
    expect(project(layout.sled.x, bd.winter!.groundY, layout.sled.z).x).toBeLessThan(-0.55);
    expect(project(layout.snowman.x, bd.winter!.groundY + 0.5, layout.snowman.z).x).toBeLessThan(-0.55);
    const cabinRightNdc = project(layout.cabin.x + 1.05, bd.winter!.groundY + 1.4, layout.cabin.z + 0.6).x;
    expect(project(layout.cabin.x, bd.winter!.groundY + 0.9, layout.cabin.z).x).toBeGreaterThan(0.55);
    expect(project(layout.campfire.x, bd.winter!.groundY + 0.3, layout.campfire.z).x).toBeGreaterThan(0.55);
    // Christmas tree left edge stays strictly to the right of cabin's right roof edge (zero cabin occlusion)
    const treeLeftNdc = project(layout.christmasTree.x - 0.68, layout.christmasTree.y + 0.8, layout.christmasTree.z + 0.68).x;
    const treeCenterNdc = project(layout.christmasTree.x, layout.christmasTree.y + 1.1, layout.christmasTree.z);
    expect(treeLeftNdc).toBeGreaterThan(cabinRightNdc);
    expect(treeCenterNdc.x).toBeLessThan(0.96);
  });

  it("stage 8-1-1 & 8-1-2 geometry fixes: cabin gable flush, chimney smoke visible, continuous snowman scarf snug & non-penetrating, organic snow drifts grounded", () => {
    // 1. Cabin gable ExtrudeGeometry never protrudes past main walls (|x|<=0.98, |z|<=0.83) or roof slopes
    const gable = getCabinGableGeo();
    const gPos = gable.attributes["position"]!;
    for (let i = 0; i < gPos.count; i++) {
      const vx = gPos.getX(i), vy = gPos.getY(i), vz = gPos.getZ(i);
      expect(Math.abs(vx)).toBeLessThanOrEqual(0.961);
      expect(Math.abs(vz)).toBeLessThanOrEqual(0.826);
      expect(vy).toBeGreaterThanOrEqual(1.299);
      expect(vy).toBeLessThanOrEqual(2.0026 - 0.7139 * Math.abs(vx));
    }

    // 2. Chimney smoke sits directly at chimney mouth [0.56, 2.36, -0.35], uses contrasty soft gray & rises higher than campfire
    expect(CHIMNEY_SMOKE_CONFIG.localMouthPos).toEqual([0.56, 2.36, -0.35]);
    expect(CHIMNEY_SMOKE_CONFIG.maxOpacity).toBeGreaterThanOrEqual(0.55);
    expect(CHIMNEY_SMOKE_CONFIG.riseHeight).toBeGreaterThan(1.45);
    expect(CHIMNEY_SMOKE_CONFIG.count).toBeGreaterThanOrEqual(9);

    // 3. Snowman single continuous cloth scarf (neck wrap -> overlap fold -> draped tail + 5 fringe) never penetrates snowballs
    const scarf = getSnowmanScarfGeos();
    expect(scarf.continuous).toBe(scarf.collar);
    expect(scarf.continuous).toBe(scarf.tail);
    expect(scarf.fringeRoots).toHaveLength(5);
    const pos = scarf.continuous.attributes["position"]!;
    let minNeckR = Infinity;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i), vy = pos.getY(i), vz = pos.getZ(i);
      const r = Math.hypot(vx, vz);
      if (vy > 0.63 && vy < 0.68 && r < minNeckR) minNeckR = r;
      const dLower = (vx * vx + vz * vz) / (0.40 * 0.40) + ((vy - 0.34) / (0.40 * 0.94)) ** 2;
      const dHead = (vx * vx + vz * vz) / (0.27 * 0.27) + ((vy - 0.86) / (0.27 * 0.96)) ** 2;
      expect(dLower).toBeGreaterThan(0.99);
      expect(dHead).toBeGreaterThan(0.99);
    }
    // Snug fit at the neck crease (inner surface within 0.22..0.28m, no wide gap)
    expect(minNeckR).toBeLessThan(0.28);

    // 4. Snowman surrounding organic snow drifts: grounded below y=0 at rim, low profile, never penetrating snowman torso or hiding buttons
    const layout = buildWinterLayout(DEFAULT_BOUNDS, -0.22, { treeCount: 16 });
    expect("snowballs" in layout).toBe(false);
    expect(layout.snowDrifts.length).toBeGreaterThanOrEqual(5);
    for (const v of [0, 1, 2] as const) {
      const dg = getSnowDriftGeo(v);
      dg.computeBoundingBox();
      expect(dg.boundingBox!.min.y).toBeLessThan(0); // outer rim sinks below groundY (no floating)
      expect(dg.boundingBox!.max.y).toBeGreaterThan(0.8);
    }
    for (const dr of layout.snowDrifts) {
      expect(dr.sy).toBeLessThan(0.14); // low wide drift, never covers snowman buttons (y >= 0.21)
      expect(dr.sx).toBeGreaterThan(dr.sy * 2.2); // wider than tall (not round spheres)
      expect(Math.hypot(dr.x - layout.snowman.x, dr.z - layout.snowman.z)).toBeGreaterThan(0.42); // clears torso core
    }
  });

  it("isolates winter lighting & wall style when switching back to basic across all 6 room colors", () => {
    expect(themeById("winter").id).toBe("winter");
    const winterStyle = roomStyle(resolvePersonalRoomColors(previewThemeById("winter"), "warm-cream"));
    expect(winterStyle.winterWall).toBe(true);
    expect(resolveRoomLighting(winterStyle).ambientColor).toBe("#F5FAFF");

    for (const rc of ROOM_COLORS) {
      const basicStyle = roomStyle(resolvePersonalRoomColors(previewThemeById("basic"), rc.id));
      expect(basicStyle.winterWall).toBeUndefined();
      expect(basicStyle.plainWall).toBe(true);
      expect(resolveRoomLighting(basicStyle).ambientColor).toBe("#ffffff");
    }
  });
});

import {
  WINTER_CHAIR_SPEC,
  WINTER_FURNITURE_PALETTE,
  getWinterArchGeo,
  getWinterDuvetGeo,
  getWinterFleeceThrowGeo,
} from "@/components/room/winterFurniture";
import {
  WINTER_MIRROR_SPEC,
  WINTER_PARTITION_LAYOUTS,
  WINTER_TV_GIFTS_SPEC,
  WINTER_VANITY_MIRROR_SPEC,
  branchedSnowflakeRadius,
  getSnowflakeCushionGeo,
} from "@/components/room/winterShopFurniture";

describe("stage 8-2 & 8-3 winter furniture (all 19 personal furniture pieces)", () => {
  it("registers winter-only renderers for all 19 personal pieces while keeping catalog specs & lock policy unchanged", () => {
    expect(WINTER_FURNITURE_PALETTE).toMatchObject({
      snow: "#F7F5EF",
      ice: "#C5DEEF",
      dusty: "#9CAEC9",
      silver: "#DCDDE3",
      wood: "#DFCCB5",
    });

    const expectedIds = PERSONAL_FURNITURE.map((f) => f.id).sort();
    const renderers = getThemeDesignSpec("winter").furnitureRenderers;
    expect(Object.keys(renderers ?? {}).sort()).toEqual(expectedIds);
    for (const id of expectedIds) {
      expect(typeof renderers?.[id]).toBe("function");
      expect(getFurnitureSeasonalVariant(id, "winter").hasCustomOrnament).toBe(true);
    }

    // Catalog IDs, prices, footprints, surface heights & unreleased lock stay untouched
    expect(PERSONAL_SHOP_FURNITURE).toHaveLength(16);
    expect(furnitureById("bed")).toMatchObject({ price: 0, footprint: [1.6, 2.4], surface: { height: 0.63 } });
    expect(furnitureById("desk")).toMatchObject({ price: 0, footprint: [2, 1], surface: { height: 0.87 } });
    expect(furnitureById("chair")).toMatchObject({ price: 0, footprint: [0.6, 0.6] });
    expect(furnitureById("roundtable")).toMatchObject({ price: 50, footprint: [1.1, 1.1], surface: { height: 0.68 } });
    expect(furnitureById("sidetable")).toMatchObject({ price: 50, footprint: [0.7, 0.7], surface: { height: 0.58 } });
    expect(furnitureById("bookshelf")).toMatchObject({ price: 100, footprint: [1.4, 0.6], surface: { height: 1.8 } });
    expect(furnitureById("dresser")).toMatchObject({ price: 100, footprint: [1.2, 0.65], surface: { height: 0.92 } });
    expect(furnitureById("vanity")).toMatchObject({ price: 180, footprint: [1.3, 0.7], surface: { height: 0.78 } });
    expect(furnitureById("tvstand")).toMatchObject({ price: 180, footprint: [1.8, 0.65], surface: { height: 0.52 } });
    expect(furnitureById("cushion")).toMatchObject({ price: 50, footprint: [0.42, 0.42], kind: "cushion", snapTargets: ["bed", "sofa"] });
    expect(isAvailableTheme("winter")).toBe(true);
  });

  it("stage 8-3 & 8-3-1 geometry checks: WinterPartition 4/6/5 flakes, FullMirror hinge & floor contact, Vanity rear posts, TV shelf gifts & watertight branched snowflake cushion", () => {
    // 1. WinterPartition has 3 distinct snowflake layouts (4 / 6 / 5 flakes) strictly inside inner panel bounds
    expect(WINTER_PARTITION_LAYOUTS.map((l) => l.length)).toEqual([4, 6, 5]);
    for (const panel of WINTER_PARTITION_LAYOUTS) {
      for (const [sx, sy] of panel) {
        expect(Math.abs(sx)).toBeLessThan(0.14);
        expect(sy).toBeGreaterThan(0.35);
        expect(sy).toBeLessThan(1.50);
      }
    }

    // 2. WinterFullMirror rear hinge bracket physically connects backplate to stand pivot (zero gap, zero front pierce) & stand touches floor y=0
    const M = WINTER_MIRROR_SPEC;
    const mirrorBackAtPivot =
      M.frameOriginZ - M.frameHalfDepth * Math.cos(M.frameTiltX) + (M.standPivotY - M.frameOriginY) * Math.sin(M.frameTiltX);
    const mirrorFrontAtPivot = mirrorBackAtPivot + M.frameHalfDepth * 2 * Math.cos(M.frameTiltX);
    expect(M.bracketFrontZ).toBeGreaterThan(mirrorBackAtPivot); // tucked cleanly into rear surface of backplate
    expect(M.bracketFrontZ).toBeLessThan(mirrorFrontAtPivot - 0.04); // never approaches front glass
    expect(M.bracketRearZ).toBe(M.standPivotZ); // exact connection to stand pivot
    expect(M.standPivotY - M.standLength * Math.cos(M.standTiltX)).toBeCloseTo(0, 4); // touches floor y=0

    // 3. WinterVanity snowflake mirror rear support posts stay strictly behind front glass & meet rear face cleanly
    const V = WINTER_VANITY_MIRROR_SPEC;
    const postFrontEdge = V.postLocalZ + V.postRadius;
    expect(postFrontEdge).toBeLessThan(0.0); // strictly behind mirror center & front glass (+0.022)
    expect(Math.abs(postFrontEdge - (-V.mirrorHalfDepth))).toBeLessThan(0.005); // seated flush against rear face

    // 4. WinterTvStand gift boxes sit squarely inside the open center shelf (no float, no ceiling pierce, no overlap)
    const T = WINTER_TV_GIFTS_SPEC;
    expect(T.gifts.length).toBeGreaterThanOrEqual(1);
    expect(T.gifts.length).toBeLessThanOrEqual(2);
    for (const gf of T.gifts) {
      expect(T.shelfTopY + gf.h).toBeLessThan(T.ceilingY - 0.02); // clears top board
      expect(Math.abs(gf.x) + gf.w / 2).toBeLessThan(T.cubbyHalfW); // inside left/right dividers
    }
    const [g0, g1] = T.gifts;
    expect(Math.hypot(g0!.x - g1!.x, g0!.z - g1!.z)).toBeGreaterThan((g0!.w + g1!.w) * 0.5);

    // 5. Branched snowflake silhouette has 18 distinct local maxima (6 primary arms + 12 side twigs, NOT a 6-point star)
    const samples = 360;
    const radii = Array.from({ length: samples }, (_, i) => branchedSnowflakeRadius((i / samples) * Math.PI * 2));
    let peaks = 0;
    for (let i = 0; i < samples; i++) {
      const prev = radii[(i - 1 + samples) % samples]!;
      const cur = radii[i]!;
      const next = radii[(i + 1) % samples]!;
      if (cur > prev && cur >= next) peaks++;
    }
    expect(peaks).toBe(18);

    // 6. WinterCushion is a watertight closed 3D puffed pillow (equator vertices at y=0 shared, zero boundary holes, height >= 0.16m)
    const cg = getSnowflakeCushionGeo();
    cg.computeBoundingBox();
    expect(cg.boundingBox!.max.y - cg.boundingBox!.min.y).toBeGreaterThan(0.16);
    expect(cg.boundingBox!.max.x - cg.boundingBox!.min.x).toBeLessThanOrEqual(0.425);
    const idx = cg.getIndex()!;
    const edgeCounts = new Map<string, number>();
    for (let i = 0; i < idx.count; i += 3) {
      const tri = [idx.getX(i), idx.getX(i + 1), idx.getX(i + 2)];
      for (let e = 0; e < 3; e++) {
        const a = tri[e]!, b = tri[(e + 1) % 3]!;
        const key = a < b ? `${a}_${b}` : `${b}_${a}`;
        edgeCounts.set(key, (edgeCounts.get(key) ?? 0) + 1);
      }
    }
    // Every single edge in a watertight closed manifold is shared by exactly 2 triangles (zero holes/gaps!)
    for (const count of edgeCounts.values()) {
      expect(count).toBe(2);
    }
  });

  it("verifies WinterBed continuous duvet & fleece throw non-penetration, closed arch headboard, and WinterChair cushion clearance", () => {
    // 1. Arched headboard has full 360° closed front & back faces spanning z in [-0.055, +0.055]
    const arch = getWinterArchGeo(1.58, 0.56, 0.54, 0.11, 0.026);
    arch.computeBoundingBox();
    expect(arch.boundingBox!.min.z).toBeLessThan(-0.045);
    expect(arch.boundingBox!.max.z).toBeGreaterThan(0.045);
    expect(arch.boundingBox!.min.y).toBeCloseTo(0, 2);

    // 2. Cable-knit duvet stays outside mattress sides (|x|=0.75) on dropped flanks & top matches 0.63m lying height
    const duvet = getWinterDuvetGeo();
    duvet.computeBoundingBox();
    expect(duvet.boundingBox!.max.y).toBeGreaterThanOrEqual(0.625);
    expect(duvet.boundingBox!.max.y).toBeLessThanOrEqual(0.640);
    expect(duvet.boundingBox!.min.y).toBeGreaterThan(0.35); // stays cleanly above bed frame base (y_top = 0.345)
    const dPos = duvet.attributes["position"]!;
    for (let i = 0; i < dPos.count; i++) {
      const vx = dPos.getX(i), vy = dPos.getY(i);
      // On dropped flanks below mattress top (y < 0.56), duvet must clear mattress width |x| = 0.75
      if (vy < 0.55) {
        expect(Math.abs(vx)).toBeGreaterThanOrEqual(0.745);
      }
    }

    // 3. White sherpa fleece blanket sits strictly proud above & outside the cable-knit duvet (zero Z-fighting)
    const fleece = getWinterFleeceThrowGeo();
    fleece.computeBoundingBox();
    expect(fleece.boundingBox!.max.y).toBeGreaterThan(duvet.boundingBox!.max.y + 0.015);
    expect(fleece.boundingBox!.max.x).toBeGreaterThan(duvet.boundingBox!.max.x + 0.015);
    expect(fleece.boundingBox!.min.x).toBeLessThan(duvet.boundingBox!.min.x - 0.015);

    // 4. WinterChair fleece cushion stays strictly inside wooden seat pan & strictly in front of rear uprights
    expect(WINTER_CHAIR_SPEC.cushionOuterRadius + WINTER_CHAIR_SPEC.cushionCenterZ).toBeLessThan(WINTER_CHAIR_SPEC.seatRadius);
    expect(WINTER_CHAIR_SPEC.cushionTopY).toBeCloseTo(0.483, 3);
    const cushionRearAtPostX =
      WINTER_CHAIR_SPEC.cushionCenterZ -
      Math.sqrt(WINTER_CHAIR_SPEC.cushionOuterRadius ** 2 - WINTER_CHAIR_SPEC.rearPostX ** 2);
    expect(cushionRearAtPostX).toBeGreaterThan(WINTER_CHAIR_SPEC.rearPostZ + WINTER_CHAIR_SPEC.rearPostRadius);
  });

  it("stage 8-4: integrates winter into shop tabs, 5-theme thumbnail cache, 3D preview auto-fit, notices & locked-theme purchase policy", () => {
    // Stage 9: all 5 released themes appear in shop tabs for all users (16 shop items only; 3 starters excluded)
    expect(getShopThemeTabs(true).map((t) => t.id)).toContain("winter");
    expect(getShopThemeTabs(false).map((t) => t.id)).toContain("winter");
    expect(PERSONAL_SHOP_FURNITURE).toHaveLength(16);
    expect(PERSONAL_SHOP_FURNITURE.map((f) => f.id)).not.toContain("bed");
    expect(PERSONAL_SHOP_FURNITURE.map((f) => f.id)).not.toContain("desk");
    expect(PERSONAL_SHOP_FURNITURE.map((f) => f.id)).not.toContain("chair");

    // Theme-scoped thumbnail cache keys stay strictly isolated across all 5 themes for all 16 shop items
    for (const item of PERSONAL_SHOP_FURNITURE) {
      const keys = (["basic", "spring", "summer", "autumn", "winter"] as ThemeId[]).map((tid) => thumbnailCacheKey(item.id, tid));
      expect(new Set(keys).size).toBe(5);
      expect(parseThumbnailCacheKey(thumbnailCacheKey(item.id, "winter"))).toEqual({ themeId: "winter", furnitureId: item.id });
    }

    // Locked winter theme (unowned): preview allowed, purchase & install blocked, notices reflect locked policy
    expect(isAvailableTheme("winter")).toBe(true);
    expect(isShopThemeOwned("winter", ["basic"])).toBe(false);
    expect(canPurchaseInShopTheme("winter", ["basic"], "sofa", ["bed", "desk", "chair"])).toBe(false);
    expect(canPurchaseInShopTheme("winter", ["basic"], "sofa", ["bed", "desk", "chair", "sofa"])).toBe(false);
    const lockedUnowned = getShopPreviewNotice({ themeName: "겨울", themeOwned: false, furnitureOwned: false, placed: false });
    expect(lockedUnowned.tone).toBe("locked");
    expect(lockedUnowned.text).toContain("겨울 테마를 해금한 후 구매");
    const lockedOwned = getShopPreviewNotice({ themeName: "겨울", themeOwned: false, furnitureOwned: true, placed: false });
    expect(lockedOwned.tone).toBe("locked");
    expect(lockedOwned.text).toContain("추가 비용 없이 사용할 수 있어요");

    // Unlocked winter theme: unowned purchasable, already-owned shared across all seasons (no duplicate purchase)
    expect(isShopThemeOwned("winter", ["basic", "winter"])).toBe(true);
    expect(canPurchaseInShopTheme("winter", ["basic", "winter"], "sofa", ["bed", "desk", "chair"])).toBe(true);
    expect(canPurchaseInShopTheme("winter", ["basic", "winter"], "sofa", ["bed", "desk", "chair", "sofa"])).toBe(false);

    // Store guard: 0-ticket winter purchase never mutates clovers or ownedThemes
    useStore.getState().resetDemo();
    useStore.setState({ tickets: 0 });
    const beforeClovers = useStore.getState().clovers;
    expect(useStore.getState().changeTheme("winter")).toBe(false);
    expect(useStore.getState().clovers).toBe(beforeClovers);
    expect(useStore.getState().tickets).toBe(0);
    expect(computeCloverShortage(180, 100)).toEqual({ required: 180, owned: 100, shortage: 80, isShort: true });

    // Auto-fit 3D preview camera frames both small (cushion) and tall (wardrobe/bookshelf) winter items cleanly
    const cushionFit = computeAutoFitCamera([0.42, 0.19, 0.42], 1.2, 36, 0.18);
    const wardrobeFit = computeAutoFitCamera([1.4, 1.94, 0.8], 1.2, 36, 0.18);
    expect(wardrobeFit.distance).toBeGreaterThan(cushionFit.distance);
    expect(wardrobeFit.minDistance).toBeLessThan(wardrobeFit.distance);
    expect(wardrobeFit.maxDistance).toBeGreaterThan(wardrobeFit.distance);
  });
});

import { buildSpringLayout } from "@/components/room/springLayout";
import { SPRING_PICNIC_SPEC, getPicnicMatGeo } from "@/components/room/SpringVillageProps";

describe("stage 8-6 spring 3D cherry-blossom meadow, picnic & pond exterior", () => {
  it("configures springMeadow on spring only, builds 14 cherry trees, picnic, emerald pond, fences & butterflies cleanly outside the room", () => {
    const bd = getThemeBackdrop("spring");
    expect(bd.springMeadow).toBeDefined();
    expect(bd.springMeadow!.groundY).toBeLessThan(-0.2);
    expect(bd.springMeadow!.treeCount).toBe(14);
    // Other themes stay isolated from springMeadow
    for (const id of ["basic", "summer", "autumn", "winter"] as const) {
      expect(getThemeBackdrop(id).springMeadow).toBeUndefined();
    }

    const layout = buildSpringLayout(DEFAULT_BOUNDS, bd.springMeadow!.groundY, { treeCount: bd.springMeadow!.treeCount });
    expect(layout.trees).toHaveLength(14);
    expect(layout.trunks).toHaveLength(14);
    expect(layout.canopies.length).toBeGreaterThanOrEqual(70);
    expect(layout.lilyPads.length).toBeGreaterThanOrEqual(5);
    expect(layout.lilyPads.length).toBeLessThanOrEqual(7);
    expect(layout.waterLilies.length).toBeGreaterThanOrEqual(2);
    expect(layout.waterLilies.length).toBeLessThanOrEqual(3);
    expect(layout.butterflies.length).toBeGreaterThanOrEqual(3);
    expect(layout.butterflies.length).toBeLessThanOrEqual(5);
    expect(layout.fenceRuns).toHaveLength(2);

    const outsideRoom = (x: number, z: number, pad = 0.25) =>
      x < DEFAULT_BOUNDS.minX - pad || x > DEFAULT_BOUNDS.maxX + pad ||
      z < DEFAULT_BOUNDS.minZ - pad || z > DEFAULT_BOUNDS.maxZ + pad;

    expect(outsideRoom(layout.picnic.x, layout.picnic.z, 1.2)).toBe(true);
    expect(outsideRoom(layout.pond.x, layout.pond.z, 1.5)).toBe(true);
    for (const t of layout.trees) expect(outsideRoom(t.x, t.z, 0.9)).toBe(true);
    for (const p of layout.fencePosts) expect(outsideRoom(p.p[0], p.p[2], 0.5)).toBe(true);
    for (const st of layout.stones) expect(outsideRoom(st.p[0], st.p[2], 0.5)).toBe(true);
    for (const wf of layout.wildflowerHeads) expect(outsideRoom(wf.p[0], wf.p[2], 0.4)).toBe(true);
    // Stage 8-6-1: round green shrubs removed from spring layout
    expect("shrubs" in layout).toBe(false);
    // Stage 8-6-3: Autumn-unified trunk + 4 roots per tree (56 roots for 14 trees), flat textured meadow (no overlapping solid hill domes)
    expect(layout.hills).toHaveLength(0);
    expect(layout.roots).toHaveLength(14 * 4);

    // Stage 8-6-1: enlarged picnic mat (2.55 x 1.99m) & 1.23x scaled props seated cleanly inside mat at topY
    const matGeo = getPicnicMatGeo();
    matGeo.computeBoundingBox();
    expect(matGeo.boundingBox!.max.x - matGeo.boundingBox!.min.x).toBeCloseTo(2.55, 1);
    expect(matGeo.boundingBox!.max.z - matGeo.boundingBox!.min.z).toBeCloseTo(1.99, 1);
    expect(SPRING_PICNIC_SPEC.propScale).toBeGreaterThanOrEqual(1.2);
    expect(SPRING_PICNIC_SPEC.propScale).toBeLessThanOrEqual(1.25);
    for (const p of [SPRING_PICNIC_SPEC.basketPos, SPRING_PICNIC_SPEC.lunchboxPos, SPRING_PICNIC_SPEC.drinksPos]) {
      expect(p[1]).toBe(SPRING_PICNIC_SPEC.matTopY);
      expect(Math.abs(p[0])).toBeLessThan(SPRING_PICNIC_SPEC.matWidth / 2 - 0.35);
      expect(Math.abs(p[2])).toBeLessThan(SPRING_PICNIC_SPEC.matDepth / 2 - 0.30);
    }

    // Stage 8-6-3: all 14 cherry trunks & 56 roots sit cleanly on groundY (embedded below groundY, never floating)
    const groundY = bd.springMeadow!.groundY;
    for (const tr of layout.trunks) {
      const bottomY = tr.p[1] - (2.12 * tr.s[1]) / 2;
      expect(bottomY).toBeCloseTo(groundY - 0.06, 2); // embedded 6cm cleanly into flat meadow
      expect(tr.c).toBe("#8B6248"); // uniform spring cherry bark color across all 14 trees
    }
    for (const rt of layout.roots) {
      expect(rt.c).toBe("#8B6248");
      // Outer tip of tilted root (r[0] = 0.34, half-length = s[2]) embeds cleanly underground
      const outerTipY = rt.p[1] - rt.s[2] * Math.sin(rt.r[0]);
      expect(outerTipY).toBeLessThan(groundY);
      // Inner root end rises slightly above groundY inside the trunk base (uniform exposure, zero floating)
      expect(rt.p[1]).toBeGreaterThan(groundY);
      expect(rt.p[1]).toBeLessThan(groundY + 0.04);
    }

    // Exact fence rail post-to-post connection (< 1mm error)
    let railIdx = 0;
    for (const run of layout.fenceRuns) {
      for (let i = 0; i < run.length - 1; i++) {
        const [x0, z0] = run[i]!;
        const [x1, z1] = run[i + 1]!;
        for (let k = 0; k < 2; k++) {
          const rail = layout.fenceRails[railIdx++]!;
          const dir = new THREE.Vector3(0, 1, 0).applyEuler(new THREE.Euler(rail.r[0], rail.r[1], rail.r[2], "XYZ"));
          const half = rail.s[1] * 0.5;
          const e0x = rail.p[0] - dir.x * half, e0z = rail.p[2] - dir.z * half;
          const e1x = rail.p[0] + dir.x * half, e1z = rail.p[2] + dir.z * half;
          const dA = Math.hypot(e0x - x0, e0z - z0) + Math.hypot(e1x - x1, e1z - z1);
          const dB = Math.hypot(e0x - x1, e0z - z1) + Math.hypot(e1x - x0, e1z - z0);
          expect(Math.min(dA, dB)).toBeLessThan(0.001);
        }
      }
    }

    // Default camera NDC check: pond clearly visible on screen-left, picnic clearly visible on screen-right
    const cam = new THREE.PerspectiveCamera(38, 16 / 9, 0.1, 100);
    cam.position.set(8.5, 7.8, 8.5);
    cam.lookAt(0, 0.9, 0);
    cam.updateMatrixWorld();
    cam.updateProjectionMatrix();
    const project = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).project(cam);
    expect(project(layout.pond.x, bd.springMeadow!.groundY, layout.pond.z).x).toBeLessThan(-0.55);
    expect(project(layout.picnic.x, bd.springMeadow!.groundY, layout.picnic.z).x).toBeGreaterThan(0.55);
    expect(project(layout.picnic.x, bd.springMeadow!.groundY, layout.picnic.z).x).toBeLessThan(0.92);
  });
});

import { SPRING_PETAL_GUST_CONFIG, evaluatePetalGust } from "@/components/room/ThemeBackdrop";

describe("stage 8-6-2 / 8-6-3 periodic spring petal wind gust", () => {
  it("keeps calm 46 petals on entry, triggers a smooth 8s gust every 70s (2s up / 4s peak / 2s down) up to 138 petals & 2.5x speed, and disables under reduced motion", () => {
    const bd = getThemeBackdrop("spring");
    const petalLayer = bd.layers.find((l) => l.mode === "petal");
    expect(petalLayer?.count).toBe(46);

    // Other themes never have petal layers
    for (const id of ["basic", "summer", "autumn", "winter"] as const) {
      expect(getThemeBackdrop(id).layers.some((l) => l.mode === "petal")).toBe(false);
    }

    // Config matches 70s interval, 2s ramp-up + 4s peak + 2s ramp-down = 8s, 3x count, 2.5x speed
    expect(SPRING_PETAL_GUST_CONFIG).toEqual({
      intervalSec: 70,
      rampUpSec: 2.0,
      holdSec: 4.0,
      rampDownSec: 2.0,
      durationSec: 8.0,
      maxCountMultiplier: 3,
      maxSpeedMultiplier: 2.5,
    });

    // Calm on initial entry (0..69.9s)
    expect(evaluatePetalGust(0, 46, false)).toEqual({ intensity: 0, activeCount: 46, speedMult: 1, phase: "calm" });
    expect(evaluatePetalGust(69.9, 46, false)).toEqual({ intensity: 0, activeCount: 46, speedMult: 1, phase: "calm" });

    // Ramp-up (70.0..72.0s): midpoint at 71.0s is smoothstep(0.5) = 0.5
    const upMid = evaluatePetalGust(71.0, 46, false);
    expect(upMid.phase).toBe("ramp-up");
    expect(upMid.intensity).toBeCloseTo(0.5, 5);
    expect(upMid.activeCount).toBe(92);
    expect(upMid.speedMult).toBeCloseTo(1.75, 5);

    // Peak hold (72.0..76.0s): 3x count (138) and 2.5x speed
    for (const t of [72.0, 74.0, 75.99]) {
      const peak = evaluatePetalGust(t, 46, false);
      expect(peak.phase).toBe("peak");
      expect(peak.intensity).toBe(1);
      expect(peak.activeCount).toBe(138);
      expect(peak.speedMult).toBeCloseTo(2.5, 5);
    }

    // Ramp-down (76.0..78.0s): midpoint at 77.0s returns smoothly through 0.5
    const downMid = evaluatePetalGust(77.0, 46, false);
    expect(downMid.phase).toBe("ramp-down");
    expect(downMid.intensity).toBeCloseTo(0.5, 5);
    expect(downMid.activeCount).toBe(92);
    expect(downMid.speedMult).toBeCloseTo(1.75, 5);

    // Returns seamlessly to calm at 78.0s and repeats every 70s (140s + 3s = peak #2)
    expect(evaluatePetalGust(78.0, 46, false)).toEqual({ intensity: 0, activeCount: 46, speedMult: 1, phase: "calm" });
    expect(evaluatePetalGust(139.9, 46, false)).toEqual({ intensity: 0, activeCount: 46, speedMult: 1, phase: "calm" });
    expect(evaluatePetalGust(143.0, 46, false)).toMatchObject({ phase: "peak", intensity: 1, activeCount: 138, speedMult: 2.5 });

    // Reduced-motion (still=true) keeps gust completely disabled even during peak window
    expect(evaluatePetalGust(74.0, 46, true)).toEqual({ intensity: 0, activeCount: 46, speedMult: 1, phase: "calm" });
    expect(evaluatePetalGust(143.0, 46, true)).toEqual({ intensity: 0, activeCount: 46, speedMult: 1, phase: "calm" });
  });
});

import {
  buildSummerBeachLayout,
  summerBeachSurfaceY,
  summerShoreDistance,
} from "@/components/room/summerLayout";
import {
  getElongatedShellGeo,
  getFanShellGeo,
  getHollowBucketGeo,
  getOvalShellGeo,
  getSeaweedGeo,
  getSpiralShellGeo,
  getStarfishGeo,
} from "@/components/room/SummerBeachProps";

describe("stage 8-6-3 summer beach exterior props (shells, starfish, seaweed, sandcastle, tools & footprints)", () => {
  it("builds valid counts, exact beach grounding, room/ocean/palm exclusion, and visible camera framing", () => {
    const layout = buildSummerBeachLayout(DEFAULT_BOUNDS);
    const cx = (DEFAULT_BOUNDS.minX + DEFAULT_BOUNDS.maxX) / 2;
    const cz = (DEFAULT_BOUNDS.minZ + DEFAULT_BOUNDS.maxZ) / 2;

    // Requested prop counts
    expect(layout.shells.length).toBeGreaterThanOrEqual(20);
    expect(layout.shells.length).toBeLessThanOrEqual(25);
    expect(layout.shellsByKind.fan.length).toBeGreaterThanOrEqual(4);
    expect(layout.shellsByKind.spiral.length).toBeGreaterThanOrEqual(4);
    expect(layout.shellsByKind.oval.length).toBeGreaterThanOrEqual(4);
    expect(layout.shellsByKind.elongated.length).toBeGreaterThanOrEqual(4);
    expect(layout.starfish.length).toBeGreaterThanOrEqual(5);
    expect(layout.starfish.length).toBeLessThanOrEqual(7);
    expect(layout.seaweed.length).toBeGreaterThanOrEqual(3);
    expect(layout.seaweed.length).toBeLessThanOrEqual(4);
    expect(layout.footprints.length).toBeGreaterThanOrEqual(10);
    expect(layout.footprints.length).toBeLessThanOrEqual(14);

    // Alternating left/right barefoot footprints strictly on flat dry sand
    for (let i = 0; i < layout.footprints.length; i++) {
      const fp = layout.footprints[i]!;
      expect(fp.side).toBe(i % 2 === 0 ? "left" : "right");
      expect(summerShoreDistance(fp.x, fp.z, cx, cz)).toBeLessThanOrEqual(-1.45);
      expect(summerBeachSurfaceY(fp.x, fp.z, cx, cz)).toBeCloseTo(-0.22, 4);
    }

    const outsideRoom = (x: number, z: number, pad = 0.4) =>
      x < DEFAULT_BOUNDS.minX - pad || x > DEFAULT_BOUNDS.maxX + pad ||
      z < DEFAULT_BOUNDS.minZ - pad || z > DEFAULT_BOUNDS.maxZ + pad;
    const clearOfPalm = (x: number, z: number) =>
      Math.hypot(x - layout.palmPos[0], z - layout.palmPos[1]) > 1.0;

    // Exact beach grounding & room/ocean/palm exclusion for shells, starfish, seaweed, sandcastle & tools
    for (const sh of layout.shells) {
      expect(outsideRoom(sh.p[0], sh.p[2], 0.45)).toBe(true);
      expect(clearOfPalm(sh.p[0], sh.p[2])).toBe(true);
      expect(summerShoreDistance(sh.p[0], sh.p[2], cx, cz)).toBeLessThan(-0.6);
      expect(sh.p[1]).toBeCloseTo(summerBeachSurfaceY(sh.p[0], sh.p[2], cx, cz) + 0.004, 3);
    }
    for (const st of layout.starfish) {
      expect(outsideRoom(st.p[0], st.p[2], 0.5)).toBe(true);
      expect(clearOfPalm(st.p[0], st.p[2])).toBe(true);
      expect(summerShoreDistance(st.p[0], st.p[2], cx, cz)).toBeLessThan(-1.0);
      expect(st.p[1]).toBeCloseTo(summerBeachSurfaceY(st.p[0], st.p[2], cx, cz) + 0.008, 3);
    }
    for (const sw of layout.seaweed) {
      expect(outsideRoom(sw.x, sw.z, 0.5)).toBe(true);
      const d = summerShoreDistance(sw.x, sw.z, cx, cz);
      expect(d).toBeGreaterThan(-1.25); // concentrated near shoreline
      expect(d).toBeLessThan(-0.5);     // above ocean water line
      expect(sw.y).toBeCloseTo(summerBeachSurfaceY(sw.x, sw.z, cx, cz), 4);
      expect(sw.y).toBeGreaterThan(-0.34); // above ocean levelY
    }
    expect(outsideRoom(layout.sandcastle.x, layout.sandcastle.z, 1.2)).toBe(true);
    expect(clearOfPalm(layout.sandcastle.x, layout.sandcastle.z)).toBe(true);
    expect(layout.sandcastle.y).toBeCloseTo(-0.22, 4);

    for (const t of [layout.tools.bucket, layout.tools.shovel, layout.tools.rake, layout.tools.mold]) {
      expect(outsideRoom(t.x, t.z, 0.6)).toBe(true);
      expect(t.y).toBeCloseTo(-0.22, 4);
      expect(Math.hypot(t.x - layout.sandcastle.x, t.z - layout.sandcastle.z)).toBeLessThan(1.5);
    }

    // Geometry integrity: all cached geometries rest at y >= 0 (no sunken/inverted parts) & seaweed lies flat
    for (const geo of [
      getFanShellGeo(),
      getSpiralShellGeo(),
      getOvalShellGeo(),
      getElongatedShellGeo(),
      getStarfishGeo(),
      getHollowBucketGeo(),
    ]) {
      geo.computeBoundingBox();
      expect(geo.boundingBox!.min.y).toBeGreaterThanOrEqual(-0.005);
      expect(geo.boundingBox!.max.y).toBeGreaterThan(0.1);
    }
    const swGeo = getSeaweedGeo();
    swGeo.computeBoundingBox();
    expect(swGeo.boundingBox!.min.y).toBeGreaterThanOrEqual(0);
    expect(swGeo.boundingBox!.max.y).toBeLessThan(0.05); // thin, lying flat on sand

    // Default camera NDC check: sandcastle focal scene is clearly visible inside the viewport
    const cam = new THREE.PerspectiveCamera(38, 16 / 9, 0.1, 100);
    cam.position.set(8.5, 7.8, 8.5);
    cam.lookAt(0, 0.9, 0);
    cam.updateMatrixWorld();
    cam.updateProjectionMatrix();
    const castleNdc = new THREE.Vector3(layout.sandcastle.x, layout.sandcastle.y, layout.sandcastle.z).project(cam);
    expect(Math.abs(castleNdc.x)).toBeLessThan(0.92);
    expect(Math.abs(castleNdc.y)).toBeLessThan(0.92);
  });
});

import { resolvePersonalDisplayTheme } from "@/routes/personal-room";
import { isPersonalThemeOwned } from "./store";

describe("stage 9 personal-room theme purchase, unlock, free preview & persistence", () => {
  it("covers all 16 release, free-preview, purchase, guard, shop-unlock, persistence & isolation scenarios", () => {
    // 1 & 2. New user starts on free basic theme; all 4 seasonal themes released at 1 ticket each; legacy stays retired
    useStore.getState().resetDemo();
    expect(useStore.getState().theme).toBe("basic");
    expect(useStore.getState().ownedThemes).toEqual(["basic"]);
    expect(THEMES.map((t) => [t.id, t.ticketCost])).toEqual([
      ["basic", 0], ["spring", 1], ["summer", 1], ["autumn", 1], ["winter", 1],
    ]);
    for (const legacy of ["witch", "princess", "christmas"] as ThemeId[]) {
      expect(isAvailableTheme(legacy)).toBe(false);
    }

    // Seed custom furniture placement & shared room state to verify preservation across preview & theme changes
    useStore.setState({ clovers: 300, tickets: 0 });
    expect(useStore.getState().buy("sofa")).toBe(true);
    const customPlacements = [
      ...useStore.getState().placements,
      { uid: "p-sofa-s9", furnitureId: "sofa", x: -0.2, z: 0.9, rot: Math.PI / 2 },
    ];
    useStore.getState().setPlacements(customPlacements);
    const sharedBefore = JSON.stringify(useStore.getState().sharedRooms);
    const diariesBefore = JSON.stringify(useStore.getState().diaries);
    const cloversBefore = useStore.getState().clovers;
    const snapshotsBefore = JSON.stringify(useStore.getState().snapshots);

    // 3, 4 & 5. Free preview works even with 0 tickets, mutates zero store data, and exits cleanly back to saved theme
    const previewOn = resolvePersonalDisplayTheme(useStore.getState().theme, useStore.getState().ownedThemes, "winter");
    expect(previewOn).toEqual({
      activeThemeId: "basic",
      previewThemeId: "winter",
      displayThemeId: "winter",
      isPreviewing: true,
    });
    const previewOff = resolvePersonalDisplayTheme(useStore.getState().theme, useStore.getState().ownedThemes, null);
    expect(previewOff).toEqual({
      activeThemeId: "basic",
      previewThemeId: null,
      displayThemeId: "basic",
      isPreviewing: false,
    });
    expect(useStore.getState().theme).toBe("basic");
    expect(useStore.getState().ownedThemes).toEqual(["basic"]);
    expect(useStore.getState().tickets).toBe(0);
    expect(useStore.getState().clovers).toBe(cloversBefore);
    expect(JSON.stringify(useStore.getState().snapshots)).toBe(snapshotsBefore);

    // 7 & 10. 0 tickets blocks purchase (never negative, never uses clovers); direct apply of unowned theme is blocked
    expect(useStore.getState().applyPersonalTheme("spring")).toBe(false);
    expect(useStore.getState().purchasePersonalTheme("spring")).toEqual({
      ok: false,
      reason: "insufficient_tickets",
      required: 1,
      owned: 0,
    });
    expect(useStore.getState().tickets).toBe(0);
    expect(useStore.getState().clovers).toBe(cloversBefore);
    expect(useStore.getState().ownedThemes).toEqual(["basic"]);
    expect(useStore.getState().theme).toBe("basic");

    // Shop stays locked for unowned spring before purchase
    expect(getShopThemeTabs(false).map((t) => t.id)).toEqual(["basic", "spring", "summer", "autumn", "winter"]);
    expect(isShopThemeOwned("spring", useStore.getState().ownedThemes)).toBe(false);
    expect(canPurchaseInShopTheme("spring", useStore.getState().ownedThemes, "vanity", useStore.getState().owned)).toBe(false);

    // 6 & 8. First purchase with 1 ticket deducts atomically, unlocks permanently, applies immediately; duplicate purchase blocked
    useStore.setState({ tickets: 2 });
    const buySpring = useStore.getState().purchasePersonalTheme("spring");
    expect(buySpring).toEqual({ ok: true, themeId: "spring", spentTickets: 1 });
    expect(useStore.getState().tickets).toBe(1);
    expect(useStore.getState().clovers).toBe(cloversBefore); // clovers never touched
    expect(useStore.getState().theme).toBe("spring");
    expect(isPersonalThemeOwned("spring", useStore.getState().ownedThemes)).toBe(true);

    // Rapid duplicate purchase call is strictly blocked with 0 additional deduction
    const dupSpring = useStore.getState().purchasePersonalTheme("spring");
    expect(dupSpring).toEqual({ ok: false, reason: "already_owned", required: 0, owned: 1 });
    expect(useStore.getState().tickets).toBe(1);

    // Unknown / legacy theme purchase & apply strictly rejected
    expect(useStore.getState().purchasePersonalTheme("witch")).toMatchObject({ ok: false, reason: "invalid" });
    expect(useStore.getState().purchasePersonalTheme("nonexistent" as ThemeId)).toMatchObject({ ok: false, reason: "invalid" });
    expect(useStore.getState().tickets).toBe(1);

    // 11. Shop unlocks immediately for purchased spring theme while unowned summer stays locked
    expect(isShopThemeOwned("spring", useStore.getState().ownedThemes)).toBe(true);
    expect(canPurchaseInShopTheme("spring", useStore.getState().ownedThemes, "vanity", useStore.getState().owned)).toBe(true);
    expect(canPurchaseInShopTheme("spring", useStore.getState().ownedThemes, "sofa", useStore.getState().owned)).toBe(false); // already owned furniture
    expect(isShopThemeOwned("summer", useStore.getState().ownedThemes)).toBe(false);
    expect(canPurchaseInShopTheme("summer", useStore.getState().ownedThemes, "vanity", useStore.getState().owned)).toBe(false);

    // 9, 12 & 14. Free switching between owned themes preserves placements, furniture ownership & basic room color/lighting
    useStore.getState().setBasicRoomColor("mint");
    expect(useStore.getState().purchasePersonalTheme("autumn")).toEqual({ ok: true, themeId: "autumn", spentTickets: 1 });
    expect(useStore.getState().tickets).toBe(0);
    for (const seq of ["basic", "spring", "autumn", "basic", "spring"] as ThemeId[]) {
      expect(useStore.getState().applyPersonalTheme(seq)).toBe(true);
      expect(useStore.getState().theme).toBe(seq);
      expect(useStore.getState().tickets).toBe(0);
    }
    expect(useStore.getState().placements).toEqual(customPlacements);
    expect(useStore.getState().owned).toContain("sofa");
    expect(useStore.getState().basicRoomColor).toBe("mint");

    // 15. Anti-bypass guard: even if an unowned theme were forced into savedTheme, display resolves safely back to "basic"
    const forged = resolvePersonalDisplayTheme("winter", useStore.getState().ownedThemes, null);
    expect(forged).toEqual({
      activeThemeId: "basic",
      previewThemeId: null,
      displayThemeId: "basic",
      isPreviewing: false,
    });
    // Previewing an already-owned theme is ignored (isPreviewing stays false)
    expect(resolvePersonalDisplayTheme("basic", useStore.getState().ownedThemes, "spring").isPreviewing).toBe(false);

    // 13. Persistence round-trip: persisted snapshot keeps theme, ownedThemes, tickets, owned furniture & placements
    const persistOpts = useStore.persist.getOptions();
    const persisted = persistOpts.partialize!(useStore.getState());
    expect(persisted.theme).toBe("spring");
    expect(persisted.ownedThemes).toEqual(["basic", "spring", "autumn"]);
    expect(persisted.tickets).toBe(0);
    expect(persisted.owned).toContain("sofa");
    expect(persisted.placements).toEqual(customPlacements);

    // 16. Shared rooms & diaries untouched
    expect(JSON.stringify(useStore.getState().sharedRooms)).toBe(sharedBefore);
    expect(JSON.stringify(useStore.getState().diaries)).toBe(diariesBefore);
  });
});

describe("STEP 13-7 regression — diary deletion preserves confirmed streak & rewardDates continuity", () => {
  it("preserves streak 5 after deleting all of today's diaries, prevents duplicate reward on rewrite, continues to 6 next day, and resets to 1 after a real skipped day", () => {
    useStore.getState().resetDemo();
    const add = (d: string, text = "테스트 일기") => useStore.getState().addDiary({ ...base, date: d, text });

    // 1. Seed 4 consecutive days (D-4 .. D-1)
    add(day(4));
    add(day(3));
    add(day(2));
    add(day(1));
    expect(useStore.getState().clovers).toBe(150 + 24 * 4);
    expect(
      computeStreak(
        eligibleDiaries(useStore.getState().diaries, useStore.getState().rewardEpochAt),
        undefined,
        useStore.getState().diaryRewardDates,
      ),
    ).toBe(4);

    // 2. Write first diary today (D0) -> streak 5, +24 clovers
    const firstToday = add(day(0), "오늘 첫 일기");
    expect(firstToday.earned).toBe(24);
    expect(firstToday.streak).toBe(5);
    expect(useStore.getState().clovers).toBe(150 + 24 * 5);

    // 3. Write extra diary today -> still streak 5 (same date counted once), +0 clovers
    const secondToday = add(day(0), "오늘 두 번째 일기");
    expect(secondToday.earned).toBe(0);
    expect(secondToday.streak).toBe(5);
    expect(useStore.getState().clovers).toBe(150 + 24 * 5);

    // 4. Delete ALL of today's diaries -> streak MUST remain 5 via diaryRewardDates, clovers/tickets unchanged
    expect(useStore.getState().deleteDiary(firstToday.diary.id)).toBe(true);
    expect(useStore.getState().deleteDiary(secondToday.diary.id)).toBe(true);
    expect(useStore.getState().diaries.filter((d) => d.date === day(0))).toHaveLength(0);
    expect(useStore.getState().diaryRewardDates).toContain(day(0));
    expect(useStore.getState().clovers).toBe(150 + 24 * 5);
    expect(
      computeStreak(
        eligibleDiaries(useStore.getState().diaries, useStore.getState().rewardEpochAt),
        undefined,
        useStore.getState().diaryRewardDates,
      ),
    ).toBe(5);

    // 5. Rewrite today -> still streak 5, 0 additional clovers
    const rewrite = add(day(0), "오늘 재작성 일기");
    expect(rewrite.earned).toBe(0);
    expect(rewrite.streak).toBe(5);
    expect(useStore.getState().clovers).toBe(150 + 24 * 5);

    // 6. Delete today's rewritten diary again, then write TOMORROW (D+1) -> streak continues to 6!
    expect(useStore.getState().deleteDiary(rewrite.diary.id)).toBe(true);
    const tomorrow = shiftDateKey(day(0), 1);
    const nextDayRes = add(tomorrow, "내일 일기");
    expect(nextDayRes.earned).toBe(24);
    expect(nextDayRes.streak).toBe(6);

    // 7. Skip a real day (D+2 skipped, write on D+3) -> streak resets to 1
    const afterSkip = shiftDateKey(day(0), 3);
    const skipRes = add(afterSkip, "하루 건너뛴 일기");
    expect(skipRes.streak).toBe(1);
  });

  it("keeps backward compatibility for 1/2-arg computeStreak calls, deduplicates overlapping dates, and ignores invalid or future rewardDates", () => {
    const today = day(0);
    const yesterday = day(1);
    const future = shiftDateKey(today, 2);
    const sampleDiaries = [
      { ...base, id: "s1", date: yesterday, createdAt: 1000 },
      { ...base, id: "s2", date: today, createdAt: 2000 },
    ];

    // 1-arg and 2-arg backward compatibility
    expect(computeStreak(sampleDiaries)).toBe(2);
    expect(computeStreak(sampleDiaries, today)).toBe(2);

    // Overlapping rewardDates are never double-counted; invalid & future dates are ignored
    expect(
      computeStreak(sampleDiaries, today, [yesterday, today, today, future, "2026-02-30", "not-a-date"]),
    ).toBe(2);
  });
});
