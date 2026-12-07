import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  useLocation,
} from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { roomStyle, shouldUsePlainWall } from "@/components/room/Room3D";
import { ROOM_COLORS, previewThemeById } from "@/lib/catalog";
import { defaultSharedState } from "@/lib/sharedRoom";
import { ME, useStore, type SharedRoom } from "@/lib/store";
import { SharedRoomDetailView, resolveSharedRoomColors } from "@/routes/shared-room.$id";
import { SharedDiaryView } from "@/routes/shared-room_.$id.diary";

vi.mock("@/components/room/RoomView", () => ({
  RoomView: ({
    colors,
  }: {
    colors: { id?: string; wall: string; wall2: string; floor: string; roomColorId?: string };
  }) => (
    <div
      data-testid="room-view-stub"
      data-color-id={colors.roomColorId ?? colors.id ?? ""}
      data-wall={colors.wall}
      data-floor={colors.floor}
    />
  ),
}));

vi.mock("@/components/room/FurnitureThumbnail", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/room/FurnitureThumbnail")>();
  return {
    ...actual,
    FurnitureThumbnailQueueHost: () => null,
    FurnitureThumbnail: ({ furnitureId, name }: { furnitureId: string; name: string }) => (
      <div data-testid={`thumb-${furnitureId}`} aria-label={name} />
    ),
  };
});

vi.mock("@/components/chat/ChatPanel", () => ({
  ChatPanel: () => null,
}));

function makeRoom(id: string, name: string): SharedRoom {
  return {
    id,
    name,
    code: "MEM168",
    hostId: ME.id,
    members: [
      { id: ME.id, name: ME.name, color: ME.color, x: 0, z: 0.8, isDemo: false },
      { id: "member-2", name: "서연", color: "#93C5FD", x: 1, z: 0.5, isDemo: false },
    ],
  };
}

function DestinationProbe() {
  const loc = useLocation();
  return <div data-testid="dest-path">{loc.pathname}</div>;
}

function renderSubPageRouter(initialPath: string, roomId: string) {
  const rootRoute = createRootRoute({ component: () => <Outlet /> });
  const listRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/shared-room",
    component: DestinationProbe,
  });
  const roomRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/shared-room/$id",
    component: DestinationProbe,
  });
  const roomDetailRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/room-detail/$id",
    component: () => <SharedRoomDetailView id={roomId} />,
  });
  const diaryRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/shared-room/$id/diary",
    component: () => <SharedDiaryView id={roomId} />,
  });
  const shopRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/shared-room/$id/shop",
    component: DestinationProbe,
  });

  const router = createRouter({
    routeTree: rootRoute.addChildren([
      listRoute,
      roomRoute,
      roomDetailRoute,
      diaryRoute,
      shopRoute,
    ]),
    history: createMemoryHistory({ initialEntries: [initialPath] }),
  });

  render(<RouterProvider router={router} />);
  return router;
}

describe("STEP 16-7-A & STEP 16-8: Room color swatch UI, plain shared wall, and unified shared-room TopBar", () => {
  const initialState = useStore.getState();

  beforeEach(() => {
    useStore.setState(initialState, true);
  });

  afterEach(() => {
    cleanup();
    useStore.setState(initialState, true);
  });

  it("STEP 16-7-A: renders 6 circular color buttons without visible color-name text while keeping aria-label and active state", async () => {
    const room = makeRoom("sr-color-ui", "컬러 테스트룸");
    useStore.setState({
      sharedRooms: [room],
      sharedRoomStates: { [room.id]: { ...defaultSharedState(), color: "mint" } },
      sharedPerms: {},
    });

    renderSubPageRouter(`/room-detail/${room.id}`, room.id);

    await waitFor(() => {
      expect(screen.getByText("🎨 방 색상 변경")).toBeTruthy();
    });

    fireEvent.click(screen.getByText("🎨 방 색상 변경"));

    const panel = await screen.findByLabelText("방 색상 변경 패널");
    const colorButtons = within(panel).getAllByRole("button");
    expect(colorButtons).toHaveLength(6);

    for (const c of ROOM_COLORS) {
      const btn = within(panel).getByLabelText(`방 색상 ${c.name}`);
      // No visible color name text inside button
      expect(btn.textContent?.trim()).toBe("");
      expect(btn.getAttribute("aria-pressed")).toBe(c.id === "mint" ? "true" : "false");
    }

    // Selecting pink updates aria-pressed & live preview immediately
    fireEvent.click(within(panel).getByLabelText("방 색상 핑크"));
    expect(within(panel).getByLabelText("방 색상 핑크").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("room-view-stub").getAttribute("data-color-id")).toBe("pink");
  });

  it("STEP 16-7-A: applies plain solid wall (no decorative motif) to all 6 shared-room colors while preserving seasonal themes", () => {
    for (const c of ROOM_COLORS) {
      const st = roomStyle(resolveSharedRoomColors(c.id));
      expect(shouldUsePlainWall(st)).toBe(true);
    }
    for (const themeId of ["spring", "summer", "autumn", "winter"] as const) {
      const st = roomStyle(previewThemeById(themeId));
      expect(shouldUsePlainWall(st)).toBe(false);
    }
  });

  it("removes '우리의 추억' button from shared-room sidebar while keeping diary and shop links intact", async () => {
    const room = makeRoom("sr-no-memories", "우리방");
    useStore.setState({
      sharedRooms: [room],
      sharedRoomStates: { [room.id]: { ...defaultSharedState(), color: "mint" } },
      sharedPerms: {},
    });

    renderSubPageRouter(`/room-detail/${room.id}`, room.id);

    await waitFor(() => {
      expect(screen.getByText("📔 공유룸 일기·캘린더")).toBeTruthy();
      expect(screen.getByText("🛒 공유룸 가구 상점")).toBeTruthy();
    });
    expect(screen.queryByText(/우리의 추억/)).toBeNull();
    expect(document.querySelector('a[href*="/memories"]')).toBeNull();
  });

  it("STEP 16-8: unifies SharedDiaryPage TopBar with single '← 공유룸으로' button and no duplicate body link", async () => {
    const room = makeRoom("sr-diary-1", "일기 공유룸");
    useStore.setState({
      clovers: 888,
      sharedRooms: [room],
      sharedRoomStates: { [room.id]: { ...defaultSharedState(), clovers: 65 } },
    });

    renderSubPageRouter(`/shared-room/${room.id}/diary`, room.id);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "공유룸으로" })).toBeTruthy();
    });

    const header = document.querySelector("header")!;
    expect(header.textContent).toContain("65");
    expect(header.textContent).not.toContain("888");
    expect(screen.queryByRole("link", { name: /공유룸으로/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "이전 화면" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "공유룸으로" }));
    await waitFor(() => {
      expect(screen.getByTestId("dest-path").textContent).toBe(`/shared-room/${room.id}`);
    });
  });
});
