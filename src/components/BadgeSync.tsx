import { useEffect, useMemo } from "react";
import { QUESTS, type BadgeId } from "@/lib/quests";
import { sharedStateOf, useStore } from "@/lib/store";

/** Keeps a room's quest badges in sync and shows a one-time celebration for unnotified badges. */
export function BadgeSync({ roomId }: { roomId: string }) {
  const sync = useStore((s) => s.syncRoomBadges);
  const markSeen = useStore((s) => s.markBadgesNotified);
  const diaries = useStore((s) => s.sharedDiaries);
  const comments = useStore((s) => s.sharedComments);
  const room = useStore((s) => s.sharedRooms.find((r) => r.id === roomId));
  const level = useStore((s) => sharedStateOf(s, roomId).level ?? 1);
  const badges = useStore((s) => s.sharedBadges?.[roomId]);
  useEffect(() => { sync(roomId); }, [sync, roomId, diaries, comments, room?.members.length, level]);
  const fresh = useMemo(() => QUESTS.filter((q) => badges?.[q.id] && !badges[q.id]!.notified), [badges]);
  if (!fresh.length) return null;
  const close = () => markSeen(roomId, fresh.map((q) => q.id as BadgeId));
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/20 p-6" onClick={close}>
      <div className="w-full max-w-sm rounded-3xl bg-card p-6 text-center shadow-soft" onClick={(e) => e.stopPropagation()}>
        <div className="text-4xl">🎉</div>
        <h2 className="mt-2 font-display text-xl">새로운 추억을 얻었어요!</h2>
        <ul className="mt-3 space-y-2">
          {fresh.map((q) => <li key={q.id} className="rounded-2xl bg-butter px-3 py-2">{q.icon} {q.badge} 배지를 획득했어요.</li>)}
        </ul>
        <button onClick={close} className="mt-4 rounded-full bg-mint px-5 py-2 font-display">좋아요</button>
      </div>
    </div>
  );
}
