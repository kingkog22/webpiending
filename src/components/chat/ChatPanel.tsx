import { useParams } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  sharedRoomClient,
  type ActivityLogItem,
} from "@/lib/sharedRoom/client";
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

export function formatActivityLogText(log: ActivityLogItem): string {
  const actor = log.actorName || "멤버";
  const p = log.payload ?? {};
  switch (log.eventType) {
    case "attendance": {
      const amount = typeof p["amount"] === "number" ? p["amount"] : 5;
      return `🍀 ${actor}님이 오늘 출석으로 공유 클로버 +${amount}개를 적립했어요`;
    }
    case "first_diary": {
      const amount = typeof p["amount"] === "number" ? p["amount"] : 10;
      return `📔 ${actor}님이 오늘 첫 공유 일기로 공유 클로버 +${amount}개를 적립했어요`;
    }
    case "purchase": {
      const fname = typeof p["furnitureName"] === "string" ? p["furnitureName"] : "가구";
      const price = typeof p["price"] === "number" ? p["price"] : 0;
      return `🛒 ${actor}님이 '${fname}' 가구를 구매했어요 (-${price} 클로버)`;
    }
    case "join":
      return `👋 ${actor}님이 공유룸에 참여했어요`;
    case "leave":
      return `🚪 ${actor}님이 공유룸에서 나갔어요`;
    case "transfer_host": {
      const nextHost = typeof p["newHostName"] === "string" ? p["newHostName"] : "새 방장";
      return `👑 ${actor}님이 ${nextHost}님에게 방장을 위임했어요`;
    }
    case "permission": {
      const targetName = typeof p["targetName"] === "string" ? p["targetName"] : "멤버";
      const canDecorate = Boolean(p["canDecorate"]);
      return canDecorate
        ? `🔑 방장이 ${targetName}님에게 가구 꾸미기 권한을 부여했어요`
        : `🔒 방장이 ${targetName}님의 가구 꾸미기 권한을 회수했어요`;
    }
    case "expand_level": {
      const lv = typeof p["level"] === "number" ? p["level"] : 2;
      return `🏡 방장이 공유룸을 Lv.${lv}로 확장했어요!`;
    }
    case "rename_room": {
      const newName = typeof p["name"] === "string" ? p["name"] : "새 이름";
      return `✏️ 방 이름이 '${newName}'(으)로 변경되었어요`;
    }
    case "save_room_color":
      return `🎨 ${actor}님이 방 색상을 변경했어요`;
    case "save_layout_and_color":
      return `🎨 ${actor}님이 방 색상과 가구 배치를 변경했어요`;
    case "save_layout": {
      const changeType = typeof p["changeType"] === "string" ? p["changeType"] : undefined;
      const colorChanged = p["colorChanged"] === true;
      const placementsChanged = p["placementsChanged"] === true;
      if (changeType === "color" || (colorChanged && !placementsChanged)) {
        return `🎨 ${actor}님이 방 색상을 변경했어요`;
      }
      if (changeType === "both" || (colorChanged && placementsChanged)) {
        return `🎨 ${actor}님이 방 색상과 가구 배치를 변경했어요`;
      }
      return `🪑 ${actor}님이 방 가구 배치를 새로 저장했어요`;
    }
    default:
      return `✨ ${actor}님의 새로운 활동이 있어요`;
  }
}

