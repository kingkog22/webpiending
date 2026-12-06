import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ROOM_COLORS, themeById } from "@/lib/catalog";
import {
  SHARED_DEFAULT_PLACEMENTS,
  SHARED_FREE_FURNITURE,
  SHARED_STARTER_FREE_FURNITURE,
  defaultSharedState,
  sharedAvailableFurniture,
  validateSharedPlacements,
} from "@/lib/sharedRoom";
import { ME, sharedStateOf, useStore, type Placement, type SharedRoom } from "@/lib/store";
import { resolvePersonalRoomColors } from "@/routes/personal-room";
import { SharedRoomDetailView, resolveSharedRoomColors } from "@/routes/shared-room.$id";

// Lightweight stubs for WebGL components so jsdom tests stay fast and assert exact props passed
vi.mock("@/components/room/RoomView", () => ({
  RoomView: ({
    colors,
    placements,
    editable,
  }: {
    colors: { id?: string; wall: string; wall2: string; floor: string; roomColorId?: string };
    placements: Placement[];
    editable?: boolean;
  }) => (
    <div
      data-testid="room-view-stub"
      data-editable={String(Boolean(editable))}
      data-color-id={colors.roomColorId ?? colors.id ?? ""}
      data-wall={colors.wall}
      data-wall2={colors.wall2}
      data-floor={colors.floor}
      data-placement-count={String(placements.length)}
    />
  ),
}));

vi.mock("@/components/room/FurnitureThumbnail", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/room/FurnitureThumbnail")>();
  return {
    ...actual,
    FurnitureThumbnailQueueHost: () => <div data-testid="thumb-queue-host" />,
    FurnitureThumbnail: ({
      furnitureId,
      themeId,
      name,
      size,
    }: {
      furnitureId: string;
      themeId?: string;
      name: string;
      size?: string;
    }) => (
      <div
        data-testid={`decorate-thumb-${furnitureId}`}
        data-theme-id={themeId ?? "basic"}
        data-size={size ?? "md"}
        aria-label={name}
      />
    ),
  };
});

vi.mock("@/components/chat/ChatPanel", () => ({
  ChatPanel: () => <div data-testid="chat-panel-stub" />,
}));

vi.mock("@/components/BadgeSync", () => ({
  BadgeSync: () => null,
}));

function makeTestRoom(overrides?: Partial<SharedRoom>): SharedRoom {
  return {
    id: "sr-step167",
    name: "햇살 공유룸",
    code: "SUN167",
    hostId: ME.id,
    members: [
      { id: ME.id, name: ME.name, color: ME.color, x: 0, z: 0.8, isDemo: false },
      { id: "member-2", name: "유진", color: "#93C5FD", x: 1, z: 0.5, isDemo: false },
    ],
    ...overrides,
  };
}

function renderSharedRoom(roomId: string) {
  const rootRoute = createRootRoute({ component: () => <Outlet /> });
  const listRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/shared-room",
    component: () => <div>list</div>,
  });
  const roomRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/shared-room/$id",
    component: () => <SharedRoomDetailView id={roomId} />,
  });
  const diaryRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/shared-room/$id/diary",
    component: () => <div>diary</div>,
  });
  const memoriesRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/shared-room/$id/memories",
    component: () => <div>memories</div>,
  });
  const shopRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/shared-room/$id/shop",
    component: () => <div>shop</div>,
  });

  const router = createRouter({
    routeTree: rootRoute.addChildren([listRoute, roomRoute, diaryRoute, memoriesRoute, shopRoute]),
    history: createMemoryHistory({ initialEntries: [`/shared-room/${roomId}`] }),
  });

  render(<RouterProvider router={router} />);
  return router;
}

