import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { BadgeSync } from "@/components/BadgeSync";
import { TopBar } from "@/components/ui-kit";
import { authClient } from "@/lib/auth/client";
import { QUESTS, questProgress, type BadgeId } from "@/lib/quests";
import { sharedRoomClient, syncSharedRoomsWithSession } from "@/lib/sharedRoom/client";
import { ME, kstDateKey, sharedStateOf, useMyLook, useStore } from "@/lib/store";

export const Route = createFileRoute("/shared-room_/$id/memories")({
  head: () => ({
    meta: [
      { title: "우리의 추억 — 웹피엔딩" },
      { name: "description", content: "공유룸 공동 퀘스트와 기념 배지 앨범." },
      { property: "og:title", content: "우리의 추억 — 웹피엔딩" },
      { property: "og:description", content: "친구들과 함께 모은 공유룸 기념 배지." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: MemoriesPage,
});

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function MemoriesPage() {
  const { id } = Route.useParams();
  return <MemoriesView id={id} />;
}

export function MemoriesView({ id }: { id: string }) {
  const nav = useNavigate();
  const room = useStore((s) => s.sharedRooms.find((r) => r.id === id));
  const st = useStore((s) => sharedStateOf(s, id));
  const sharedRoomOwnerId = useStore((s) => s.sharedRoomOwnerId);
  const myLook = useMyLook();
  const diaries = useStore((s) => s.sharedDiaries);
  const comments = useStore((s) => s.sharedComments);
  const memberDays = useStore((s) => s.sharedMemberDays?.[id]);
  const level = st.level ?? 1;
  const badges = useStore((s) => s.sharedBadges?.[id]) ?? {};
  const [tab, setTab] = useState<"quest" | "badge">("quest");
  const [open, setOpen] = useState<BadgeId | null>(null);
  const [syncing, setSyncing] = useState(
    () => !room && sharedRoomClient.connected && authClient.connected,
  );

  const isRemoteRoom = Boolean(sharedRoomClient.connected && sharedRoomOwnerId && UUID_RE.test(id));
  const myMember = room?.members.find((m) => m.id === ME.id);
  const myName = myMember?.name ?? ME.name;
  const myColor = myMember?.color ?? ME.color;
  const myStartX = typeof myMember?.x === "number" && Number.isFinite(myMember.x) ? myMember.x : 0;
  const myStartZ = typeof myMember?.z === "number" && Number.isFinite(myMember.z) ? myMember.z : 0.8;

  // Direct URL entry / hard reload recovery: hydrate shared rooms from backend when connected
  useEffect(() => {
    if (room || !sharedRoomClient.connected || !authClient.connected) {
      setSyncing(false);
      return;
    }
    let cancelled = false;
    setSyncing(true);
    void authClient
      .getSession()
      .then((u) => {
        if (u?.id) return syncSharedRoomsWithSession(u.id);
        return undefined;
      })
      .finally(() => {
        if (!cancelled) setSyncing(false);
      });
    return () => {
      cancelled = true;
    };
  }, [room]);

  // Keep shared-room Presence alive while on the memories sub-page
  useEffect(() => {
    if (!isRemoteRoom || !room) return;
    const handle = sharedRoomClient.joinLiveSession(
      id,
      { name: myName, color: myColor, x: myStartX, z: myStartZ, look: myLook, subPage: "memories" },
      {
        onOnlineUsersChange: () => {},
        onMemberMotion: () => {},
      },
    );
    sharedRoomClient.setLiveSubPage?.(id, "memories");
    return () => {
      handle.unsubscribe();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRemoteRoom, id, myName, myColor]);

  if (!room) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-dots px-6">
        <TopBar
          title="우리의 추억"
          hideWallet
          backLabel="목록으로"
          onBack={() => void nav({ to: "/shared-room" })}
        />
        {syncing ? (
          <div className="rounded-3xl bg-card px-8 py-6 text-center shadow-soft">
            <p className="font-display text-lg">공유룸 정보를 불러오는 중…</p>
            <p className="mt-1 text-xs text-muted-foreground">잠시만 기다려 주세요.</p>
          </div>
        ) : (
          <div className="rounded-3xl bg-card px-8 py-6 text-center shadow-soft">
            <p className="font-display text-lg">공유룸을 찾을 수 없어요.</p>
            <Link to="/shared-room" className="mt-3 inline-block rounded-full bg-mint px-4 py-2 text-sm font-display">
              공유룸 목록으로
            </Link>
          </div>
        )}
      </div>
    );
  }

  const prog = questProgress({
    diaries: diaries.filter((d) => d.roomId === id),
    comments: comments.filter((c) => c.roomId === id),
    memberDays: memberDays ?? {},
    createdDate: room.createdAt ? kstDateKey(new Date(room.createdAt)) : undefined,
    level,
    today: kstDateKey(),
  });
  const count = QUESTS.filter((q) => badges[q.id]).length;
  const sel = QUESTS.find((q) => q.id === open);

  return (
    <div className="min-h-screen bg-dots px-6 pb-16 pt-24">
      <TopBar
        title="우리의 추억"
        wallet={{ clovers: st.clovers, tickets: st.tickets, hideTickets: true }}
        backLabel="공유룸으로"
        onBack={() => void nav({ to: "/shared-room/$id", params: { id } })}
      />
      <BadgeSync roomId={id} />
      <div className="mx-auto max-w-4xl">
        <header className="rounded-3xl bg-card p-6 text-center shadow-soft">
          <h1 className="font-display text-3xl">우리의 추억</h1>
          <p className="mt-1 text-muted-foreground">우리의 작은 순간들을 모아봐요</p>
          <p className="mt-3 inline-block rounded-full bg-butter px-4 py-1 font-display">기념 배지 {count}/5개</p>
        </header>
        <div className="mt-5 flex justify-center gap-2">
          {(["quest", "badge"] as const).map((t) => (
            <button key={t} onClick={() => setTab(t)} className={`rounded-full px-5 py-2 font-display shadow-soft ${tab === t ? "bg-mint" : "bg-card"}`}>
              {t === "quest" ? "공동 퀘스트" : "기념 배지"}
            </button>
          ))}
        </div>

        {tab === "quest" ? (
          <div className="mt-5 grid gap-4 md:grid-cols-2">
            {QUESTS.map((q) => {
              const p = prog.find((x) => x.id === q.id)!;
              const done = !!badges[q.id];
              const pct = done ? 100 : p.unknown || !p.goal ? 0 : Math.min(100, (p.current / p.goal) * 100);
              return (
                <article key={q.id} className="rounded-3xl bg-card p-5 shadow-soft" data-testid="quest-card">
                  <div className="flex items-center gap-3">
                    <span className="text-3xl">{q.icon}</span>
                    <div className="flex-1">
                      <h3 className="font-display text-lg">{q.quest}</h3>
                      <p className="text-xs text-muted-foreground">{q.condition}</p>
                    </div>
                    {done && <span className="rounded-full bg-mint px-3 py-1 text-xs font-display">달성 완료</span>}
                  </div>
                  <div className="mt-3 h-3 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full bg-primary/60 transition-all" style={{ width: `${pct}%` }} />
                  </div>
                  <p className="mt-2 text-sm text-muted-foreground">
                    {done ? `${badges[q.id]!.date} 달성` : p.unknown ? p.unknown : q.id === "hideout" ? `Lv.${p.current} / Lv.3` : q.id === "togetherday" ? `가장 가까운 날 ${p.current} / ${p.goal}명` : q.id === "days30" ? `${p.current}일 / 30일` : `${p.current} / ${p.goal}`}
                  </p>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-5">
            {QUESTS.map((q) => {
              const got = !!badges[q.id];
              return (
                <button key={q.id} onClick={() => setOpen(q.id)} className="flex flex-col items-center gap-2 rounded-3xl bg-card p-4 shadow-soft transition hover:-translate-y-0.5">
                  <span className={`flex h-20 w-20 items-center justify-center rounded-full text-4xl ${got ? "bg-butter ring-4 ring-mint" : "bg-muted grayscale opacity-50"}`}>{got ? q.icon : "🔒"}</span>
                  <span className={`font-display text-sm ${got ? "" : "text-muted-foreground"}`}>{q.badge}</span>
                </button>
              );
            })}
          </div>
        )}
        <p className="mt-6 text-center text-xs text-muted-foreground">배지는 이 공유룸에 영구 보관돼요. 지금은 이 브라우저에만 저장돼요.</p>
      </div>

      {sel && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-foreground/20 p-6" onClick={() => setOpen(null)}>
          <div className="w-full max-w-sm rounded-3xl bg-card p-6 text-center shadow-soft" onClick={(e) => e.stopPropagation()}>
            <div className={`mx-auto flex h-24 w-24 items-center justify-center rounded-full text-5xl ${badges[sel.id] ? "bg-butter" : "bg-muted grayscale opacity-60"}`}>{sel.icon}</div>
            <h2 className="mt-3 font-display text-xl">{sel.badge}</h2>
            {badges[sel.id] ? (
              <>
                <p className="mt-2">{sel.desc}</p>
                <p className="mt-2 text-sm text-muted-foreground">달성 조건: {sel.condition}</p>
                <p className="mt-1 text-sm text-muted-foreground">획득 날짜: {badges[sel.id]!.date}</p>
              </>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">아직 잠겨 있어요. {sel.condition}</p>
            )}
            <button onClick={() => setOpen(null)} className="mt-4 rounded-full bg-mint px-5 py-2 font-display">닫기</button>
          </div>
        </div>
      )}
    </div>
  );
}
