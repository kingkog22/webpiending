import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { BadgeSync } from "@/components/BadgeSync";
import { ChatPanel } from "@/components/chat/ChatPanel";
import type { MemberMotion } from "@/components/room/Room3D";
import { RoomView } from "@/components/room/RoomView";
import { Btn, Modal, TopBar } from "@/components/ui-kit";
import { authClient } from "@/lib/auth/client";
import { ROOM_COLORS, SHARED_SHOP_FURNITURE, furnitureById } from "@/lib/catalog";
import { findFreeSpot, removePlacement, rotatePlacement } from "@/lib/placement";
import {
  SHARED_ATTENDANCE_CLOVERS,
  SHARED_DEFAULT_COLOR,
  SHARED_MAX_MEMBERS,
  SHARED_ROOM_NAME_MAX,
  boundsForLevel,
  canExpand,
  countPlaced,
  isValidSharedRoomName,
  levelDef,
  levelOf,
  permsOf,
  sharedAvailableFurniture,
  sharedLimitOf,
  validateSharedPlacements,
} from "@/lib/sharedRoom";
import {
  sharedRoomClient,
  syncSharedRoomsWithSession,
  type SharedRoomActiveLock,
  type SharedRoomLiveMotion,
  type SharedRoomLiveSessionHandle,
} from "@/lib/sharedRoom/client";
import { ME, sharedStateOf, useMyLook, useStore, type Member, type Placement } from "@/lib/store";

