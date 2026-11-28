import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Btn, Modal, TopBar } from "@/components/ui-kit";
import { authClient } from "@/lib/auth/client";
import { sharedRoomClient, syncSharedRoomsWithSession } from "@/lib/sharedRoom/client";
import { ME, useStore } from "@/lib/store";

export const Route = createFileRoute("/shared-room/")({
  head: () => ({
    meta: [
      { title: "공유룸 목록 — 웹피엔딩" },
      { name: "description", content: "친한 친구들과 함께하는 작은 방. 코드로 입장하거나 새로 만들어요." },
      { property: "og:title", content: "공유룸 목록 — 웹피엔딩" },
      { property: "og:description", content: "소규모 친구들과 함께 쓰는 공유룸." },
    ],
  }),
  component: SharedList,
});

function SharedList() {
  const nav = useNavigate();
  const rooms = useStore((s) => s.sharedRooms);
  const sharedRoomOwnerId = useStore((s) => s.sharedRoomOwnerId);
  const create = useStore((s) => s.createSharedRoom);
  const join = useStore((s) => s.joinByCode);
  const [code, setCode] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");

  useEffect(() => {
    if (!sharedRoomClient.connected) return;
    if (sharedRoomOwnerId) {
      void syncSharedRoomsWithSession(sharedRoomOwnerId);
      return;
    }
    if (authClient.connected) {
      void authClient.getSession().then((u) => {
        if (u?.id) {
          void syncSharedRoomsWithSession(u.id);
        }
      });
    }
  }, [sharedRoomOwnerId]);

  const submit = async () => {
    if (!/^[A-Za-z0-9]{6}$/.test(code)) return setErr("영문+숫자 6자리를 입력해주세요");
    setErr(null);

    if (sharedRoomClient.connected && sharedRoomOwnerId) {
      setJoining(true);
      const res = await sharedRoomClient.joinByCode(code);
      setJoining(false);
      if (!res.ok) return setErr(res.message);
      await nav({ to: "/shared-room/$id", params: { id: res.data.roomId } });
      return;
    }

    const r = join(code);
    if (!r) return setErr("해당 코드의 공유룸을 찾을 수 없어요");
    await nav({ to: "/shared-room/$id", params: { id: r.id } });
  };

  return (
    <div className="min-h-screen bg-dots px-6 pb-32 pt-28">
      <TopBar title="공유룸" />
      <div className="mx-auto max-w-2xl">
        <div className="mb-6 flex gap-2 rounded-3xl bg-card p-4 shadow-soft">
          <input
            value={code}
            maxLength={6}
            onChange={(e) => { setCode(e.target.value.toUpperCase()); setErr(null); }}
            onKeyDown={(e) => e.key === "Enter" && void submit()}
            placeholder="코드 6자리를 입력하세요"
            className="min-w-0 flex-1 rounded-2xl bg-muted px-4 py-3 font-display tracking-[0.3em] outline-none placeholder:tracking-normal"
          />
          <Btn disabled={joining} onClick={() => void submit()}>{joining ? "입장 중…" : "입장"}</Btn>
        </div>
        {err && <p className="-mt-4 mb-4 px-2 text-sm text-destructive">{err}</p>}
        {!sharedRoomOwnerId && (
          <p className="mb-3 px-2 text-xs text-muted-foreground">데모 코드: KNIT77 로 다른 방에 입장해볼 수 있어요.</p>
        )}

        <div className="flex flex-col gap-3">
          {rooms.map((r) => (
            <Link key={r.id} to="/shared-room/$id" params={{ id: r.id }} className="flex items-center justify-between rounded-3xl bg-card p-5 shadow-soft transition hover:-translate-y-0.5">
              <div>
                <div className="font-display text-xl">{r.name} {r.hostId === ME.id && <span className="ml-1 rounded-full bg-butter px-2 py-0.5 text-xs">👑 호스트</span>}</div>
                <div className="mt-1 text-sm text-muted-foreground">코드 {r.code} · {r.members.length}명</div>
              </div>
              <div className="flex -space-x-2">
                {r.members.map((m) => <div key={m.id} className="h-9 w-9 rounded-full border-2 border-card" style={{ background: m.color }} title={m.name} />)}
              </div>
            </Link>
          ))}
          {rooms.length === 0 && <p className="text-center text-muted-foreground">아직 참여 중인 공유룸이 없어요.</p>}
        </div>
      </div>

      <Btn className="fixed bottom-8 right-8 !px-6 !py-4 text-lg" onClick={() => setCreating(true)}>＋ 공유룸 만들기</Btn>

      <Modal open={creating} onClose={() => setCreating(false)}>
        <h2 className="font-display text-2xl">새 공유룸</h2>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="방 이름 (예: 우리반 단짝)" className="mt-4 w-full rounded-2xl bg-muted px-4 py-3 outline-none" />
        <Btn className="mt-4 w-full" onClick={() => { const r = create(name.trim() || "새 공유룸"); void nav({ to: "/shared-room/$id", params: { id: r.id } }); }}>만들기</Btn>
      </Modal>
    </div>
  );
}
