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

  it("includes only the 16 paid shared-room furniture items and excludes the 3 free starter items", () => {
    expect(SHARED_SHOP_FURNITURE).toHaveLength(16);
    const starterIds = SHARED_DEFAULT_PLACEMENTS.map((p) => p.furnitureId);
    expect(starterIds).toHaveLength(3);
    const ids = new Set(SHARED_SHOP_FURNITURE.map((f) => f.id));
    for (const starterId of starterIds) {
      expect(ids.has(starterId)).toBe(false);
    }
    expect(SHARED_SHOP_FURNITURE.every((f) => f.price > 0)).toBe(true);
  });

  it("filters shared-room furniture cleanly while preserving default catalog order", () => {
    const owned = ["neonsign", "ballpit"];
    const all = filterSharedShopFurniture(SHARED_SHOP_FURNITURE, owned, "all");
    expect(all).toHaveLength(16);
    expect(all.map((f) => f.id)).toEqual(SHARED_SHOP_FURNITURE.map((f) => f.id));
    expect(
      new Set(filterSharedShopFurniture(SHARED_SHOP_FURNITURE, owned, "owned").map((f) => f.id)),
    ).toEqual(new Set(["neonsign", "ballpit"]));
    expect(filterSharedShopFurniture(SHARED_SHOP_FURNITURE, owned, "unowned")).toHaveLength(14);
    expect(filterSharedShopFurniture(SHARED_SHOP_FURNITURE, owned, "low").every((f) => f.price <= 50)).toBe(true);
    expect(
      filterSharedShopFurniture(SHARED_SHOP_FURNITURE, owned, "mid").every((f) => f.price >= 60 && f.price <= 90),
    ).toBe(true);
    expect(filterSharedShopFurniture(SHARED_SHOP_FURNITURE, owned, "high").every((f) => f.price >= 100)).toBe(true);
  });

  it("resolves model bindings cleanly via resolveSharedShopFurnitureModel", () => {
    const binding = resolveSharedShopFurnitureModel("neonsign");
    expect(binding).toEqual({ modelId: "neonsign", themeId: "basic" });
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
      expect(screen.getByText("네온사인 조명")).toBeTruthy();
    });

    // 1) Insufficient shared clovers for ballpit (150 > 50) -> opens shortage popup without deducting
    const buyBallpitBtn = screen.getByRole("button", { name: "🍀 150 구매" });
    fireEvent.click(buyBallpitBtn);
    await waitFor(() => {
      expect(screen.getByText("공유룸 클로버가 부족해요!")).toBeTruthy();
    });
    expect(useStore.getState().sharedRoomStates[room.id]?.clovers).toBe(50);
    expect(useStore.getState().clovers).toBe(500);
    fireEvent.click(screen.getByRole("button", { name: "확인" }));

    // 2) Sufficient shared clovers for neonsign (20 <= 50) -> buys and deducts ONLY shared clovers
    const buyNeonBtn = screen.getByRole("button", { name: "🍀 20 구매" });
    fireEvent.click(buyNeonBtn);

    await waitFor(() => {
      expect(useStore.getState().sharedRoomStates[room.id]?.owned).toContain("neonsign");
    });
    expect(useStore.getState().sharedRoomStates[room.id]?.clovers).toBe(30);
    expect(useStore.getState().clovers).toBe(500); // personal clovers completely unchanged
    expect(screen.getByRole("button", { name: "보유 중 ✓" })).toHaveProperty("disabled", true);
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
      expect(screen.getByText("네온사인 조명")).toBeTruthy();
    });

    // Purchase buttons are disabled for non-host
    const lockedButtons = screen.getAllByRole("button", { name: "방장 전용 🔒" });
    expect(lockedButtons).toHaveLength(16);
    expect(lockedButtons[0]).toHaveProperty("disabled", true);

    // Non-host can still open 3D preview modal via explicit preview button
    const previewButtons = screen.getAllByRole("button", { name: "🔍 미리보기" });
    fireEvent.click(previewButtons[0]!);

    await waitFor(() => {
      expect(
        screen.getByText("미리보기는 모든 멤버가 자유롭게 볼 수 있어요. 가구 구매는 방장만 할 수 있어요."),
      ).toBeTruthy();
      expect(screen.getByRole("button", { name: "닫기" })).toBeTruthy();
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

