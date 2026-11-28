import { useRouterState } from "@tanstack/react-router";
import { Btn, Modal } from "@/components/ui-kit";
import { grantedLabel, nextAttendanceTierInfo } from "@/lib/attendance";
import { shouldShowAttendancePopup } from "@/lib/attendanceGuard";
import { authClient } from "@/lib/auth/client";
import { kstDateKey, useAttendanceStreak, useStore } from "@/lib/store";

export interface AttendanceAuthGate {
  userId: string | null;
  roomLoaded: boolean;
  nicknameReady: boolean;
}

/** Shows today's attendance reward once on service screens after auth/onboarding & data load. Granting happens in __root, not here. */
export function AttendancePopup({ authGate }: { authGate?: AttendanceAuthGate | undefined }) {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const today = kstDateKey();
  const attendance = useStore((s) => s.attendance);
  const roomOwnerId = useStore((s) => s.roomOwnerId) ?? null;
  const attStreak = useAttendanceStreak();
  const seen = useStore((s) => s.markAttendancePopupSeen);
  const visible = shouldShowAttendancePopup({
    connected: authClient.connected,
    pathname: path,
    today,
    attendance,
    userId: authGate?.userId ?? null,
    roomOwnerId,
    nicknameReady: authGate?.nicknameReady ?? false,
  });
  const rec = attendance?.[today];
  if (!visible || !rec) return null;
  const streak = rec.streak ?? Math.max(1, attStreak);
  const nextTier = nextAttendanceTierInfo(streak);
  const close = () => seen(today);
  return (
    <Modal open onClose={close}>
      <div className="text-center">
        <div className="text-5xl">🎉</div>
        <h2 className="mt-2 font-display text-2xl">오늘의 출석 완료!</h2>
        <p className="mt-1 text-sm text-muted-foreground">연속 출석 {streak}일차 · 개인룸 지갑에 보상이 들어왔어요.</p>
        <div className="mt-4 flex flex-col gap-2">
          <div className="rounded-2xl bg-mint px-4 py-3 font-display text-lg">🍀 +{rec.clovers} 클로버</div>
          {nextTier ? (
            <div className="rounded-2xl bg-muted px-4 py-2.5 text-xs text-muted-foreground">
              연속 {nextTier.nextDay}일 출석부터는 매일 🍀 {nextTier.nextClovers}개씩 받아요! ({nextTier.nextDay - streak}일 남음)
            </div>
          ) : (
            <div className="rounded-2xl bg-butter px-4 py-2.5 text-xs">✨ 최고 단계 달성! 매일 🍀 20개씩 받고 있어요</div>
          )}
          {rec.granted.map((g, i) => <div key={i} className="rounded-2xl bg-butter px-4 py-3 font-display">✨ 특별 보상 · {grantedLabel(g)}</div>)}
        </div>
        <Btn className="mt-5 w-full" onClick={close}>확인</Btn>
      </div>
    </Modal>
  );
}
