import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { TopBar } from "@/components/ui-kit";
import { FURNITURE, THEMES, type ThemeId } from "@/lib/catalog";
import { useStore } from "@/lib/store";

export const Route = createFileRoute("/shop")({
  head: () => ({
    meta: [
      { title: "가구 상점 — 웹피엔딩" },
      { name: "description", content: "모은 네잎클로버로 새로운 가구를 구매해요." },
      { property: "og:title", content: "가구 상점 — 웹피엔딩" },
      { property: "og:description", content: "마녀, 공주, 크리스마스 테마 가구를 클로버로." },
    ],
  }),
  component: Shop,
});

function Shop() {
  const owned = useStore((s) => s.owned);
  const clovers = useStore((s) => s.clovers);
  const buy = useStore((s) => s.buy);
  const [tab, setTab] = useState<ThemeId>("basic");
  const [msg, setMsg] = useState<string | null>(null);
  const items = FURNITURE.filter((f) => f.price > 0 && !f.limited && f.theme === tab);

  return (
    <div className="min-h-screen bg-dots px-6 pb-16 pt-28">
      <TopBar title="가구 상점" />
      <div className="mx-auto max-w-4xl">
        <div className="mb-6 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="-mx-6 flex gap-2 overflow-x-auto px-6 pb-1 md:mx-0 md:overflow-visible md:px-0 md:pb-0">
            {THEMES.map((t) => (
              <button key={t.id} onClick={() => setTab(t.id)} className={`shrink-0 whitespace-nowrap rounded-full px-4 py-2 text-sm ${tab === t.id ? "bg-primary text-primary-foreground" : "bg-card shadow-soft"}`}>
                {t.emoji} {t.name}
              </button>
            ))}
          </div>
          <Link to="/personal-room" className="self-end whitespace-nowrap rounded-full bg-card px-4 py-2 text-sm shadow-soft md:self-auto">🛋️ 개인룸으로</Link>
        </div>
        {msg && <div className="mb-4 rounded-2xl bg-mint px-4 py-3 text-sm animate-float-up">{msg}</div>}
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">
          {items.map((f) => {
            const has = owned.includes(f.id);
            return (
              <div key={f.id} className="flex flex-col items-center gap-2 rounded-3xl bg-card p-4 shadow-soft md:p-5">
                <div className="flex h-20 w-20 items-center justify-center rounded-full bg-cream text-5xl">{f.emoji}</div>
                <div className="break-keep text-center font-display text-base md:text-lg">{f.name}</div>
                <button
                  disabled={has || clovers < f.price}
                  onClick={() => buy(f.id) && setMsg(`${f.name} 구매 완료! 인벤토리에 추가됐어요 🎉`)}
                  className="mt-auto w-full whitespace-nowrap rounded-2xl bg-primary py-2 text-sm text-primary-foreground disabled:bg-muted disabled:text-muted-foreground"
                >
                  {has ? "보유 중" : `🍀 ${f.price}`}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
