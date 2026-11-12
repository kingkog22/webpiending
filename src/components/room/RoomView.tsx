import { ClientOnly } from "@tanstack/react-router";
import { lazy, Suspense } from "react";
import type { Room3DProps } from "./Room3D";

const Room3D = lazy(() => import("./Room3D"));

function Loading() {
  return (
    <div className="flex h-full w-full items-center justify-center text-muted-foreground">
      <span className="animate-pulse font-display text-lg">방을 불러오는 중…</span>
    </div>
  );
}

export function RoomView(props: Room3DProps) {
  return (
    <div style={{ height: props.height ?? "100%" }} className="w-full">
      <ClientOnly fallback={<Loading />}>
        <Suspense fallback={<Loading />}>
          <Room3D {...props} height="100%" />
        </Suspense>
      </ClientOnly>
    </div>
  );
}
