import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { RoomView } from "@/components/room/RoomView";
import { Modal, TopBar } from "@/components/ui-kit";
import { themeById } from "@/lib/catalog";
import type { Placement } from "@/lib/store";

export const Route = createFileRoute("/basic-room")({
  head: () => ({
    meta: [
      { title: "기본룸 — 웹피엔딩" },
      { name: "description", content: "드래그해서 둘러보고, 책상 위 빨간 일기장을 눌러 오늘의 일기를 써보세요." },
      { property: "og:title", content: "기본룸 — 웹피엔딩" },
      { property: "og:description", content: "귀여운 미니어처 3D 방에서 오늘을 기록해요." },
    ],
  }),
  component: BasicRoom,
});

const BASIC: Placement[] = [
  { uid: "b-bed", furnitureId: "bed", x: -2.12, z: -1.7, rot: 0 },
  { uid: "b-desk", furnitureId: "desk", x: 1.6, z: -2.45, rot: 0 },
  { uid: "b-chair", furnitureId: "chair", x: 1.6, z: -1.45, rot: Math.PI },
];
/** 기본룸 is a fixed space using the basic theme look (no color/theme/decorating) */
const BASIC_LOOK = themeById("basic");

function BasicRoom() {
  const nav = useNavigate();
  const [door, setDoor] = useState(false);

  return (
    <div className="relative h-screen bg-cream">
      <TopBar title="기본룸" showRewards />
      <RoomView
        colors={BASIC_LOOK}
        placements={BASIC}
        showCharacter
        onDiaryClick={() => nav({ to: "/calendar" })}
        onDoorClick={() => setDoor(true)}
      />
      <p className="absolute bottom-8 left-1/2 -translate-x-1/2 text-sm text-muted-foreground">
        드래그해서 돌려보기 · 📕 일기장을 눌러 일기 쓰기 · 💺 의자를 눌러 앉기 · 🚪 문을 눌러 이동
      </p>
      <Modal open={door} onClose={() => setDoor(false)}>
        <h2 className="mb-5 text-center font-display text-2xl">어디로 갈까요?</h2>
        <div className="flex flex-col gap-4">
          <button onClick={() => nav({ to: "/personal-room" })} className="rounded-3xl bg-pink p-6 text-left transition hover:-translate-y-1">
            <div className="font-display text-2xl">🛋️ 개인룸</div>
            <div className="text-sm text-muted-foreground">나만의 방으로 이동!</div>
          </button>
          <button onClick={() => nav({ to: "/shared-room" })} className="rounded-3xl bg-mint p-6 text-left transition hover:-translate-y-1">
            <div className="font-display text-2xl">👯 공유룸</div>
            <div className="text-sm text-muted-foreground">현재 속해있는 공유룸 목록 보기</div>
          </button>
        </div>
      </Modal>
    </div>
  );
}
