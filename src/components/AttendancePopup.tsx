import { useRouterState } from "@tanstack/react-router";
import { Btn, Modal } from "@/components/ui-kit";
import { grantedLabel, specialFor } from "@/lib/attendance";
import { kstDateKey, useStore } from "@/lib/store";

/** Shows today's attendance reward once, after the user has left the start screen. Granting happens in __root, not here. */
export function AttendancePopup() {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const today = kstDateKey();
  const rec = useStore((s) => s.attendance?.[today]);
  const seen = useStore((s) => s.markAttendancePopupSeen);
  if (!rec || rec.popupSeen || path === "/") return null;
  const sp = specialFor(Number(today.slice(8, 10)));
  const close = () => seen(today);
  return (
    <Modal open onClose={close}>
      <div className="text-center">
        <div className="text-5xl">🎉</div>
        <h2 className="mt-2 font-display text-2xl">오늘의 출석 완료!</h2>
        <p className="mt-1 text-sm text-muted-foreground">개인룸 지갑에 보상이 들어왔어요.</p>
        <div className="mt-4 flex flex-col gap-2">
          <div className="rounded-2xl bg-mint px-4 py-3 font-display text-lg">🍀 +{rec.clovers}</div>
          {rec.granted.map((g, i) => <div key={i} className="rounded-2xl bg-butter px-4 py-3 font-display">✨ 특별 보상 · {grantedLabel(g)}</div>)}
          {rec.pending && sp && <div className="rounded-2xl bg-muted px-4 py-3 text-sm">{sp.emoji} 오늘은 특별 출석일이지만 {sp.label}은 아직 아이템 준비 중이라 지급되지 않았어요. 출석 기록은 남아서, 준비되면 나중에 받을 수 있어요.</div>}
        </div>
        <Btn className="mt-5 w-full" onClick={close}>확인</Btn>
      </div>
    </Modal>
  );
}
