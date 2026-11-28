import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { FurnitureThumbnail, FurnitureThumbnailQueueHost } from "@/components/room/FurnitureThumbnail";
import type { SelectedFurnitureScreenPos } from "@/components/room/Room3D";
import { RoomView } from "@/components/room/RoomView";
import { Btn, Modal, PinGate, TopBar } from "@/components/ui-kit";
import { authClient, useAuthSession } from "@/lib/auth/client";
import { ROOM_COLORS, THEMES, previewThemeById, themeById, furnitureById, isAvailableTheme, type ThemeId } from "@/lib/catalog";
import {
  arePlacementsEqual,
  clonePlacements,
  computeFloatingPopupPosition,
  findFreePlacementSpot,
  findPlacementByFurnitureId,
  isFixedPlacement,
  isFurnitureAtInitialState,
  placeCushionOn,
  removePlacement,
  restoreFurnitureToInitial,
  rotatePlacement,
} from "@/lib/placement";
import { isPersonalThemeOwned, useStore, type Placement } from "@/lib/store";

export const Route = createFileRoute("/personal-room")({
  head: () => ({
    meta: [
      { title: "개인룸 꾸미기 — 웹피엔딩" },
      { name: "description", content: "보유한 가구를 배치하고 테마를 바꿔 나만의 방을 꾸며요." },
      { property: "og:title", content: "개인룸 꾸미기 — 웹피엔딩" },
      { property: "og:description", content: "가구 인벤토리와 테마로 나만의 3D 방 만들기." },
    ],
  }),
  component: () => <PinGate><PersonalRoom /></PinGate>,
});

/**
 * Resolves the effective display theme for personal-room rendering.
 * Free preview is strictly temporary in-memory rendering for unowned available themes;
 * exiting preview, navigating away, or refreshing always falls back to the saved active theme.
 */
export function resolvePersonalDisplayTheme(
  savedTheme: ThemeId,
  ownedThemes: readonly ThemeId[],
  previewTheme: ThemeId | null,
): { activeThemeId: ThemeId; previewThemeId: ThemeId | null; displayThemeId: ThemeId; isPreviewing: boolean } {
  const activeThemeId: ThemeId =
    isAvailableTheme(savedTheme) && isPersonalThemeOwned(savedTheme, ownedThemes) ? savedTheme : "basic";
  const previewThemeId: ThemeId | null =
    previewTheme && isAvailableTheme(previewTheme) && !isPersonalThemeOwned(previewTheme, ownedThemes)
      ? previewTheme
      : null;
  return {
    activeThemeId,
    previewThemeId,
    displayThemeId: previewThemeId ?? activeThemeId,
    isPreviewing: previewThemeId !== null,
  };
}

/**
 * Resolves the active RoomColors for personal-room rendering.
 * Whenever the displayed theme is `"basic"`, overlays the user's saved `basicRoomColor` while keeping `id: "basic"`.
 * Seasonal themes always use their own theme palette untouched.
 */
export function resolvePersonalRoomColors(theme: ReturnType<typeof previewThemeById>, basicRoomColorId?: string | null) {
  if (theme.id !== "basic") return theme;
  const basicColor = ROOM_COLORS.find((r) => r.id === basicRoomColorId);
  if (!basicColor) return theme;
  return {
    ...theme,
    wall: basicColor.wall,
    wall2: basicColor.wall2,
    floor: basicColor.floor,
    roomColorId: basicColor.id,
    id: theme.id,
  };
}

export const DEFAULT_PERSONAL_ROOM_TITLE = "나의 개인룸";

/**
 * Formats the personal room TopBar title from verified auth & nickname state.
 * Falls back to "나의 개인룸" when offline, signed out, loading, missing a valid nickname,
 * or when the nickname owner does not match the currently authenticated user.
 */
export function formatPersonalRoomTitle(params: {
  connected: boolean;
  loading: boolean;
  user: { id: string } | null;
  nickname: string | null;
  nicknameOwnerId?: string | null | undefined;
}): string {
  const { connected, loading, user, nickname, nicknameOwnerId } = params;
  if (!connected || loading || !user) return DEFAULT_PERSONAL_ROOM_TITLE;
  if (nicknameOwnerId !== undefined && nicknameOwnerId !== user.id) {
    return DEFAULT_PERSONAL_ROOM_TITLE;
  }
  const trimmed = typeof nickname === "string" ? nickname.trim() : "";
  return trimmed ? `${trimmed}의 개인룸` : DEFAULT_PERSONAL_ROOM_TITLE;
}

