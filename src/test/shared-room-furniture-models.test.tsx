import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getShopPreviewNotice } from "@/components/room/FurniturePreviewModal";
import { parseThumbnailCacheKey, thumbnailCacheKey } from "@/components/room/FurnitureThumbnail";
import { SHARED_SHOP_FURNITURE } from "@/lib/catalog";
import {
  SHARED_FURNITURE_MODEL_OVERRIDES,
  resolveSharedFurnitureModel,
} from "@/lib/furnitureModel";
import { SHARED_DEFAULT_PLACEMENTS } from "@/lib/sharedRoom";
import { ME, useStore, type SharedRoom } from "@/lib/store";
import {
  SharedShopView,
  resolveSharedShopFurnitureModel,
} from "@/routes/shared-room_.$id.shop";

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
        data-testid={`thumb-${furnitureId}`}
        data-theme-id={themeId ?? "basic"}
        data-size={size ?? "md"}
        aria-label={name}
      />
    ),
  };
});

vi.mock("@/components/room/FurniturePreview", () => ({
  default: ({ furnitureId, themeId }: { furnitureId: string; themeId?: string }) => (
    <div
      data-testid="preview-3d-canvas"
      data-furniture-id={furnitureId}
      data-theme-id={themeId ?? "basic"}
    />
  ),
}));

const WORKSPACE_ROOT = process.cwd();

function readProjectFile(relPath: string): string {
  return readFileSync(resolve(WORKSPACE_ROOT, relPath), "utf8");
}

function makeRoom(overrides?: Partial<SharedRoom>): SharedRoom {
  return {
    id: "sr-model-test",
    name: "모델 검증 공유룸",
    code: "MOD123",
    hostId: ME.id,
    members: [{ id: ME.id, name: ME.name, color: ME.color, x: 0, z: 0.8, isDemo: false }],
    ...overrides,
  };
}

function renderSharedShop(roomId: string) {
  const rootRoute = createRootRoute({ component: () => <Outlet /> });
  const sharedRoomRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/shared-room/$id",
    component: () => <div>shared-room</div>,
  });
  const sharedShopRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/shared-room/$id/shop",
    component: () => <SharedShopView id={roomId} />,
  });

  const router = createRouter({
    routeTree: rootRoute.addChildren([sharedRoomRoute, sharedShopRoute]),
    history: createMemoryHistory({ initialEntries: [`/shared-room/${roomId}/shop`] }),
  });

  render(<RouterProvider router={router} />);
  return router;
}

