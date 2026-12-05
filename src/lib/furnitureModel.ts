import type { ThemeId } from "./catalog";

export interface FurnitureModelBinding {
  /** Model ID passed to <FurnitureModel id={...} /> */
  modelId: string;
  /** Theme ID passed to <FurnitureModel themeId={...} /> */
  themeId: ThemeId;
}

/**
 * Optional model override map for shared-room furniture.
 *
 * STEP 16-11 integration guide (Team Member 3's final 3D models):
 * - Preferred: replace the matching `case "<furnitureId>"` block directly inside
 *   `src/components/room/Models.tsx` — all 4 shared-room surfaces update automatically.
 * - Alternative: map a furnitureId to a new modelId here once to redirect all 4 surfaces together:
 *   1) Shared-room shop 3D thumbnails
 *   2) Shared-room shop 360° 3D preview
 *   3) Shared-room decorate inventory 3D thumbnails
 *   4) Actual placed 3D furniture in Room3D
 */
export const SHARED_FURNITURE_MODEL_OVERRIDES: Readonly<
  Record<string, Partial<FurnitureModelBinding>>
> = {};

/**
 * Single source of truth resolving a shared-room furnitureId to its 3D model binding.
 * Ensures 100% model parity across shop thumbnails, 360° preview, decorate list, and Room3D placement.
 */
export function resolveSharedFurnitureModel(
  furnitureId: string,
  fallbackThemeId: ThemeId = "basic",
): FurnitureModelBinding {
  const override = SHARED_FURNITURE_MODEL_OVERRIDES[furnitureId];
  return {
    modelId: override?.modelId ?? furnitureId,
    themeId: override?.themeId ?? fallbackThemeId,
  };
}