function PersonalRoom() {
  const nav = useNavigate();
  const s = useStore();
  const { user, nickname, loading: authLoading } = useAuthSession();
  const [verifiedNick, setVerifiedNick] = useState<{ userId: string; nickname: string | null } | null>(null);
  const nickSeqRef = useRef(0);
  const prevUserIdRef = useRef<string | null>(null);

  useEffect(() => {
    const uid = user?.id ?? null;
    if (!authClient.connected || !uid) {
      nickSeqRef.current += 1;
      prevUserIdRef.current = null;
      setVerifiedNick(null);
      return;
    }

    // Account switch detected: immediately clear previous user's nickname and fetch fresh owner-verified nickname
    if (prevUserIdRef.current !== null && prevUserIdRef.current !== uid) {
      prevUserIdRef.current = uid;
      setVerifiedNick(null);
      const seq = ++nickSeqRef.current;
      void authClient
        .currentNickname()
        .then((nextNick) => {
          if (nickSeqRef.current !== seq) return;
          setVerifiedNick({ userId: uid, nickname: nextNick });
        })
        .catch(() => {
          if (nickSeqRef.current !== seq) return;
          setVerifiedNick({ userId: uid, nickname: null });
        });
      return;
    }

    prevUserIdRef.current = uid;
    if (!authLoading) {
      setVerifiedNick({ userId: uid, nickname });
    }
  }, [user?.id, nickname, authLoading]);

  const personalRoomTitle = formatPersonalRoomTitle({
    connected: authClient.connected,
    loading: authLoading,
    user,
    nickname: verifiedNick?.nickname ?? null,
    nicknameOwnerId: verifiedNick?.userId ?? null,
  });
  const [selected, setSelected] = useState<string | null>(null);
  const [invOpen, setInvOpen] = useState(false);
  /** false = 일반 모드 (character lives in the room), true = 가구 꾸미기 모드 */
  const [decorating, setDecorating] = useState(false);
  /** Staged placement from shop '설치하기' before the user confirms position & saves */
  const [pendingPlacement, setPendingPlacement] = useState<Placement | null>(null);
  /**
   * Snapshot of all furniture placements at the moment the user entered decorating mode.
   * Never mutated by intermediate moves/rotations; used to restore any single selected furniture back to its initial state.
   */
  const [initialPlacements, setInitialPlacements] = useState<Placement[]>([]);
  /** 2D projected screen coordinates of the currently selected furniture from Room3D */
  const [selectedScreenPos, setSelectedScreenPos] = useState<SelectedFurnitureScreenPos | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [door, setDoor] = useState(false);
  const [themeOpen, setThemeOpen] = useState(false);
  // General-user free preview: strictly in-memory, never persisted, never mutates store data.
  const [previewTheme, setPreviewTheme] = useState<ThemeId | null>(null);
  // Theme purchase confirmation modal & ticket shortage modal state.
  const [confirmThemeId, setConfirmThemeId] = useState<ThemeId | null>(null);
  const [ticketShortage, setTicketShortage] = useState<{ themeName: string; required: number; owned: number } | null>(null);
  const purchasingRef = useRef(false);

  const { activeThemeId, previewThemeId, displayThemeId, isPreviewing } = resolvePersonalDisplayTheme(
    s.theme,
    s.ownedThemes,
    previewTheme,
  );
  const theme = themeById(displayThemeId);
  // 기본 테마: 사용자가 저장한 방 색상을 유지하고 id는 "basic"으로 보존
  const colors = resolvePersonalRoomColors(theme, s.basicRoomColor);

  const activePlacements = useMemo(() => {
    if (!pendingPlacement) return s.placements;
    return [
      ...s.placements.filter(
        (p) => p.uid !== pendingPlacement.uid && p.furnitureId !== pendingPlacement.furnitureId,
      ),
      pendingPlacement,
    ];
  }, [s.placements, pendingPlacement]);

  const placedIds = useMemo(
    () => new Set(activePlacements.map((p) => p.furnitureId)),
    [activePlacements],
  );

  const flash = (m: string) => {
    setMsg(m);
    setTimeout(() => setMsg(null), 2600);
  };

  /** Unified furniture selection handler shared by 3D room clicks and owned-furniture list clicks. */
  const selectPlacement = (uid: string | null) => {
    setSelected(uid);
    if (!uid) setSelectedScreenPos(null);
  };

  /** Enters decorating mode and captures the initial placement baseline for per-furniture restoration. */
  const startDecorating = (openInventory = true) => {
    if (isPreviewing) {
      flash("미리보기 중에는 가구를 편집할 수 없어요. 미리보기를 종료한 뒤 꾸며보세요!");
      return;
    }
    setThemeOpen(false);
    setInitialPlacements(clonePlacements(s.placements));
    setDecorating(true);
    setInvOpen(openInventory);
  };

  // One-time consumption of shop '설치하기' request (never re-runs on refresh or re-entry)
  useEffect(() => {
    if (!s.pendingInstallId) return;
    const targetId = s.consumePendingInstall();
    if (!targetId) return;
    const def = furnitureById(targetId);
    if (!def || def.fixed) return;
    if (!s.owned.includes(targetId)) return;
    if (s.placements.some((p) => p.furnitureId === targetId)) {
      flash(`${def.name}은(는) 이미 방에 설치되어 있어요!`);
      return;
    }
    // Capture initial placements BEFORE the new shop item is placed, so '되돌리기' restores it to unplaced state
    const baseInitial = clonePlacements(s.placements);
    const spot = findFreePlacementSpot(s.placements, targetId);
    setThemeOpen(false);
    setInitialPlacements(baseInitial);
    setDecorating(true);
    if (!spot) {
      setInvOpen(true);
      flash(`${def.name}을(를) 설치할 수 있는 빈 공간이 없어요. 기존 가구를 정리한 뒤 다시 시도해 주세요!`);
      return;
    }
    setInvOpen(false);
    setPendingPlacement(spot);
    selectPlacement(spot.uid);
    flash(
      def.kind === "cushion"
        ? `${def.name}을(를) 놓을 위치(침대·소파)를 선택한 뒤 '꾸미기 완료'를 눌러 저장해 주세요!`
        : `${def.name}을(를) 원하는 위치로 드래그하거나 클릭해 배치한 뒤 '꾸미기 완료'를 눌러 저장해 주세요!`,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.pendingInstallId]);

  const handlePlacementsChange = (nextList: Placement[]) => {
    if (isPreviewing) return;
    if (pendingPlacement) {
      const nextPending = nextList.find((p) => p.uid === pendingPlacement.uid) ?? null;
      setPendingPlacement(nextPending);
      const nextSaved = nextList.filter((p) => p.uid !== pendingPlacement.uid);
      if (
        nextSaved.length !== s.placements.length ||
        nextSaved.some((p, i) => p !== s.placements[i])
      ) {
        s.setPlacements(nextSaved);
      }
      return;
    }
    s.setPlacements(nextList);
  };

  const handleRotate = (uid: string) => {
    const target = activePlacements.find((p) => p.uid === uid);
    if (!target) return;
    const def = furnitureById(target.furnitureId);
    // For cushion, '회전' toggles between bed and sofa if sofa is placed in the room
    if (def?.kind === "cushion") {
      const host = target.on ? activePlacements.find((p) => p.uid === target.on) : undefined;
      const nextHostId = host?.furnitureId === "sofa" ? "bed" : "sofa";
      if (nextHostId === "sofa" && !placedIds.has("sofa")) {
        flash("방에 소파가 배치되어 있으면 침대와 소파 위치를 전환할 수 있어요!");
        return;
      }
      const next = placeCushionOn(activePlacements, nextHostId, uid);
      if (next && !arePlacementsEqual(activePlacements, next)) {
        handlePlacementsChange(next);
      }
      return;
    }
    const next = rotatePlacement(activePlacements, uid);
    if (arePlacementsEqual(activePlacements, next)) {
      flash("주변 가구 또는 벽과 겹쳐 회전할 수 없어요!");
      return;
    }
    handlePlacementsChange(next);
  };

  const handleRemove = (uid: string) => {
    if (pendingPlacement && pendingPlacement.uid === uid) {
      const def = furnitureById(pendingPlacement.furnitureId);
      setPendingPlacement(null);
      selectPlacement(null);
      flash(`${def?.name ?? "가구"}을(를) 보관함으로 되돌렸어요.`);
      return;
    }
    const next = removePlacement(activePlacements, uid);
    if (arePlacementsEqual(activePlacements, next)) return;
    handlePlacementsChange(next);
    selectPlacement(null);
  };

  /**
   * Restores only the currently selected furniture back to its initial state at the start of decorating mode.
   * - Other furniture changes are preserved.
   * - Newly placed furniture is restored to unplaced state while preserving ownership.
   * - If the initial spot is now blocked by another furniture piece, aborts and displays a notice.
   */
  const handleRestoreInitial = (uid: string) => {
    const target = activePlacements.find((p) => p.uid === uid);
    if (!target) return;
    const def = furnitureById(target.furnitureId);
    const res = restoreFurnitureToInitial(activePlacements, initialPlacements, uid);
    if (!res.ok) {
      if (res.reason === "conflict") {
        flash(res.message);
      }
      return;
    }
    if (pendingPlacement && pendingPlacement.uid === uid && res.removed) {
      setPendingPlacement(null);
      selectPlacement(null);
      flash(`${def?.name ?? "가구"}을(를) 배치 전 상태로 되돌렸어요!`);
      return;
    }
    handlePlacementsChange(res.placements);
    if (res.removed) {
      selectPlacement(null);
      flash(`${def?.name ?? "가구"}을(를) 배치 전 상태로 되돌렸어요!`);
    } else {
      flash(`${def?.name ?? "가구"}을(를) 최초 위치로 되돌렸어요!`);
    }
  };

  const handleSwitchCushionHost = (hostId: "bed" | "sofa", uid: string) => {
    const next = placeCushionOn(activePlacements, hostId, uid);
    if (!next || arePlacementsEqual(activePlacements, next)) return;
    handlePlacementsChange(next);
  };

  const finishDecorating = () => {
    if (pendingPlacement) {
      s.setPlacements(activePlacements);
      setPendingPlacement(null);
    }
    setDecorating(false);
    selectPlacement(null);
    setInvOpen(false);
    setInitialPlacements([]);
  };

  /**
   * Handles clicking a furniture card in the '보유 가구' list:
   * - If already placed in the room (starter 3 or placed purchased item), selects that placed furniture.
   * - If not yet placed, places it into a valid spot and selects it.
   */
  const handleInventoryClick = (id: string) => {
    const existing = findPlacementByFurnitureId(activePlacements, id);
    if (existing) {
      selectPlacement(existing.uid);
      return;
    }
    const def = furnitureById(id);
    if (!def || def.fixed) return;
    const baseList = pendingPlacement ? activePlacements : s.placements;
    if (def.kind === "cushion") {
      const target = placedIds.has("sofa") ? "sofa" : "bed";
      const next = placeCushionOn(baseList, target);
      if (next && !arePlacementsEqual(baseList, next)) {
        if (pendingPlacement) setPendingPlacement(null);
        s.setPlacements(next);
        const placedCushion = findPlacementByFurnitureId(next, "cushion");
        if (placedCushion) selectPlacement(placedCushion.uid);
        flash(`침대·소파용 쿠션을 ${target === "sofa" ? "소파" : "침대"}에 놓았어요!`);
      } else {
        flash(`${def.name}을(를) 놓을 침대나 소파가 없어요.`);
      }
      return;
    }
    const spot = findFreePlacementSpot(baseList, id);
    if (!spot) {
      flash(`${def.name}을(를) 설치할 수 있는 빈 공간이 없어요. 기존 가구를 옮기거나 보관해 주세요!`);
      return;
    }
    if (pendingPlacement) setPendingPlacement(null);
    s.setPlacements([...baseList, spot]);
    selectPlacement(spot.uid);
    flash(`${def.name}을(를) 놓았어요. 드래그해서 옮겨보세요!`);
  };

  const sel = activePlacements.find((p) => p.uid === selected);
  const selDef = sel ? furnitureById(sel.furnitureId) : undefined;
  const selHost = sel?.on ? activePlacements.find((p) => p.uid === sel.on) : undefined;
  const selAtInitial = sel
    ? isFurnitureAtInitialState(activePlacements, initialPlacements, sel.uid)
    : true;

  const popupLayout = useMemo(() => {
    if (!decorating || !sel || !selDef) return null;
    const vw = selectedScreenPos?.viewportW ?? (typeof window !== "undefined" ? window.innerWidth : 1024);
    const vh = selectedScreenPos?.viewportH ?? (typeof window !== "undefined" ? window.innerHeight : 768);
    const rawX = selectedScreenPos && selectedScreenPos.uid === sel.uid ? selectedScreenPos.x : vw / 2;
    const rawBottomY = selectedScreenPos && selectedScreenPos.uid === sel.uid ? selectedScreenPos.bottomY : vh * 0.48;
    const rawTopY = selectedScreenPos && selectedScreenPos.uid === sel.uid ? selectedScreenPos.topY : vh * 0.36;
    const isFixed = isFixedPlacement(sel);
    const popupWidth = isFixed ? 210 : selDef.kind === "cushion" ? 290 : 268;
    const popupHeight = selDef.kind === "cushion" ? 82 : 52;
    return {
      ...computeFloatingPopupPosition({
        x: rawX,
        bottomY: rawBottomY,
        topY: rawTopY,
        viewportW: vw,
        viewportH: vh,
        invOpen,
        popupWidth,
        popupHeight,
      }),
      dragging: !!selectedScreenPos?.dragging,
    };
  }, [decorating, sel, selDef, selectedScreenPos, invOpen]);

  /** Applies an already-owned theme immediately at 0 cost. Strictly blocks unowned themes. */
  const handleApplyOwnedTheme = (t: ThemeId) => {
    if (!isAvailableTheme(t) || !isPersonalThemeOwned(t, s.ownedThemes)) return;
    setPreviewTheme(null);
    if (t === activeThemeId) return;
    if (s.applyPersonalTheme(t)) {
      flash(`${themeById(t).name} 테마로 바꿨어요!`);
    }
  };

  /** Starts free temporary in-memory preview for an unowned theme (works even with 0 tickets). */
  const handleStartPreview = (t: ThemeId) => {
    if (!isAvailableTheme(t) || isPersonalThemeOwned(t, s.ownedThemes)) return;
    setDecorating(false);
    setInvOpen(false);
    selectPlacement(null);
    setPendingPlacement(null);
    setPreviewTheme(t);
    setThemeOpen(false);
  };

  /** Opens purchase confirmation modal for an unowned theme (no state mutated until confirmed). */
  const handleRequestBuyTheme = (t: ThemeId) => {
    if (!isAvailableTheme(t) || isPersonalThemeOwned(t, s.ownedThemes)) return;
    setConfirmThemeId(t);
  };

  /** Confirms theme purchase with rapid-click guard, atomic ticket deduction + unlock + apply. */
  const handleConfirmPurchaseTheme = () => {
    if (!confirmThemeId || purchasingRef.current) return;
    purchasingRef.current = true;
    try {
      const targetId = confirmThemeId;
      const targetDef = themeById(targetId);
      const res = s.purchasePersonalTheme(targetId);
      setConfirmThemeId(null);
      if (res.ok) {
        setPreviewTheme(null);
        flash(`${targetDef.name} 테마를 구매했어요! 바로 적용되었어요 🎉 (🎟️ -${res.spentTickets})`);
      } else if (res.reason === "insufficient_tickets") {
        // Keep previewTheme active if the user was previewing
        setTicketShortage({
          themeName: targetDef.name,
          required: res.required,
          owned: res.owned,
        });
      } else if (res.reason === "already_owned") {
        setPreviewTheme(null);
        s.applyPersonalTheme(targetId);
      }
    } finally {
      purchasingRef.current = false;
    }
  };

  const confirmThemeDef = confirmThemeId && isAvailableTheme(confirmThemeId) ? themeById(confirmThemeId) : null;

  return (
    <div className="relative h-screen overflow-hidden" style={{ background: theme.bg }}>
      <TopBar title={personalRoomTitle} showRewards />
      <FurnitureThumbnailQueueHost />
      <RoomView
        colors={colors}
        placements={activePlacements}
        editable={decorating && !isPreviewing}
        selected={isPreviewing ? null : selected}
        placingUid={isPreviewing ? null : (pendingPlacement?.uid ?? null)}
        onSelect={selectPlacement}
        onPlacementsChange={handlePlacementsChange}
        onSelectedScreenPos={setSelectedScreenPos}
        onDiaryClick={() => nav({ to: "/calendar" })}
        onDoorClick={() => setDoor(true)}
        showCharacter
      />

      {isPreviewing && previewThemeId && (
        <div className="absolute left-1/2 top-20 z-30 flex -translate-x-1/2 flex-wrap items-center justify-center gap-2 rounded-full border-2 border-border bg-butter/95 px-4 py-2 text-sm shadow-soft backdrop-blur-sm">
          <span className="font-display">
            👀 {themeById(previewThemeId).emoji} {themeById(previewThemeId).name} 테마 무료 미리보기 중
          </span>
          <button
            type="button"
            onClick={() => handleRequestBuyTheme(previewThemeId)}
            className="rounded-full bg-primary px-3 py-1 font-display text-xs text-primary-foreground transition hover:opacity-95"
          >
            🎟️ 구매하기 ({themeById(previewThemeId).ticketCost}장)
          </button>
          <button
            type="button"
            onClick={() => setPreviewTheme(null)}
            className="rounded-full bg-card px-3 py-1 font-display text-xs text-foreground transition hover:bg-pink"
          >
            미리보기 종료
          </button>
        </div>
      )}

      {decorating && (
        <div className="absolute right-6 top-24 z-20 rounded-full bg-butter px-4 py-2 text-sm shadow-soft">
          🛠️ 가구 꾸미기 모드
        </div>
      )}

      {/* Compact horizontal floating action popup anchored to the selected furniture */}
      {decorating && sel && selDef && popupLayout && (
        <div
          style={{
            left: `${popupLayout.left}px`,
            top: `${popupLayout.top}px`,
          }}
          className={`fixed z-30 -translate-x-1/2 rounded-full border border-border bg-card/95 px-3 py-1.5 shadow-soft backdrop-blur-sm transition-opacity duration-100 ${
            popupLayout.dragging
              ? "pointer-events-none opacity-60"
              : "pointer-events-auto opacity-100"
          }`}
        >
          {selDef.kind === "cushion" && (
            <div className="mb-1 flex items-center justify-center gap-1 border-b border-border/60 pb-1">
              <button
                type="button"
                onClick={() => handleSwitchCushionHost("bed", sel.uid)}
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-display transition ${
                  selHost?.furnitureId === "bed"
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted text-foreground hover:bg-pink"
                }`}
              >
                🛏️ 침대
              </button>
              <button
                type="button"
                disabled={!placedIds.has("sofa")}
                title={placedIds.has("sofa") ? undefined : "방에 소파가 배치되어 있어야 해요"}
                onClick={() => handleSwitchCushionHost("sofa", sel.uid)}
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-display transition disabled:opacity-40 ${
                  selHost?.furnitureId === "sofa"
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted text-foreground hover:bg-pink"
                }`}
              >
                🛋️ 소파
              </button>
            </div>
          )}
          <div className="flex items-center gap-1.5 whitespace-nowrap">
            <span className="px-1.5 font-display text-xs text-muted-foreground">
              {selDef.name}
            </span>
            <div className="h-3.5 w-px bg-border" />
            <button
              type="button"
              onClick={() => handleRotate(sel.uid)}
              className="rounded-full bg-cream px-3 py-1 font-display text-xs text-foreground transition hover:bg-butter"
            >
              ↻ 회전
            </button>
            <button
              type="button"
              disabled={selAtInitial}
              onClick={() => handleRestoreInitial(sel.uid)}
              className="rounded-full bg-butter px-3 py-1 font-display text-xs text-foreground transition hover:bg-pink disabled:bg-muted disabled:text-muted-foreground disabled:opacity-50"
            >
              ↶ 되돌리기
            </button>
            {!isFixedPlacement(sel) && (
              <button
                type="button"
                onClick={() => handleRemove(sel.uid)}
                className="rounded-full bg-pink/80 px-3 py-1 font-display text-xs text-foreground transition hover:bg-pink"
              >
                보관
              </button>
            )}
          </div>
        </div>
      )}

      {msg && <div className="absolute left-1/2 top-24 z-30 -translate-x-1/2 rounded-full bg-foreground px-5 py-2 text-sm text-background animate-float-up">{msg}</div>}

      {/* furniture menu (closed on entry) */}
      <div className="absolute bottom-6 left-1/2 z-20 -translate-x-1/2 flex flex-col items-center gap-3">
        {themeOpen && !decorating && (
          <div className="animate-float-up w-[min(42rem,92vw)] rounded-3xl bg-card p-4 shadow-soft">
            <div className="mb-3 flex items-center justify-between">
              <span className="font-display">🎨 테마 <span className="text-sm text-muted-foreground">· 보유 🎟️ {s.tickets}장</span></span>
              <button type="button" onClick={() => setThemeOpen(false)} className="rounded-full px-3 py-1 text-sm hover:bg-muted" aria-label="닫기">✕</button>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              {THEMES.map((t) => {
                const own = isPersonalThemeOwned(t.id, s.ownedThemes);
                const isApplied = activeThemeId === t.id && !isPreviewing;
                const isCurPreview = previewThemeId === t.id;
                return (
                  <div
                    key={t.id}
                    className={`flex flex-col items-center gap-1.5 rounded-2xl border-2 p-3 text-center text-sm transition ${
                      isApplied
                        ? "border-primary bg-primary/10"
                        : isCurPreview
                          ? "border-butter bg-butter/40"
                          : "border-transparent bg-muted/75"
                    }`}
                  >
                    <div className="relative flex items-center justify-center">
                      <span className="text-2xl">{t.emoji}</span>
                      {!own && (
                        <span
                          aria-label="잠금"
                          className="absolute -right-4 -top-1 text-xs"
                        >
                          🔒
                        </span>
                      )}
                    </div>
                    <span className="font-display text-sm text-foreground">{t.name}</span>
                    {own ? (
                      <>
                        <span className="text-[11px] text-muted-foreground">
                          {isApplied ? "적용 중" : t.id === "basic" ? "무료 보유" : "보유"}
                        </span>
                        <button
                          type="button"
                          disabled={isApplied}
                          onClick={() => handleApplyOwnedTheme(t.id)}
                          className={`mt-auto w-full rounded-xl py-1.5 font-display text-xs transition ${
                            isApplied
                              ? "bg-primary text-primary-foreground opacity-90"
                              : "bg-card text-foreground shadow-sm hover:bg-pink"
                          }`}
                        >
                          {isApplied ? "적용 중 ✓" : "적용"}
                        </button>
                      </>
                    ) : (
                      <>
                        <span className="text-[11px] text-muted-foreground">
                          🎟️ 테마권 {t.ticketCost}장
                        </span>
                        <div className="mt-auto flex w-full flex-col gap-1">
                          <button
                            type="button"
                            onClick={() => handleStartPreview(t.id)}
                            className={`w-full rounded-xl py-1 font-display text-[11px] transition ${
                              isCurPreview
                                ? "bg-butter text-foreground"
                                : "bg-card text-foreground shadow-sm hover:bg-butter"
                            }`}
                          >
                            {isCurPreview ? "미리보기 중" : "무료 미리보기"}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRequestBuyTheme(t.id)}
                            className="w-full rounded-xl bg-primary py-1 font-display text-[11px] text-primary-foreground transition hover:opacity-95"
                          >
                            테마 구매
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
            {!isPreviewing && activeThemeId === "basic" && (
              <div className="mt-4 flex items-center justify-center gap-3 border-t border-border pt-3">
                <span className="text-sm text-muted-foreground">방 색상</span>
                {ROOM_COLORS.map((r) => (
                  <button key={r.id} type="button" title={r.name} onClick={() => s.setBasicRoomColor(r.id)}
                    className={`h-7 w-7 rounded-full border-2 ${s.basicRoomColor === r.id ? "border-primary scale-110" : "border-border"}`}
                    style={{ background: r.wall }} />
                ))}
              </div>
            )}
          </div>
        )}
        {decorating && invOpen && (
          <div className="animate-float-up w-[min(48rem,90vw)] rounded-3xl bg-card p-4 shadow-soft">
            <div className="mb-3 flex justify-center gap-2">
              <span className="rounded-full bg-primary px-4 py-1.5 text-sm text-primary-foreground">🧺 보유 가구 ({s.owned.length})</span>
              <Link to="/shop" className="rounded-full bg-muted px-4 py-1.5 text-sm transition hover:bg-butter">🛍️ 가구 상점</Link>
            </div>
            <div className="flex max-h-60 flex-wrap justify-center gap-2 overflow-y-auto p-1">
              {s.owned.map((id) => {
                const f = furnitureById(id);
                if (!f) return null;
                const placed = placedIds.has(id);
                const isSelected = sel?.furnitureId === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => handleInventoryClick(id)}
                    className={`flex w-24 flex-col items-center gap-1 rounded-2xl border-2 p-2 text-xs transition ${
                      isSelected
                        ? "border-[#5DAE78] bg-[#E8F5E9] shadow-sm ring-2 ring-[#BDD3B1]/60"
                        : "border-transparent bg-muted hover:border-border hover:bg-pink/50"
                    }`}
                  >
                    <FurnitureThumbnail furnitureId={id} name={f.name} emoji={f.emoji} size="sm" />
                    <span className="line-clamp-1 break-keep font-display text-xs text-foreground">
                      {f.name}
                    </span>
                    <div className="flex flex-wrap items-center justify-center gap-1">
                      {f.limited && <span className="rounded-full bg-butter px-1.5 text-[10px]">한정</span>}
                      {f.fixed && <span className="rounded-full bg-cream px-1.5 text-[10px]">기본</span>}
                    </div>
                    <span
                      className={`text-[10px] ${
                        isSelected
                          ? "font-medium text-[#3B8754]"
                          : "text-muted-foreground"
                      }`}
                    >
                      {isSelected
                        ? "선택됨 ✓"
                        : f.fixed
                          ? "기본 배치됨"
                          : placed
                            ? "배치됨"
                            : f.kind === "cushion"
                              ? "침대·소파 배치"
                              : f.kind === "top"
                                ? "위에 올리기 가능"
                                : "놓기"}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
        <div className="flex flex-wrap justify-center gap-2">
          {decorating ? (
            <>
              <Btn variant="soft" onClick={() => setInvOpen((v) => !v)}>{invOpen ? "목록 닫기" : "🧺 보유 가구"}</Btn>
              <Btn onClick={finishDecorating}>✓ 꾸미기 완료</Btn>
            </>
          ) : (
            <>
              <Btn variant="soft" onClick={() => setThemeOpen((v) => !v)}>🎨 테마</Btn>
              <Btn disabled={isPreviewing} onClick={() => startDecorating(true)}>🪑 가구 꾸미기</Btn>
            </>
          )}
          <Btn variant="soft" onClick={() => nav({ to: "/character" })}>👤 캐릭터 꾸미기</Btn>
        </div>
      </div>

      <Modal open={door} onClose={() => setDoor(false)}>
        <h2 className="mb-5 text-center font-display text-2xl">어디로 갈까요?</h2>
        <div className="flex flex-col gap-4">
          <button onClick={() => nav({ to: "/basic-room" })} className="rounded-3xl bg-cream p-6 text-left transition hover:-translate-y-1">
            <div className="font-display text-2xl">🏠 기본룸</div>
            <div className="text-sm text-muted-foreground">처음 방으로 돌아가기</div>
          </button>
          <button onClick={() => nav({ to: "/shared-room" })} className="rounded-3xl bg-mint p-6 text-left transition hover:-translate-y-1">
            <div className="font-display text-2xl">👯 공유룸</div>
            <div className="text-sm text-muted-foreground">현재 속해있는 공유룸 목록 보기</div>
          </button>
        </div>
      </Modal>

      {/* Theme Purchase Confirmation Modal */}
      {confirmThemeDef && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/35 p-4 backdrop-blur-sm"
          onClick={() => setConfirmThemeId(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="theme-purchase-confirm-title"
            className="flex w-full max-w-sm flex-col items-center rounded-3xl border border-border bg-cream p-6 text-center shadow-soft animate-pop"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-2 flex h-14 w-14 items-center justify-center rounded-full bg-card text-3xl shadow-soft">
              {confirmThemeDef.emoji}
            </div>
            <h3 id="theme-purchase-confirm-title" className="font-display text-xl text-foreground">
              {confirmThemeDef.name} 테마를 구매할까요?
            </h3>
            <div className="mt-3 w-full space-y-2 rounded-2xl bg-card p-4 text-sm shadow-soft">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">구매 비용</span>
                <span className="font-display text-foreground">🎟️ 테마권 {confirmThemeDef.ticketCost}장</span>
              </div>
              <div className="flex items-center justify-between border-t border-border pt-2">
                <span className="text-muted-foreground">보유 테마권</span>
                <span className={`font-display ${s.tickets >= confirmThemeDef.ticketCost ? "text-foreground" : "text-rose-500"}`}>
                  🎟️ {s.tickets}장
                </span>
              </div>
            </div>
            <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
              한 번 구매한 테마는 언제든 자유롭게 사용할 수 있어요!
            </p>
            <div className="mt-5 flex w-full gap-2">
              <button
                type="button"
                onClick={() => setConfirmThemeId(null)}
                className="flex-1 rounded-2xl bg-muted py-3 font-display text-sm text-foreground transition hover:bg-pink"
              >
                취소
              </button>
              <button
                type="button"
                onClick={handleConfirmPurchaseTheme}
                className="flex-1 rounded-2xl bg-primary py-3 font-display text-sm text-primary-foreground transition hover:opacity-95"
              >
                구매하기
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Ticket Shortage Notice Modal (preserves active preview state) */}
      {ticketShortage && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-foreground/35 p-4 backdrop-blur-sm"
          onClick={() => setTicketShortage(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="ticket-shortage-title"
            className="flex w-full max-w-sm flex-col items-center rounded-3xl border border-border bg-cream p-6 text-center shadow-soft animate-pop"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-2 flex h-14 w-14 items-center justify-center rounded-full bg-card text-3xl shadow-soft">
              🎟️
            </div>
            <h3 id="ticket-shortage-title" className="font-display text-xl text-foreground">
              테마권이 부족해요!
            </h3>
            <p className="mt-1.5 text-sm text-muted-foreground">
              {ticketShortage.themeName} 테마를 구매하기 위한 테마권이 부족해요.
            </p>
            <div className="mt-4 w-full space-y-2 rounded-2xl bg-card p-4 text-sm shadow-soft">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">필요한 테마권</span>
                <span className="font-display text-foreground">{ticketShortage.required}장</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">보유 테마권</span>
                <span className="font-display text-foreground">{ticketShortage.owned}장</span>
              </div>
              <div className="flex items-center justify-between border-t border-border pt-2">
                <span className="text-muted-foreground">부족한 테마권</span>
                <span className="font-display text-rose-500">{Math.max(0, ticketShortage.required - ticketShortage.owned)}장</span>
              </div>
            </div>
            <p className="mt-3 text-xs text-muted-foreground">
              일기를 꾸준히 작성하면 누적 일수 보상으로 테마권을 받을 수 있어요!
            </p>
            <button
              type="button"
              onClick={() => setTicketShortage(null)}
              className="mt-4 w-full rounded-2xl bg-primary py-3 font-display text-sm text-primary-foreground transition hover:opacity-95"
            >
              확인
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