describe("STEP 16-6: Shared-room furniture 3D model binding & thumbnail parity", () => {
  const initialState = useStore.getState();

  beforeEach(() => {
    useStore.setState(initialState, true);
  });

  afterEach(() => {
    cleanup();
    useStore.setState(initialState, true);
  });

  it("unifies model resolution through resolveSharedFurnitureModel across all 4 shared-room surfaces", () => {
    expect(resolveSharedShopFurnitureModel).toBe(resolveSharedFurnitureModel);
    expect(SHARED_FURNITURE_MODEL_OVERRIDES).toEqual({});

    for (const item of SHARED_SHOP_FURNITURE) {
      expect(resolveSharedFurnitureModel(item.id)).toEqual({
        modelId: item.id,
        themeId: "basic",
      });
    }

    const shopSrc = readProjectFile("src/routes/shared-room_.$id.shop.tsx");
    const decorateSrc = readProjectFile("src/routes/shared-room.$id.tsx");
    const room3dSrc = readProjectFile("src/components/room/Room3D.tsx");

    // All 4 surfaces (shop thumb + shop preview, decorate thumb, Room3D placed model) use the shared resolver
    expect(shopSrc).toContain("@/lib/furnitureModel");
    expect(decorateSrc).toContain("@/lib/furnitureModel");
    expect(decorateSrc).toContain("resolveSharedFurnitureModel");
    expect(decorateSrc).toContain("<FurnitureThumbnailQueueHost />");
    expect(decorateSrc).toContain("<FurnitureThumbnail");
    expect(decorateSrc).not.toContain('<span className="text-2xl">{f.emoji}</span>');
    expect(room3dSrc).toContain("@/lib/furnitureModel");
    expect(room3dSrc).toContain("resolveSharedFurnitureModel");
  });

  it("maps all 21 shared-room shop items and 5 retired legacy items in Models.tsx while keeping personal-room Bookshelf unchanged", () => {
    const modelsSrc = readProjectFile("src/components/room/Models.tsx");
    expect(SHARED_SHOP_FURNITURE).toHaveLength(21);
    for (const item of SHARED_SHOP_FURNITURE) {
      const { modelId } = resolveSharedFurnitureModel(item.id);
      expect(modelsSrc).toContain(`case "${modelId}":`);
    }
    for (const retiredId of ["cottoncandy", "minifountain", "balloonarch", "jukebox", "neonsign"]) {
      expect(modelsSrc).toContain(`case "${retiredId}":`);
    }
    // Personal-room bookshelf design remains untouched from 8282b8b (Team 3 BookshelfModel excluded)
    expect(modelsSrc).not.toContain("function BookshelfModel");
    expect(modelsSrc).toContain("PRD 2-5 #04 Bookshelf");
  });

  it("renders shared-room starter sofa with the same basic-theme personal-room sofa design while keeping footprint and seats intact", () => {
    const modelsSrc = readProjectFile("src/components/room/Models.tsx");
    const room3dSrc = readProjectFile("src/components/room/Room3D.tsx");

    const sofaCaseStart = modelsSrc.indexOf('case "sofa":');
    const roundtableCaseStart = modelsSrc.indexOf('case "roundtable":', sofaCaseStart);
    expect(sofaCaseStart).toBeGreaterThan(-1);
    expect(roundtableCaseStart).toBeGreaterThan(sofaCaseStart);

    const sofaCaseSrc = modelsSrc.slice(sofaCaseStart, roundtableCaseStart);
    // Shared rooms pass shared={true} with themeId="basic"; sofa must NOT fall back to useLegacyLook
    expect(sofaCaseSrc).not.toContain("if (useLegacyLook)");
    expect(sofaCaseSrc).toContain("if (isLegacyTheme(themeId))");
    expect(sofaCaseSrc).toContain("PRD 2-5 #01 Sofa");

    // Shared-room thumbnail and Room3D both resolve sofa to basic themeId
    expect(resolveSharedFurnitureModel("sofa")).toEqual({
      modelId: "sofa",
      themeId: "basic",
    });

    // Seating slots for sofa remain intact
    expect(room3dSrc).toContain("sofa: {");
    expect(room3dSrc).toContain("seats: [[0, 0.02], [-0.52, 0.02], [0.52, 0.02]]");
  });

  it("keeps shared clovers, placements, and active shop filter unchanged during and after previewing an unowned expensive item", async () => {
    const room = makeRoom();
    const initialPlacements = SHARED_DEFAULT_PLACEMENTS.map((p) => ({ ...p }));
    useStore.setState({
      clovers: 999,
      sharedRooms: [room],
      sharedRoomStates: {
        [room.id]: {
          clovers: 30, // insufficient for high-tier items (>= 100)
          tickets: 0,
          owned: SHARED_DEFAULT_PLACEMENTS.map((p) => p.furnitureId),
          placements: initialPlacements,
          ownedThemes: ["basic"],
          theme: "basic",
          color: "mint",
          level: 1,
        },
      },
      sharedPerms: {},
    });

    renderSharedShop(room.id);

    await waitFor(() => {
      expect(screen.getByText("100 이상")).toBeTruthy();
    });

    // Apply "100 이상" filter (4 items: trampoline 130, rockinghorse 100, ballpit 150, swing 120)
    fireEvent.click(screen.getByText("100 이상"));
    expect(screen.getByText("볼풀장")).toBeTruthy();
    expect(screen.queryByText("팝콘 기계")).toBeNull();

    // Open 3D preview on unowned item with insufficient clovers
    const previewButtons = screen.getAllByText("🔍 미리보기");
    expect(previewButtons).toHaveLength(4);
    fireEvent.click(previewButtons[0]!);

    await waitFor(() => {
      expect(screen.getByText("드래그하여 가구를 360° 돌려보세요")).toBeTruthy();
      expect(screen.getByText("닫기")).toBeTruthy();
    });

    // Wallet & placements must remain completely untouched
    expect(useStore.getState().sharedRoomStates[room.id]?.clovers).toBe(30);
    expect(useStore.getState().clovers).toBe(999);
    expect(useStore.getState().sharedRoomStates[room.id]?.placements).toEqual(initialPlacements);

    // Closing preview preserves the active "100 이상" shop filter
    fireEvent.click(screen.getByText("닫기"));
    await waitFor(() => {
      expect(screen.queryByText("드래그하여 가구를 360° 돌려보세요")).toBeNull();
    });
    expect(screen.getByText("볼풀장")).toBeTruthy();
    expect(screen.queryByText("팝콘 기계")).toBeNull();
  });

  it("preserves personal-room thumbnail cache keys and preview notice logic without regression", () => {
    expect(thumbnailCacheKey("bed", "basic")).toBe("basic:bed");
    expect(thumbnailCacheKey("bed", "spring")).toBe("spring:bed");
    expect(parseThumbnailCacheKey("autumn:lamp")).toEqual({ themeId: "autumn", furnitureId: "lamp" });
    expect(parseThumbnailCacheKey("trampoline")).toEqual({ themeId: "basic", furnitureId: "trampoline" });

    expect(
      getShopPreviewNotice({
        themeName: "봄",
        themeOwned: false,
        furnitureOwned: false,
        placed: false,
      }).tone,
    ).toBe("locked");
    expect(
      getShopPreviewNotice({
        themeName: "기본",
        themeOwned: true,
        furnitureOwned: true,
        placed: true,
      }).tone,
    ).toBe("info");
  });
});