export const Route = createFileRoute("/shared-room/$id")({
  head: () => ({
    meta: [
      { title: "공유룸 — 웹피엔딩" },
      { name: "description", content: "친구들과 함께 있는 작은 방." },
      { property: "og:title", content: "공유룸 — 웹피엔딩" },
      { property: "og:description", content: "친구들과 함께 있는 작은 방." },
    ],
  }),
  component: SharedRoomPage,
});

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function SharedRoomPage() {
  const { id } = Route.useParams();
  const nav = useNavigate();
  const room = useStore((s) => s.sharedRooms.find((r) => r.id === id));
  const st = useStore((s) => sharedStateOf(s, id));
  const roomPerms = useStore((s) => s.sharedPerms?.[id]);
  const sharedRoomOwnerId = useStore((s) => s.sharedRoomOwnerId);
  const move = useStore((s) => s.moveMember);
  const leave = useStore((s) => s.leaveRoom);
  const transferHost = useStore((s) => s.transferSharedRoomHost);
  const renameRoom = useStore((s) => s.renameSharedRoom);
  const deleteRoom = useStore((s) => s.deleteSharedRoom);
  const claimAttendance = useStore((s) => s.claimSharedRoomAttendance);
  const buySharedFurniture = useStore((s) => s.sharedBuyFurniture);
  const setPlacements = useStore((s) => s.sharedSetPlacements);
  const setColor = useStore((s) => s.sharedSetColor);
  const setPerms = useStore((s) => s.setMemberPerms);
  const expand = useStore((s) => s.sharedExpand);

  const isRemoteRoom = Boolean(sharedRoomClient.connected && sharedRoomOwnerId && UUID_RE.test(id));

  const [expandOpen, setExpandOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [door, setDoor] = useState(false);
  const [decorating, setDecorating] = useState(false);
  const [draftPlacements, setDraftPlacements] = useState<Placement[] | null>(null);
  const [draftColor, setDraftColor] = useState<string | null>(null);
  const [lockToken, setLockToken] = useState<string | null>(null);
  const [expectedRevision, setExpectedRevision] = useState<number | null>(null);
  const [activeLock, setActiveLock] = useState<SharedRoomActiveLock | null>(null);
  const [savingLayout, setSavingLayout] = useState(false);

  const [onlineIds, setOnlineIds] = useState<string[]>([ME.id]);
  const [liveMotions, setLiveMotions] = useState<Record<string, SharedRoomLiveMotion>>({});
  const liveSessionRef = useRef<SharedRoomLiveSessionHandle | null>(null);

  const [selected, setSelected] = useState<string | null>(null);
  const [invOpen, setInvOpen] = useState(false);
  const [permOpen, setPermOpen] = useState(false);
  const [shopOpen, setShopOpen] = useState(false);
  const [manageOpen, setManageOpen] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [transferTarget, setTransferTarget] = useState<{ id: string; name: string } | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [deleteConfirmDraft, setDeleteConfirmDraft] = useState("");
  const [manageErr, setManageErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const attendanceCheckedRef = useRef<string | null>(null);
  const lockTokenRef = useRef<string | null>(null);
  lockTokenRef.current = lockToken;
  const decoratingRef = useRef<boolean>(false);
  decoratingRef.current = decorating;

  const flash = (m: string) => {
    setMsg(m);
    setTimeout(() => setMsg(null), 2600);
  };

  useEffect(() => {
    if (room || !sharedRoomClient.connected || !authClient.connected) return;
    void authClient.getSession().then((u) => {
      if (u?.id) {
        void syncSharedRoomsWithSession(u.id);
      }
    });
  }, [room]);

  useEffect(() => {
    if (!room) return;
    if (!room.members.some((m) => m.id === ME.id)) return;
    if (attendanceCheckedRef.current !== room.id) {
      attendanceCheckedRef.current = room.id;
      const granted = claimAttendance(room.id);
      if (granted > 0) {
        flash(`🍀 오늘 첫 방문 출석 보상으로 공유 클로버 +${SHARED_ATTENDANCE_CLOVERS}개가 적립되었어요!`);
      }
      return;
    }
    if (isRemoteRoom) {
      void sharedRoomClient.claimAttendance(room.id);
    }
  }, [room, isRemoteRoom, claimAttendance]);

  // Realtime DB sync for room state, members, and layout lock
  useEffect(() => {
    if (!isRemoteRoom) return;
    const unsubscribe = sharedRoomClient.subscribeRoomRealtime(id, {
      onLockChanged: (lock) => {
        setActiveLock(lock);
      },
      onRoomDeleted: () => {
        flash("방장이 공유룸을 삭제했어요.");
        void nav({ to: "/shared-room" });
      },
    });
    return () => {
      unsubscribe();
    };
  }, [isRemoteRoom, id, nav]);

  // 20-second heartbeat while holding the edit lock
  useEffect(() => {
    if (!decorating || !isRemoteRoom || !lockToken) return;
    const timer = window.setInterval(() => {
      void sharedRoomClient.heartbeatEditLock(id, lockToken).then((res) => {
        if (res.ok && !res.data.ok) {
          setDecorating(false);
          setDraftPlacements(null);
          setDraftColor(null);
          setLockToken(null);
          setExpectedRevision(null);
          setSelected(null);
          setInvOpen(false);
          flash("편집 잠금이 만료되어 꾸미기 모드가 종료되었어요.");
        }
      });
    }, 20_000);
    return () => window.clearInterval(timer);
  }, [decorating, isRemoteRoom, id, lockToken]);

  // Release lock on unmount / page unload
  useEffect(() => {
    const handleUnload = () => {
      if (isRemoteRoom && decoratingRef.current) {
        void sharedRoomClient.releaseEditLock(id, lockTokenRef.current ?? undefined);
      }
    };
    window.addEventListener("beforeunload", handleUnload);
    return () => {
      window.removeEventListener("beforeunload", handleUnload);
      handleUnload();
    };
  }, [isRemoteRoom, id]);

  // If decorate permission is revoked while editing, immediately discard draft and release lock
  const my = permsOf(room, roomPerms, ME.id);
  useEffect(() => {
    if (decorating && !my.decorate) {
      setDecorating(false);
      setDraftPlacements(null);
      setDraftColor(null);
      setSelected(null);
      setInvOpen(false);
      if (isRemoteRoom) {
        const tok = lockTokenRef.current ?? undefined;
        setLockToken(null);
        setExpectedRevision(null);
        void sharedRoomClient.releaseEditLock(id, tok);
      }
      flash("꾸미기 권한이 회수되어 편집 모드가 취소되었어요.");
    }
  }, [decorating, my.decorate, isRemoteRoom, id]);

  // 3D Presence & Broadcast live session
  const myLook = useMyLook();
  const characterLooks = useStore((s) => s.characterLooks);
  const myMember = room?.members.find((m) => m.id === ME.id);
  const myName = myMember?.name ?? ME.name;
  const myColor = myMember?.color ?? ME.color;
  const myStartX = typeof myMember?.x === "number" && Number.isFinite(myMember.x) ? myMember.x : 0;
  const myStartZ = typeof myMember?.z === "number" && Number.isFinite(myMember.z) ? myMember.z : 0.8;

  useEffect(() => {
    if (!isRemoteRoom || !room) return;
    const handle = sharedRoomClient.joinLiveSession(
      id,
      { name: myName, color: myColor, x: myStartX, z: myStartZ, look: myLook, subPage: "room" },
      {
        onOnlineUsersChange: (ids) => {
          setOnlineIds(ids);
        },
        onMemberMotion: (motion) => {
          setOnlineIds((prev) => (prev.includes(motion.userId) ? prev : [...prev, motion.userId]));
          setLiveMotions((prev) => ({
            ...prev,
            [motion.userId]: motion,
          }));
        },
      },
    );
    liveSessionRef.current = handle;
    return () => {
      liveSessionRef.current = null;
      handle.unsubscribe();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRemoteRoom, id, myName, myColor]);

  useEffect(() => {
    liveSessionRef.current?.updateMyLook?.(myLook);
  }, [myLook]);

  const visibleMembers = useMemo<Member[]>(() => {
    if (!room) return [];
    if (!isRemoteRoom) return room.members;
    const onlineSet = new Set(onlineIds);
    return room.members
      .filter((m) => m.id === ME.id || onlineSet.has(m.id))
      .map((m) => {
        if (m.id === ME.id) return { ...m, look: myLook };
        const live = liveMotions[m.id];
        const resolvedLook = live?.look ?? m.look ?? characterLooks?.[m.id];
        if (!live) {
          return {
            ...m,
            ...(resolvedLook ? { look: resolvedLook } : {}),
          };
        }
        return {
          ...m,
          x: Number.isFinite(live.x) ? live.x : m.x,
          ...(typeof live.y === "number" && Number.isFinite(live.y) ? { y: live.y } : { y: 0 }),
          z: Number.isFinite(live.z) ? live.z : m.z,
          ...(typeof live.rot === "number" && Number.isFinite(live.rot) ? { rot: live.rot } : {}),
          ...(typeof live.rotationY === "number" && Number.isFinite(live.rotationY)
            ? { rotationY: live.rotationY }
            : {}),
          ...(live.pose !== undefined ? { pose: live.pose } : {}),
          ...(live.activity !== undefined ? { activity: live.activity } : {}),
          seatUid: live.seatUid ?? null,
          furnitureId: live.furnitureId ?? null,
          seatIndex: live.seatIndex ?? null,
          ...(resolvedLook ? { look: resolvedLook } : {}),
          ...(live.subPage !== undefined ? { subPage: live.subPage } : {}),
        };
      });
  }, [room, isRemoteRoom, onlineIds, liveMotions, myLook, characterLooks]);

  if (!room)
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3">
        <TopBar hideWallet />
        <p>공유룸을 찾을 수 없어요.</p>
        <Link to="/shared-room" className="underline">목록으로</Link>
      </div>
    );

  const host = room.members.find((m) => m.id === room.hostId);
  const isHost = room.hostId === ME.id;
  const activePlacements = decorating && draftPlacements ? draftPlacements : st.placements;
  const activeColorId = (decorating && draftColor ? draftColor : st.color) ?? SHARED_DEFAULT_COLOR;
  const colors = ROOM_COLORS.find((c) => c.id === activeColorId) ?? ROOM_COLORS.find((c) => c.id === SHARED_DEFAULT_COLOR)!;
  const available = sharedAvailableFurniture(st);
  const level = levelOf(st);
  const exp = canExpand(room, st, ME.id);
  const nextDef = level < 3 ? levelDef((level + 1) as 2 | 3) : null;
  const NO_PERM = "꾸미기 권한이 필요해요";
  const otherEditorName =
    activeLock && activeLock.editorUserId !== ME.id && Date.parse(activeLock.expiresAt) > Date.now()
      ? activeLock.editorName
      : null;
  const sel = activePlacements.find((p) => p.uid === selected);

  const updateDraftPlacements = (next: Placement[]) => {
    if (!my.decorate) return flash(NO_PERM);
    const tempState = { ...st, placements: activePlacements };
    if (!validateSharedPlacements(tempState, next)) {
      flash("더 놓을 수 없는 가구예요.");
      return;
    }
    setDraftPlacements(next);
  };

  const handleEnterDecorate = async () => {
    if (!my.decorate) return flash(NO_PERM);
    if (otherEditorName) {
      return flash(`${otherEditorName}님이 가구를 꾸미는 중이에요`);
    }
    if (isRemoteRoom) {
      const res = await sharedRoomClient.acquireEditLock(room.id);
      if (!res.ok) return flash(res.message);
      if (!res.data.acquired) {
        setActiveLock({
          roomId: room.id,
          editorUserId: res.data.editorUserId,
          editorName: res.data.editorName || "다른 멤버",
          expiresAt: res.data.expiresAt,
        });
        return flash(`${res.data.editorName || "다른 멤버"}님이 가구를 꾸미는 중이에요`);
      }
      setLockToken(res.data.lockToken ?? null);
      setExpectedRevision(res.data.layoutRevision ?? st.layoutRevision ?? 1);
    }
    setDraftPlacements(st.placements.map((p) => ({ ...p })));
    setDraftColor(st.color ?? SHARED_DEFAULT_COLOR);
    setDecorating(true);
    setInvOpen(true);
  };

  const handleCancelDecorate = async () => {
    setDecorating(false);
    setDraftPlacements(null);
    setDraftColor(null);
    setSelected(null);
    setInvOpen(false);
    if (isRemoteRoom) {
      const tok = lockToken ?? undefined;
      setLockToken(null);
      setExpectedRevision(null);
      await sharedRoomClient.releaseEditLock(room.id, tok);
    }
    flash("꾸미기를 취소했어요.");
  };

  const handleSaveDecorate = async () => {
    if (!my.decorate) return flash(NO_PERM);
    const finalPlacements = draftPlacements ?? st.placements;
    const finalColor = draftColor ?? st.color ?? SHARED_DEFAULT_COLOR;

    if (isRemoteRoom) {
      setSavingLayout(true);
      const res = await sharedRoomClient.saveLayout(
        room.id,
        finalPlacements,
        finalColor,
        lockToken,
        expectedRevision ?? st.layoutRevision ?? null,
      );
      setSavingLayout(false);
      if (!res.ok) {
        flash(res.message);
        return;
      }
      setPlacements(room.id, finalPlacements);
      setColor(room.id, finalColor);
      setDecorating(false);
      setDraftPlacements(null);
      setDraftColor(null);
      setLockToken(null);
      setExpectedRevision(null);
      setSelected(null);
      setInvOpen(false);
      setActiveLock(null);
      flash("가구 배치를 저장했어요!");
      return;
    }

    if (!setPlacements(room.id, finalPlacements)) {
      flash("더 놓을 수 없는 가구예요.");
      return;
    }
    setColor(room.id, finalColor);
    setDecorating(false);
    setDraftPlacements(null);
    setDraftColor(null);
    setSelected(null);
    setInvOpen(false);
    flash("가구 배치를 저장했어요!");
  };

  const handleMemberMove = (mid: string, x: number, z: number, motion?: MemberMotion) => {
    const safeX = Number.isFinite(x) ? x : myStartX;
    const safeZ = Number.isFinite(z) ? z : myStartZ;
    if (!motion || motion.activity !== "walk") {
      move(room.id, mid, safeX, safeZ);
    }
    if (mid === ME.id && liveSessionRef.current) {
      const act =
        motion?.activity ??
        (motion?.pose === "walk"
          ? "walk"
          : motion?.pose === "sit" || motion?.pose === "lie"
            ? "sit"
            : "idle");
      const isGround = act === "idle" || act === "walk" || !motion?.pose || motion.pose === "idle" || motion.pose === "walk";
      const safeY = !isGround && typeof motion?.y === "number" && Number.isFinite(motion.y) && motion.y >= 0 ? motion.y : 0;
      const safeRot =
        typeof motion?.rotationY === "number" && Number.isFinite(motion.rotationY)
          ? motion.rotationY
          : typeof motion?.rot === "number" && Number.isFinite(motion.rot)
            ? motion.rot
            : 0;
      liveSessionRef.current.broadcastMotion({
        x: safeX,
        y: safeY,
        z: safeZ,
        rot: safeRot,
        rotationY: safeRot,
        pose: isGround ? (act === "walk" ? "walk" : "idle") : (motion?.pose ?? "idle"),
        activity: act,
        seatUid: isGround ? null : (motion?.seatUid ?? null),
        furnitureId: isGround ? null : (motion?.furnitureId ?? null),
        seatIndex: isGround ? null : (motion?.seatIndex ?? null),
        look: myLook,
        subPage: "room",
      });
    }
  };

  const handleSeatBusy = (furnitureId: string, occupierName?: string) => {
    const fName = furnitureById(furnitureId)?.name ?? "이 가구";
    flash(`${occupierName ?? "다른 멤버"}님이 이미 ${fName}을(를) 이용 중이에요.`);
  };

  const handleOpenManage = () => {
    setRenameDraft(room.name);
    setDeleteConfirmDraft("");
    setManageErr(null);
    setManageOpen(true);
  };

  const handleRenameSubmit = () => {
    const trimmed = renameDraft.trim();
    if (!isValidSharedRoomName(trimmed)) {
      setManageErr(`공유룸 이름은 1~${SHARED_ROOM_NAME_MAX}자로 입력해 주세요.`);
      return;
    }
    if (renameRoom(room.id, trimmed)) {
      setManageOpen(false);
      flash("공유룸 이름을 변경했어요.");
    } else {
      setManageErr("공유룸 이름을 변경할 수 없어요.");
    }
  };

  const handleDeleteRoomSubmit = () => {
    if (deleteConfirmDraft.trim() !== room.name) {
      setManageErr("현재 공유룸 이름을 정확히 입력해 주세요.");
      return;
    }
    if (deleteRoom(room.id, deleteConfirmDraft.trim())) {
      setManageOpen(false);
      void nav({ to: "/shared-room" });
    } else {
      setManageErr("공유룸을 삭제할 수 없어요.");
    }
  };

  const handleLeaveClick = () => {
    if (isHost && room.members.length > 1) {
      flash("방장을 다른 멤버에게 위임한 뒤에 나갈 수 있어요.");
      setPermOpen(true);
      return;
    }
    setLeaveOpen(true);
  };

  const handleConfirmLeave = () => {
    if (leave(room.id)) {
      setLeaveOpen(false);
      void nav({ to: "/shared-room" });
    } else {
      setLeaveOpen(false);
      flash("방장을 다른 멤버에게 위임한 뒤에 나갈 수 있어요.");
    }
  };

  const handleConfirmTransferHost = () => {
    if (!transferTarget) return;
    if (transferHost(room.id, transferTarget.id)) {
      flash(`${transferTarget.name}님에게 방장을 위임했어요.`);
      setTransferTarget(null);
    } else {
      setTransferTarget(null);
      flash("방장을 위임할 수 없어요.");
    }
  };

  return (
    <div className="relative h-screen bg-mint/40">
      <TopBar wallet={{ clovers: st.clovers, tickets: st.tickets, hideTickets: true }} />
      <div className="absolute left-1/2 top-20 z-20 -translate-x-1/2 text-center">
        <div className="font-display text-2xl">{room.name}</div>
        {otherEditorName && (
          <div className="mt-1 inline-block rounded-full bg-butter px-3 py-0.5 text-xs font-display shadow-soft">
            🛠️ {otherEditorName}님이 가구를 꾸미는 중이에요
          </div>
        )}
      </div>
      <RoomView
        colors={colors}
        placements={activePlacements}
        editable={decorating}
        selected={selected}
        onSelect={setSelected}
        onPlacementsChange={updateDraftPlacements}
        members={visibleMembers}
        myId={ME.id}
        hostId={room.hostId}
        onMemberMove={handleMemberMove}
        onSeatBusy={handleSeatBusy}
        onDoorClick={() => setDoor(true)}
        bounds={boundsForLevel(level)}
      />
      <aside className="absolute left-3 right-3 top-32 z-20 max-h-[24vh] overflow-y-auto md:left-6 md:right-auto md:top-36 md:max-h-[calc(100vh-15rem)] md:w-56 rounded-3xl bg-card p-4 shadow-soft">
        <div className="font-display text-sm text-muted-foreground">초대 코드</div>
        <button
          onClick={() => { navigator.clipboard?.writeText(room.code); setCopied(true); setTimeout(() => setCopied(false), 1500); }}
          className="mt-1 flex w-full items-center justify-between rounded-2xl bg-muted px-3 py-2 font-display tracking-[0.2em] hover:bg-pink"
          aria-label="초대 코드 복사"
        >
          {room.code} <span className="text-xs tracking-normal text-muted-foreground">{copied ? "복사됨!" : "📋 복사"}</span>
        </button>
        <div className="mt-4 font-display">참여자 {room.members.length}/{SHARED_MAX_MEMBERS}명</div>
        <ul className="mt-2 space-y-1.5 text-sm">
          {room.members.map((m) => {
            const isOnline = !isRemoteRoom || m.id === ME.id || onlineIds.includes(m.id);
            return (
              <li key={m.id} className="flex items-center gap-2">
                <span className="relative h-4 w-4 rounded-full" style={{ background: m.color }}>
                  {isOnline && (
                    <span className="absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full bg-emerald-500 ring-1 ring-card" title="접속 중" />
                  )}
                </span>
                <span className={isOnline ? "" : "text-muted-foreground"}>
                  {m.name}{m.id === ME.id && " (나)"}{m.id === host?.id && " 👑"}
                </span>
              </li>
            );
          })}
        </ul>
        <Link to="/shared-room/$id/diary" params={{ id: room.id }} className="mt-3 block rounded-2xl bg-butter px-3 py-2 text-center font-display text-sm transition hover:-translate-y-0.5">📔 공유룸 일기·캘린더</Link>
        <Link to="/shared-room/$id/memories" params={{ id: room.id }} className="mt-2 block rounded-2xl bg-mint px-3 py-2 text-center font-display text-sm transition hover:-translate-y-0.5">🌟 우리의 추억</Link>
        <button onClick={() => setShopOpen(true)} className="mt-2 w-full rounded-2xl bg-pink px-3 py-2 font-display text-sm transition hover:-translate-y-0.5">
          🛒 공유룸 가구 상점
        </button>
        <BadgeSync roomId={room.id} />

        <div className="mt-4 rounded-2xl bg-butter/60 p-3 text-xs" aria-label="방 확장">
          <div className="font-display text-sm">🏡 Lv.{level} {levelDef(level).name}</div>
          <div className="mt-1">현재 멤버 {room.members.length}명</div>
          {nextDef ? (
            <>
              <div className="mt-0.5 text-muted-foreground">
                다음 Lv.{nextDef.level} {nextDef.name}: 멤버 {nextDef.minMembers}명 이상
                {room.members.length < nextDef.minMembers && ` (${nextDef.minMembers - room.members.length}명 더 필요)`}
              </div>
              {isHost ? (
                <button disabled={!exp.ok} onClick={() => setExpandOpen(true)} className="mt-2 w-full rounded-2xl bg-card px-3 py-1.5 font-display text-sm transition hover:-translate-y-0.5 disabled:opacity-50 disabled:hover:translate-y-0">
                  ✨ 방 확장하기
                </button>
              ) : (
                <p className="mt-1 text-[11px] text-muted-foreground">방 확장은 방장만 할 수 있어요.</p>
              )}
            </>
          ) : (
            <div className="mt-0.5 text-muted-foreground">가장 넓은 방이에요!</div>
          )}
        </div>
        <div className="mt-2 rounded-2xl bg-mint/60 p-3 text-xs">
          내 권한: {isHost ? "방장 (가구 구매·꾸미기 가능)" : my.decorate ? "꾸미기 ✓" : "꾸미기 ✕ (가구 이용만 가능)"}
          <p className="mt-1 text-[11px] text-muted-foreground">출석 +5 · 오늘 첫 일기 +10 공유 클로버가 적립돼요.</p>
        </div>
        <button onClick={() => setPermOpen(true)} className="mt-2 w-full rounded-2xl bg-lavender px-3 py-2 font-display text-sm transition hover:-translate-y-0.5">
          {isHost ? "👑 멤버 권한 관리" : "🔑 권한 보기"}
        </button>
        {isHost && (
          <button onClick={handleOpenManage} className="mt-2 w-full rounded-2xl bg-muted px-3 py-2 font-display text-sm transition hover:bg-butter">
            ⚙️ 공유룸 관리
          </button>
        )}
        <button onClick={handleLeaveClick} className="mt-3 block w-full text-left text-xs text-destructive underline">
          방 나가기
        </button>
      </aside>
      <ChatPanel myId={ME.id} myName={myName} />

      {msg && <div className="absolute left-1/2 top-32 z-30 -translate-x-1/2 rounded-full bg-foreground px-5 py-2 text-sm text-background animate-float-up">{msg}</div>}

      <div className="absolute bottom-4 left-3 right-3 z-20 flex flex-col items-center gap-2 md:bottom-6 md:left-1/2 md:right-auto md:-translate-x-1/2">
        {decorating && sel && (
          <div className="flex items-center gap-3 rounded-full bg-card py-2 pl-5 pr-2 shadow-soft animate-float-up" aria-label="선택한 가구 편집">
            <span className="font-display text-sm">{furnitureById(sel.furnitureId)?.emoji} {furnitureById(sel.furnitureId)?.name}</span>
            <Btn variant="soft" className="!px-4 !py-1.5 text-sm" onClick={() => updateDraftPlacements(rotatePlacement(activePlacements, sel.uid))}>↻ 회전</Btn>
            <Btn variant="ghost" className="!px-4 !py-1.5 text-sm" onClick={() => { updateDraftPlacements(removePlacement(activePlacements, sel.uid)); setSelected(null); }}>넣기</Btn>
          </div>
        )}
        {decorating && invOpen && (
          <div className="w-full md:w-[min(36rem,calc(100vw-34rem))] rounded-3xl bg-card p-3 shadow-soft">
            <div className="mb-2 flex items-center justify-center gap-3">
              <span className="text-sm text-muted-foreground">방 색상</span>
              {ROOM_COLORS.map((r) => (
                <button
                  key={r.id}
                  title={r.name}
                  onClick={() => {
                    if (!my.decorate) return flash(NO_PERM);
                    setDraftColor(r.id);
                  }}
                  className={`h-7 w-7 rounded-full border-2 ${activeColorId === r.id ? "border-primary scale-110" : "border-border"}`}
                  style={{ background: r.wall }}
                />
              ))}
            </div>
            <div className="flex max-h-40 flex-wrap justify-center gap-2 overflow-y-auto">
              {available.map((fid) => {
                const f = furnitureById(fid);
                if (!f) return null;
                const n = countPlaced(activePlacements, fid);
                const max = sharedLimitOf(fid, level);
                const full = n >= max;
                return (
                  <button
                    key={fid}
                    disabled={full}
                    onClick={() => {
                      updateDraftPlacements([...activePlacements, findFreeSpot(activePlacements, fid)]);
                      flash(`${f.name}을(를) 놓았어요. 드래그해서 옮겨보세요!`);
                    }}
                    className="flex w-20 flex-col items-center rounded-2xl bg-muted p-2 text-xs transition hover:bg-pink disabled:opacity-40"
                  >
                    <span className="text-2xl">{f.emoji}</span>{f.name}
                    {f.limited && <span className="rounded-full bg-butter px-1.5 text-[10px]">한정</span>}
                    <span className="text-[10px] text-muted-foreground">{n}/{max} {full ? "· 최대" : f.sharedShop ? "· 보유" : "· 무료"}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-center gap-2">
          {decorating ? (
            <>
              <span className="rounded-full bg-butter px-4 py-2 text-sm shadow-soft">🛠️ 가구 꾸미기 모드</span>
              <Btn variant="soft" onClick={() => setInvOpen((v) => !v)}>{invOpen ? "목록 닫기" : "🧺 가구·방 색상"}</Btn>
              <Btn variant="ghost" disabled={savingLayout} onClick={() => void handleCancelDecorate()}>취소</Btn>
              <Btn disabled={savingLayout} onClick={() => void handleSaveDecorate()}>
                {savingLayout ? "저장 중…" : "✓ 꾸미기 저장"}
              </Btn>
            </>
          ) : (
            <>
              <Btn
                disabled={!my.decorate || !!otherEditorName}
                title={otherEditorName ? `${otherEditorName}님이 가구를 꾸미는 중이에요` : my.decorate ? undefined : NO_PERM}
                onClick={() => void handleEnterDecorate()}
              >
                {otherEditorName ? `🛠️ ${otherEditorName}님 꾸미는 중` : `🪑 가구 꾸미기${!my.decorate ? " 🔒" : ""}`}
              </Btn>
              <Btn variant="soft" onClick={() => setShopOpen(true)}>🛒 가구 상점</Btn>
              <span className="rounded-full bg-card px-4 py-2 text-center text-xs shadow-soft">바닥 클릭: 걷기 · 🛋️ 가구 클릭: 이용 · 🚪 문: 이동</span>
            </>
          )}
        </div>
      </div>

      <Modal open={shopOpen} onClose={() => setShopOpen(false)}>
        <div className="flex items-center justify-between">
          <h2 className="font-display text-2xl">🛒 공유룸 가구 상점</h2>
          <span className="rounded-full bg-mint px-3 py-1 font-display text-sm">🍀 {st.clovers}</span>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          {isHost
            ? "공유룸 클로버로 특별한 놀이·파티 가구 16종을 구매할 수 있어요."
            : "가구 구매는 방장만 할 수 있어요. 구매한 가구는 꾸미기 권한이 있는 멤버가 배치할 수 있어요."}
        </p>
        <div className="mt-4 grid max-h-80 grid-cols-2 gap-2.5 overflow-y-auto pr-1">
          {SHARED_SHOP_FURNITURE.map((f) => {
            const owned = st.owned.includes(f.id);
            const canBuy = isHost && !owned && st.clovers >= f.price;
            return (
              <div key={f.id} className="flex flex-col justify-between rounded-2xl bg-muted p-3 text-xs">
                <div className="flex items-center gap-2">
                  <span className="text-2xl">{f.emoji}</span>
                  <div>
                    <div className="font-display text-sm">{f.name}</div>
                    <div className="text-muted-foreground">🍀 {f.price} 클로버</div>
                  </div>
                </div>
                <button
                  disabled={!canBuy}
                  onClick={() => {
                    const res = buySharedFurniture(room.id, f.id);
                    if (res === "ok") flash(`${f.name}을(를) 구매했어요! 가구 꾸미기에서 놓아보세요.`);
                    else if (res === "funds") flash("공유룸 클로버가 부족해요.");
                    else if (res === "perm") flash("방장만 가구를 구매할 수 있어요.");
                  }}
                  className="mt-2 w-full rounded-xl bg-card py-1.5 font-display text-xs transition hover:bg-pink disabled:opacity-50"
                >
                  {owned ? "보유 중" : isHost ? (st.clovers >= f.price ? "구매하기" : "클로버 부족") : "방장 전용"}
                </button>
              </div>
            );
          })}
        </div>
      </Modal>

      <Modal open={permOpen} onClose={() => { setPermOpen(false); setTransferTarget(null); }}>
        <h2 className="mb-1 text-center font-display text-2xl">멤버 권한 관리</h2>
        <p className="mb-4 text-center text-xs text-muted-foreground">
          꾸미기 권한이 있으면 가구 배치·이동·회전·넣기와 방 색상 변경을 할 수 있어요. 방장을 위임하면 이전 방장은 꾸미기 권한을 유지한 일반 멤버가 돼요.
        </p>
        <ul className="space-y-2">
          {room.members.map((m) => {
            const p = permsOf(room, roomPerms, m.id);
            const isRoomHost = m.id === room.hostId;
            const canEdit = isHost && !isRoomHost;
            return (
              <li key={m.id} className="flex items-center gap-2 rounded-2xl bg-muted px-3 py-2 text-sm">
                <span className="h-4 w-4 rounded-full" style={{ background: m.color }} />
                <span className="flex-1">{m.name}{m.id === ME.id && " (나)"}{isRoomHost && " 👑 방장"}</span>
                {(["decorate"] as const).map((k) => (
                  <label key={k} className={`flex items-center gap-1 text-xs ${canEdit ? "" : "opacity-60"}`}>
                    <input type="checkbox" checked={p[k]} disabled={!canEdit} onChange={(e) => setPerms(room.id, m.id, { [k]: e.target.checked })} />
                    꾸미기
                  </label>
                ))}
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => setTransferTarget({ id: m.id, name: m.name })}
                    className="rounded-xl bg-butter px-2.5 py-1 font-display text-xs transition hover:bg-pink"
                  >
                    👑 방장 위임
                  </button>
                )}
              </li>
            );
          })}
        </ul>
        {transferTarget && (
          <div className="mt-4 rounded-2xl bg-butter/50 p-3 text-center text-xs">
            <p className="font-display text-sm">{transferTarget.name}님에게 방장을 위임할까요?</p>
            <p className="mt-1 text-muted-foreground">위임 즉시 방장 권한이 이전되며, 나는 꾸미기 권한을 가진 멤버로 남게 돼요.</p>
            <div className="mt-3 flex justify-center gap-2">
              <Btn variant="ghost" className="!px-3 !py-1 text-xs" onClick={() => setTransferTarget(null)}>취소</Btn>
              <Btn className="!px-3 !py-1 text-xs" onClick={handleConfirmTransferHost}>위임하기</Btn>
            </div>
          </div>
        )}
        {!isHost && (
          <div className="mt-4 rounded-2xl border-2 border-dashed border-butter p-3">
            <div className="font-display text-sm">🧪 로컬 테스트 전용</div>
            <p className="text-[11px] text-muted-foreground">실제 방장 승인이 아니에요. 로그인 기능이 생기기 전, 권한별 동작을 확인하려고 이 브라우저에서만 내 권한을 바꿔보는 장치예요.</p>
            <div className="mt-2 flex gap-3 text-xs">
              {(["decorate"] as const).map((k) => (
                <label key={k} className="flex items-center gap-1">
                  <input type="checkbox" checked={my[k]} onChange={(e) => setPerms(room.id, ME.id, { [k]: e.target.checked }, true)} />
                  내 꾸미기 권한
                </label>
              ))}
            </div>
          </div>
        )}
      </Modal>

      <Modal open={manageOpen} onClose={() => setManageOpen(false)}>
        <h2 className="text-center font-display text-2xl">⚙️ 공유룸 관리</h2>
        <div className="mt-4 rounded-2xl bg-muted p-4">
          <div className="font-display text-sm">공유룸 이름 변경 (1~{SHARED_ROOM_NAME_MAX}자)</div>
          <div className="mt-2 flex gap-2">
            <input
              value={renameDraft}
              maxLength={SHARED_ROOM_NAME_MAX}
              onChange={(e) => { setRenameDraft(e.target.value); setManageErr(null); }}
              placeholder="새 공유룸 이름"
              className="min-w-0 flex-1 rounded-xl bg-card px-3 py-2 text-sm outline-none"
            />
            <Btn variant="soft" className="!px-4 !py-2 text-sm" onClick={handleRenameSubmit}>변경</Btn>
          </div>
        </div>

        <div className="mt-4 rounded-2xl border-2 border-destructive/30 bg-destructive/5 p-4">
          <div className="font-display text-sm text-destructive">⚠️ 공유룸 영구 삭제</div>
          <p className="mt-1 text-xs text-muted-foreground">
            삭제하면 방의 가구 배치, 공유 클로버, 공유 일기·댓글·채팅이 모두 영구 삭제되며 복구할 수 없어요. 삭제하려면 아래에 현재 방 이름(<b>{room.name}</b>)을 정확히 입력해 주세요.
          </p>
          <input
            value={deleteConfirmDraft}
            onChange={(e) => { setDeleteConfirmDraft(e.target.value); setManageErr(null); }}
            placeholder={room.name}
            className="mt-2 w-full rounded-xl bg-card px-3 py-2 text-sm outline-none"
          />
          <button
            type="button"
            disabled={deleteConfirmDraft.trim() !== room.name}
            onClick={handleDeleteRoomSubmit}
            className="mt-3 w-full rounded-xl bg-destructive py-2 font-display text-sm text-white transition disabled:opacity-40"
          >
            공유룸 영구 삭제
          </button>
        </div>
        {manageErr && <p className="mt-3 text-center text-xs text-destructive">{manageErr}</p>}
      </Modal>

      <Modal open={leaveOpen} onClose={() => setLeaveOpen(false)}>
        <h2 className="text-center font-display text-2xl">
          {isHost ? "마지막 멤버로 방을 나가시겠어요?" : "공유룸에서 나가시겠어요?"}
        </h2>
        <p className="mt-3 text-center text-sm text-muted-foreground">
          {isHost
            ? "현재 방에 혼자 남아 있어요. 방을 나가면 이 공유룸과 모든 데이터가 영구적으로 삭제돼요."
            : "방을 나가면 내 멤버 정보가 삭제되며, 내가 작성했던 공유 일기·댓글·채팅은 방에 그대로 남아요."}
        </p>
        <div className="mt-5 flex justify-center gap-3">
          <Btn variant="ghost" onClick={() => setLeaveOpen(false)}>취소</Btn>
          <Btn onClick={handleConfirmLeave}>{isHost ? "방 삭제하고 나가기" : "방 나가기"}</Btn>
        </div>
      </Modal>

      <Modal open={expandOpen} onClose={() => setExpandOpen(false)}>
        {nextDef && (
          <>
            <h2 className="mb-2 text-center font-display text-2xl">방을 넓힐까요?</h2>
            <p className="text-center text-sm">Lv.{level} {levelDef(level).name} → <b>Lv.{nextDef.level} {nextDef.name}</b></p>
            <ul className="mt-4 space-y-1 rounded-2xl bg-muted p-4 text-sm">
              <li>🍀 무료 확장이에요. 클로버나 변경권을 쓰지 않아요.</li>
              <li>🪑 지금 놓인 가구는 그대로 두고 바닥이 넓어져요.</li>
              <li>⚠️ 확장한 방은 다시 줄일 수 없어요.</li>
            </ul>
            <div className="mt-5 flex justify-center gap-3">
              <Btn variant="ghost" onClick={() => setExpandOpen(false)}>취소</Btn>
              <Btn onClick={() => { setExpandOpen(false); flash(expand(room.id) ? `Lv.${nextDef.level} ${nextDef.name}(으)로 넓어졌어요!` : "지금은 확장할 수 없어요."); }}>확장하기</Btn>
            </div>
          </>
        )}
      </Modal>

      <Modal open={door} onClose={() => setDoor(false)}>
        <h2 className="mb-5 text-center font-display text-2xl">어디로 갈까요?</h2>
        <div className="flex flex-col gap-4">
          <button onClick={() => nav({ to: "/basic-room" })} className="rounded-3xl bg-cream p-6 text-left transition hover:-translate-y-1">
            <div className="font-display text-2xl">🏠 기본룸</div>
            <div className="text-sm text-muted-foreground">처음 방으로 돌아가기</div>
          </button>
          <button onClick={() => nav({ to: "/personal-room" })} className="rounded-3xl bg-pink p-6 text-left transition hover:-translate-y-1">
            <div className="font-display text-2xl">🛋️ 개인룸</div>
            <div className="text-sm text-muted-foreground">나만의 방으로 이동!</div>
          </button>
          <button onClick={() => nav({ to: "/shared-room" })} className="rounded-3xl bg-mint p-6 text-left transition hover:-translate-y-1">
            <div className="font-display text-2xl">👯 공유룸 목록</div>
            <div className="text-sm text-muted-foreground">다른 공유룸으로 이동하기</div>
          </button>
        </div>
      </Modal>
    </div>
  );
}
