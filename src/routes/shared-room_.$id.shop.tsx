import { createFileRoute, Link } from "@tanstack/react-router";
import { TopBar } from "@/components/ui-kit";

export const Route = createFileRoute("/shared-room_/$id/shop")({
  head: () => ({
    meta: [
      { title: "공유룸 가구 안내 — 웹피엔딩" },
      { name: "description", content: "공유룸의 기본 가구는 모두 무료로 사용할 수 있어요." },
      { property: "og:title", content: "공유룸 가구 안내 — 웹피엔딩" },
      { property: "og:description", content: "공유룸의 기본 가구는 모두 무료로 사용할 수 있어요." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SharedShopClosed,
});

/** The shared-room shop is retired: basic furniture is free; stored wallet/purchase data is kept but unused. */
function SharedShopClosed() {
  const { id } = Route.useParams();
  return (
    <div className="min-h-screen bg-dots px-6 pb-16 pt-28">
      <TopBar title="공유룸 가구" />
      <div className="mx-auto max-w-md rounded-3xl bg-card p-6 text-center shadow-soft">
        <div className="text-4xl">🪑</div>
        <h1 className="mt-2 font-display text-2xl">공유룸 상점은 쉬고 있어요</h1>
        <p className="mt-2 text-sm text-muted-foreground">공유룸의 기본 가구는 이제 모두 무료예요. 꾸미기 권한이 있으면 방에서 바로 놓을 수 있어요.</p>
        <Link to="/shared-room/$id" params={{ id }} className="mt-4 inline-block rounded-full bg-mint px-5 py-2 font-display">← 공유룸으로</Link>
      </div>
    </div>
  );
}
