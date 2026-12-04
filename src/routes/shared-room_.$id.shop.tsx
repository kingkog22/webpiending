import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { FurniturePreviewModal } from "@/components/room/FurniturePreviewModal";
import { FurnitureThumbnail, FurnitureThumbnailQueueHost } from "@/components/room/FurnitureThumbnail";
import { TopBar } from "@/components/ui-kit";
import { authClient } from "@/lib/auth/client";
import { SHARED_SHOP_FURNITURE, furnitureById, type FurnitureDef } from "@/lib/catalog";
import { sharedRoomClient, syncSharedRoomsWithSession } from "@/lib/sharedRoom/client";
import { ME, sharedStateOf, useStore } from "@/lib/store";
import { computeCloverShortage } from "./shop";

export const Route = createFileRoute("/shared-room_/$id/shop")({
  head: () => ({
    meta: [
      { title: "공유룸 가구 상점 — 웹피엔딩" },
      { name: "description", content: "공유룸 클로버로 특별한 놀이·파티 가구 21종을 구매해요." },
      { property: "og:title", content: "공유룸 가구 상점 — 웹피엔딩" },
      { property: "og:description", content: "공유룸 클로버로 특별한 놀이·파티 가구 21종을 구매해요." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SharedShopPage,
});

type SharedPriceFilter = "all" | "low" | "mid" | "high";

export function sortSharedShopFurniture(list: FurnitureDef[]): FurnitureDef[] {
  return [...list].sort((a, b) => a.price - b.price || a.name.localeCompare(b.name, "ko"));
}

function matchesSharedFilter(f: FurnitureDef, filter: SharedPriceFilter): boolean {
  if (filter === "all") return true;
  if (filter === "low") return f.price <= 60;
  if (filter === "mid") return f.price > 60 && f.price <= 85;
  return f.price > 85;
}

const SHARED_FILTERS: { id: SharedPriceFilter; label: string }[] = [
  { id: "all", label: `🏡 전체 (${SHARED_SHOP_FURNITURE.length})` },
  { id: "low", label: `🍀 30~60 (${SHARED_SHOP_FURNITURE.filter((f) => matchesSharedFilter(f, "low")).length})` },
  { id: "mid", label: `🍀 65~85 (${SHARED_SHOP_FURNITURE.filter((f) => matchesSharedFilter(f, "mid")).length})` },
  { id: "high", label: `🍀 90~150 (${SHARED_SHOP_FURNITURE.filter((f) => matchesSharedFilter(f, "high")).length})` },
];

function SharedShopPage() {
  const { id } = Route.useParams();
  const nav = useNavigate();
  const room = useStore((s) => s.sharedRooms.find((r) => r.id === id));
  const st = useStore((s) => sharedStateOf(s, id));
  const buySharedFurniture = useStore((s) => s.sharedBuyFurniture);
  const [filter, setFilter] = useState<SharedPriceFilter>("all");
  const [notice, setNotice] = useState<string | null>(null);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [shortageInfo, setShortageInfo] = useState<{ required: number; owned: number; shortage: number } | null>(null);

  useEffect(() => {
    if (room || !sharedRoomClient.connected || !authClient.connected) return;
    void authClient.getSession().then((u) => {
      if (u?.id) {
        void syncSharedRoomsWithSession(u.id);
      }
    });
  }, [room]);

  if (!room) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3">
        <TopBar hideWallet />
        <p>공유룸을 찾을 수 없어요.</p>
        <Link to="/shared-room" className="underline">목록으로</Link>
      </div>
    );
  }

  const isHost = room.hostId === ME.id;
  const placedIds = new Set(st.placements.map((p) => p.furnitureId));
  const items = sortSharedShopFurniture(SHARED_SHOP_FURNITURE.filter((f) => matchesSharedFilter(f, filter)));
  const ownedShopCount = SHARED_SHOP_FURNITURE.filter((f) => st.owned.includes(f.id)).length;

  const handleBuyShared = (fid: string) => {
    const def = furnitureById(fid);
    if (!def) return;
    if (!isHost) {
      setNotice("방장만 공유룸 가구를 구매할 수 있어요.");
      return;
    }
    if (st.owned.includes(fid)) return;
    const check = computeCloverShortage(def.price, st.clovers);
    if (check.isShort) {
      setShortageInfo({ required: check.required, owned: check.owned, shortage: check.shortage });
      return;
    }
    const res = buySharedFurniture(room.id, fid);
    if (res === "ok") {
      setNotice(`${def.name} 구매 완료! 공유룸 '가구 꾸미기'에서 배치해 보세요 🎉`);
    } else if (res === "funds") {
      setShortageInfo({ required: def.price, owned: st.clovers, shortage: Math.max(0, def.price - st.clovers) });
    } else if (res === "perm") {
      setNotice("방장만 공유룸 가구를 구매할 수 있어요.");
    }
  };

  return (
    <div className="min-h-screen bg-dots px-6 pb-16 pt-28">
      <TopBar
        title="공유룸 가구 상점"
        wallet={{ clovers: st.clovers, tickets: st.tickets, label: room.name, hideTickets: true }}
        onBack={() => void nav({ to: "/shared-room/$id", params: { id: room.id } })}
      />
      <FurnitureThumbnailQueueHost />

      <div className="mx-auto max-w-4xl">
        {/* Price filters, owned counter badge & back-to-shared-room button (matching personal shop layout) */}
        <div className="mb-3 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="-mx-6 flex gap-2 overflow-x-auto px-6 pb-1 md:mx-0 md:overflow-visible md:px-0 md:pb-0">
            {SHARED_FILTERS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setFilter(t.id)}
                className={`shrink-0 whitespace-nowrap rounded-full px-4 py-2 text-sm font-display transition ${
                  filter === t.id ? "bg-primary text-primary-foreground shadow-soft" : "bg-card shadow-soft hover:bg-pink"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2 self-end md:self-auto">
            <span className="rounded-full bg-card px-3 py-2 text-xs text-muted-foreground shadow-soft">
              보유 {ownedShopCount} / {SHARED_SHOP_FURNITURE.length}종
            </span>
            <Link
              to="/shared-room/$id"
              params={{ id: room.id }}
              className="whitespace-nowrap rounded-full bg-card px-4 py-2 text-sm shadow-soft transition hover:bg-butter"
            >
              🏡 공유룸으로
            </Link>
          </div>
        </div>

        {/* Host / member purchase guide bar */}
        <div className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-card/85 px-4 py-2.5 text-xs text-muted-foreground shadow-soft">
          <span>
            {isHost
              ? `👑 ${room.name} 방장 권한으로 공유 클로버 가구를 구매할 수 있어요. 카드를 누르면 3D로 360° 미리볼 수 있어요.`
              : "🔒 가구 구매는 방장만 할 수 있어요. 카드를 누르면 3D로 360° 미리볼 수 있고, 구매된 가구는 꾸미기 권한으로 배치할 수 있어요."}
          </span>
        </div>

        {notice && <div className="mb-4 rounded-2xl bg-mint px-4 py-3 text-sm animate-float-up">{notice}</div>}

        {/* 4-column furniture card grid with baked 3D thumbnails */}
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">
          {items.map((f) => {
            const has = st.owned.includes(f.id);
            const isPlaced = placedIds.has(f.id);
            return (
              <div
                key={f.id}
                role="button"
                tabIndex={0}
                onClick={() => {
                  setNotice(null);
                  setPreviewId(f.id);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setNotice(null);
                    setPreviewId(f.id);
                  }
                }}
                className="group relative flex h-full cursor-pointer flex-col items-center gap-2 rounded-3xl bg-card p-4 shadow-soft transition hover:-translate-y-0.5 hover:ring-2 hover:ring-primary/30 md:p-5"
              >
                {/* 3D Furniture Thumbnail */}
                <div className="relative transition-transform duration-200 group-hover:scale-105">
                  <FurnitureThumbnail
                    furnitureId={f.id}
                    themeId="basic"
                    name={f.name}
                    emoji={f.emoji}
                  />
                </div>

                {/* Fixed-height Name + Ownership Badge block so 1-line & 2-line titles share identical card height */}
                <div className="flex min-h-[4.25rem] w-full flex-col items-center justify-center gap-1">
                  <div className="line-clamp-2 break-keep text-center font-display text-base leading-snug md:text-[17px]">
                    {f.name}
                  </div>
                  {has ? (
                    <span className="rounded-full bg-mint px-2 py-0.5 text-[10px] font-display text-foreground">
                      보유중
                    </span>
                  ) : (
                    <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">
                      미보유
                    </span>
                  )}
                </div>

                {/* Placement Type Sub-label */}
                <div className="text-[11px] text-muted-foreground">
                  {f.kind === "top"
                    ? "바닥·가구 위 배치"
                    : f.kind === "flat"
                      ? "바닥 깔기"
                      : "바닥 배치"}
                </div>

                {/* Bottom Action Button */}
                {has ? (
                  <button
                    type="button"
                    disabled
                    onClick={(e) => e.stopPropagation()}
                    className="mt-auto w-full whitespace-nowrap rounded-2xl bg-muted py-2 text-sm text-muted-foreground"
                  >
                    {isPlaced ? "배치 완료 ✓" : "보유 완료 ✓"}
                  </button>
                ) : !isHost ? (
                  <button
                    type="button"
                    disabled
                    onClick={(e) => e.stopPropagation()}
                    className="mt-auto w-full whitespace-nowrap rounded-2xl bg-muted py-2 text-xs text-muted-foreground"
                  >
                    🔒 방장 전용 · 🍀 {f.price}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleBuyShared(f.id);
                    }}
                    className="mt-auto w-full whitespace-nowrap rounded-2xl bg-primary py-2 font-display text-sm text-primary-foreground transition hover:opacity-95"
                  >
                    🍀 {f.price}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* 3D Furniture 360° Preview Modal */}
      <FurniturePreviewModal
        open={previewId !== null}
        onClose={() => setPreviewId(null)}
        furnitureId={previewId}
        roomScope="shared"
        owned={previewId ? st.owned.includes(previewId) : false}
        placed={previewId ? placedIds.has(previewId) : false}
        canPurchase={isHost}
        clovers={st.clovers}
        actionMessage={notice}
        onBuy={handleBuyShared}
      />

      {/* Service-native Shared Clover Shortage Popup (sits above 3D preview modal without closing it) */}
      {shortageInfo && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-foreground/35 p-4 backdrop-blur-sm"
          onClick={() => setShortageInfo(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="shared-clover-shortage-title"
            className="flex w-full max-w-sm flex-col items-center rounded-3xl border border-border bg-cream p-6 text-center shadow-soft animate-pop"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-2 flex h-14 w-14 items-center justify-center rounded-full bg-card text-3xl shadow-soft">
              🍀
            </div>
            <h3 id="shared-clover-shortage-title" className="font-display text-xl text-foreground">
              공유 클로버가 부족해요!
            </h3>
            <p className="mt-1.5 text-sm text-muted-foreground">
              가구를 구매하기 위한 공유룸 클로버가 부족해요.
            </p>
            <div className="mt-4 w-full space-y-2 rounded-2xl bg-card p-4 text-sm shadow-soft">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">필요한 클로버</span>
                <span className="font-display text-foreground">{shortageInfo.required}개</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">보유 공유 클로버</span>
                <span className="font-display text-foreground">{shortageInfo.owned}개</span>
              </div>
              <div className="flex items-center justify-between border-t border-border pt-2">
                <span className="text-muted-foreground">부족한 클로버</span>
                <span className="font-display text-rose-500">{shortageInfo.shortage}개</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShortageInfo(null)}
              className="mt-5 w-full rounded-2xl bg-primary py-3 font-display text-sm text-primary-foreground transition hover:opacity-95"
            >
              확인
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
