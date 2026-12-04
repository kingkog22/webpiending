import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { PREVIEW_CAMERA_OVERRIDES } from "@/components/room/FurniturePreview";
import { getShopPreviewNotice } from "@/components/room/FurniturePreviewModal";
import { sortSharedShopFurniture } from "@/routes/shared-room_.$id.shop";
import { ROOM_COLORS, SHARED_SHOP_FURNITURE, furnitureById } from "./catalog";
import { buildGrid } from "./pathing";
import {
  DEFAULT_BOUNDS,
  doorBlockedRect,
  findFreePlacementSpot,
  isInDoorBlockedZone,
  movePlacement,
  roomClampLimits,
  rotatePlacement,
} from "./placement";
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
  buyFurnitureFor,
  isValidSharedRoomName,
  levelOf,
  permsOf,
  sharedAvailableFurniture,
  sharedLimitOf,
  validateSharedPlacements,
} from "./sharedRoom";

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
    const three = ["a", "b", "c"].map((uid) => ({ uid, furnitureId: "beanbag", x: 0, z: 0, rot: 0 }));
    expect(validateSharedPlacements(st, three)).toBe(true);
  });
});

describe("shared room MVP Phase 1 (economy, permissions, host transfer, room management, diary delete)", () => {
  it("enables shared economy with +5 attendance, +10 first diary, max 4 members, and 21 shop items totaling 1,590 clovers", () => {
    expect(SHARED_ECONOMY_ENABLED).toBe(true);
    expect(SHARED_ATTENDANCE_CLOVERS).toBe(5);
    expect(SHARED_FIRST_DIARY_CLOVERS).toBe(10);
    expect(SHARED_MAX_MEMBERS).toBe(4);
    expect(SHARED_SHOP_FURNITURE).toHaveLength(21);
    const totalCost = SHARED_SHOP_FURNITURE.reduce((sum, f) => sum + f.price, 0);
    expect(totalCost).toBe(1590);

    // Retired & deleted items excluded from shop, free basic set, and blocked from purchase
    const shopIds = SHARED_SHOP_FURNITURE.map((f) => f.id);
    for (const removedId of ["minifountain", "balloonarch", "cottoncandy", "loungesofa", "neonsign", "jukebox"]) {
      expect(shopIds).not.toContain(removedId);
      expect(SHARED_FREE_FURNITURE).not.toContain(removedId);
      expect(buyFurnitureFor({ ...defaultSharedState(), clovers: 500 }, { decorate: true, purchase: true }, removedId)).toEqual({
        ok: false,
        reason: "invalid",
      });
    }
    // Deleted 3 items completely removed from catalog & safely ignored if present in legacy saved state
    for (const deletedId of ["loungesofa", "neonsign", "jukebox"]) {
      expect(furnitureById(deletedId)).toBeUndefined();
      const legacyState = { ...defaultSharedState(), owned: [...defaultSharedState().owned, deletedId] };
      expect(sharedAvailableFurniture(legacyState)).not.toContain(deletedId);
    }

    // Remaining 18 shared-shop items preserve exact clover prices
    const byId = Object.fromEntries(SHARED_SHOP_FURNITURE.map((f) => [f.id, f.price]));
    expect(byId["campfire"]).toBe(70);
    expect(byId["karaokebooth"]).toBe(80);
    expect(byId["guestboard"]).toBe(40);
    expect(byId["kotatsu"]).toBe(65);
    expect(byId["minipiano"]).toBe(85);
    expect(byId["turntable"]).toBe(55);
    expect(byId["sharedfireplace"]).toBe(75);
    expect(byId["popcorn"]).toBe(30);
    expect(byId["boardgametable"]).toBe(60);
    expect(byId["photobooth"]).toBe(70);
    expect(byId["campingtent"]).toBe(70);
    expect(byId["arcademachine"]).toBe(80);
    expect(byId["sharedtv"]).toBe(80);
    expect(byId["clawmachine"]).toBe(90);
    expect(byId["rockinghorse"]).toBe(100);
    expect(byId["swing"]).toBe(120);
    expect(byId["trampoline"]).toBe(130);
    expect(byId["ballpit"]).toBe(150);
    expect(byId["bunnybeanbag"]).toBe(45);
    expect(byId["bearbeanbag"]).toBe(45);
    expect(byId["leafchair"]).toBe(50);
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

describe("shared room door keep-out zone & wall-flush placement", () => {
  it("blocks floor, flat, and floor-top furniture from entering the left-wall door keep-out zone", () => {
    const door = doorBlockedRect(DEFAULT_BOUNDS);
    expect(door.x - door.w / 2).toBeCloseTo(-3.0, 4);
    expect(door.z).toBeCloseTo(2.2, 4);

    const items: Placement[] = [
      { uid: "fp", furnitureId: "sharedfireplace", x: 0, z: 0, rot: Math.PI / 2, y: 0 },
      { uid: "pn", furnitureId: "minipiano", x: 1.5, z: 0, rot: Math.PI / 2, y: 0 },
      { uid: "rg", furnitureId: "rug", x: 0.5, z: 0.5, rot: 0, y: 0 },
      { uid: "pl", furnitureId: "plant", x: 0.5, z: -1.5, rot: 0, y: 0 },
    ];
    const intoDoorRay = new THREE.Ray(new THREE.Vector3(-2.6, 5, 2.2), new THREE.Vector3(0, -1, 0));

    expect(movePlacement(items, "fp", intoDoorRay, DEFAULT_BOUNDS)).toBeNull();
    expect(movePlacement(items, "pn", intoDoorRay, DEFAULT_BOUNDS)).toBeNull();
    expect(movePlacement(items, "rg", intoDoorRay, DEFAULT_BOUNDS)).toBeNull();
    expect(movePlacement(items, "pl", intoDoorRay, DEFAULT_BOUNDS)).toBeNull();

    // Spot away from the door along the left wall (z = -0.2) is allowed
    const safeLeftWallRay = new THREE.Ray(new THREE.Vector3(-2.8, 5, -0.2), new THREE.Vector3(0, -1, 0));
    const movedSafe = movePlacement(items, "fp", safeLeftWallRay, DEFAULT_BOUNDS);
    expect(movedSafe).not.toBeNull();
    expect(isInDoorBlockedZone(movedSafe!.find((p) => p.uid === "fp")!, DEFAULT_BOUNDS)).toBe(false);

    // Rotating a long item next to the doorway so it swings into the door keep-out zone is blocked
    const nearDoor: Placement[] = [{ uid: "sf", furnitureId: "sofa", x: -2.0, z: 1.1, rot: 0, y: 0 }];
    expect(isInDoorBlockedZone(nearDoor[0]!, DEFAULT_BOUNDS)).toBe(false);
    const rotated = rotatePlacement(nearDoor, "sf", DEFAULT_BOUNDS);
    expect(rotated[0]!.rot).toBe(0);

    // Auto-placement never lands inside the door keep-out zone
    const autoPlaced = findFreePlacementSpot(items, "popcorn", DEFAULT_BOUNDS);
    expect(autoPlaced).not.toBeNull();
    expect(isInDoorBlockedZone(autoPlaced!, DEFAULT_BOUNDS)).toBe(false);
  });

  it("clamps wall-backed furniture (minipiano, sharedfireplace, turntable) flush against back and left walls", () => {
    // 1. minipiano back (-0.41) sits flush at back wall (-3.00) when rot = 0 and left wall (-3.00) when rot = +pi/2
    const pianoBackLim = roomClampLimits({ furnitureId: "minipiano", rot: 0 }, DEFAULT_BOUNDS);
    expect(pianoBackLim.minZ).toBeCloseTo(-2.59, 4);
    const pianoLeftLim = roomClampLimits({ furnitureId: "minipiano", rot: Math.PI / 2 }, DEFAULT_BOUNDS);
    expect(pianoLeftLim.minX).toBeCloseTo(-2.59, 4);

    const pianoList: Placement[] = [{ uid: "p1", furnitureId: "minipiano", x: 0, z: 0, rot: 0, y: 0 }];
    const pushedBack = movePlacement(
      pianoList,
      "p1",
      new THREE.Ray(new THREE.Vector3(0, 5, -5), new THREE.Vector3(0, -1, 0)),
      DEFAULT_BOUNDS,
    )!;
    expect(pushedBack).not.toBeNull();
    expect(pushedBack[0]!.z).toBeCloseTo(-2.59, 4);

    // 2. sharedfireplace back (-0.28) sits flush at back wall (-2.99) when rot = 0 and left wall (-2.99) when rot = +pi/2
    const fpBackLim = roomClampLimits({ furnitureId: "sharedfireplace", rot: 0 }, DEFAULT_BOUNDS);
    expect(fpBackLim.minZ).toBeCloseTo(-2.71, 4);
    const fpLeftLim = roomClampLimits({ furnitureId: "sharedfireplace", rot: Math.PI / 2 }, DEFAULT_BOUNDS);
    expect(fpLeftLim.minX).toBeCloseTo(-2.71, 4);

    const fpList: Placement[] = [{ uid: "f1", furnitureId: "sharedfireplace", x: 0, z: 0, rot: Math.PI / 2, y: 0 }];
    const pushedLeft = movePlacement(
      fpList,
      "f1",
      new THREE.Ray(new THREE.Vector3(-5, 5, -0.5), new THREE.Vector3(0, -1, 0)),
      DEFAULT_BOUNDS,
    )!;
    expect(pushedLeft).not.toBeNull();
    expect(pushedLeft[0]!.x).toBeCloseTo(-2.71, 4);
  });

  it("enforces normal purchase & ownership flow (no free dev unlock) and matches Supabase catalog v2 SQL 1:1", () => {
    const fresh = defaultSharedState();
    const availBefore = sharedAvailableFurniture(fresh);
    // Unowned shared-shop items must NOT be available or placeable before purchase
    for (const item of SHARED_SHOP_FURNITURE) {
      expect(availBefore).not.toContain(item.id);
      expect(
        validateSharedPlacements(fresh, [...fresh.placements, { uid: `t-${item.id}`, furnitureId: item.id, x: 0, z: 0, rot: 0 }]),
      ).toBe(false);
    }

    // Non-host purchase rejected, insufficient clovers rejected, personal-only shop item rejected
    const withFunds = { ...fresh, clovers: 150 };
    expect(buyFurnitureFor(withFunds, { decorate: true, purchase: false }, "kotatsu")).toEqual({ ok: false, reason: "perm" });
    expect(buyFurnitureFor({ ...fresh, clovers: 60 }, { decorate: true, purchase: true }, "kotatsu")).toEqual({ ok: false, reason: "funds" });
    expect(buyFurnitureFor(withFunds, { decorate: true, purchase: true }, "vanity")).toEqual({ ok: false, reason: "invalid" });

    // Host purchase deducts exact clovers, adds to owned, blocks duplicate, and unlocks placement
    const bought = buyFurnitureFor(withFunds, { decorate: true, purchase: true }, "kotatsu");
    expect(bought.ok).toBe(true);
    if (bought.ok) {
      expect(bought.state.clovers).toBe(85); // 150 - 65
      expect(bought.state.owned).toContain("kotatsu");
      expect(buyFurnitureFor(bought.state, { decorate: true, purchase: true }, "kotatsu")).toEqual({ ok: false, reason: "owned" });
      expect(sharedAvailableFurniture(bought.state)).toContain("kotatsu");
      expect(
        validateSharedPlacements(bought.state, [...bought.state.placements, { uid: "k1", furnitureId: "kotatsu", x: 0, z: 0, rot: 0 }]),
      ).toBe(true);
    }

    // Verify 1:1 parity between catalog.ts SHARED_SHOP_FURNITURE and Supabase migration v2 SQL
    const sqlPath = resolve(process.cwd(), "supabase/migrations/20261205_shared_room_shop_catalog_v2.sql");
    const sql = readFileSync(sqlPath, "utf8");
    const sqlRows = [...sql.matchAll(/\('([a-z0-9_]+)',\s*(\d+),\s*'([^']+)'\)/g)].map((m) => ({
      id: m[1]!,
      price: Number(m[2]!),
      name: m[3]!,
    }));
    const catalogRows = SHARED_SHOP_FURNITURE.map((f) => ({ id: f.id, price: f.price, name: f.name }));
    expect(sqlRows).toEqual(catalogRows);
  });

  it("generates accurate shared-room 3D preview modal guidance for owned, non-host, shortage, and purchasable states", () => {
    expect(
      getShopPreviewNotice({
        themeName: "기본",
        themeOwned: true,
        furnitureOwned: true,
        placed: true,
        roomScope: "shared",
      }).text,
    ).toContain("공유룸에 배치된 가구");

    expect(
      getShopPreviewNotice({
        themeName: "기본",
        themeOwned: true,
        furnitureOwned: true,
        placed: false,
        roomScope: "shared",
      }).text,
    ).toContain("공유룸 꾸미기에서 바로 배치");

    expect(
      getShopPreviewNotice({
        themeName: "기본",
        themeOwned: true,
        furnitureOwned: false,
        placed: false,
        roomScope: "shared",
        canPurchase: false,
      }),
    ).toEqual({
      tone: "locked",
      text: "🔒 아직 보유하지 않은 가구예요. 공유룸 가구 구매는 방장만 할 수 있어요.",
    });

    expect(
      getShopPreviewNotice({
        themeName: "기본",
        themeOwned: true,
        furnitureOwned: false,
        placed: false,
        roomScope: "shared",
        canPurchase: true,
        clovers: 30,
        price: 65,
      }).text,
    ).toContain("35개 더 필요해요");

    expect(
      getShopPreviewNotice({
        themeName: "기본",
        themeOwned: true,
        furnitureOwned: false,
        placed: false,
        roomScope: "shared",
        canPurchase: true,
        clovers: 100,
        price: 65,
      }).text,
    ).toContain("공유 클로버로 구매한 뒤 공유룸에 배치");

    // Verify ascending clover price sorting (30 -> 150) across 21 items and quarter-view overrides for the 3 themed chairs
    const sortedPrices = sortSharedShopFurniture(SHARED_SHOP_FURNITURE).map((f) => f.price);
    expect(sortedPrices).toEqual([30, 40, 45, 45, 50, 55, 60, 65, 70, 70, 70, 75, 80, 80, 80, 85, 90, 100, 120, 130, 150]);
    for (const id of ["bunnybeanbag", "bearbeanbag", "leafchair"]) {
      expect(PREVIEW_CAMERA_OVERRIDES[id]?.elevationRad).toBeLessThanOrEqual(0.3);
    }

    // Legacy saved placements referencing deleted IDs do not crash or block floor pathing
    const emptyGrid = buildGrid([], DEFAULT_BOUNDS);
    const withDeletedGrid = buildGrid(
      [
        { uid: "old-1", furnitureId: "loungesofa", x: 0, z: 0, rot: 0 },
        { uid: "old-2", furnitureId: "jukebox", x: 1, z: 0, rot: 0 },
        { uid: "old-3", furnitureId: "neonsign", x: -1, z: 0, rot: 0 },
      ],
      DEFAULT_BOUNDS,
    );
    expect(Array.from(withDeletedGrid)).toEqual(Array.from(emptyGrid));
  });
});