export function ActivityLogCard({ log }: { log: ActivityLogItem }) {
  const text = formatActivityLogText(log);
  const timeStr = new Date(log.at).toLocaleTimeString("ko-KR", {
    hour: "2-digit",
    minute: "2-digit",
  });
  return (
    <li className="my-1.5 flex justify-center" data-testid="activity-log-card">
      <div className="max-w-[92%] rounded-2xl border border-border/60 bg-butter/50 px-3 py-1.5 text-center text-[11px] leading-snug text-foreground/90 shadow-sm">
        <div>{text}</div>
        <div className="mt-0.5 text-[10px] text-muted-foreground">{timeStr}</div>
      </div>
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

function mergeUniqueLogs(existing: ActivityLogItem[], incoming: ActivityLogItem[]): ActivityLogItem[] {
  const byId = new Map<string, ActivityLogItem>();
  for (const l of existing) byId.set(l.id, l);
  for (const l of incoming) byId.set(l.id, l);
  return [...byId.values()].sort((a, b) => a.at - b.at);
}

type TimelineEntry =
  | { kind: "chat"; key: string; at: number; msg: ChatMessage }
  | { kind: "activity"; key: string; at: number; log: ActivityLogItem };

/**
 * Right-side activity & chat panel.
 * - System activity logs from public.shared_room_activity_logs (after current member's joined_at & within 7 days,
 *   30 per page with cursor pagination on scroll-up) are rendered as centered system cards.
 * - Permanent real-time chat messages from public.shared_room_messages are rendered as left/right chat bubbles.
 */
export function ChatPanel({ myId, myName }: { myId: string; myName: string }) {
  const params = useParams({ strict: false }) as { id?: string };
  const roomId = params?.id ?? "";
  const sharedRoomOwnerId = useStore((s) => s.sharedRoomOwnerId);
  const isRemoteRoom = Boolean(sharedRoomClient.connected && sharedRoomOwnerId && UUID_RE.test(roomId));

  const [open, setOpen] = useState(true);
  useEffect(() => {
    if (!window.matchMedia("(min-width: 768px)").matches) setOpen(false);
  }, []);
  const [text, setText] = useState("");
  const [msgs, setMsgs] = useState<ChatMessage[]>([]);
  const [logs, setLogs] = useState<ActivityLogItem[]>([]);
  const [hasMoreLogs, setHasMoreLogs] = useState(false);
  const [loadingOlderLogs, setLoadingOlderLogs] = useState(false);
  const [hasUnreadCollapsed, setHasUnreadCollapsed] = useState(false);
  const [hasNewWhileScrolledUp, setHasNewWhileScrolledUp] = useState(false);
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);
  const isNearBottomRef = useRef(true);
  const openRef = useRef(open);
  openRef.current = open;

  const scrollToBottom = () => {
    const el = listRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    isNearBottomRef.current = true;
    setHasNewWhileScrolledUp(false);
  };

  const handleIncomingItem = () => {
    if (!openRef.current) {
      setHasUnreadCollapsed(true);
      return;
    }
    if (isNearBottomRef.current) {
      requestAnimationFrame(() => scrollToBottom());
    } else {
      setHasNewWhileScrolledUp(true);
    }
  };

  useEffect(() => {
    setMsgs([]);
    setLogs([]);
    setHasMoreLogs(false);
    setHasUnreadCollapsed(false);
    setHasNewWhileScrolledUp(false);
    setErr(null);
    if (!isRemoteRoom) return;

    let cancelled = false;

    void sharedRoomClient.listMessages(roomId).then((res) => {
      if (cancelled) return;
      if (res.ok) {
        setMsgs((prev) => mergeUniqueMessages(prev, res.data));
        requestAnimationFrame(() => scrollToBottom());
      } else {
        setErr(res.message);
      }
    });

    if (typeof sharedRoomClient.listActivityLogs === "function") {
      void sharedRoomClient.listActivityLogs(roomId, { limit: 30 }).then((res) => {
        if (cancelled || !res || !res.ok) return;
        setLogs((prev) => mergeUniqueLogs(prev, res.data.items));
        setHasMoreLogs(res.data.hasMore);
        requestAnimationFrame(() => scrollToBottom());
      });
    }

    const unsubscribeMessages = sharedRoomClient.subscribeMessages(roomId, (incoming) => {
      if (cancelled) return;
      setMsgs((prev) => {
        if (prev.some((m) => m.id === incoming.id)) return prev;
        return mergeUniqueMessages(prev, [incoming]);
      });
      handleIncomingItem();
    });

    const unsubscribeLogs =
      typeof sharedRoomClient.subscribeActivityLogs === "function"
        ? sharedRoomClient.subscribeActivityLogs(roomId, (incomingLog) => {
          if (cancelled) return;
          setLogs((prev) => {
            if (prev.some((l) => l.id === incomingLog.id)) return prev;
            return mergeUniqueLogs(prev, [incomingLog]);
          });
          handleIncomingItem();
        })
        : () => { };

    return () => {
      cancelled = true;
      unsubscribeMessages();
      unsubscribeLogs();
    };
  }, [isRemoteRoom, roomId]);

  useEffect(() => {
    if (open) {
      setHasUnreadCollapsed(false);
      if (isNearBottomRef.current) {
        requestAnimationFrame(() => scrollToBottom());
      }
    }
  }, [open]);

  const loadOlderLogs = async () => {
    if (!isRemoteRoom || !hasMoreLogs || loadingOlderLogs || logs.length === 0) return;
    const oldest = logs[0];
    if (!oldest) return;
    setLoadingOlderLogs(true);
    const el = listRef.current;
    const prevHeight = el?.scrollHeight ?? 0;

    const res = await sharedRoomClient.listActivityLogs(roomId, {
      beforeCreatedAt: oldest.createdAt,
      beforeId: oldest.id,
      limit: 30,
    });
    setLoadingOlderLogs(false);
    if (res && res.ok) {
      setLogs((prev) => mergeUniqueLogs(prev, res.data.items));
      setHasMoreLogs(res.data.hasMore);
      requestAnimationFrame(() => {
        if (el) {
          el.scrollTop = Math.max(0, el.scrollHeight - prevHeight);
        }
      });
    }
  };

  const handleScroll = () => {
    const el = listRef.current;
    if (!el) return;
    const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distFromBottom <= 40;
    isNearBottomRef.current = nearBottom;
    if (nearBottom) {
      setHasNewWhileScrolledUp(false);
    }
    if (el.scrollTop <= 16 && hasMoreLogs && !loadingOlderLogs) {
      void loadOlderLogs();
    }
  };

  const timeline = useMemo<TimelineEntry[]>(() => {
    const items: TimelineEntry[] = [
      ...msgs.map((msg) => ({ kind: "chat" as const, key: `c:${msg.id}`, at: msg.at, msg })),
      ...logs.map((log) => ({ kind: "activity" as const, key: `a:${log.id}`, at: log.at, log })),
    ];
    return items.sort((a, b) => a.at - b.at);
  }, [msgs, logs]);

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
        requestAnimationFrame(() => scrollToBottom());
      } else {
        setText(t);
        setErr(res.message);
      }
      return;
    }

    setMsgs((m) => [...m, { id: crypto.randomUUID(), authorId: myId, authorName: myName, text: t, at: Date.now() }]);
    requestAnimationFrame(() => scrollToBottom());
  };

  if (!open)
    return (
      <button
        onClick={() => { setOpen(true); setHasUnreadCollapsed(false); }}
        aria-label="채팅 열기"
        className="absolute bottom-36 right-3 z-20 flex items-center gap-1.5 rounded-full bg-card px-4 py-2 font-display text-sm shadow-soft md:right-6 md:top-36 md:bottom-auto"
      >
        <span>💬 활동 · 채팅 열기</span>
        {hasUnreadCollapsed && (
          <span
            data-testid="chat-unread-dot"
            className="h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-card"
            title="새 활동 알림"
          />
        )}
      </button>
    );

  return (
    <aside className="absolute bottom-36 left-3 right-3 z-20 flex h-[calc(76vh-17rem)] min-h-40 flex-col rounded-3xl bg-card p-4 shadow-soft md:bottom-auto md:left-auto md:right-6 md:top-36 md:h-[calc(100vh-14rem)] md:w-64">
      <div className="flex items-center justify-between">
        <h2 className="font-display">💬 활동 · 채팅</h2>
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
      <div className="relative mt-3 flex min-h-0 flex-1 flex-col">
        <ul ref={listRef} onScroll={handleScroll} className="flex-1 space-y-2 overflow-y-auto pr-1">
          {hasMoreLogs && (
            <li className="py-1 text-center">
              <button
                type="button"
                disabled={loadingOlderLogs}
                onClick={() => void loadOlderLogs()}
                className="rounded-full bg-muted px-3 py-1 text-[11px] text-muted-foreground hover:bg-butter disabled:opacity-50"
              >
                {loadingOlderLogs ? "이전 활동 불러오는 중…" : "↑ 이전 활동 30개 더 보기"}
              </button>
            </li>
          )}
          {timeline.length === 0 ? (
            <li className="pt-6 text-center text-xs text-muted-foreground">아직 활동이나 메시지가 없어요</li>
          ) : (
            timeline.map((item) =>
              item.kind === "chat" ? (
                <ChatMessageItem key={item.key} m={item.msg} mine={item.msg.authorId === myId} />
              ) : (
                <ActivityLogCard key={item.key} log={item.log} />
              ),
            )
          )}
        </ul>
        {hasNewWhileScrolledUp && (
          <button
            type="button"
            onClick={scrollToBottom}
            className="absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full bg-mint px-3.5 py-1 font-display text-xs shadow-soft transition hover:-translate-y-0.5"
          >
            새 활동 ↓
          </button>
        )}
      </div>
      <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); void send(); }}>
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={isRemoteRoom ? "메시지 입력" : "메시지 입력 (미리보기)"}
          maxLength={300}
          className="min-w-0 flex-1 rounded-2xl bg-muted px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary"
        />
        <button type="submit" disabled={!text.trim() || sending} className="rounded-2xl bg-primary px-3 py-2 text-sm text-primary-foreground disabled:opacity-50">전송</button>
      </form>
    </aside>
  );
}
