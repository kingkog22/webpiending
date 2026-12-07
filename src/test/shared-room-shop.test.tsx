import { QueryClient } from "@tanstack/react-query";
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  useLocation,
} from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SHARED_SHOP_FURNITURE } from "@/lib/catalog";
import { SHARED_DEFAULT_PLACEMENTS } from "@/lib/sharedRoom";
import { ME, useStore, type SharedRoom } from "@/lib/store";
import { routeTree } from "@/routeTree.gen";
import {
  SharedShopView,
  filterSharedShopFurniture,
  resolveSharedShopFurnitureModel,
} from "@/routes/shared-room_.$id.shop";
import { canPurchaseInShopTheme, computeCloverShortage, getShopThemeTabs } from "@/routes/shop";

// Avoid WebGL canvas initialization in jsdom while asserting passed model props
vi.mock("@/components/room/FurnitureThumbnail", () => ({
  FurnitureThumbnailQueueHost: () => null,
  FurnitureThumbnail: ({
    furnitureId,
    themeId,
    name,
  }: {
    furnitureId: string;
    themeId?: string;
    name: string;
  }) => (
    <div
      data-testid={`thumb-${furnitureId}`}
      data-theme-id={themeId ?? "basic"}
      aria-label={name}
    />
  ),
}));

vi.mock("@/components/room/FurniturePreview", () => ({
  default: ({ furnitureId, themeId }: { furnitureId: string; themeId?: string }) => (
    <div data-testid="preview-canvas-stub" data-furniture-id={furnitureId} data-theme-id={themeId ?? "basic"} />
  ),
}));

function makeTestRoom(overrides?: Partial<SharedRoom>): SharedRoom {
  return {
    id: "sr-shop-test",
    name: "별빛 공유룸",
    code: "STAR99",
    hostId: ME.id,
    members: [
      { id: ME.id, name: ME.name, color: ME.color, x: 0, z: 0.8, isDemo: false },
      { id: "member-2", name: "민수", color: "#93C5FD", x: 1, z: 0.5, isDemo: false },
    ],
    ...overrides,
  };
}

function SharedRoomPlaceholder() {
  const loc = useLocation();
  return <div data-testid="shared-room-destination">{loc.pathname}</div>;
}

function SharedRoomListPlaceholder() {
  const loc = useLocation();
  return <div data-testid="shared-room-list-destination">{loc.pathname}</div>;
}

function renderSharedShopInRouter(roomId: string) {
  const rootRoute = createRootRoute({ component: () => <Outlet /> });
  const sharedRoomListRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/shared-room",
    component: SharedRoomListPlaceholder,
  });
  const sharedRoomRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/shared-room/$id",
    component: SharedRoomPlaceholder,
  });
  const sharedShopRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/shared-room/$id/shop",
    component: () => <SharedShopView id={roomId} />,
  });

  const router = createRouter({
    routeTree: rootRoute.addChildren([sharedRoomListRoute, sharedRoomRoute, sharedShopRoute]),
    history: createMemoryHistory({ initialEntries: [`/shared-room/${roomId}/shop`] }),
  });

  render(<RouterProvider router={router} />);
  return router;
}

