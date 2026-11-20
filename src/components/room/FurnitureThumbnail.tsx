import { ClientOnly } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useState, useSyncExternalStore } from "react";

const FurnitureThumbnailBaker = lazy(() => import("./FurnitureThumbnailBaker"));

/** Shared in-memory cache of rendered 3D furniture thumbnail data URLs (furnitureId -> PNG dataUrl). */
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

function enqueueThumbnail(furnitureId: string) {
  if (thumbnailCache.has(furnitureId) || pendingSet.has(furnitureId)) return;
  pendingSet.add(furnitureId);
  pendingQueue.push(furnitureId);
  notifyListeners();
}

function completeThumbnail(furnitureId: string, dataUrl: string) {
  thumbnailCache.set(furnitureId, dataUrl);
  pendingSet.delete(furnitureId);
  const idx = pendingQueue.indexOf(furnitureId);
  if (idx !== -1) pendingQueue.splice(idx, 1);
  notifyListeners();
}

function getNextPendingId(): string | null {
  return pendingQueue[0] ?? null;
}

/**
 * Mounts a single temporary offscreen 3D canvas that bakes uncached furniture thumbnails one by one,
 * then unmounts completely so 0 WebGL contexts remain active on the shop page.
 */
export function FurnitureThumbnailQueueHost() {
  const nextId = useSyncExternalStore(subscribe, getNextPendingId, () => null);
  if (!nextId) return null;

  return (
    <ClientOnly fallback={null}>
      <Suspense fallback={null}>
        <FurnitureThumbnailBaker targetId={nextId} onCapture={completeThumbnail} />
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
  name,
  emoji,
  size = "md",
}: {
  furnitureId: string;
  name: string;
  emoji: string;
  size?: "sm" | "md" | undefined;
}) {
  const cachedUrl = useSyncExternalStore(
    subscribe,
    () => thumbnailCache.get(furnitureId) ?? null,
    () => null,
  );
  const [imgLoaded, setImgLoaded] = useState(false);

  useEffect(() => {
    if (!thumbnailCache.has(furnitureId)) {
      enqueueThumbnail(furnitureId);
    }
  }, [furnitureId]);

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
          src={cachedUrl}
          alt={name}
          onLoad={() => setImgLoaded(true)}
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
