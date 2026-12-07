import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { FurniturePreviewModal } from "@/components/room/FurniturePreviewModal";
import { FurnitureThumbnail, FurnitureThumbnailQueueHost } from "@/components/room/FurnitureThumbnail";
import { TopBar } from "@/components/ui-kit";
import { authClient } from "@/lib/auth/client";
import { furnitureById, SHARED_SHOP_FURNITURE, type FurnitureDef } from "@/lib/catalog";
import {
  resolveSharedFurnitureModel,
  type FurnitureModelBinding,
} from "@/lib/furnitureModel";
import { permsOf } from "@/lib/sharedRoom";
import { sharedRoomClient, syncSharedRoomsWithSession } from "@/lib/sharedRoom/client";
import { ME, sharedStateOf, useMyLook, useStore } from "@/lib/store";
import { computeCloverShortage } from "./shop";

export const Route = createFileRoute("/shared-room_/$id/shop")({
  head: () => ({
    meta: [
      { title: "공유룸 가구 상점 — 웹피엔딩" },
      { name: "description", content: "공유룸 클로버로 특별한 놀이·파티 가구 21종을 미리보고 구매해요." },
      { property: "og:title", content: "공유룸 가구 상점 — 웹피엔딩" },
      { property: "og:description", content: "공유룸 클로버로 특별한 놀이·파티 가구 21종을 미리보고 구매해요." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SharedShopPage,
});

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type SharedShopFilter = "all" | "unowned" | "owned" | "low" | "mid" | "high";

export type SharedShopFurnitureModelBinding = FurnitureModelBinding;

/** Re-exported from `@/lib/furnitureModel` so all 4 shared-room surfaces share one model resolver. */
export const resolveSharedShopFurnitureModel = resolveSharedFurnitureModel;

const SHARED_SHOP_FILTERS: readonly { id: SharedShopFilter; label: string }[] = [
  { id: "all", label: "전체" },
  { id: "unowned", label: "미보유" },
  { id: "owned", label: "보유 중" },
  { id: "low", label: "50 이하" },
  { id: "mid", label: "60~90" },
  { id: "high", label: "100 이상" },
];

export function filterSharedShopFurniture(
  items: readonly FurnitureDef[],
  ownedIds: readonly string[],
  filter: SharedShopFilter,
): FurnitureDef[] {
  const ownedSet = new Set(ownedIds);
  return items.filter((item) => {
    if (filter === "unowned") return !ownedSet.has(item.id);
    if (filter === "owned") return ownedSet.has(item.id);
    if (filter === "low") return item.price <= 50;
    if (filter === "mid") return item.price >= 60 && item.price <= 90;
    if (filter === "high") return item.price >= 100;
    return true;
  });
}

function placementLabel(def: FurnitureDef): string {
  if (def.kind === "cushion") return "침대·소파 전용 배치";
  if (def.kind === "top") return "바닥·가구 위 배치";
  if (def.kind === "flat") return "바닥 깔기";
  return "바닥 배치";
}

export function SharedShopPage() {
  const { id } = Route.useParams();
  return <SharedShopView id={id} />;
}

export function SharedShopView({ id }: { id: string }) {
  const nav = useNavigate();
  const room = useStore((s) => s.sharedRooms.find((r) => r.id === id));
  const st = useStore((s) => sharedStateOf(s, id));
  const roomPerms = useStore((s) => s.sharedPerms?.[id]);
  const sharedRoomOwnerId = useStore((s) => s.sharedRoomOwnerId);
  const myLook = useMyLook();
  const buySharedFurniture = useStore((s) => s.sharedBuyFurniture);
  const requestSharedInstall = useStore((s) => s.requestSharedInstallFurniture);

  const [filter, setFilter] = useState<SharedShopFilter>("all");
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [shortageInfo, setShortageInfo] = useState<{
    name: string;
    required: number;
    owned: number;
    shortage: number;
  } | null>(null);
  const [syncing, setSyncing] = useState(
    () => !room && sharedRoomClient.connected && authClient.connected,
  );

  const isRemoteRoom = Boolean(sharedRoomClient.connected && sharedRoomOwnerId && UUID_RE.test(id));
  const myMember = room?.members.find((m) => m.id === ME.id);
  const myName = myMember?.name ?? ME.name;
  const myColor = myMember?.color ?? ME.color;
  const myStartX = typeof myMember?.x === "number" && Number.isFinite(myMember.x) ? myMember.x : 0;
  const myStartZ = typeof myMember?.z === "number" && Number.isFinite(myMember.z) ? myMember.z : 0.8;

  // Direct URL entry / hard reload recovery: hydrate shared rooms from backend when connected
  useEffect(() => {
    if (room || !sharedRoomClient.connected || !authClient.connected) {
      setSyncing(false);
      return;
    }
    let cancelled = false;
    setSyncing(true);
    void authClient
      .getSession()
      .then((u) => {
        if (u?.id) return syncSharedRoomsWithSession(u.id);
        return undefined;
      })
      .finally(() => {
        if (!cancelled) setSyncing(false);
      });
    return () => {
      cancelled = true;
    };
  }, [room]);

  // Keep shared-room Presence alive while on the shop sub-page so the character stays in the 3D room with 🛒 badge
  useEffect(() => {
    if (!isRemoteRoom || !room) return;
    const handle = sharedRoomClient.joinLiveSession(
      id,
      { name: myName, color: myColor, x: myStartX, z: myStartZ, look: myLook, subPage: "shop" },
      {
        onOnlineUsersChange: () => {},
        onMemberMotion: () => {},
      },
    );
    sharedRoomClient.setLiveSubPage?.(id, "shop");
    return () => {
      handle.unsubscribe();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRemoteRoom, id, myName, myColor]);

  const items = useMemo(
    () => filterSharedShopFurniture(SHARED_SHOP_FURNITURE, st.owned, filter),
    [st.owned, filter],
  );

  const ownedShopCount = useMemo(
    () => SHARED_SHOP_FURNITURE.filter((f) => st.owned.includes(f.id)).length,
    [st.owned],
  );

  const placedIds = useMemo(() => new Set(st.placements.map((p) => p.furnitureId)), [st.placements]);

  if (!room) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-dots px-6">
        <TopBar
          title="공유룸 가구 상점"
          hideWallet
          backLabel="목록으로"
          onBack={() => void nav({ to: "/shared-room" })}
        />
        {syncing ? (
          <div className="rounded-3xl bg-card px-8 py-6 text-center shadow-soft">
            <p className="font-display text-lg">공유룸 정보를 불러오는 중…</p>
            <p className="mt-1 text-xs text-muted-foreground">잠시만 기다려 주세요.</p>
          </div>
        ) : (
          <div className="rounded-3xl bg-card px-8 py-6 text-center shadow-soft">
            <p className="font-display text-lg">공유룸을 찾을 수 없어요.</p>
            <Link to="/shared-room" className="mt-3 inline-block rounded-full bg-mint px-4 py-2 text-sm font-display">
              공유룸 목록으로
            </Link>
          </div>
        )}
      </div>
    );
  }

  const myPerms = permsOf(room, roomPerms, ME.id);
  const canPurchase = myPerms.purchase;
  const canDecorate = myPerms.decorate;

  const handleInstall = (furnitureId: string) => {
    const def = furnitureById(furnitureId);
    if (!def) return;
    if (!canDecorate) {
      setNotice("꾸미기 권한이 있는 멤버만 가구를 설치할 수 있어요.");
      return;
    }
    if (placedIds.has(furnitureId)) {
      setNotice("이미 공유룸에 설치된 가구예요.");
      return;
    }
    if (requestSharedInstall(room.id, furnitureId)) {
      setPreviewId(null);
      void nav({ to: "/shared-room/$id", params: { id } });
    }
  };

  const handleBuy = (furnitureId: string) => {
    const def = furnitureById(furnitureId);
    if (!def) return;
    if (st.owned.includes(furnitureId)) {
      setNotice(`이미 보유 중인 가구예요.`);
      return;
    }
    if (!canPurchase) {
      setNotice("방장만 공유룸 가구를 구매할 수 있어요.");
      return;
    }
    const shortage = computeCloverShortage(def.price, st.clovers);
    if (shortage.isShort) {
      setShortageInfo({ name: def.name, ...shortage });
      return;
    }
    const res = buySharedFurniture(room.id, furnitureId);
    if (res === "ok") {
      setNotice(`${def.name} 구매 완료! '설치하기'를 눌러 공유룸에 바로 배치해 보세요 🎉`);
    } else if (res === "funds") {
      setShortageInfo({ name: def.name, ...computeCloverShortage(def.price, st.clovers) });
    } else if (res === "perm") {
      setNotice("방장만 공유룸 가구를 구매할 수 있어요.");
    } else if (res === "owned") {
      setNotice("이미 보유 중인 가구예요.");
    }
  };

  const previewDef = previewId ? furnitureById(previewId) : undefined;
  const previewModel = previewId ? resolveSharedShopFurnitureModel(previewId) : null;
  const previewOwned = previewId ? st.owned.includes(previewId) : false;
  const previewPlaced = previewId ? placedIds.has(previewId) : false;
  const previewNotice = previewOwned
    ? previewPlaced
      ? "보유 중이며 현재 공유룸에 배치된 가구예요."
      : "보유 중인 공유룸 가구예요. 공유룸으로 돌아가 꾸미기 모드에서 배치할 수 있어요."
    : canPurchase
      ? "공유룸 클로버로 구매하면 공유룸 멤버들과 함께 배치해 꾸밀 수 있어요."
      : "미리보기는 모든 멤버가 자유롭게 볼 수 있어요. 가구 구매는 방장만 할 수 있어요.";

  return (
    <div className="min-h-screen bg-dots px-6 pb-16 pt-24">
      <FurnitureThumbnailQueueHost />
      <TopBar
        title="공유룸 가구 상점"
        wallet={{ clovers: st.clovers, tickets: st.tickets, hideTickets: true }}
        backLabel="공유룸으로"
        onBack={() => void nav({ to: "/shared-room/$id", params: { id } })}
      />

      <div className="mx-auto max-w-5xl">
        {/* Shared-room shop identity & balance banner */}
        <section className="mb-5 rounded-3xl bg-card p-5 shadow-soft md:p-6">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-mint px-3 py-1 font-display text-xs text-foreground">
                  🤝 공유룸 전용 상점
                </span>
                <span className="rounded-full bg-muted px-3 py-1 text-xs text-muted-foreground">
                  {room.name}
                </span>
              </div>
              <h1 className="mt-2 font-display text-2xl text-foreground md:text-3xl">
                🛒 공유룸 가구 상점
              </h1>
              <p className="mt-1 text-xs text-muted-foreground md:text-sm">
                {canPurchase
                  ? `멤버들과 함께 모은 공유룸 클로버로 특별한 놀이·파티 가구 ${SHARED_SHOP_FURNITURE.length}종을 구매해보세요!`
                  : "모든 멤버가 가구 목록과 3D 미리보기를 볼 수 있어요. 가구 구매는 방장만 할 수 있어요."}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="rounded-2xl bg-cream px-4 py-2.5 text-center shadow-soft">
                <div className="text-[11px] text-muted-foreground">공유룸 클로버</div>
                <div className="font-display text-lg text-foreground">🍀 {st.clovers}</div>
              </div>
              <div className="rounded-2xl bg-cream px-4 py-2.5 text-center shadow-soft">
                <div className="text-[11px] text-muted-foreground">보유 가구</div>
                <div className="font-display text-lg text-foreground">
                  {ownedShopCount} / {SHARED_SHOP_FURNITURE.length}종
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Filters */}
        <div className="mb-6 flex items-center">
          <div className="-mx-6 flex gap-2 overflow-x-auto px-6 pb-1 md:mx-0 md:overflow-visible md:px-0 md:pb-0">
            {SHARED_SHOP_FILTERS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setFilter(t.id)}
                className={`shrink-0 whitespace-nowrap rounded-full px-4 py-2 text-sm font-display transition ${
                  filter === t.id
                    ? "bg-primary text-primary-foreground"
                    : "bg-card shadow-soft hover:bg-pink"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {notice && (
          <div role="status" className="mb-4 rounded-2xl bg-mint px-4 py-3 text-sm animate-float-up">
            {notice}
          </div>
        )}

        {items.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-3xl bg-card p-10 text-center shadow-soft">
            <p className="font-display text-base text-foreground">조건에 맞는 공유룸 가구가 없어요.</p>
            <button
              type="button"
              onClick={() => setFilter("all")}
              className="rounded-full bg-mint px-4 py-2 font-display text-xs text-foreground transition hover:opacity-90"
            >
              전체 가구 보기
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">
            {items.map((f) => {
              const owned = st.owned.includes(f.id);
              const placed = placedIds.has(f.id);
              const model = resolveSharedShopFurnitureModel(f.id);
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
                  className="group relative flex cursor-pointer flex-col items-center gap-2 rounded-3xl bg-card p-4 shadow-soft transition hover:-translate-y-0.5 hover:ring-2 hover:ring-primary/30 md:p-5"
                >
                  <div className="relative transition-transform duration-200 group-hover:scale-105">
                    <FurnitureThumbnail
                      furnitureId={model.modelId}
                      themeId={model.themeId}
                      name={f.name}
                      emoji={f.emoji}
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-1.5">
                    <div className="break-keep text-center font-display text-base md:text-lg">
                      {f.name}
                    </div>
                    {owned ? (
                      <span className="rounded-full bg-mint px-2 py-0.5 text-[10px] font-display text-foreground">
                        보유 중
                      </span>
                    ) : (
                      <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">
                        미보유
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-muted-foreground">{placementLabel(f)}</div>
                  <div className="text-xs font-display text-foreground">🍀 {f.price} 클로버</div>

                  <div className="mt-auto flex w-full flex-col gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setPreviewId(f.id);
                      }}
                      className="w-full whitespace-nowrap rounded-2xl bg-muted/80 py-1.5 font-display text-xs text-foreground transition hover:bg-butter"
                    >
                      🔍 미리보기
                    </button>
                    {owned ? (
                      placed ? (
                        <button
                          type="button"
                          disabled
                          onClick={(e) => e.stopPropagation()}
                          className="w-full whitespace-nowrap rounded-2xl bg-muted py-2 text-sm text-muted-foreground"
                        >
                          설치 완료
                        </button>
                      ) : !canDecorate ? (
                        <button
                          type="button"
                          disabled
                          onClick={(e) => e.stopPropagation()}
                          className="w-full whitespace-nowrap rounded-2xl bg-muted py-2 font-display text-xs text-muted-foreground"
                        >
                          꾸미기 권한 필요 🔒
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleInstall(f.id);
                          }}
                          className="w-full whitespace-nowrap rounded-2xl bg-pink py-2 font-display text-sm text-foreground transition hover:opacity-90"
                        >
                          설치하기
                        </button>
                      )
                    ) : !canPurchase ? (
                      <button
                        type="button"
                        disabled
                        onClick={(e) => e.stopPropagation()}
                        className="w-full whitespace-nowrap rounded-2xl bg-muted py-2 font-display text-xs text-muted-foreground"
                      >
                        방장 전용 🔒
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleBuy(f.id);
                        }}
                        className="w-full whitespace-nowrap rounded-2xl bg-primary py-2 font-display text-sm text-primary-foreground transition hover:opacity-95"
                      >
                        🍀 {f.price} 구매
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <FurniturePreviewModal
        open={previewId !== null}
        onClose={() => setPreviewId(null)}
        furnitureId={previewModel?.modelId ?? null}
        themeId={previewModel?.themeId ?? "basic"}
        themeOwned
        owned={previewOwned}
        placed={previewPlaced}
        clovers={st.clovers}
        hideThemeBadge
        noticeText={previewNotice}
        footerSlot={
          previewDef ? (
            previewOwned ? (
              previewPlaced ? (
                <button
                  type="button"
                  disabled
                  className="flex-1 whitespace-nowrap rounded-2xl bg-muted py-3 text-sm text-muted-foreground"
                >
                  설치 완료
                </button>
              ) : !canDecorate ? (
                <button
                  type="button"
                  disabled
                  className="flex-1 whitespace-nowrap rounded-2xl bg-muted py-3 font-display text-sm text-muted-foreground"
                >
                  꾸미기 권한 필요 🔒
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => handleInstall(previewDef.id)}
                  className="flex-1 whitespace-nowrap rounded-2xl bg-pink py-3 font-display text-sm text-foreground transition hover:opacity-90"
                >
                  설치하기
                </button>
              )
            ) : !canPurchase ? (
              <button
                type="button"
                disabled
                className="flex-1 whitespace-nowrap rounded-2xl bg-muted py-3 font-display text-sm text-muted-foreground"
              >
                방장 전용 🔒
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleBuy(previewDef.id)}
                className="flex-1 whitespace-nowrap rounded-2xl bg-primary py-3 font-display text-sm text-primary-foreground transition hover:opacity-95"
              >
                🍀 {previewDef.price} 클로버로 구매하기
              </button>
            )
          ) : undefined
        }
      />

      {/* Service-native Clover Shortage Popup (sits above 3D preview modal without closing it) */}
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
              공유룸 클로버가 부족해요!
            </h3>
            <p className="mt-1.5 text-sm text-muted-foreground">
              {shortageInfo.name}을(를) 구매하기 위한 공유룸 클로버가 부족해요.
            </p>
            <div className="mt-4 w-full space-y-2 rounded-2xl bg-card p-4 text-sm shadow-soft">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">필요한 클로버</span>
                <span className="font-display text-foreground">{shortageInfo.required}개</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">보유 공유룸 클로버</span>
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
