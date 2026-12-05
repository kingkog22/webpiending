import { describe, expect, it } from "vitest";
import { ROOM_COLORS, SHARED_SHOP_FURNITURE } from "./catalog";
import { ME, sharedStateOf, useStore, type Placement } from "./store";
import {
  ROOM_LEVELS,
  SHARED_ATTENDANCE_CLOVERS,
  SHARED_ECONOMY_ENABLED,
  SHARED_FIRST_DIARY_CLOVERS,
  SHARED_FREE_FURNITURE,
  SHARED_MAX_MEMBERS,
  boundsForLevel,
  canExpand,
  defaultSharedState,
  isValidSharedRoomName,
  levelOf,
  permsOf,
  sharedAvailableFurniture,
  sharedLimitOf,
  validateSharedPlacements,
} from "./sharedRoom";

const room = { id: "r", name: "r", code: "AAAAAA", hostId: "h", members: [{ id: "h" }, { id: "m" }, { id: "n" }] } as never;

describe("shared room stage 1", () => {
  it("free set = 3 shared-room starter items only (sofa, desk, chair)", () => {
    expect(SHARED_FREE_FURNITURE).toEqual(["sofa", "desk", "chair"]);
    expect(SHARED_FREE_FURNITURE).not.toContain("bed");
    expect(SHARED_FREE_FURNITURE).not.toContain("acornsquirrel");
    expect(SHARED_FREE_FURNITURE).not.toContain("tree");
  });
  it("lists only 3 starter items + owned shared-shop items while excluding legacy personal-room items", () => {
    const st = { ...defaultSharedState(), owned: ["sofa", "desk", "chair", "bed", "tree", "trampoline"] };
    expect(sharedAvailableFurniture(st)).toEqual(["sofa", "desk", "chair", "trampoline"]);
  });
  it("places free/owned furniture without clovers, caps additions, keeps existing legacy/over-cap rows", () => {
    const st = { ...defaultSharedState(), clovers: 0, placements: [] as Placement[] };
    const one: Placement[] = [{ uid: "a", furnitureId: "chair", x: 0, z: 0, rot: 0 }];
    expect(validateSharedPlacements(st, one)).toBe(true);
    const three: Placement[] = ["a", "b", "c"].map((uid) => ({ uid, furnitureId: "chair", x: 0, z: 0, rot: 0 }));
    expect(validateSharedPlacements(st, three)).toBe(false);
    // Legacy/over-cap rows already placed can still be rotated, moved, or removed without data loss
    const over = {
      ...st,
      placements: [
        { uid: "x", furnitureId: "sofa", x: 0, z: 0, rot: 0 },
        { uid: "y", furnitureId: "sofa", x: 1, z: 0, rot: 0 },
        { uid: "leg", furnitureId: "plant", x: 2, z: -2, rot: 0 },
      ],
    };
    expect(validateSharedPlacements(over, over.placements.map((p) => ({ ...p, rot: 1 })))).toBe(true);
    expect(validateSharedPlacements(over, [...over.placements, { uid: "z", furnitureId: "sofa", x: 2, z: 0, rot: 0 }])).toBe(false);
    expect(validateSharedPlacements(st, [{ uid: "q", furnitureId: "acornsquirrel", x: 0, z: 0, rot: 0 }])).toBe(false);
    expect(validateSharedPlacements(st, [{ uid: "b", furnitureId: "bed", x: 0, z: 0, rot: 0 }])).toBe(false);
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
  it("needs 3 / 4 members, host only, one step at a time", () => {
    const st = defaultSharedState();
    expect(canExpand(mk(2), st, "h").ok).toBe(false);
    expect(canExpand(mk(3), st, "h")).toEqual({ ok: true, next: 2 });
    expect(canExpand(mk(4), st, "m1").ok).toBe(false);
    expect(canExpand(mk(4), st, "h")).toEqual({ ok: true, next: 2 });
    expect(canExpand(mk(3), { ...st, level: 2 }, "h").ok).toBe(false);
    expect(canExpand(mk(4), { ...st, level: 2 }, "h")).toEqual({ ok: true, next: 3 });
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
    const three = ["a", "b", "c"].map((uid) => ({ uid, furnitureId: "chair", x: 0, z: 0, rot: 0 }));
    expect(validateSharedPlacements(st, three)).toBe(true);
  });
});

describe("shared room MVP Phase 1 (economy, permissions, host transfer, room management, diary delete)", () => {
  it("enables shared economy with +5 attendance, +10 first diary, max 4 members, and 16 shop items totaling 1,180 clovers", () => {
    expect(SHARED_ECONOMY_ENABLED).toBe(true);
    expect(SHARED_ATTENDANCE_CLOVERS).toBe(5);
    expect(SHARED_FIRST_DIARY_CLOVERS).toBe(10);
    expect(SHARED_MAX_MEMBERS).toBe(4);
    expect(SHARED_SHOP_FURNITURE).toHaveLength(16);
    const totalCost = SHARED_SHOP_FURNITURE.reduce((sum, f) => sum + f.price, 0);
    expect(totalCost).toBe(1180);
  });

  it("validates shared room names (1..20 chars trimmed)", () => {
    expect(isValidSharedRoomName("")).toBe(false);
    expect(isValidSharedRoomName("   ")).toBe(false);
    expect(isValidSharedRoomName("우리반")).toBe(true);
    expect(isValidSharedRoomName("가".repeat(20))).toBe(true);
    expect(isValidSharedRoomName("가".repeat(21))).toBe(false);
  });

  it("grants +5 attendance once per KST day and +10 first diary once per KST day, and preserves reward after today diary delete", () => {
    useStore.getState().resetDemo();
    const room = useStore.getState().createSharedRoom("비밀기지");

    // 1. Attendance +5 once per day
    expect(useStore.getState().claimSharedRoomAttendance(room.id, "2026-11-30")).toBe(5);
    expect(useStore.getState().claimSharedRoomAttendance(room.id, "2026-11-30")).toBe(0);
    expect(sharedStateOf(useStore.getState(), room.id).clovers).toBe(5);

    // 2. First diary +10 once per day
    const d1 = useStore.getState().addSharedDiary(room.id, "오늘의 첫 공유 일기!");
    expect(d1).not.toBeNull();
    expect(sharedStateOf(useStore.getState(), room.id).clovers).toBe(15);

    const d2 = useStore.getState().addSharedDiary(room.id, "오늘 두 번째 공유 일기!");
    expect(d2).not.toBeNull();
    expect(sharedStateOf(useStore.getState(), room.id).clovers).toBe(15);

    // 3. Delete today's diary (and its comments), ensure clovers are not revoked and re-writing does not double-grant
    const c1 = useStore.getState().addSharedComment(d1!.id, "댓글 테스트");
    expect(c1).not.toBeNull();
    expect(useStore.getState().deleteSharedDiary(d1!.id)).toBe(true);
    expect(useStore.getState().sharedDiaries.some((d) => d.id === d1!.id)).toBe(false);
    expect(useStore.getState().sharedComments.some((c) => c.id === c1!.id)).toBe(false);
    expect(sharedStateOf(useStore.getState(), room.id).clovers).toBe(15);
  });

  it("blocks host from leaving while other members exist, allows host transfer (keeping decorate perm), and supports rename/delete", () => {
    useStore.getState().resetDemo();
    // "r-a" has hostId = "me" and 3 members ("me", "u-hana", "u-jiho")
    expect(useStore.getState().leaveRoom("r-a")).toBe(false);
    expect(useStore.getState().sharedRooms.some((r) => r.id === "r-a")).toBe(true);

    // Rename room (host-only, 1..20 chars)
    expect(useStore.getState().renameSharedRoom("r-a", "우리 넷 아지트")).toBe(true);
    expect(useStore.getState().sharedRooms.find((r) => r.id === "r-a")?.name).toBe("우리 넷 아지트");

    // Transfer host to "u-hana" -> "u-hana" becomes host, "me" retains decorate = true
    expect(useStore.getState().transferSharedRoomHost("r-a", "u-hana")).toBe(true);
    const updatedRoom = useStore.getState().sharedRooms.find((r) => r.id === "r-a")!;
    expect(updatedRoom.hostId).toBe("u-hana");
    expect(permsOf(updatedRoom, useStore.getState().sharedPerms["r-a"], ME.id).decorate).toBe(true);

    // Now that "me" is no longer host, "me" can leave the room
    expect(useStore.getState().leaveRoom("r-a")).toBe(true);
    expect(useStore.getState().sharedRooms.some((r) => r.id === "r-a")).toBe(false);

    // Sole host leaving or deleting a room removes it
    const soloRoom = useStore.getState().createSharedRoom("혼자방");
    expect(useStore.getState().deleteSharedRoom(soloRoom.id, "틀린이름")).toBe(false);
    expect(useStore.getState().deleteSharedRoom(soloRoom.id, "혼자방")).toBe(true);
    expect(useStore.getState().sharedRooms.some((r) => r.id === soloRoom.id)).toBe(false);
  });
});
