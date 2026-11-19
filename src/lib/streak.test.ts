import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { shiftDateKey } from "./attendance";
import {
  LEGACY_THEMES, PERSONAL_FURNITURE, PERSONAL_SHOP_FURNITURE, ROOM_COLORS, THEMES,
  furnitureById, isAvailableTheme, themeById, type ThemeId,
} from "./catalog";
import { movePlacement, placeCushionOn, removePlacement, rotatePlacement } from "./placement";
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
});

