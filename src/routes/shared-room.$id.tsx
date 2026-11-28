import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { BadgeSync } from "@/components/BadgeSync";
import { ChatPanel } from "@/components/chat/ChatPanel";
import { RoomView } from "@/components/room/RoomView";
import { Btn, Modal, TopBar } from "@/components/ui-kit";
import { authClient } from "@/lib/auth/client";
import { ROOM_COLORS, furnitureById } from "@/lib/catalog";
import { findFreeSpot, removePlacement, rotatePlacement } from "@/lib/placement";
import { SHARED_DEFAULT_COLOR, boundsForLevel, canExpand, countPlaced, levelDef, levelOf, permsOf, sharedAvailableFurniture, sharedLimitOf } from "@/lib/sharedRoom";
import { sharedRoomClient, syncSharedRoomsWithSession } from "@/lib/sharedRoom/client";
import { ME, sharedStateOf, useStore } from "@/lib/store";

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


function SharedRoomPage() {
  const { id } = Route.useParams();
  const nav = useNavigate();
  const room = useStore((s) => s.sharedRooms.find((r) => r.id === id));
  const st = useStore((s) => sharedStateOf(s, id));
  const roomPerms = useStore((s) => s.sharedPerms?.[id]);
  const move = useStore((s) => s.moveMember);
  const leave = useStore((s) => s.leaveRoom);
  const setPlacements = useStore((s) => s.sharedSetPlacements);
  const setColor = useStore((s) => s.sharedSetColor);
  const setPerms = useStore((s) => s.setMemberPerms);
  const expand = useStore((s) => s.sharedExpand);
  const [expandOpen, setExpandOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [door, setDoor] = useState(false);
  const [decorating, setDecorating] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [invOpen, setInvOpen] = useState(false);
  const [permOpen, setPermOpen] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    if (room || !sharedRoomClient.connected || !authClient.connected) return;
    void authClient.getSession().then((u) => {
      if (u?.id) {
        void syncSharedRoomsWithSession(u.id);
      }
    });
  }, [room]);

  if (!room)
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3">
        <TopBar />
        <p>공유룸을 찾을 수 없어요.</p>
        <Link to="/shared-room" className="underline">목록으로</Link>
      </div>
    );
  const host = room.members.find((m) => m.id === room.hostId);
  const isHost = room.hostId === ME.id;
  const my = permsOf(room, roomPerms, ME.id);
  const flash = (m: string) => { setMsg(m); setTimeout(() => setMsg(null), 2400); };
  // shared rooms always show the basic structure + the room's own free color (saved theme id is kept, not shown)
  const colorId = st.color ?? SHARED_DEFAULT_COLOR;
  const colors = ROOM_COLORS.find((c) => c.id === colorId) ?? ROOM_COLORS.find((c) => c.id === SHARED_DEFAULT_COLOR)!;
  const available = sharedAvailableFurniture(st);
  const level = levelOf(st);
  const exp = canExpand(room, st, ME.id);
  const nextDef = level < 3 ? levelDef((level + 1) as 2 | 3) : null;
  const NO_PERM = "꾸미기 권한이 필요해요";
  const sel = st.placements.find((p) => p.uid === selected);
  const save = (p: typeof st.placements) => { if (!my.decorate) return flash(NO_PERM); if (!setPlacements(room.id, p)) flash("더 놓을 수 없는 가구예요."); };

  return (
    <div className="relative h-screen bg-mint/40">
      <TopBar />
      <div className="absolute left-1/2 top-20 z-20 -translate-x-1/2 text-center">
        <div className="font-display text-2xl">{room.name}</div>
      </div>
      <RoomView
        colors={colors}
        placements={st.placements}
        editable={decorating}
        selected={selected}
        onSelect={setSelected}
        onPlacementsChange={save}
        members={room.members}
        myId={ME.id}
        onMemberMove={(mid, x, z) => move(room.id, mid, x, z)}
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
        <div className="mt-4 font-display">참여자 {room.members.length}명</div>
        <ul className="mt-2 space-y-1.5 text-sm">
          {room.members.map((m) => (
            <li key={m.id} className="flex items-center gap-2">
              <span className="h-4 w-4 rounded-full" style={{ background: m.color }} />
              {m.name}{m.id === ME.id && " (나)"}{m.id === host?.id && " 👑"}
            </li>
          ))}
        </ul>
        <Link to="/shared-room/$id/diary" params={{ id: room.id }} className="mt-3 block rounded-2xl bg-butter px-3 py-2 text-center font-display text-sm transition hover:-translate-y-0.5">📔 공유룸 일기·캘린더</Link>
        <Link to="/shared-room/$id/memories" params={{ id: room.id }} className="mt-2 block rounded-2xl bg-mint px-3 py-2 text-center font-display text-sm transition hover:-translate-y-0.5">🌟 우리의 추억</Link>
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
          내 권한: {isHost ? "방장 (꾸미기 가능)" : my.decorate ? "꾸미기 ✓" : "꾸미기 ✕ (가구 이용만 가능)"}
          <p className="mt-1 text-[11px] text-muted-foreground">공유룸 기본 가구와 방 색상은 무료예요.</p>
        </div>
        <button onClick={() => setPermOpen(true)} className="mt-2 w-full rounded-2xl bg-lavender px-3 py-2 font-display text-sm transition hover:-translate-y-0.5">
          {isHost ? "👑 멤버 권한 관리" : "🔑 권한 보기"}
        </button>
        <p className="mt-3 text-xs text-muted-foreground">친구 캐릭터는 데모 표시예요. 실시간 함께 움직이기는 준비 중이에요.</p>
        <button onClick={() => { leave(room.id); nav({ to: "/shared-room" }); }} className="mt-3 text-xs text-destructive underline">방 나가기</button>
      </aside>
      <ChatPanel myId={ME.id} myName={room.members.find((m) => m.id === ME.id)?.name ?? "나"} />

      {msg && <div className="absolute left-1/2 top-32 z-30 -translate-x-1/2 rounded-full bg-foreground px-5 py-2 text-sm text-background animate-float-up">{msg}</div>}

      <div className="absolute bottom-4 left-3 right-3 z-20 flex flex-col items-center gap-2 md:bottom-6 md:left-1/2 md:right-auto md:-translate-x-1/2">
        {decorating && sel && (
          <div className="flex items-center gap-3 rounded-full bg-card py-2 pl-5 pr-2 shadow-soft animate-float-up" aria-label="선택한 가구 편집">
            <span className="font-display text-sm">{furnitureById(sel.furnitureId)?.emoji} {furnitureById(sel.furnitureId)?.name}</span>
            <Btn variant="soft" className="!px-4 !py-1.5 text-sm" onClick={() => save(rotatePlacement(st.placements, sel.uid))}>↻ 회전</Btn>
            <Btn variant="ghost" className="!px-4 !py-1.5 text-sm" onClick={() => { save(removePlacement(st.placements, sel.uid)); setSelected(null); }}>넣기</Btn>
          </div>
        )}
        {decorating && invOpen && (
          <div className="w-full md:w-[min(36rem,calc(100vw-34rem))] rounded-3xl bg-card p-3 shadow-soft">
            <div className="mb-2 flex items-center justify-center gap-3">
              <span className="text-sm text-muted-foreground">방 색상</span>
              {ROOM_COLORS.map((r) => (
                <button key={r.id} title={r.name} onClick={() => { if (!setColor(room.id, r.id)) flash(NO_PERM); }}
                  className={`h-7 w-7 rounded-full border-2 ${colorId === r.id ? "border-primary scale-110" : "border-border"}`}
                  style={{ background: r.wall }} />
              ))}
            </div>
            <div className="flex max-h-40 flex-wrap justify-center gap-2 overflow-y-auto">
              {available.map((fid) => {
                const f = furnitureById(fid);
                if (!f) return null;
                const n = countPlaced(st.placements, fid);
                const max = sharedLimitOf(fid, level);
                const full = n >= max;
                return (
                  <button key={fid} disabled={full} onClick={() => { save([...st.placements, findFreeSpot(st.placements, fid)]); flash(`${f.name}을(를) 놓았어요. 드래그해서 옮겨보세요!`); }} className="flex w-20 flex-col items-center rounded-2xl bg-muted p-2 text-xs transition hover:bg-pink disabled:opacity-40">
                    <span className="text-2xl">{f.emoji}</span>{f.name}
                        {f.limited && <span className="rounded-full bg-butter px-1.5 text-[10px]">한정</span>}
                    <span className="text-[10px] text-muted-foreground">{n}/{max} {full ? "· 최대" : "· 무료"}</span>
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
              <Btn onClick={() => { setDecorating(false); setSelected(null); setInvOpen(false); }}>✓ 꾸미기 완료</Btn>
            </>
          ) : (
            <>
              <Btn
                disabled={!my.decorate}
                title={my.decorate ? undefined : NO_PERM}
                onClick={() => { if (!my.decorate) return flash(NO_PERM); setDecorating(true); setInvOpen(true); }}
              >🪑 가구 꾸미기{!my.decorate && " 🔒"}</Btn>
              <span className="rounded-full bg-card px-4 py-2 text-center text-xs shadow-soft">바닥 클릭: 걷기 · 🛋️ 소파: 앉기 · 🚪 문: 이동</span>
            </>
          )}
        </div>
      </div>

      <Modal open={permOpen} onClose={() => setPermOpen(false)}>
        <h2 className="mb-1 text-center font-display text-2xl">멤버 권한</h2>
        <p className="mb-4 text-center text-xs text-muted-foreground">꾸미기 권한이 있으면 가구 배치·이동·회전·넣기와 방 색상 변경을 할 수 있어요. 권한이 없어도 앉기 등 가구 이용은 가능해요.</p>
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
              </li>
            );
          })}
        </ul>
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