describe("Shared-room dedicated furniture shop (STEP 16-5)", () => {
  const initialState = useStore.getState();

  beforeEach(() => {
    useStore.setState(initialState, true);
  });

  afterEach(() => {
    cleanup();
    useStore.setState(initialState, true);
  });

  it("registers /shared-room/$id/shop route in the app routeTree", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });
    const matches = router.matchRoutes("/shared-room/sr-1/shop");
    expect(matches.at(-1)?.routeId).toBe("/shared-room_/$id/shop");
  });

  it("includes only the 21 paid shared-room furniture items and excludes the 3 free starter items", () => {
    expect(SHARED_SHOP_FURNITURE).toHaveLength(21);
    const starterIds = SHARED_DEFAULT_PLACEMENTS.map((p) => p.furnitureId);
    expect(starterIds).toHaveLength(3);
    const ids = new Set(SHARED_SHOP_FURNITURE.map((f) => f.id));
    for (const starterId of starterIds) {
      expect(ids.has(starterId)).toBe(false);
    }
    expect(SHARED_SHOP_FURNITURE.every((f) => f.price > 0)).toBe(true);
  });

  it("filters shared-room furniture cleanly while preserving default catalog order", () => {
    const owned = ["popcorn", "ballpit"];
    const all = filterSharedShopFurniture(SHARED_SHOP_FURNITURE, owned, "all");
    expect(all).toHaveLength(21);
    expect(all.map((f) => f.id)).toEqual(SHARED_SHOP_FURNITURE.map((f) => f.id));
    expect(
      new Set(filterSharedShopFurniture(SHARED_SHOP_FURNITURE, owned, "owned").map((f) => f.id)),
    ).toEqual(new Set(["popcorn", "ballpit"]));
    expect(filterSharedShopFurniture(SHARED_SHOP_FURNITURE, owned, "unowned")).toHaveLength(19);
    expect(filterSharedShopFurniture(SHARED_SHOP_FURNITURE, owned, "low").every((f) => f.price <= 50)).toBe(true);
    expect(
      filterSharedShopFurniture(SHARED_SHOP_FURNITURE, owned, "mid").every((f) => f.price >= 60 && f.price <= 90),
    ).toBe(true);
    expect(filterSharedShopFurniture(SHARED_SHOP_FURNITURE, owned, "high").every((f) => f.price >= 100)).toBe(true);
  });

  it("resolves model bindings cleanly via resolveSharedShopFurnitureModel", () => {
    const binding = resolveSharedShopFurnitureModel("popcorn");
    expect(binding).toEqual({ modelId: "popcorn", themeId: "basic" });
  });

  it("renders shared-room shop with TopBar back navigation, shared clovers, no seasonal theme tabs, and no duplicate back button", async () => {
    const room = makeTestRoom();
    useStore.setState({
      clovers: 999,
      sharedRooms: [room],
      sharedRoomStates: {
        [room.id]: {
          clovers: 75,
          tickets: 0,
          owned: SHARED_DEFAULT_PLACEMENTS.map((p) => p.furnitureId),
          placements: [],
          ownedThemes: ["basic"],
          theme: "basic",
          color: "cream",
          level: 1,
        },
      },
      sharedPerms: {},
    });

    renderSharedShopInRouter(room.id);

    // Wait for route render
    await waitFor(() => {
      expect(screen.getByText("🤝 공유룸 전용 상점")).toBeTruthy();
    });

    // Shared clovers (75) shown, personal clovers (999) NOT shown
    expect(screen.getAllByText(/75/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/999/)).toBeNull();

    // TopBar top-left does NOT show room name; only the body banner shows room name
    const roomNameEls = screen.getAllByText(room.name);
    expect(roomNameEls).toHaveLength(1);
    const headerEl = document.querySelector("header");
    expect(headerEl?.textContent).not.toContain(room.name);
    expect(headerEl?.textContent).toContain("75");

    // Sort dropdown is removed; filters remain
    expect(document.getElementById("shared-shop-sort")).toBeNull();
    expect(screen.queryByLabelText("정렬 기준")).toBeNull();
    for (const label of ["전체", "미보유", "보유 중", "50 이하", "60~90", "100 이상"]) {
      expect(screen.getAllByText(label).some((el) => el.tagName === "BUTTON")).toBe(true);
    }

    // No seasonal theme tabs (spring/summer/autumn/winter)
    expect(screen.queryByText("봄")).toBeNull();
    expect(screen.queryByText("여름")).toBeNull();
    expect(screen.queryByText("가을")).toBeNull();
    expect(screen.queryByText("겨울")).toBeNull();

    // Only ONE back button ("← 공유룸으로") in TopBar, no duplicate body back button
    const backButtons = screen.getAllByRole("button", { name: "공유룸으로" });
    expect(backButtons).toHaveLength(1);
    expect(screen.queryByRole("link", { name: /공유룸으로/ })).toBeNull();

    // Clicking TopBar back returns to /shared-room/$id
    fireEvent.click(backButtons[0]!);
    await waitFor(() => {
      expect(screen.getByTestId("shared-room-destination").textContent).toBe(`/shared-room/${room.id}`);
    });
  });

  it("allows host to buy furniture using ONLY shared clovers, prevents duplicate purchase, and shows clover shortage popup", async () => {
    const room = makeTestRoom({ hostId: ME.id });
    useStore.setState({
      clovers: 500, // personal clovers must remain untouched
      sharedRooms: [room],
      sharedRoomStates: {
        [room.id]: {
          clovers: 50, // enough for neonsign (20), not enough for ballpit (150)
          tickets: 0,
          owned: SHARED_DEFAULT_PLACEMENTS.map((p) => p.furnitureId),
          placements: [],
          ownedThemes: ["basic"],
          theme: "basic",
          color: "cream",
          level: 1,
        },
      },
      sharedPerms: {},
    });

    renderSharedShopInRouter(room.id);

    await waitFor(() => {
      expect(screen.getByText("팝콘 기계")).toBeTruthy();
    });

    // 1) Insufficient shared clovers for ballpit (150 > 50) -> opens shortage popup without deducting
    fireEvent.click(screen.getByText("🍀 150 구매"));
    await waitFor(() => {
      expect(screen.getByText("공유룸 클로버가 부족해요!")).toBeTruthy();
    });
    expect(useStore.getState().sharedRoomStates[room.id]?.clovers).toBe(50);
    expect(useStore.getState().clovers).toBe(500);
    fireEvent.click(screen.getByText("확인"));

    // 2) Sufficient shared clovers for popcorn (30 <= 50) -> buys and deducts ONLY shared clovers
    fireEvent.click(screen.getByText("🍀 30 구매"));

    await waitFor(() => {
      expect(useStore.getState().sharedRoomStates[room.id]?.owned).toContain("popcorn");
    });
    expect(useStore.getState().sharedRoomStates[room.id]?.clovers).toBe(20);
    expect(useStore.getState().clovers).toBe(500); // personal clovers completely unchanged
    const installBtn = screen.getByText("설치하기").closest("button");
    expect(installBtn).not.toBeNull();
    expect(installBtn).toHaveProperty("disabled", false);
  });

  it("supports '설치하기' -> '설치 완료' -> re-install after retrieval, blocks duplicate install, and deducts 0 extra clovers", async () => {
    const room = makeTestRoom({ hostId: ME.id });
    useStore.setState({
      clovers: 500,
      sharedRooms: [room],
      sharedRoomStates: {
        [room.id]: {
          clovers: 100,
          tickets: 0,
          owned: [...SHARED_DEFAULT_PLACEMENTS.map((p) => p.furnitureId), "popcorn", "trampoline"],
          placements: [
            ...SHARED_DEFAULT_PLACEMENTS,
            { uid: "p-trampoline", furnitureId: "trampoline", x: 0, z: 0.5, rot: 0 },
          ],
          ownedThemes: ["basic"],
          theme: "basic",
          color: "mint",
          level: 1,
        },
      },
      sharedPerms: {},
    });

    const router = renderSharedShopInRouter(room.id);

    await waitFor(() => {
      expect(screen.getByText("설치 완료")).toBeTruthy();
      expect(screen.getByText("설치하기")).toBeTruthy();
    });

    // Placed item ('trampoline') shows disabled '설치 완료' and blocks duplicate install
    expect(screen.getByText("설치 완료").closest("button")).toHaveProperty("disabled", true);
    expect(useStore.getState().requestSharedInstallFurniture(room.id, "trampoline")).toBe(false);

    // Owned & uninstalled item ('popcorn') shows enabled '설치하기'; clicking requests install & navigates without deducting clovers
    fireEvent.click(screen.getByText("설치하기"));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/shared-room/${room.id}`);
    });
    expect(useStore.getState().pendingSharedInstall).toEqual({
      roomId: room.id,
      furnitureId: "popcorn",
    });
    expect(useStore.getState().sharedRoomStates[room.id]?.clovers).toBe(100);
    expect(useStore.getState().consumePendingSharedInstall(room.id)).toBe("popcorn");
    expect(useStore.getState().consumePendingSharedInstall(room.id)).toBeNull();

    // After retrieving 'trampoline' from placements, it becomes installable again
    useStore.setState((s) => ({
      sharedRoomStates: {
        ...s.sharedRoomStates,
        [room.id]: {
          ...s.sharedRoomStates[room.id]!,
          placements: SHARED_DEFAULT_PLACEMENTS,
        },
      },
    }));
    expect(useStore.getState().requestSharedInstallFurniture(room.id, "trampoline")).toBe(true);
    expect(useStore.getState().consumePendingSharedInstall(room.id)).toBe("trampoline");
  });

  it("enforces decorate permission for shared shop install (blocks member without perm, allows member with perm)", async () => {
    const room = makeTestRoom({ hostId: "member-2" }); // ME is NOT host
    useStore.setState({
      sharedRooms: [room],
      sharedRoomStates: {
        [room.id]: {
          clovers: 100,
          tickets: 0,
          owned: [...SHARED_DEFAULT_PLACEMENTS.map((p) => p.furnitureId), "popcorn"],
          placements: [...SHARED_DEFAULT_PLACEMENTS],
          ownedThemes: ["basic"],
          theme: "basic",
          color: "mint",
          level: 1,
        },
      },
      sharedPerms: {
        [room.id]: { [ME.id]: { decorate: false, purchase: false } },
      },
    });

    renderSharedShopInRouter(room.id);
    await waitFor(() => {
      expect(screen.getByText("꾸미기 권한 필요 🔒")).toBeTruthy();
    });
    expect(screen.getByText("꾸미기 권한 필요 🔒").closest("button")).toHaveProperty("disabled", true);
    expect(useStore.getState().requestSharedInstallFurniture(room.id, "popcorn")).toBe(false);

    // Grant decorate permission -> '설치하기' becomes enabled for member
    useStore.setState({
      sharedPerms: {
        [room.id]: { [ME.id]: { decorate: true, purchase: false } },
      },
    });
    await waitFor(() => {
      expect(screen.getByText("설치하기")).toBeTruthy();
    });
    expect(screen.getByText("설치하기").closest("button")).toHaveProperty("disabled", false);
    expect(useStore.getState().requestSharedInstallFurniture(room.id, "popcorn")).toBe(true);
  });

  it("allows non-host members to preview 3D furniture while blocking purchase", async () => {
    const room = makeTestRoom({ hostId: "member-2" }); // ME is NOT host
    useStore.setState({
      clovers: 500,
      sharedRooms: [room],
      sharedRoomStates: {
        [room.id]: {
          clovers: 300,
          tickets: 0,
          owned: SHARED_DEFAULT_PLACEMENTS.map((p) => p.furnitureId),
          placements: [],
          ownedThemes: ["basic"],
          theme: "basic",
          color: "cream",
          level: 1,
        },
      },
      sharedPerms: {},
    });

    renderSharedShopInRouter(room.id);

    await waitFor(() => {
      expect(screen.getByText("팝콘 기계")).toBeTruthy();
    });

    // Purchase buttons are disabled for non-host
    const lockedButtons = screen.getAllByText("방장 전용 🔒").map((el) => el.closest("button")!);
    expect(lockedButtons).toHaveLength(21);
    expect(lockedButtons[0]).toHaveProperty("disabled", true);

    // Non-host can still open 3D preview modal via explicit preview button
    const previewButtons = screen.getAllByText("🔍 미리보기");
    fireEvent.click(previewButtons[0]!);

    await waitFor(() => {
      expect(
        screen.getByText("미리보기는 모든 멤버가 자유롭게 볼 수 있어요. 가구 구매는 방장만 할 수 있어요."),
      ).toBeTruthy();
      expect(screen.getByText("닫기")).toBeTruthy();
    });

    // Balance untouched after preview
    expect(useStore.getState().sharedRoomStates[room.id]?.clovers).toBe(300);
  });

  it("preserves personal-room shop pure helpers without regression", () => {
    const tabs = getShopThemeTabs();
    expect(tabs.map((t) => t.id)).toEqual(["basic", "spring", "summer", "autumn", "winter"]);
    expect(canPurchaseInShopTheme("basic", ["basic"], "bed", [])).toBe(true);
    expect(canPurchaseInShopTheme("spring", ["basic"], "bed", [])).toBe(false);
    expect(computeCloverShortage(100, 40)).toEqual({
      isShort: true,
      required: 100,
      owned: 40,
      shortage: 60,
    });
  });
});