describe("STEP 16-7: Shared-room decorate catalog & room color separation", () => {
  const initialState = useStore.getState();

  beforeEach(() => {
    useStore.setState(initialState, true);
  });

  afterEach(() => {
    cleanup();
    useStore.setState(initialState, true);
  });

  it("initializes new shared rooms with exactly the 3 starter free items (sofa, desk, chair)", () => {
    expect([...SHARED_STARTER_FREE_FURNITURE]).toEqual(["sofa", "desk", "chair"]);
    expect(SHARED_FREE_FURNITURE).toEqual(["sofa", "desk", "chair"]);
    expect(SHARED_DEFAULT_PLACEMENTS.map((p) => p.furnitureId)).toEqual(["sofa", "desk", "chair"]);

    const st = defaultSharedState();
    expect(st.owned).toEqual(["sofa", "desk", "chair"]);
    expect(sharedAvailableFurniture(st)).toEqual(["sofa", "desk", "chair"]);
  });

  it("excludes personal-room and unowned items, includes purchased shared-shop items, and preserves ownership after removal", () => {
    const room = makeTestRoom();
    const otherRoom = makeTestRoom({ id: "sr-other", name: "다른 공유룸", code: "OTH999" });
    useStore.setState({
      sharedRooms: [room, otherRoom],
      sharedRoomStates: {
        [room.id]: {
          ...defaultSharedState(),
          clovers: 200,
          owned: ["sofa", "desk", "chair", "bed", "roundtable", "sidetable", "bookshelf"],
        },
        [otherRoom.id]: {
          ...defaultSharedState(),
          owned: ["sofa", "desk", "chair", "ballpit"],
        },
      },
      sharedPerms: {},
    });

    // Legacy personal-room IDs and other room's owned items (ballpit) are excluded
    expect(sharedAvailableFurniture(sharedStateOf(useStore.getState(), room.id))).toEqual([
      "sofa",
      "desk",
      "chair",
    ]);

    // Buying trampoline adds it to decorate list (3 -> 4)
    expect(useStore.getState().sharedBuyFurniture(room.id, "trampoline")).toBe("ok");
    expect(sharedAvailableFurniture(sharedStateOf(useStore.getState(), room.id))).toEqual([
      "sofa",
      "desk",
      "chair",
      "trampoline",
    ]);

    // Placing and then removing trampoline keeps it owned & listed
    const withTrampoline: Placement[] = [
      ...SHARED_DEFAULT_PLACEMENTS,
      { uid: "t-1", furnitureId: "trampoline", x: 0, z: 0.5, rot: 0 },
    ];
    expect(useStore.getState().sharedSetPlacements(room.id, withTrampoline)).toBe(true);
    expect(useStore.getState().sharedSetPlacements(room.id, SHARED_DEFAULT_PLACEMENTS)).toBe(true);
    expect(sharedAvailableFurniture(sharedStateOf(useStore.getState(), room.id))).toContain("trampoline");
  });

  it("preserves legacy owned & placed items on existing rooms without data loss while hiding them from decorate list", () => {
    const legacyPlacements: Placement[] = [
      { uid: "s-sofa", furnitureId: "sofa", x: -1, z: -2.3, rot: 0 },
      { uid: "s-rug", furnitureId: "rug", x: 0, z: 0.3, rot: 0 },
      { uid: "s-plant", furnitureId: "plant", x: 2.2, z: -2.2, rot: 0 },
    ];
    const legacyState = {
      ...defaultSharedState(),
      owned: ["sofa", "desk", "chair", "bed", "rug", "plant", "popcorn", "neonsign"],
      placements: legacyPlacements,
    };

    // Decorate palette excludes legacy personal-room bed/rug/plant, keeping 3 starters + owned popcorn & retired-owned neonsign
    expect(sharedAvailableFurniture(legacyState)).toEqual(["sofa", "desk", "chair", "popcorn", "neonsign"]);
    // Stored owned & placements are NOT mutated or deleted
    expect(legacyState.owned).toContain("rug");
    expect(legacyState.owned).toContain("plant");
    expect(legacyState.placements).toHaveLength(3);

    // Moving/rotating existing legacy placements or adding an allowed item still validates cleanly
    const movedLegacy = legacyPlacements.map((p) => (p.uid === "s-plant" ? { ...p, x: 2.0 } : p));
    expect(validateSharedPlacements(legacyState, movedLegacy)).toBe(true);
    expect(
      validateSharedPlacements(legacyState, [
        ...movedLegacy,
        { uid: "n-1", furnitureId: "neonsign", x: 0, z: 0, rot: 0 },
      ]),
    ).toBe(true);
    // Adding a NEW copy of a disallowed legacy item is blocked
    expect(
      validateSharedPlacements(legacyState, [
        ...movedLegacy,
        { uid: "bad-bed", furnitureId: "bed", x: 1, z: 1, rot: 0 },
      ]),
    ).toBe(false);
  });

  it("matches personal-room color palette and wall/wall2/floor combination 1:1 for all 6 colors", () => {
    expect(ROOM_COLORS).toHaveLength(6);
    for (const c of ROOM_COLORS) {
      const personal = resolvePersonalRoomColors(themeById("basic"), c.id);
      const shared = resolveSharedRoomColors(c.id);
      expect(shared.id).toBe("basic");
      expect("roomColorId" in shared ? shared.roomColorId : undefined).toBe(c.id);
      expect(shared.wall).toBe(personal.wall);
      expect(shared.wall2).toBe(personal.wall2);
      expect(shared.floor).toBe(personal.floor);
    }
  });

  it("separates room color button from furniture panel, shares one edit session across switches, and supports save & cancel", async () => {
    const room = makeTestRoom();
    useStore.setState({
      sharedRooms: [room],
      sharedRoomStates: {
        [room.id]: {
          ...defaultSharedState(),
          color: "mint",
          owned: ["sofa", "desk", "chair", "bed", "trampoline"],
          placements: SHARED_DEFAULT_PLACEMENTS.map((p) => ({ ...p })),
        },
      },
      sharedPerms: {},
    });

    renderSharedRoom(room.id);

    await waitFor(() => {
      expect(screen.getByText("🎨 방 색상 변경")).toBeTruthy();
      expect(screen.getByText("🪑 가구 꾸미기")).toBeTruthy();
    });

    // Bottom bar order: 🎨 방 색상 변경 is directly to the left of 🪑 가구 꾸미기
    const colorBtn = screen.getByText("🎨 방 색상 변경").closest("button")!;
    const furnitureBtn = screen.getByText("🪑 가구 꾸미기").closest("button")!;
    expect(colorBtn.compareDocumentPosition(furnitureBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    // 1) Enter via 🪑 가구 꾸미기 -> furniture panel ONLY (no room color picker inside)
    fireEvent.click(furnitureBtn);
    await waitFor(() => {
      expect(screen.getByLabelText("가구 꾸미기 목록 패널")).toBeTruthy();
    });
    expect(screen.queryByLabelText("방 색상 변경 패널")).toBeNull();

    const furniturePanel = screen.getByLabelText("가구 꾸미기 목록 패널");
    // Only 3 starters + owned trampoline (4 items), NO legacy personal-room bed, NO room colors inside
    expect(within(furniturePanel).getByTestId("decorate-thumb-sofa")).toBeTruthy();
    expect(within(furniturePanel).getByTestId("decorate-thumb-desk")).toBeTruthy();
    expect(within(furniturePanel).getByTestId("decorate-thumb-chair")).toBeTruthy();
    expect(within(furniturePanel).getByTestId("decorate-thumb-trampoline")).toBeTruthy();
    expect(within(furniturePanel).queryByTestId("decorate-thumb-bed")).toBeNull();
    expect(within(furniturePanel).queryByLabelText("방 색상 핑크")).toBeNull();

    // Placed sofa (1/1) is clickable to select without creating duplicates; trampoline (0/1) can be placed
    const sofaBtn = within(furniturePanel).getByText("소파").closest("button")!;
    fireEvent.click(sofaBtn);
    expect(screen.getByTestId("room-view-stub").getAttribute("data-placement-count")).toBe("3");
    expect(screen.getByLabelText("선택한 가구 편집")).toBeTruthy();
    const trampolineBtn = within(furniturePanel).getByText("트램펄린").closest("button")!;
    fireEvent.click(trampolineBtn);

    expect(screen.getByTestId("room-view-stub").getAttribute("data-placement-count")).toBe("4");

    // 2) Switch to 🎨 방 색상 변경 in the SAME edit session -> furniture panel closes, color panel opens
    fireEvent.click(screen.getByText("🎨 방 색상 변경"));
    await waitFor(() => {
      expect(screen.getByLabelText("방 색상 변경 패널")).toBeTruthy();
    });
    expect(screen.queryByLabelText("가구 꾸미기 목록 패널")).toBeNull();

    // No independent wall/floor inputs or seasonal themes
    const colorPanel = screen.getByLabelText("방 색상 변경 패널");
    expect(colorPanel.querySelectorAll('input[type="color"]')).toHaveLength(0);
    expect(within(colorPanel).queryByText("봄")).toBeNull();
    expect(within(colorPanel).queryByText("겨울")).toBeNull();

    // Pick 핑크 -> immediate preview on RoomView (matching personal-room pink wall + floor)
    fireEvent.click(within(colorPanel).getByLabelText("방 색상 핑크"));
    const pinkSpec = resolvePersonalRoomColors(themeById("basic"), "pink");
    expect(screen.getByTestId("room-view-stub").getAttribute("data-color-id")).toBe("pink");
    expect(screen.getByTestId("room-view-stub").getAttribute("data-wall")).toBe(pinkSpec.wall);
    expect(screen.getByTestId("room-view-stub").getAttribute("data-floor")).toBe(pinkSpec.floor);

    // 3) Switch back to 🧺 가구 목록 -> unsaved trampoline placement AND pink color are BOTH preserved
    fireEvent.click(screen.getByText("🧺 가구 목록"));
    await waitFor(() => {
      expect(screen.getByLabelText("가구 꾸미기 목록 패널")).toBeTruthy();
    });
    expect(screen.getByTestId("room-view-stub").getAttribute("data-placement-count")).toBe("4");
    expect(screen.getByTestId("room-view-stub").getAttribute("data-color-id")).toBe("pink");

    // 4) Save -> BOTH placements (4) and color ("pink") persist to store
    fireEvent.click(screen.getByText("✓ 꾸미기 저장"));
    await waitFor(() => {
      expect(screen.getByTestId("room-view-stub").getAttribute("data-editable")).toBe("false");
    });
    const saved = sharedStateOf(useStore.getState(), room.id);
    expect(saved.placements).toHaveLength(4);
    expect(saved.color).toBe("pink");

    // 5) Enter via 🎨 방 색상 변경 -> change color to 하늘색 -> Cancel -> reverts to saved "pink"
    fireEvent.click(screen.getByText("🎨 방 색상 변경"));
    await waitFor(() => {
      expect(screen.getByLabelText("방 색상 변경 패널")).toBeTruthy();
    });
    fireEvent.click(screen.getByLabelText("방 색상 하늘색"));
    expect(screen.getByTestId("room-view-stub").getAttribute("data-color-id")).toBe("sky");

    fireEvent.click(screen.getByText("취소"));
    await waitFor(() => {
      expect(screen.getByTestId("room-view-stub").getAttribute("data-editable")).toBe("false");
    });
    expect(screen.getByTestId("room-view-stub").getAttribute("data-color-id")).toBe("pink");
    expect(sharedStateOf(useStore.getState(), room.id).color).toBe("pink");
  });

  it("blocks room color and furniture editing for members without decorate permission", async () => {
    const room = makeTestRoom({ hostId: "member-2" }); // ME has no decorate perm
    useStore.setState({
      sharedRooms: [room],
      sharedRoomStates: { [room.id]: defaultSharedState() },
      sharedPerms: {},
    });

    renderSharedRoom(room.id);

    await waitFor(() => {
      expect(screen.getByText("🎨 방 색상 변경 🔒")).toBeTruthy();
      expect(screen.getByText("🪑 가구 꾸미기 🔒")).toBeTruthy();
    });

    expect(screen.getByText("🎨 방 색상 변경 🔒").closest("button")).toHaveProperty("disabled", true);
    expect(screen.getByText("🪑 가구 꾸미기 🔒").closest("button")).toHaveProperty("disabled", true);
  });
});
