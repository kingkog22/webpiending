import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { FurniturePreviewModal } from "@/components/room/FurniturePreviewModal";
import { FurnitureThumbnail, FurnitureThumbnailQueueHost } from "@/components/room/FurnitureThumbnail";
import { TopBar } from "@/components/ui-kit";
import {
  furnitureById,
  PERSONAL_SHOP_FURNITURE,
  PERSONAL_THEME_CATALOG,
  THEMES,
  type ThemeDef,
  type ThemeId,
} from "@/lib/catalog";
import { useStore } from "@/lib/store";

/** Dev-only: allows inspecting unreleased seasonal themes in the shop without exposing them to general users. */
const DEV_PREVIEW_ENABLED = import.meta.env.DEV;

export function getShopThemeTabs(isDev: boolean): ThemeDef[] {
  return isDev ? PERSONAL_THEME_CATALOG : THEMES;
}

export function isShopThemeOwned(themeId: ThemeId, ownedThemes: ThemeId[]): boolean {
  return themeId === "basic" || ownedThemes.includes(themeId);
}

/** Pure purchase eligibility guard enforcing unlocked-theme policy on all seasonal themes. */
export function canPurchaseInShopTheme(
  themeId: ThemeId,
  ownedThemes: ThemeId[],
  furnitureId: string,
  ownedFurniture: string[],
): boolean {
  if (!isShopThemeOwned(themeId, ownedThemes)) return false;
  if (ownedFurniture.includes(furnitureId)) return false;
  return Boolean(furnitureById(furnitureId));
}

