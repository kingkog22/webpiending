import { ClientOnly } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useState, useSyncExternalStore } from "react";
import type { ThemeId } from "@/lib/catalog";

const FurnitureThumbnailBaker = lazy(() => import("./FurnitureThumbnailBaker"));

/** Builds a theme-scoped cache key so thumbnails from different themes never collide. */
export function thumbnailCacheKey(furnitureId: string, themeId: ThemeId = "basic"): string {
  return `${themeId}:${furnitureId}`;
}

export function parseThumbnailCacheKey(key: string): { themeId: ThemeId; furnitureId: string } {
  const sep = key.indexOf(":");
  if (sep === -1) return { themeId: "basic", furnitureId: key };
  return {
    themeId: key.slice(0, sep) as ThemeId,
    furnitureId: key.slice(sep + 1),
  };
}

/** Shared in-memory cache of rendered 3D furniture thumbnail data URLs (`themeId:furnitureId` -> PNG dataUrl). */
const thumbnailCache = new Map<string, string>();
const pendingQueue: string[] = [];
const pendingSet = new Set<string>();
const listeners = new Set<() => void>();

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    thumbnailCache.clear();
    pendingQueue.length = 0;
    pendingSet.clear();
  });
}

function notifyListeners() {
  for (const fn of listeners) fn();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function enqueueThumbnail(cacheKey: string) {
  if (thumbnailCache.has(cacheKey) || pendingSet.has(cacheKey)) return;
  pendingSet.add(cacheKey);
  pendingQueue.push(cacheKey);
  notifyListeners();
}

function completeThumbnail(cacheKey: string, dataUrl: string) {
  thumbnailCache.set(cacheKey, dataUrl);
  pendingSet.delete(cacheKey);
  const idx = pendingQueue.indexOf(cacheKey);
  if (idx !== -1) pendingQueue.splice(idx, 1);
  notifyListeners();
}

function getNextPendingKey(): string | null {
  return pendingQueue[0] ?? null;
}

/**
 * Mounts a single temporary offscreen 3D canvas that bakes uncached furniture thumbnails one by one,
 * then unmounts completely so 0 WebGL contexts remain active on the shop page.
 */
export function FurnitureThumbnailQueueHost() {
  const nextKey = useSyncExternalStore(subscribe, getNextPendingKey, () => null);
  if (!nextKey) return null;
  const { themeId, furnitureId } = parseThumbnailCacheKey(nextKey);

  return (
    <ClientOnly fallback={null}>
      <Suspense fallback={null}>
        <FurnitureThumbnailBaker
          targetKey={nextKey}
          furnitureId={furnitureId}
          themeId={themeId}
          onCapture={completeThumbnail}
        />
      </Suspense>
    </ClientOnly>
  );
}

/**
 * Displays a static 2D thumbnail snapshot baked from the actual 3D `<FurnitureModel />`.
 * Avoids running 16 real-time WebGL canvases simultaneously while keeping 100% visual fidelity with the 3D furniture.
 */
export function FurnitureThumbnail({
  furnitureId,
  themeId = "basic",
  name,
  emoji,
  size = "md",
}: {
  furnitureId: string;
  themeId?: ThemeId | undefined;
  name: string;
  emoji: string;
  size?: "sm" | "md" | undefined;
}) {
  const cacheKey = thumbnailCacheKey(furnitureId, themeId);
  const cachedUrl = useSyncExternalStore(
    subscribe,
    () => thumbnailCache.get(cacheKey) ?? null,
    () => null,
  );
  const [imgLoadedKey, setImgLoadedKey] = useState<string | null>(null);
  const imgLoaded = imgLoadedKey === cacheKey;

  useEffect(() => {
    if (!thumbnailCache.has(cacheKey)) {
      enqueueThumbnail(cacheKey);
    }
  }, [cacheKey]);

  const sizeClass = size === "sm" ? "h-14 w-14" : "h-20 w-20";
  const emojiClass = size === "sm" ? "text-2xl" : "text-3xl";

  return (
    <div
      className={`relative flex ${sizeClass} shrink-0 items-center justify-center overflow-hidden rounded-full bg-cream`}
      style={{
        background: "radial-gradient(circle at 50% 40%, #FFFDF9 0%, #FFF5E6 65%, #EADCCB 100%)",
      }}
    >
      {cachedUrl ? (
        <img
          key={cacheKey}
          src={cachedUrl}
          alt={name}
          onLoad={() => setImgLoadedKey(cacheKey)}
          className={`h-full w-full select-none object-contain p-1 transition-opacity duration-200 ${
            imgLoaded ? "opacity-100" : "opacity-90"
          }`}
          draggable={false}
        />
      ) : (
        <span className={`select-none ${emojiClass} opacity-50`} aria-hidden="true">
          {emoji}
        </span>
      )}
    </div>
  );
}
