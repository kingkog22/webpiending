import { ClientOnly, createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Btn } from "@/components/ui-kit";
import { DEFAULT_LOOK, type CharacterLook } from "@/components/room/Character";
import { GACHA_POOL, GACHA_RULES, sanitizeLook, type FashionCatalogItem } from "@/lib/character";
import { RARITIES, RARITY_NAMES, effectiveRates, unownedPool, type GachaPayment } from "@/lib/gacha";
import { useMyLook, useStore } from "@/lib/store";

const CharacterPreview = lazy(() => import("@/components/room/CharacterPreview"));

export const Route = createFileRoute("/gacha")({
  head: () => ({
    meta: [
      { title: "패션 랜덤 뽑기 — 웹피엔딩" },
      { name: "description", content: "클로버나 패션 뽑기권으로 아직 없는 패션 아이템을 뽑아요." },
      { property: "og:title", content: "패션 랜덤 뽑기 — 웹피엔딩" },
      { property: "og:description", content: "선물 상자를 열어 새 패션 아이템을 만나요." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Gacha,
});

const pct = (n: number) => `${Math.round(n * 1000) / 10}%`;
const RARITY_STYLE = { common: "bg-muted", rare: "bg-pink", very_rare: "bg-accent" } as const;

function Gacha() {
  const router = useRouter();
  const nav = useNavigate();
  const clovers = useStore((s) => s.clovers);
  const tickets = useStore((s) => s.fashionTickets ?? 0);
  const owned = useStore((s) => s.ownedFashion ?? []);
  const drawFashion = useStore((s) => s.drawFashion);
  const myLook = useMyLook();
  const busy = useRef(false);
  const [phase, setPhase] = useState<"idle" | "shake" | "open" | "done">("idle");
  const [item, setItem] = useState<FashionCatalogItem | null>(null);
  const [error, setError] = useState("");
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const left = unownedPool(owned).length;
  const rates = effectiveRates(owned);
  const changed = left > 0 && RARITIES.some((r) => Math.abs(rates[r] - GACHA_RULES.rates[r]) > 1e-9);
  const running = phase === "shake" || phase === "open";

  const draw = (payment: GachaPayment) => {
    if (busy.current || running) return;
    busy.current = true;
    setError("");
    // deduct + grant + record are saved first in one store update; the animation only replays the saved result
    const r = drawFashion(payment);
    if (!r.ok) {
      setError(r.reason === "funds" ? "재화가 부족해요." : "모든 뽑기 아이템을 이미 가지고 있어요.");
      busy.current = false;
      return;
    }
    setItem(r.item);
    setPhase("shake");
    timers.current.push(window.setTimeout(() => setPhase("open"), 700));
    timers.current.push(window.setTimeout(() => { setPhase("done"); busy.current = false; }, 1200));
  };
  const close = () => { setPhase("idle"); setItem(null); };

  const back = () => (router.history.canGoBack() ? router.history.back() : nav({ to: "/character" }));
  const previewLook: CharacterLook | null = item ? sanitizeLook({ ...DEFAULT_LOOK, ...myLook, [item.slot]: item.value }) : null;

  const cloverOk = clovers >= GACHA_RULES.cloverCost;
  const ticketOk = tickets >= GACHA_RULES.ticketCost;

  return (
    <div className="min-h-screen bg-dots px-6 pb-16 pt-6">
      <div className="mx-auto max-w-2xl">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <Btn variant="ghost" onClick={back}>← 돌아가기</Btn>
          <div className="flex gap-2 text-sm">
            <span className="rounded-full bg-card px-3 py-1.5 shadow-soft">🍀 개인 클로버 {clovers}</span>
            <span className="rounded-full bg-card px-3 py-1.5 shadow-soft">🎫 패션 뽑기권 {tickets}</span>
          </div>
        </div>
        <h1 className="mb-6 text-center font-display text-3xl">🎁 패션 랜덤 뽑기</h1>

        <section className="mb-5 rounded-3xl bg-card p-8 text-center shadow-soft">
          <div className={`mx-auto mb-3 inline-block text-8xl ${phase === "shake" ? "animate-wiggle" : ""}`}>
            {phase === "open" || phase === "done" ? "🎉" : "🎁"}
          </div>
          <p className="font-display text-lg">어떤 패션 아이템이 나올까요?</p>
          <p className="mt-1 text-xs text-muted-foreground">남은 아이템 {left} / {GACHA_POOL.length}종</p>
        </section>

        <section className="mb-5 rounded-3xl bg-card p-5 shadow-soft">
          <h2 className="mb-3 font-display">확률 안내</h2>
          <div className="grid grid-cols-3 gap-2 text-center text-sm">
            {RARITIES.map((r) => (
              <div key={r} className={`rounded-2xl p-3 ${RARITY_STYLE[r]}`}>
                <div className="font-display">{RARITY_NAMES[r]}</div>
                <div>기본 {pct(GACHA_RULES.rates[r])}</div>
                {changed && <div className="text-xs">지금 적용 {pct(rates[r])}</div>}
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs text-muted-foreground">
            이미 가진 아이템은 다시 나오지 않아요. 한 등급을 모두 모으면 남은 등급끼리 확률이 나눠져요.
          </p>
        </section>

        {left === 0 ? (
          <p className="rounded-3xl bg-card p-5 text-center shadow-soft">🎊 뽑기 아이템 {GACHA_POOL.length}종을 모두 모았어요! 더 뽑을 수 없어요.</p>
        ) : (
          <section className="grid gap-3 sm:grid-cols-2">
            <div className="text-center">
              <Btn className="w-full" disabled={!cloverOk || running} onClick={() => draw("clover")}>🍀 클로버 {GACHA_RULES.cloverCost}개로 뽑기</Btn>
              {!cloverOk && <p className="mt-1 text-xs text-muted-foreground">개인 클로버가 {GACHA_RULES.cloverCost - clovers}개 부족해요</p>}
            </div>
            <div className="text-center">
              <Btn variant="soft" className="w-full" disabled={!ticketOk || running} onClick={() => draw("ticket")}>🎫 뽑기권 {GACHA_RULES.ticketCost}장으로 뽑기</Btn>
              {!ticketOk && <p className="mt-1 text-xs text-muted-foreground">패션 뽑기권이 없어요</p>}
            </div>
          </section>
        )}
        {error && <p className="mt-3 text-center text-sm text-destructive">{error}</p>}
        <p className="mt-4 text-center text-xs text-muted-foreground">공유룸 클로버와 테마 변경권은 사용되지 않아요.</p>
      </div>

      {phase === "done" && item && previewLook && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/30 p-4">
          <div className="w-full max-w-sm rounded-3xl bg-card p-6 text-center shadow-soft animate-float-up">
            <p className="font-display text-2xl">획득 완료!</p>
            <div className="my-3 h-56 overflow-hidden rounded-2xl bg-muted">
              <ClientOnly fallback={<div className="pt-20 text-6xl">{item.emoji}</div>}>
                <Suspense fallback={<div className="pt-20 text-6xl">{item.emoji}</div>}>
                  <CharacterPreview look={previewLook} />
                </Suspense>
              </ClientOnly>
            </div>
            <p className="font-display text-xl">{item.emoji} {item.name}</p>
            <span className={`mt-1 inline-block rounded-full px-3 py-1 text-xs ${RARITY_STYLE[item.rarity!]}`}>{RARITY_NAMES[item.rarity!]}</span>
            <p className="mt-2 text-xs text-muted-foreground">자동으로 입혀지지 않아요. 캐릭터 꾸미기에서 골라 입어요.</p>
            <div className="mt-4 flex gap-2">
              <Btn variant="soft" className="flex-1" onClick={close}>확인</Btn>
              <Btn className="flex-1" onClick={() => nav({ to: "/character" })}>캐릭터 꾸미기로 이동</Btn>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
