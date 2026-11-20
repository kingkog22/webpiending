import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { FurniturePreviewModal } from "@/components/room/FurniturePreviewModal";
import { FurnitureThumbnail, FurnitureThumbnailQueueHost } from "@/components/room/FurnitureThumbnail";
import { TopBar } from "@/components/ui-kit";
import { furnitureById, PERSONAL_SHOP_FURNITURE } from "@/lib/catalog";
import { useStore } from "@/lib/store";

export const Route = createFileRoute("/shop")({
  head: () => ({
    meta: [
      { title: "가구 상점 — 웹피엔딩" },
      { name: "description", content: "모은 네잎클로버로 새로운 가구를 구매해요." },
      { property: "og:title", content: "가구 상점 — 웹피엔딩" },
      { property: "og:description", content: "개인룸을 꾸밀 16종의 가구를 클로버로 만나보세요." },
    ],
  }),
  component: Shop,
});

type PriceFilter = "all" | 50 | 100 | 180;
const FILTERS: { id: PriceFilter; label: string }[] = [
  { id: "all", label: "🏠 전체 (16)" },
  { id: 50, label: "🍀 50 (8)" },
  { id: 100, label: "🍀 100 (5)" },
  { id: 180, label: "🍀 180 (3)" },
];

function Shop() {
  const nav = useNavigate();
  const owned = useStore((s) => s.owned);
  const placements = useStore((s) => s.placements);
  const clovers = useStore((s) => s.clovers);
  const buy = useStore((s) => s.buy);
  const requestInstallFurniture = useStore((s) => s.requestInstallFurniture);
  const [filter, setFilter] = useState<PriceFilter>("all");
  const [msg, setMsg] = useState<string | null>(null);
  const [previewId, setPreviewId] = useState<string | null>(null);

  const placedIds = new Set(placements.map((p) => p.furnitureId));
  const items = filter === "all" ? PERSONAL_SHOP_FURNITURE : PERSONAL_SHOP_FURNITURE.filter((f) => f.price === filter);
  const ownedShopCount = PERSONAL_SHOP_FURNITURE.filter((f) => owned.includes(f.id)).length;

  const handleBuy = (id: string) => {
    const def = furnitureById(id);
    if (!def) return;
    if (buy(id)) {
      setMsg(`${def.name} 구매 완료! '설치하기'를 눌러 방에 바로 배치해 보세요 🎉`);
    }
  };

  const handleInstall = (id: string) => {
    if (requestInstallFurniture(id)) {
      setPreviewId(null);
      nav({ to: "/personal-room" });
    }
  };

  return (
    <div className="min-h-screen bg-dots px-6 pb-16 pt-28">
      <TopBar title="가구 상점" />
      <FurnitureThumbnailQueueHost />
      <div className="mx-auto max-w-4xl">
        <div className="mb-6 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="-mx-6 flex gap-2 overflow-x-auto px-6 pb-1 md:mx-0 md:overflow-visible md:px-0 md:pb-0">
            {FILTERS.map((t) => (
              <button
                key={String(t.id)}
                onClick={() => setFilter(t.id)}
                className={`shrink-0 whitespace-nowrap rounded-full px-4 py-2 text-sm font-display transition ${
                  filter === t.id ? "bg-primary text-primary-foreground" : "bg-card shadow-soft hover:bg-pink"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2 self-end md:self-auto">
            <span className="rounded-full bg-card px-3 py-2 text-xs text-muted-foreground shadow-soft">
              보유 {ownedShopCount} / {PERSONAL_SHOP_FURNITURE.length}종
            </span>
            <Link to="/personal-room" className="whitespace-nowrap rounded-full bg-card px-4 py-2 text-sm shadow-soft hover:bg-butter">
              🛋️ 개인룸으로
            </Link>
          </div>
        </div>
        {msg && <div className="mb-4 rounded-2xl bg-mint px-4 py-3 text-sm animate-float-up">{msg}</div>}
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">
          {items.map((f) => {
            const has = owned.includes(f.id);
            const isPlaced = placedIds.has(f.id);
            return (
              <div
                key={f.id}
                role="button"
                tabIndex={0}
                onClick={() => setPreviewId(f.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setPreviewId(f.id);
                  }
                }}
                className="group flex cursor-pointer flex-col items-center gap-2 rounded-3xl bg-card p-4 shadow-soft transition hover:-translate-y-0.5 hover:ring-2 hover:ring-primary/30 md:p-5"
              >
                <div className="transition-transform duration-200 group-hover:scale-105">
                  <FurnitureThumbnail furnitureId={f.id} name={f.name} emoji={f.emoji} />
                </div>
                <div className="break-keep text-center font-display text-base md:text-lg">{f.name}</div>
                <div className="text-[11px] text-muted-foreground">
                  {f.kind === "cushion"
                    ? "침대·소파 전용 배치"
                    : f.kind === "top"
                      ? "바닥·가구 위 배치"
                      : f.kind === "flat"
                        ? "바닥 깔기"
                        : "바닥 배치"}
                </div>
                {has ? (
                  isPlaced ? (
                    <button
                      type="button"
                      disabled
                      onClick={(e) => e.stopPropagation()}
                      className="mt-auto w-full whitespace-nowrap rounded-2xl bg-muted py-2 text-sm text-muted-foreground"
                    >
                      설치 완료 ✓
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleInstall(f.id);
                      }}
                      className="mt-auto w-full whitespace-nowrap rounded-2xl bg-pink py-2 font-display text-sm text-foreground transition hover:opacity-90"
                    >
                      설치하기
                    </button>
                  )
                ) : (
                  <button
                    type="button"
                    disabled={clovers < f.price}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleBuy(f.id);
                    }}
                    className="mt-auto w-full whitespace-nowrap rounded-2xl bg-primary py-2 text-sm text-primary-foreground disabled:bg-muted disabled:text-muted-foreground"
                  >
                    🍀 {f.price}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <FurniturePreviewModal
        open={previewId !== null}
        onClose={() => setPreviewId(null)}
        furnitureId={previewId}
        owned={previewId ? owned.includes(previewId) : false}
        placed={previewId ? placedIds.has(previewId) : false}
        clovers={clovers}
        onBuy={handleBuy}
        onInstall={handleInstall}
      />
    </div>
  );
}
