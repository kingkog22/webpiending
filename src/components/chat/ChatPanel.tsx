import { useParams } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { sharedRoomClient } from "@/lib/sharedRoom/client";
import { useStore } from "@/lib/store";

/** One chat message row. Kept separate so a real server chat can reuse it later. */
export interface ChatMessage { id: string; authorId: string; authorName: string; text: string; at: number }

export function ChatMessageItem({ m, mine }: { m: ChatMessage; mine: boolean }) {
  return (
    <li className={`flex flex-col ${mine ? "items-end" : "items-start"}`}>
      <span className="text-[11px] text-muted-foreground">
        {m.authorName} · {new Date(m.at).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" })}
      </span>
      <span className={`mt-0.5 max-w-[85%] break-words rounded-2xl px-3 py-2 text-sm ${mine ? "bg-pink" : "bg-muted"}`}>{m.text}</span>
    </li>
  );
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function mergeUniqueMessages(existing: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
  const byId = new Map<string, ChatMessage>();
  for (const m of existing) byId.set(m.id, m);
  for (const m of incoming) byId.set(m.id, m);
  return [...byId.values()].sort((a, b) => a.at - b.at);
}

/**
 * Right-side chat panel. When logged in inside a DB-backed shared room, messages are
 * persisted to public.shared_room_messages and synchronized in real time via Supabase
 * postgres_changes; in demo mode it works as a local preview.
 */
export function ChatPanel({ myId, myName }: { myId: string; myName: string }) {
  const params = useParams({ strict: false }) as { id?: string };
  const roomId = params?.id ?? "";
  const sharedRoomOwnerId = useStore((s) => s.sharedRoomOwnerId);
  const isRemoteRoom = Boolean(sharedRoomClient.connected && sharedRoomOwnerId && UUID_RE.test(roomId));

  const [open, setOpen] = useState(true);
  // mobile starts collapsed so the room and info panel stay visible; desktop unchanged
  useEffect(() => { if (!window.matchMedia("(min-width: 768px)").matches) setOpen(false); }, []);
  const [text, setText] = useState("");
  const [msgs, setMsgs] = useState<ChatMessage[]>([]);
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);

  useEffect(() => {
    setMsgs([]);
    setErr(null);
    if (!isRemoteRoom) return;

    let cancelled = false;

    void sharedRoomClient.listMessages(roomId).then((res) => {
      if (cancelled) return;
      if (res.ok) {
        setMsgs((prev) => mergeUniqueMessages(prev, res.data));
      } else {
        setErr(res.message);
      }
    });

    const unsubscribe = sharedRoomClient.subscribeMessages(roomId, (incoming) => {
      if (cancelled) return;
      setMsgs((prev) => (prev.some((m) => m.id === incoming.id) ? prev : mergeUniqueMessages(prev, [incoming])));
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [isRemoteRoom, roomId]);

  useEffect(() => {
    if (!open || !listRef.current) return;
    listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [msgs, open]);

  const send = async () => {
    const t = text.trim();
    if (!t || sending) return;
    setText("");
    setErr(null);

    if (isRemoteRoom) {
      setSending(true);
      const res = await sharedRoomClient.sendMessage(roomId, t, myName);
      setSending(false);
      if (res.ok) {
        setMsgs((prev) => (prev.some((m) => m.id === res.data.id) ? prev : mergeUniqueMessages(prev, [res.data])));
      } else {
        setText(t);
        setErr(res.message);
      }
      return;
    }

    setMsgs((m) => [...m, { id: crypto.randomUUID(), authorId: myId, authorName: myName, text: t, at: Date.now() }]);
  };

  if (!open)
    return (
      <button onClick={() => setOpen(true)} aria-label="채팅 열기"
        className="absolute bottom-36 right-3 z-20 rounded-full bg-card px-4 py-2 font-display text-sm shadow-soft md:right-6 md:top-36 md:bottom-auto">
        💬 채팅 열기
      </button>
    );

  return (
    <aside className="absolute bottom-36 left-3 right-3 z-20 flex h-[calc(76vh-17rem)] min-h-40 flex-col rounded-3xl bg-card p-4 shadow-soft md:bottom-auto md:left-auto md:right-6 md:top-36 md:h-[calc(100vh-14rem)] md:w-64">
      <div className="flex items-center justify-between">
        <h2 className="font-display">💬 공유룸 채팅</h2>
        <button onClick={() => setOpen(false)} aria-label="채팅 접기" className="rounded-full bg-muted px-2.5 py-1 text-xs hover:bg-pink">접기 ✕</button>
      </div>
      {!isRemoteRoom && (
        <p className="mt-2 rounded-2xl bg-butter/70 px-3 py-2 text-[11px] leading-snug">
          로컬 미리보기예요. 실시간 채팅은 아직 연결되지 않아 메시지가 다른 사람에게 전달되지 않고, 새로고침하면 사라져요.
        </p>
      )}
      {err && (
        <p className="mt-2 rounded-2xl bg-destructive/10 px-3 py-1.5 text-[11px] text-destructive" role="alert">
          {err}
        </p>
      )}
      <ul ref={listRef} className="mt-3 flex-1 space-y-2 overflow-y-auto pr-1">
        {msgs.length === 0
          ? <li className="pt-6 text-center text-xs text-muted-foreground">아직 메시지가 없어요</li>
          : msgs.map((m) => <ChatMessageItem key={m.id} m={m} mine={m.authorId === myId} />)}
      </ul>
      <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); void send(); }}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder={isRemoteRoom ? "메시지 입력" : "메시지 입력 (미리보기)"} maxLength={300}
          className="min-w-0 flex-1 rounded-2xl bg-muted px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary" />
        <button type="submit" disabled={!text.trim() || sending} className="rounded-2xl bg-primary px-3 py-2 text-sm text-primary-foreground disabled:opacity-50">전송</button>
      </form>
    </aside>
  );
}
