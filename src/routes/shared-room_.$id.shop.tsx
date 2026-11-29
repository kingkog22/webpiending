import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { TopBar } from "@/components/ui-kit";
import { SHARED_SHOP_FURNITURE } from "@/lib/catalog";
import { ME, sharedStateOf, useStore } from "@/lib/store";

export const Route = createFileRoute("/shared-room_/$id/shop")({
  head: () => ({
    meta: [
      { title: "공유룸 가구 상점 — 웹피엔딩" },
      { name: "description", content: "공유룸 클로버로 특별한 놀이·파티 가구 16종을 구매해요." },
      { property: "og:title", content: "공유룸 가구 상점 — 웹피엔딩" },
      { property: "og:description", content: "공유룸 클로버로 특별한 놀이·파티 가구 16종을 구매해요." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SharedShopPage,
});

function SharedShopPage() {
  const { id } = Route.useParams();
  const room = useStore((s) => s.sharedRooms.find((r) => r.id === id));
  const st = useStore((s) => sharedStateOf(s, id));
  const buySharedFurniture = useStore((s) => s.sharedBuyFurniture);
  const [notice, setNotice] = useState<string | null>(null);

  if (!room)
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3">
        <TopBar hideWallet />
        <p>공유룸을 찾을 수 없어요.</p>
        <Link to="/shared-room" className="underline">목록으로</Link>
      </div>
    );

  const isHost = room.hostId === ME.id;

  return (
    <div className="min-h-screen bg-dots px-6 pb-16 pt-24">
      <TopBar title={`${room.name} 상점`} wallet={{ clovers: st.clovers, tickets: st.tickets, hideTickets: true }} />
      <div className="mx-auto max-w-4xl">
        <Link to="/shared-room/$id" params={{ id }} className="mb-4 inline-block rounded-full bg-card px-4 py-2 text-sm shadow-soft hover:bg-mint">← 공유룸으로</Link>
        <header className="rounded-3xl bg-card p-6 text-center shadow-soft">
          <h1 className="font-display text-3xl">🛒 공유룸 가구 상점</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {isHost
              ? "멤버들과 함께 모은 공유 클로버로 특별한 가구를 구매해보세요!"
              : "가구 구매는 방장만 할 수 있어요. 구매한 가구는 꾸미기 권한이 있는 멤버가 배치할 수 있어요."}
          </p>
          {notice && <p className="mt-3 inline-block rounded-full bg-mint px-4 py-1 text-sm font-display">{notice}</p>}
        </header>
        <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
          {SHARED_SHOP_FURNITURE.map((f) => {
            const owned = st.owned.includes(f.id);
            const canBuy = isHost && !owned && st.clovers >= f.price;
            return (
              <div key={f.id} className="flex flex-col items-center justify-between rounded-3xl bg-card p-4 text-center shadow-soft">
                <span className="text-4xl">{f.emoji}</span>
                <div className="mt-2 font-display text-base">{f.name}</div>
                <div className="mt-1 text-xs text-muted-foreground">🍀 {f.price} 클로버</div>
                <button
                  disabled={!canBuy}
                  onClick={() => {
                    const res = buySharedFurniture(room.id, f.id);
                    if (res === "ok") setNotice(`${f.name}을(를) 구매했어요!`);
                    else if (res === "funds") setNotice("공유룸 클로버가 부족해요.");
                    else if (res === "perm") setNotice("방장만 가구를 구매할 수 있어요.");
                  }}
                  className="mt-3 w-full rounded-2xl bg-mint py-2 font-display text-xs transition hover:-translate-y-0.5 disabled:bg-muted disabled:opacity-50 disabled:hover:translate-y-0"
                >
                  {owned ? "보유 중" : isHost ? (st.clovers >= f.price ? "구매하기" : "클로버 부족") : "방장 전용"}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
