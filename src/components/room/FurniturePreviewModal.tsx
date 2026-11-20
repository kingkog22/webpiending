import { ClientOnly } from "@tanstack/react-router";
import { lazy, Suspense, type ReactNode } from "react";
import { furnitureById, type FurnitureDef, type ThemeId } from "@/lib/catalog";

const FurniturePreview = lazy(() => import("./FurniturePreview"));

function PreviewLoading() {
  return (
    <div className="flex h-full w-full items-center justify-center text-sm text-muted-foreground">
      <span className="animate-pulse font-display">3D 가구를 불러오는 중…</span>
    </div>
  );
}

function placementLabel(def: FurnitureDef): string {
  if (def.kind === "cushion") return "침대·소파 전용 배치";
  if (def.kind === "top") return "바닥·가구 위 배치";
  if (def.kind === "flat") return "바닥 깔기";
  return "바닥 배치";
}

export interface FurniturePreviewModalProps {
  open: boolean;
  onClose: () => void;
  /** Inspected furniture ID */
  furnitureId: string | null;
  /** Whether the user already owns this furniture */
  owned?: boolean | undefined;
  /** Whether this furniture is currently installed (placed) in the personal room */
  placed?: boolean | undefined;
  /** User's current clover balance */
  clovers?: number | undefined;
  /** Purchase callback reusing the store's buy(id) logic */
  onBuy?: ((furnitureId: string) => void) | undefined;
  /** Install callback navigating to personal room decorating mode with this furniture selected */
  onInstall?: ((furnitureId: string) => void) | undefined;
  /** Theme ID applied to the previewed furniture model */
  themeId?: ThemeId | undefined;
  /** Optional custom footer slot */
  footerSlot?: ReactNode | undefined;
}

/**
 * Clean 3D furniture preview modal for the Furniture Shop.
 * - Drag with mouse to rotate 360°, scroll with mouse wheel to zoom in/out.
 * - Integrates directly with shop purchase & room installation state without deducting currency during preview.
 */
export function FurniturePreviewModal({
  open,
  onClose,
  furnitureId,
  owned = false,
  placed = false,
  clovers,
  onBuy,
  onInstall,
  themeId = "basic",
  footerSlot,
}: FurniturePreviewModalProps) {
  if (!open || !furnitureId) return null;

  const currentDef = furnitureById(furnitureId);
  if (!currentDef) return null;

  const insufficientClovers =
    !owned && typeof clovers === "number" && clovers < currentDef.price;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/35 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="flex w-full max-w-lg flex-col overflow-hidden rounded-3xl bg-card p-5 shadow-soft animate-pop md:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header: Furniture Name, Placement Type, Price & Close Button */}
        <div className="flex items-start justify-between gap-3 pb-3">
          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-xl md:text-2xl">{currentDef.name}</h2>
              <span className="rounded-full bg-cream px-3 py-0.5 font-display text-xs md:text-sm">
                🍀 {currentDef.price}
              </span>
            </div>
            <span className="text-xs text-muted-foreground">
              {placementLabel(currentDef)}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full bg-muted px-3 py-1 text-sm transition hover:bg-pink"
            aria-label="미리보기 닫기"
          >
            ✕
          </button>
        </div>

        {/* 3D Preview Viewport */}
        <div
          className="relative h-[340px] w-full overflow-hidden rounded-3xl border border-border md:h-[400px]"
          style={{
            background:
              "radial-gradient(circle at 50% 42%, #FFFDF9 0%, #FFF5E6 60%, #EADCCB 100%)",
          }}
        >
          <ClientOnly fallback={<PreviewLoading />}>
            <Suspense fallback={<PreviewLoading />}>
              <FurniturePreview
                furnitureId={currentDef.id}
                themeId={themeId}
              />
            </Suspense>
          </ClientOnly>

          {/* Bottom hint text */}
          <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-card/85 px-4 py-1.5 text-xs text-muted-foreground shadow-sm backdrop-blur-sm">
            드래그하여 가구를 360° 돌려보세요
          </div>
        </div>

        {/* Footer: Purchase / Install Button & Close Button */}
        <div className="mt-4 flex items-center gap-2.5">
          {footerSlot ?? (
            owned ? (
              placed ? (
                <button
                  type="button"
                  disabled
                  className="flex-1 whitespace-nowrap rounded-2xl bg-muted py-3 font-display text-sm text-muted-foreground"
                >
                  설치 완료 ✓
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onInstall?.(currentDef.id)}
                  className="flex-1 whitespace-nowrap rounded-2xl bg-pink py-3 font-display text-sm text-foreground transition hover:opacity-90"
                >
                  설치하기
                </button>
              )
            ) : (
              onBuy && (
                <button
                  type="button"
                  disabled={insufficientClovers}
                  onClick={() => onBuy(currentDef.id)}
                  className="flex-1 whitespace-nowrap rounded-2xl bg-primary py-3 font-display text-sm text-primary-foreground transition hover:opacity-95 disabled:bg-muted disabled:text-muted-foreground"
                >
                  {insufficientClovers
                    ? `클로버 부족 (🍀 ${currentDef.price})`
                    : `구매하기 · 🍀 ${currentDef.price}`}
                </button>
              )
            )
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded-2xl bg-muted px-5 py-3 font-display text-sm text-foreground transition hover:bg-pink"
          >
            닫기
          </button>
        </div>
      </div>
    </div>
  );
}
