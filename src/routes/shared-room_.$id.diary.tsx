import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Btn, TopBar } from "@/components/ui-kit";
import { authClient } from "@/lib/auth/client";
import { SHARED_FIRST_DIARY_CLOVERS } from "@/lib/sharedRoom";
import { sharedRoomClient, syncSharedRoomsWithSession } from "@/lib/sharedRoom/client";
import { ME, kstDateKey, sharedStateOf, useMyLook, useStore, type SharedComment, type SharedDiary } from "@/lib/store";

export const Route = createFileRoute("/shared-room_/$id/diary")({
  head: () => ({
    meta: [
      { title: "공유룸 일기·캘린더 — 웹피엔딩" },
      { name: "description", content: "공유룸 친구들과 함께 쓰는 일기와 캘린더, 댓글." },
      { property: "og:title", content: "공유룸 일기·캘린더 — 웹피엔딩" },
      { property: "og:description", content: "공유룸 전용 일기와 캘린더." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SharedDiaryPage,
});

const fmtTime = (t: number) => new Date(t).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function SharedDiaryPage() {
  const { id } = Route.useParams();
  return <SharedDiaryView id={id} />;
}

export function SharedDiaryView({ id }: { id: string }) {
  const nav = useNavigate();
  const room = useStore((s) => s.sharedRooms.find((r) => r.id === id));
  const st = useStore((s) => sharedStateOf(s, id));
  const sharedRoomOwnerId = useStore((s) => s.sharedRoomOwnerId);
  const myLook = useMyLook();
  const all = useStore((s) => s.sharedDiaries);
  const addDiary = useStore((s) => s.addSharedDiary);
  const today = kstDateKey();
  const [cursor, setCursor] = useState(() => ({ y: Number(today.slice(0, 4)), m: Number(today.slice(5, 7)) - 1 }));
  const [picked, setPicked] = useState<string>(today);
  const [draft, setDraft] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  const isRemoteRoom = Boolean(sharedRoomClient.connected && sharedRoomOwnerId && UUID_RE.test(id));
  const myMember = room?.members.find((m) => m.id === ME.id);
  const myName = myMember?.name ?? ME.name;
  const myColor = myMember?.color ?? ME.color;
  const myStartX = typeof myMember?.x === "number" && Number.isFinite(myMember.x) ? myMember.x : 0;
  const myStartZ = typeof myMember?.z === "number" && Number.isFinite(myMember.z) ? myMember.z : 0.8;

  useEffect(() => {
    if (room || !sharedRoomClient.connected || !authClient.connected) return;
    void authClient.getSession().then((u) => {
      if (u?.id) {
        void syncSharedRoomsWithSession(u.id);
      }
    });
  }, [room]);

  // Keep shared-room Presence alive while on the diary sub-page so the character stays in the 3D room with 📝 badge
  useEffect(() => {
    if (!isRemoteRoom || !room) return;
    const handle = sharedRoomClient.joinLiveSession(
      id,
      { name: myName, color: myColor, x: myStartX, z: myStartZ, look: myLook, subPage: "diary" },
      {
        onOnlineUsersChange: () => {},
        onMemberMotion: () => {},
      },
    );
    sharedRoomClient.setLiveSubPage?.(id, "diary");
    return () => {
      handle.unsubscribe();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRemoteRoom, id, myName, myColor]);

  const diaries = useMemo(() => all.filter((d) => d.roomId === id), [all, id]);
  const byDate = useMemo(() => {
    const m: Record<string, SharedDiary[]> = {};
    diaries.forEach((d) => (m[d.date] ??= []).push(d));
    Object.values(m).forEach((l) => l.sort((a, b) => a.createdAt - b.createdAt));
    return m;
  }, [diaries]);

  if (!room)
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-dots px-6">
        <TopBar
          title="공유룸 일기·캘린더"
          hideWallet
          backLabel="목록으로"
          onBack={() => void nav({ to: "/shared-room" })}
        />
        <p>공유룸을 찾을 수 없어요.</p>
        <Link to="/shared-room" className="underline">목록으로</Link>
      </div>
    );

  const colorOf = (aid: string) => room.members.find((m) => m.id === aid)?.color ?? "#ddd";
  const nameOf = (d: { authorId: string; authorName: string }) => room.members.find((m) => m.id === d.authorId)?.name ?? d.authorName;
  const { y, m } = cursor;
  const first = new Date(y, m, 1).getDay();
  const days = new Date(y, m + 1, 0).getDate();
  const cells: (number | null)[] = [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  const key = (d: number) => `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const list = byDate[picked] ?? [];
  const groups = list.reduce<Record<string, SharedDiary[]>>((a, d) => ((a[d.authorId] ??= []).push(d), a), {});
  const move = (delta: number) => setCursor(({ y, m }) => { const n = new Date(y, m + delta, 1); return { y: n.getFullYear(), m: n.getMonth() }; });

  return (
    <div className="min-h-screen bg-dots px-6 pb-16 pt-24">
      <TopBar
        title="공유룸 일기·캘린더"
        wallet={{ clovers: st.clovers, tickets: st.tickets, hideTickets: true }}
        backLabel="공유룸으로"
        onBack={() => void nav({ to: "/shared-room/$id", params: { id } })}
      />
      <div className="mx-auto max-w-5xl">
        <div className="grid grid-cols-[minmax(0,1fr)] gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
          <section className="rounded-3xl bg-card p-5 shadow-soft">
            <div className="mb-3 flex items-center justify-between">
              <button onClick={() => move(-1)} className="rounded-full px-3 py-1 hover:bg-muted" aria-label="이전 달">‹</button>
              <h2 className="font-display text-xl">{y}년 {m + 1}월</h2>
              <button onClick={() => move(1)} className="rounded-full px-3 py-1 hover:bg-muted" aria-label="다음 달">›</button>
            </div>
            <div className="grid grid-cols-7 gap-1 text-center text-xs text-muted-foreground">
              {["일", "월", "화", "수", "목", "금", "토"].map((w) => <div key={w}>{w}</div>)}
            </div>
            <div className="mt-1 grid grid-cols-7 gap-1">
              {cells.map((d, i) => {
                if (!d) return <div key={i} />;
                const k = key(d);
                const authors = Array.from(new Set((byDate[k] ?? []).map((x) => x.authorId)));
                return (
                  <button key={i} onClick={() => setPicked(k)} className={`flex aspect-square flex-col items-center justify-start rounded-2xl p-1 text-sm transition ${k === picked ? "bg-mint" : "hover:bg-muted"} ${k === today ? "ring-2 ring-primary/50" : ""}`}>
                    <span>{d}</span>
                    <span className="mt-auto flex gap-0.5">
                      {authors.slice(0, 4).map((a) => <span key={a} className="h-2 w-2 rounded-full" style={{ background: colorOf(a) }} />)}
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="mt-3 text-xs text-muted-foreground">점 색깔은 작성한 멤버를 뜻해요. 날짜는 한국 시간 기준이에요.</p>
          </section>

          <section className="flex flex-col gap-4">
            <h2 className="font-display text-xl">{Number(picked.slice(5, 7))}월 {Number(picked.slice(8))}일 {picked === today ? "(오늘)" : "(보기 전용)"}</h2>
            {picked === today && (
              <div className="rounded-3xl bg-card p-4 shadow-soft">
                <textarea value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={500} rows={3} placeholder="이 공유룸에 남길 오늘의 짧은 일기 (1~500자)" className="w-full resize-none rounded-2xl bg-muted p-3 outline-none" />
                <div className="mt-2 flex flex-col items-end gap-2">
                  <Btn disabled={!draft.trim()} onClick={() => {
                    const cloversBefore = sharedStateOf(useStore.getState(), id).clovers;
                    const d = addDiary(id, draft);
                    if (!d) return;
                    const cloversAfter = sharedStateOf(useStore.getState(), id).clovers;
                    setDraft("");
                    if (cloversAfter > cloversBefore) {
                      setNotice(`🍀 공유룸에 오늘 첫 일기를 남겨 공유 클로버 +${SHARED_FIRST_DIARY_CLOVERS}개가 적립되었어요!`);
                    } else {
                      setNotice("공유룸에 일기를 남겼어요.");
                    }
                    setTimeout(() => setNotice(null), 3500);
                  }}>공유룸에 일기 쓰기</Btn>
                  {notice && <p className="w-full rounded-2xl bg-mint px-3 py-2 text-sm">{notice}</p>}
                </div>
              </div>
            )}
            {list.length === 0 && <p className="rounded-3xl bg-card p-6 text-center text-muted-foreground shadow-soft">이 날짜에는 공유룸 일기가 없어요 🌙</p>}
            {Object.entries(groups).map(([aid, ds]) => (
              <div key={aid} className="flex flex-col gap-2">
                <div className="flex items-center gap-2 px-1 text-sm font-display">
                  <span className="h-3 w-3 rounded-full" style={{ background: colorOf(aid) }} />
                  {nameOf(ds[0]!)}{aid === ME.id && nameOf(ds[0]!) !== ME.name && " (나)"}
                </div>
                {ds.map((d) => <DiaryCard key={d.id} d={d} name={nameOf(d)} nameOf={nameOf} />)}
              </div>
            ))}
          </section>
        </div>
      </div>
    </div>
  );
}

function DiaryCard({ d, name, nameOf }: { d: SharedDiary; name: string; nameOf: (c: SharedComment) => string }) {
  const update = useStore((s) => s.updateSharedDiary);
  const removeDiary = useStore((s) => s.deleteSharedDiary);
  const allComments = useStore((s) => s.sharedComments);
  const addComment = useStore((s) => s.addSharedComment);
  const comments = useMemo(() => allComments.filter((c) => c.diaryId === d.id).sort((a, b) => a.createdAt - b.createdAt), [allComments, d.id]);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(d.text);
  const [c, setC] = useState("");
  const canEdit = d.authorId === ME.id && d.date === kstDateKey();

  return (
    <article className="rounded-3xl bg-card p-4 shadow-soft" data-testid="shared-diary">
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>{name} · {fmtTime(d.createdAt)}{d.updatedAt && " · 수정됨"}</span>
        {canEdit && !editing && (
          <div className="flex items-center gap-1.5">
            <button onClick={() => { setText(d.text); setEditing(true); }} className="rounded-full bg-muted px-3 py-1 hover:bg-butter">수정하기</button>
            <button
              onClick={() => {
                if (confirm("오늘 작성한 공유 일기를 삭제할까요? 연결된 댓글도 함께 삭제돼요.")) {
                  removeDiary(d.id);
                }
              }}
              className="rounded-full bg-muted px-3 py-1 text-destructive hover:bg-pink"
            >
              삭제
            </button>
          </div>
        )}
      </div>
      {editing ? (
        <div className="mt-2">
          <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={500} rows={3} className="w-full resize-none rounded-2xl bg-muted p-3 outline-none" />
          <div className="mt-2 flex justify-end gap-2">
            <Btn variant="ghost" onClick={() => setEditing(false)}>취소</Btn>
            <Btn disabled={!text.trim()} onClick={() => { if (update(d.id, text)) setEditing(false); }}>저장</Btn>
          </div>
        </div>
      ) : (
        <p className="mt-2 whitespace-pre-wrap">{d.text}</p>
      )}
      <div className="mt-3 border-t border-border pt-3">
        <div className="mb-2 text-xs text-muted-foreground">댓글 {comments.length}</div>
        <ul className="space-y-2">
          {comments.map((cm) => <CommentRow key={cm.id} c={cm} name={nameOf(cm)} />)}
        </ul>
        <div className="mt-2 flex gap-2">
          <input value={c} onChange={(e) => setC(e.target.value)} maxLength={200} onKeyDown={(e) => { if (e.key === "Enter" && c.trim() && addComment(d.id, c)) setC(""); }} placeholder="댓글 남기기" className="min-w-0 flex-1 rounded-2xl bg-muted px-3 py-2 text-sm outline-none" />
          <Btn variant="soft" className="!py-2 text-sm" disabled={!c.trim()} onClick={() => { if (addComment(d.id, c)) setC(""); }}>등록</Btn>
        </div>
      </div>
    </article>
  );
}

function CommentRow({ c, name }: { c: SharedComment; name: string }) {
  const update = useStore((s) => s.updateSharedComment);
  const remove = useStore((s) => s.deleteSharedComment);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(c.text);
  const mine = c.authorId === ME.id;
  return (
    <li className="rounded-2xl bg-muted px-3 py-2 text-sm">
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>{name}{mine && name !== ME.name && " (나)"} · {fmtTime(c.createdAt)}{c.updatedAt && " · 수정됨"}</span>
        {mine && !editing && (
          <span className="flex gap-2">
            <button onClick={() => { setText(c.text); setEditing(true); }} className="underline">수정</button>
            <button onClick={() => { if (confirm("댓글을 삭제할까요?")) remove(c.id); }} className="text-destructive underline">삭제</button>
          </span>
        )}
      </div>
      {editing ? (
        <div className="mt-1 flex gap-2">
          <input value={text} onChange={(e) => setText(e.target.value)} maxLength={200} className="flex-1 rounded-xl bg-card px-2 py-1 outline-none" />
          <button onClick={() => setEditing(false)} className="text-xs">취소</button>
          <button onClick={() => { if (update(c.id, text)) setEditing(false); }} className="text-xs font-display">저장</button>
        </div>
      ) : (
        <p className="mt-0.5 whitespace-pre-wrap">{c.text}</p>
      )}
    </li>
  );
}