/** Pure clover-shortage calculation used by all shop purchase entry points (cards + 3D preview modal). */
export function computeCloverShortage(required: number, ownedClovers: number): {
  required: number;
  owned: number;
  shortage: number;
  isShort: boolean;
} {
  const safeOwned = Math.max(0, ownedClovers);
  const shortage = Math.max(0, required - safeOwned);
  return { required, owned: safeOwned, shortage, isShort: shortage > 0 };
}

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
  const ownedThemes = useStore((s) => s.ownedThemes);
  const placements = useStore((s) => s.placements);
  const clovers = useStore((s) => s.clovers);
  const buy = useStore((s) => s.buy);
  const requestInstallFurniture = useStore((s) => s.requestInstallFurniture);
  // Local shop theme selection only — completely separate from the personal room's active theme.
  const [selectedTheme, setSelectedTheme] = useState<ThemeId>("basic");
  const [filter, setFilter] = useState<PriceFilter>("all");
  const [msg, setMsg] = useState<string | null>(null);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [shortageInfo, setShortageInfo] = useState<{ required: number; owned: number; shortage: number } | null>(null);

  const themeTabs = getShopThemeTabs(DEV_PREVIEW_ENABLED);
  const activeTab = themeTabs.find((t) => t.id === selectedTheme) ?? themeTabs[0]!;
  const themeOwned = isShopThemeOwned(activeTab.id, ownedThemes);

  const placedIds = new Set(placements.map((p) => p.furnitureId));
  const items = filter === "all" ? PERSONAL_SHOP_FURNITURE : PERSONAL_SHOP_FURNITURE.filter((f) => f.price === filter);
  const ownedShopCount = PERSONAL_SHOP_FURNITURE.filter((f) => owned.includes(f.id)).length;

  const handleBuy = (id: string) => {
    if (!canPurchaseInShopTheme(activeTab.id, ownedThemes, id, owned)) return;
    const def = furnitureById(id);
    if (!def) return;
    const check = computeCloverShortage(def.price, clovers);
    if (check.isShort) {
      setShortageInfo({ required: check.required, owned: check.owned, shortage: check.shortage });
      return;
    }
    if (buy(id)) {
      setMsg(`${def.name} 구매 완료! '설치하기'를 눌러 방에 바로 배치해 보세요 🎉`);
    }
  };

  const handleInstall = (id: string) => {
    if (!themeOwned) return;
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
        {/* Theme preview tabs (above price filters) */}
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="-mx-6 flex gap-2 overflow-x-auto px-6 pb-1 md:mx-0 md:overflow-visible md:px-0 md:pb-0">
            {themeTabs.map((t) => {
              const unlocked = isShopThemeOwned(t.id, ownedThemes);
              const isSelected = activeTab.id === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSelectedTheme(t.id)}
                  className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-4 py-2 text-sm font-display transition ${
                    isSelected
                      ? "bg-primary text-primary-foreground shadow-soft"
                      : "bg-card text-foreground shadow-soft hover:bg-pink"
                  }`}
                >
                  <span>
                    {t.emoji} {t.name}
                  </span>
                  {!unlocked && (
                    <span aria-label="미보유 테마" className="text-xs opacity-85">
                      🔒
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          {!themeOwned && (
            <span className="rounded-full bg-butter/70 px-3 py-1.5 text-xs text-foreground shadow-soft">
              🔒 {activeTab.name} 테마 미리보기 · 해금 후 적용 가능
            </span>
          )}
        </div>

        {/* Price filters & summary */}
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
                className="group relative flex cursor-pointer flex-col items-center gap-2 rounded-3xl bg-card p-4 shadow-soft transition hover:-translate-y-0.5 hover:ring-2 hover:ring-primary/30 md:p-5"
              >
                {/* Thumbnail with unobtrusive top-right lock icon when viewing an unowned theme */}
                <div className="relative transition-transform duration-200 group-hover:scale-105">
                  <FurnitureThumbnail
                    furnitureId={f.id}
                    themeId={activeTab.id}
                    name={f.name}
                    emoji={f.emoji}
                  />
                  {!themeOwned && (
                    <span
                      title={`${activeTab.name} 테마 미보유`}
                      aria-label={`${activeTab.name} 테마 미보유`}
                      className="pointer-events-none absolute -right-1 -top-1 flex h-6 w-6 items-center justify-center rounded-full border border-border bg-card/95 text-xs shadow-sm"
                    >
                      🔒
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <div className="break-keep text-center font-display text-base md:text-lg">{f.name}</div>
                  {!has && (
                    <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">
                      미보유
                    </span>
                  )}
                </div>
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
                  !themeOwned ? (
                    <button
                      type="button"
                      disabled
                      onClick={(e) => e.stopPropagation()}
                      className="mt-auto w-full whitespace-nowrap rounded-2xl bg-muted py-2 text-xs text-muted-foreground"
                    >
                      🔒 테마 해금 후 사용
                    </button>
                  ) : isPlaced ? (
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
                ) : !themeOwned ? (
                  <button
                    type="button"
                    disabled
                    onClick={(e) => e.stopPropagation()}
                    className="mt-auto w-full whitespace-nowrap rounded-2xl bg-muted py-2 text-xs text-muted-foreground"
                  >
                    🔒 테마 해금 후 구매
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleBuy(f.id);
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

      <FurniturePreviewModal
        open={previewId !== null}
        onClose={() => setPreviewId(null)}
        furnitureId={previewId}
        themeId={activeTab.id}
        themeOwned={themeOwned}
        owned={previewId ? owned.includes(previewId) : false}
        placed={previewId ? placedIds.has(previewId) : false}
        clovers={clovers}
        onBuy={handleBuy}
        onInstall={handleInstall}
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
            aria-labelledby="clover-shortage-title"
            className="flex w-full max-w-sm flex-col items-center rounded-3xl border border-border bg-cream p-6 text-center shadow-soft animate-pop"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-2 flex h-14 w-14 items-center justify-center rounded-full bg-card text-3xl shadow-soft">
              🍀
            </div>
            <h3 id="clover-shortage-title" className="font-display text-xl text-foreground">
              클로버가 부족해요!
            </h3>
            <p className="mt-1.5 text-sm text-muted-foreground">
              가구를 구매하기 위한 클로버가 부족해요.
            </p>
            <div className="mt-4 w-full space-y-2 rounded-2xl bg-card p-4 text-sm shadow-soft">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">필요한 클로버</span>
                <span className="font-display text-foreground">{shortageInfo.required}개</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">보유 클로버</span>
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
