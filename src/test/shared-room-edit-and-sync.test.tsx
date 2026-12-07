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
import { formatActivityLogText } from "@/components/chat/ChatPanel";
import {
  isFurnitureAtInitialState,
  removePlacement,
  restoreFurnitureToInitial,
} from "@/lib/placement";
import {
  SHARED_DEFAULT_PLACEMENTS,
  classifySharedEditChange,
  defaultSharedState,
} from "@/lib/sharedRoom";
import { sharedRoomClient } from "@/lib/sharedRoom/client";
import { ME, sharedStateOf, useStore, type Placement, type SharedRoom } from "@/lib/store";
import { SharedRoomDetailView } from "@/routes/shared-room.$id";

vi.mock("@/components/room/RoomView", () => ({
  RoomView: ({
    colors,
    placements,
    editable,
    selected,
  }: {
    colors: { id?: string; wall: string; floor: string; roomColorId?: string };
    placements: Placement[];
    editable?: boolean;
    selected?: string | null;
  }) => (
    <div
      data-testid="room-view-stub"
      data-editable={String(Boolean(editable))}
      data-selected={selected ?? ""}
      data-color-id={colors.roomColorId ?? colors.id ?? ""}
      data-placement-count={String(placements.length)}
      data-placements-json={JSON.stringify(placements)}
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

vi.mock("@/components/chat/ChatPanel", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/chat/ChatPanel")>();
  return {
    ...actual,
    ChatPanel: () => null,
  };
});

function makeRoom(id = "sr-edit-169"): SharedRoom {
  return {
    id,
    name: "편집 테스트 공유룸",
    code: "EDT169",
    hostId: ME.id,
    members: [
      { id: ME.id, name: ME.name, color: ME.color, x: 0, z: 0.8, isDemo: false },
      { id: "member-2", name: "도윤", color: "#93C5FD", x: 1, z: 0.5, isDemo: false },
    ],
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
  const shopRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/shared-room/$id/shop",
    component: () => <div>shop</div>,
  });

  const router = createRouter({
    routeTree: rootRoute.addChildren([listRoute, roomRoute, diaryRoute, shopRoute]),
    history: createMemoryHistory({ initialEntries: [`/shared-room/${roomId}`] }),
  });

  render(<RouterProvider router={router} />);
  return router;
}

describe("STEP 16-9 & STEP 16-10: Shared-room rotate/revert/store UX & regression", () => {
  const initialState = useStore.getState();

  beforeEach(() => {
    useStore.setState(initialState, true);
  });

  afterEach(() => {
    cleanup();
    useStore.setState(initialState, true);
  });

  it("allows storing desk/chair in shared rooms (allowFixed: true) while keeping personal-room fixed protection intact", () => {
    const placements: Placement[] = [
      { uid: "s-sofa", furnitureId: "sofa", x: -1.1, z: -2.3, rot: 0 },
      { uid: "s-desk", furnitureId: "desk", x: 1.5, z: -2.2, rot: 0 },
      { uid: "s-chair", furnitureId: "chair", x: 1.5, z: -1.1, rot: 0 },
      { uid: "leg-plant", furnitureId: "plant", x: 2.2, z: 2.0, rot: 0 },
    ];

    // Personal-room default: desk & chair remain protected (fixed: true)
    expect(removePlacement(placements, "s-desk")).toHaveLength(4);
    expect(removePlacement(placements, "s-chair")).toHaveLength(4);

    // Shared-room mode (allowFixed: true): desk, chair, sofa, and legacy plant can all be stored
    expect(removePlacement(placements, "s-desk", { allowFixed: true }).map((p) => p.uid)).not.toContain("s-desk");
    expect(removePlacement(placements, "s-chair", { allowFixed: true }).map((p) => p.uid)).not.toContain("s-chair");
    expect(removePlacement(placements, "leg-plant", { allowFixed: true }).map((p) => p.uid)).not.toContain("leg-plant");

    // Multi-instance chair revert: matchByUidOnly distinguishes newly placed chair #2 from initial chair #1
    const withSecondChair: Placement[] = [
      ...placements,
      { uid: "chair-2", furnitureId: "chair", x: 0, z: 0.5, rot: 0 },
    ];
    expect(isFurnitureAtInitialState(withSecondChair, placements, "chair-2", { matchByUidOnly: true })).toBe(false);
    const restored = restoreFurnitureToInitial(withSecondChair, placements, "chair-2", {
      allowFixed: true,
      matchByUidOnly: true,
    });
    expect(restored.ok).toBe(true);
    if (restored.ok) {
      expect(restored.removed).toBe(true);
      expect(restored.placements.map((p) => p.uid)).toContain("s-chair");
      expect(restored.placements.map((p) => p.uid)).not.toContain("chair-2");
    }
  });

  it("supports selecting placed furniture from inventory, rotating, reverting only selected item, storing desk/chair, and re-placing without losing ownership or clovers", async () => {
    const room = makeRoom();
    useStore.setState({
      clovers: 500,
      sharedRooms: [room],
      sharedRoomStates: {
        [room.id]: {
          ...defaultSharedState(),
          clovers: 120,
          color: "mint",
          owned: ["sofa", "desk", "chair", "trampoline"],
          placements: SHARED_DEFAULT_PLACEMENTS.map((p) => ({ ...p })),
        },
      },
      sharedPerms: {},
    });

    renderSharedRoom(room.id);

    await waitFor(() => {
      expect(screen.getByText("🪑 가구 꾸미기")).toBeTruthy();
    });

    // Enter decorate mode -> top-right '🛠️ 가구 꾸미기 모드' badge appears once (not duplicated at bottom)
    fireEvent.click(screen.getByText("🪑 가구 꾸미기"));
    const panel = await screen.findByLabelText("가구 꾸미기 목록 패널");
    const modeBadges = screen.getAllByText("🛠️ 가구 꾸미기 모드");
    expect(modeBadges).toHaveLength(1);
    expect(screen.getByTestId("shared-decorate-mode-badge").className).toContain("right-6");
    expect(screen.getByTestId("shared-decorate-mode-badge").className).toContain("top-24");

    // Starter 3 items show '기본' badge; no personal-room shop tab inside panel
    expect(within(panel).getAllByText("기본")).toHaveLength(3);
    expect(within(panel).queryByText("🛍️ 가구 상점")).toBeNull();

    // 1) Click already-placed 소파 -> selects it without creating duplicate
    fireEvent.click(within(panel).getByText("소파").closest("button")!);
    expect(screen.getByTestId("room-view-stub").getAttribute("data-placement-count")).toBe("3");
    expect(screen.getByTestId("room-view-stub").getAttribute("data-selected")).toBe("s-sofa");
    expect(within(panel).getByText("선택됨 ✓ (1/1)")).toBeTruthy();

    // Floating popup has name, 회전, 되돌리기 (initially disabled), 보관 (no '넣기' or '📦 보관')
    const popup = screen.getByLabelText("선택한 가구 편집");
    expect(within(popup).getByText("소파")).toBeTruthy();
    expect(within(popup).queryByText("넣기")).toBeNull();
    expect(within(popup).queryByText("📦 보관")).toBeNull();
    expect(within(popup).getByText("보관")).toBeTruthy();
    const revertBtn = within(popup).getByText("↶ 되돌리기").closest("button")!;
    expect(revertBtn).toHaveProperty("disabled", true);

    // 2) Rotate 소파 -> rot changes & 되돌리기 becomes enabled
    fireEvent.click(within(popup).getByText("↻ 회전"));
    const rotatedList = JSON.parse(
      screen.getByTestId("room-view-stub").getAttribute("data-placements-json")!,
    ) as Placement[];
    expect(rotatedList.find((p) => p.uid === "s-sofa")?.rot).toBeCloseTo(Math.PI / 2);
    expect(within(popup).getByText("↶ 되돌리기").closest("button")).toHaveProperty("disabled", false);

    // Also change room color in the same edit session -> 되돌리기 on 소파 must NOT revert color
    fireEvent.click(screen.getByText("🎨 방 색상 변경"));
    fireEvent.click(await screen.findByLabelText("방 색상 핑크"));
    expect(screen.getByTestId("room-view-stub").getAttribute("data-color-id")).toBe("pink");

    // 3) Revert 소파 -> rot returns to 0 while room color stays pink & store is NOT saved yet
    fireEvent.click(within(screen.getByLabelText("선택한 가구 편집")).getByText("↶ 되돌리기"));
    const revertedList = JSON.parse(
      screen.getByTestId("room-view-stub").getAttribute("data-placements-json")!,
    ) as Placement[];
    expect(revertedList.find((p) => p.uid === "s-sofa")?.rot).toBeCloseTo(0);
    expect(screen.getByTestId("room-view-stub").getAttribute("data-color-id")).toBe("pink");
    expect(sharedStateOf(useStore.getState(), room.id).color).toBe("mint"); // not saved yet

    // 4) Select 책상 (marked fixed: true in personal room) and store via 보관 -> removed cleanly!
    fireEvent.click(screen.getByText("🧺 가구 목록"));
    const panelForDesk = await screen.findByLabelText("가구 꾸미기 목록 패널");
    fireEvent.click(within(panelForDesk).getByText("책상").closest("button")!);
    fireEvent.click(within(screen.getByLabelText("선택한 가구 편집")).getByText("보관"));
    expect(screen.getByTestId("room-view-stub").getAttribute("data-placement-count")).toBe("2");
    expect(screen.queryByLabelText("선택한 가구 편집")).toBeNull();

    // 책상 is still listed as 보관 중 (0/1) and can be re-placed
    const panel2 = screen.getByLabelText("가구 꾸미기 목록 패널");
    const deskCardBtn = within(panel2).getByText("책상").closest("button")!;
    expect(within(deskCardBtn).getByText("보관 중 (0/1)")).toBeTruthy();

    // Re-place 책상 -> count returns to 3
    fireEvent.click(within(panel2).getByText("책상").closest("button")!);
    expect(screen.getByTestId("room-view-stub").getAttribute("data-placement-count")).toBe("3");

    // Store 책상 again, then Save -> persisted with 2 placements + pink color, owned & clovers untouched
    fireEvent.click(within(screen.getByLabelText("선택한 가구 편집")).getByText("보관"));
    fireEvent.click(screen.getByText("✓ 꾸미기 저장"));
    await waitFor(() => {
      expect(screen.getByTestId("room-view-stub").getAttribute("data-editable")).toBe("false");
    });
    expect(screen.queryByTestId("shared-decorate-mode-badge")).toBeNull();

    const saved = sharedStateOf(useStore.getState(), room.id);
    expect(saved.placements).toHaveLength(2);
    expect(saved.placements.some((p) => p.furnitureId === "desk")).toBe(false);
    expect(saved.owned).toContain("desk");
    // 120 initial + 5 first-visit daily attendance = 125 (storing/re-placing never alters clovers)
    expect(saved.clovers).toBe(125);
    expect(saved.color).toBe("pink");
    expect(useStore.getState().clovers).toBe(500);
  });

  it("handles multi-instance chair (+ 추가) up to max cap and reverts all draft changes on 취소", async () => {
    const room = makeRoom("sr-chair-multi");
    useStore.setState({
      sharedRooms: [room],
      sharedRoomStates: {
        [room.id]: {
          ...defaultSharedState(),
          color: "mint",
          placements: SHARED_DEFAULT_PLACEMENTS.map((p) => ({ ...p })),
        },
      },
      sharedPerms: {},
    });

    renderSharedRoom(room.id);
    await waitFor(() => {
      expect(screen.getByText("🪑 가구 꾸미기")).toBeTruthy();
    });

    fireEvent.click(screen.getByText("🪑 가구 꾸미기"));
    const panel = await screen.findByLabelText("가구 꾸미기 목록 패널");

    // Chair has max 2 in Lv.1 -> '+ 추가' button is available
    const addChairBtn = within(panel).getByLabelText("의자 추가 배치");
    fireEvent.click(addChairBtn);
    expect(screen.getByTestId("room-view-stub").getAttribute("data-placement-count")).toBe("4");
    // Now at 2/2 -> '+ 추가' button disappears
    expect(within(panel).queryByLabelText("의자 추가 배치")).toBeNull();

    // Cancel reverts everything back to 3 placements & mint color
    fireEvent.click(screen.getByText("취소"));
    await waitFor(() => {
      expect(screen.getByTestId("room-view-stub").getAttribute("data-editable")).toBe("false");
    });
    expect(screen.getByTestId("room-view-stub").getAttribute("data-placement-count")).toBe("3");
    expect(sharedStateOf(useStore.getState(), room.id).placements).toHaveLength(3);
  });

  it("STEP 16-10-B: classifies all edit change conditions and formats differentiated activity log messages while keeping legacy logs intact", async () => {
    const base = SHARED_DEFAULT_PLACEMENTS.map((p) => ({ ...p }));
    const moved = base.map((p) => (p.uid === "s-sofa" ? { ...p, rot: Math.PI / 2 } : p));

    // ① Color only
    expect(classifySharedEditChange(base, base, "mint", "pink")).toBe("color");
    // ② Placements only
    expect(classifySharedEditChange(base, moved, "mint", "mint")).toBe("placements");
    // ③ Both color & placements
    expect(classifySharedEditChange(base, moved, "mint", "sky")).toBe("both");
    // ④ No actual change (or changed & reverted back to initial)
    expect(classifySharedEditChange(base, base.map((p) => ({ ...p })), "mint", "mint")).toBe("none");

    const mkLog = (eventType: string, payload: Record<string, unknown> = {}) => ({
      id: "log-1",
      roomId: "r-1",
      actorUserId: "u-1",
      actorName: "민지",
      eventType,
      payload,
      at: Date.now(),
      createdAt: new Date().toISOString(),
    });

    // ① Color only message
    expect(formatActivityLogText(mkLog("save_layout", { changeType: "color" }))).toBe(
      "🎨 민지님이 방 색상을 변경했어요",
    );
    expect(formatActivityLogText(mkLog("save_room_color"))).toBe(
      "🎨 민지님이 방 색상을 변경했어요",
    );
    // ② Placements only & legacy empty payload (past logs preserved)
    expect(formatActivityLogText(mkLog("save_layout", { changeType: "placements" }))).toBe(
      "🪑 민지님이 방 가구 배치를 새로 저장했어요",
    );
    expect(formatActivityLogText(mkLog("save_layout", { layoutRevision: 2, color: "mint" }))).toBe(
      "🪑 민지님이 방 가구 배치를 새로 저장했어요",
    );
    // ③ Both color & placements (single message)
    expect(formatActivityLogText(mkLog("save_layout", { changeType: "both" }))).toBe(
      "🎨 민지님이 방 색상과 가구 배치를 변경했어요",
    );
    expect(formatActivityLogText(mkLog("save_layout_and_color"))).toBe(
      "🎨 민지님이 방 색상과 가구 배치를 변경했어요",
    );

    // ④ UI check: changing color to 핑크 then reverting back to 민트 -> saving reports no changes
    const room = makeRoom("sr-nochange-1610b");
    useStore.setState({
      sharedRooms: [room],
      sharedRoomStates: {
        [room.id]: {
          ...defaultSharedState(),
          color: "mint",
          placements: SHARED_DEFAULT_PLACEMENTS.map((p) => ({ ...p })),
        },
      },
      sharedPerms: {},
    });

    renderSharedRoom(room.id);
    await waitFor(() => {
      expect(screen.getByText("🎨 방 색상 변경")).toBeTruthy();
    });
    fireEvent.click(screen.getByText("🎨 방 색상 변경"));
    fireEvent.click(await screen.findByLabelText("방 색상 핑크"));
    fireEvent.click(screen.getByLabelText("방 색상 민트")); // reverted back to initial color
    fireEvent.click(screen.getByText("✓ 꾸미기 저장"));

    await waitFor(() => {
      expect(screen.getByText("변경된 내용이 없어요.")).toBeTruthy();
      expect(screen.getByTestId("room-view-stub").getAttribute("data-editable")).toBe("false");
    });
  });

  it("completes shop '설치하기' in remote Supabase mode after async acquireEditLock without self-cancelling, renders new furniture in 3D RoomView, and saves via saveLayout", async () => {
    const remoteRoomId = "11111111-1111-4111-8111-111111111111";
    const room = makeRoom(remoteRoomId);

    vi.spyOn(sharedRoomClient, "connected", "get").mockReturnValue(true);
    vi.spyOn(sharedRoomClient, "subscribeRoomRealtime").mockReturnValue(() => {});
    vi.spyOn(sharedRoomClient, "joinLiveSession").mockReturnValue({
      broadcastMotion: () => {},
      updateMyLook: () => {},
      unsubscribe: () => {},
    });
    vi.spyOn(sharedRoomClient, "claimAttendance").mockResolvedValue({
      ok: true,
      data: { roomId: remoteRoomId, date: "2026-12-08", granted: false, amount: 0, clovers: 70 },
    });
    vi.spyOn(sharedRoomClient, "releaseEditLock").mockResolvedValue({
      ok: true,
      data: { released: true, roomId: remoteRoomId },
    });
    const acquireSpy = vi.spyOn(sharedRoomClient, "acquireEditLock").mockImplementation(async () => {
      // Simulate real network latency so React re-renders after pendingSharedInstall is consumed
      await new Promise((r) => setTimeout(r, 20));
      return {
        ok: true,
        data: {
          acquired: true,
          roomId: remoteRoomId,
          editorUserId: "user-host-1",
          editorName: ME.name,
          lockToken: "tok-install-1",
          expiresAt: new Date(Date.now() + 60_000).toISOString(),
          layoutRevision: 3,
        },
      };
    });
    const saveSpy = vi.spyOn(sharedRoomClient, "saveLayout").mockImplementation(async (_rid, placements, color) => ({
      ok: true,
      data: {
        roomId: remoteRoomId,
        layoutRevision: 4,
        color: color ?? "mint",
        placements,
        changeType: "placements",
      },
    }));

    useStore.setState({
      sharedRoomOwnerId: "user-host-1",
      sharedRooms: [room],
      sharedRoomStates: {
        [remoteRoomId]: {
          ...defaultSharedState(),
          clovers: 70,
          owned: [...defaultSharedState().owned, "popcorn"],
          placements: SHARED_DEFAULT_PLACEMENTS.map((p) => ({ ...p })),
          color: "mint",
          layoutRevision: 3,
        },
      },
      sharedPerms: {},
    });

    // Simulate clicking '설치하기' from SharedShopView
    expect(useStore.getState().requestSharedInstallFurniture(remoteRoomId, "popcorn")).toBe(true);

    renderSharedRoom(remoteRoomId);

    // Wait for async acquireEditLock to resolve and verify RoomView receives the newly placed popcorn in decorate mode
    await waitFor(() => {
      const stub = screen.getByTestId("room-view-stub");
      expect(stub.getAttribute("data-editable")).toBe("true");
      const renderedPlacements = JSON.parse(stub.getAttribute("data-placements-json") || "[]") as Placement[];
      expect(renderedPlacements.some((p) => p.furnitureId === "popcorn")).toBe(true);
      const popcornPl = renderedPlacements.find((p) => p.furnitureId === "popcorn")!;
      expect(stub.getAttribute("data-selected")).toBe(popcornPl.uid);
    });
    expect(acquireSpy).toHaveBeenCalledTimes(1);
    expect(useStore.getState().pendingSharedInstall).toBeNull();

    // Save layout -> calls saveLayout RPC once with popcorn included and 0 extra clovers deducted
    const cloversBeforeSave = sharedStateOf(useStore.getState(), remoteRoomId).clovers;
    fireEvent.click(screen.getByText("✓ 꾸미기 저장"));
    await waitFor(() => {
      expect(saveSpy).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId("room-view-stub").getAttribute("data-editable")).toBe("false");
    });
    const savedPlacements = sharedStateOf(useStore.getState(), remoteRoomId).placements;
    expect(savedPlacements.some((p) => p.furnitureId === "popcorn")).toBe(true);
    expect(sharedStateOf(useStore.getState(), remoteRoomId).clovers).toBe(cloversBeforeSave);

    vi.restoreAllMocks();
  });
});
