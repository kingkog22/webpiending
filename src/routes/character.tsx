import { ClientOnly, createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { lazy, Suspense, useState } from "react";
import { Btn, PinGate } from "@/components/ui-kit";
import { DEFAULT_LOOK, type CharacterLook } from "@/components/room/Character";
import {
  visibleFashion, BANGS_STYLES, BLUSH_COLORS, DEFAULT_BLUSH, DEFAULT_HAIR_TIE, EXPRESSIONS, EYE_COLORS, EYE_SHAPES, FASHION, HAIRS, HAIR_COLORS, HAIR_TIE_COLORS, OUTFIT_COLORS, PIGTAIL_POSITIONS, SKINS, SLOT_NAMES, TIE_HAIRS,
  canWear, lockedInLook, sanitizeLook, HAIR_COLOR_NAMES, RAINBOW_CSS, FASHION_SLOTS,
} from "@/lib/character";
import { useMyLook, useStore } from "@/lib/store";

const CharacterPreview = lazy(() => import("@/components/room/CharacterPreview"));

export const Route = createFileRoute("/character")({
  head: () => ({
    meta: [
      { title: "캐릭터 꾸미기 — 웹피엔딩" },
      { name: "description", content: "헤어, 표정, 눈, 의상과 패션 아이템으로 나만의 캐릭터를 꾸며요." },
      { property: "og:title", content: "캐릭터 꾸미기 — 웹피엔딩" },
      { property: "og:description", content: "모든 방에 함께 가는 나만의 3D 캐릭터 꾸미기." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: () => <PinGate><CharacterPage /></PinGate>,
});

type Tab = "look" | "hair" | "face" | "fashion";
const TABS: { id: Tab; name: string }[] = [
  { id: "look", name: "🙂 얼굴" },
  { id: "hair", name: "💇 헤어" },
  { id: "face", name: "😊 기분·표정" },
  { id: "fashion", name: "🎀 코디" },
];

function CharacterPage() {
  const saved = useMyLook();
  const ownedFashion = useStore((s) => s.ownedFashion ?? []);
  const setMyLook = useStore((s) => s.setMyLook);
  const router = useRouter();
  const nav = useNavigate();
  const [look, setLook] = useState<CharacterLook>(() => sanitizeLook({ ...DEFAULT_LOOK, ...saved }));
  const [tab, setTab] = useState<Tab>("look");
  const set = (p: Partial<CharacterLook>) => setLook((l) => ({ ...l, ...p }));
  const locked = lockedInLook(look, ownedFashion);

  const back = () => (router.history.canGoBack() ? router.history.back() : nav({ to: "/personal-room" }));
  const save = () => { if (locked.length) return; setMyLook(look); back(); };

  return (
    <div className="flex min-h-screen flex-col bg-dots">
      <header className="px-6 pt-6 text-center">
        <h1 className="font-display text-3xl">캐릭터 꾸미기</h1>
        <p className="text-sm text-muted-foreground">꾸민 모습은 개인룸과 모든 공유룸에 똑같이 적용돼요</p>
      </header>

      <main className="mx-auto grid w-full max-w-6xl flex-1 gap-6 p-6 md:grid-cols-[1.2fr_1fr]">
        <section className="relative min-h-[420px] overflow-hidden rounded-3xl bg-card shadow-soft">
          <ClientOnly fallback={<Loading />}>
            <Suspense fallback={<Loading />}>
              <CharacterPreview look={look} />
            </Suspense>
          </ClientOnly>
          <p className="pointer-events-none absolute bottom-3 left-0 right-0 text-center text-xs text-muted-foreground">
            드래그해서 돌려보고, 휠이나 두 손가락으로 확대·축소해요
          </p>
        </section>

        <section className="rounded-3xl bg-card p-6 shadow-soft sm:px-7">
          <div className="mb-5 flex flex-wrap gap-2 px-1">
            {TABS.map((t) => (
              <button key={t.id} onClick={() => setTab(t.id)} className={`rounded-full px-4 py-2 text-sm ${tab === t.id ? "bg-primary text-primary-foreground" : "bg-muted hover:bg-pink"}`}>{t.name}</button>
            ))}
          </div>
          <div className="max-h-[65vh] space-y-5 overflow-y-auto px-1 py-1.5">
            {tab === "look" && (
              <>
                <Group title="피부색">
                  {SKINS.map((o) => <Swatch key={o.id} color={o.id} label={o.name} on={look.skin === o.id} onClick={() => set({ skin: o.id })} />)}
                </Group>
                <Group title="눈 모양">
                  {EYE_SHAPES.map((o) => <Chip key={o.id} on={look.eyeShape === o.id} onClick={() => set({ eyeShape: o.id, expression: "default" })}>{o.name}</Chip>)}
                </Group>
                <Group title="눈 색상">
                  {EYE_COLORS.map((o) => <Swatch key={o.id} color={o.id} label={o.name} on={look.eyeColor === o.id} onClick={() => set({ eyeColor: o.id })} />)}
                </Group>
                <Group title="블러셔">
                  <Chip on={look.blush === false || look.blush === "none"} onClick={() => set({ blush: "none" })}>없음</Chip>
                  {BLUSH_COLORS.map((o) => {
                    const active = look.blush === o.id || ((look.blush === undefined || look.blush === true) && o.id === DEFAULT_BLUSH);
                    return <Swatch key={o.id} color={o.id} label={o.name} on={active} onClick={() => set({ blush: o.id })} />;
                  })}
                </Group>
              </>
            )}
            {tab === "hair" && (
              <>
                <Group title="헤어스타일">
                  {HAIRS.map((o) => <Chip key={o.id} on={look.hair === o.id} onClick={() => set({ hair: o.id })}>{o.name}</Chip>)}
                </Group>
                <Group title="앞머리">
                  {BANGS_STYLES.map((o) => (
                    <Chip
                      key={o.id}
                      on={(look.bangs ?? "v") === o.id}
                      onClick={() => set({ bangs: o.id })}
                    >
                      {o.name}
                    </Chip>
                  ))}
                </Group>
                <Group title="헤어 색상">
                  {HAIR_COLORS.map((c) => <Swatch key={c} color={c === "rainbow" ? RAINBOW_CSS : c} label={HAIR_COLOR_NAMES[c] ?? "헤어"} on={look.hairColor === c} onClick={() => set({ hairColor: c })} />)}
                </Group>
                {look.hair === "pigtails" && (
                  <Group title="양갈래 위치">
                    {PIGTAIL_POSITIONS.map((o) => (
                      <Chip
                        key={o.id}
                        on={(look.pigtailPos ?? "high") === o.id}
                        onClick={() => set({ pigtailPos: o.id })}
                      >
                        {o.name}
                      </Chip>
                    ))}
                  </Group>
                )}
                {TIE_HAIRS.includes(look.hair) && (
                  <Group title="머리끈 색">
                    <button
                      type="button"
                      aria-label="머리끈 없음"
                      aria-pressed={look.hairTieColor === "none"}
                      title="머리끈 없음"
                      onClick={() => set({ hairTieColor: "none" })}
                      className={`flex h-10 w-10 items-center justify-center rounded-full border-2 bg-muted text-sm font-bold text-muted-foreground transition ${look.hairTieColor === "none" ? "scale-110 border-primary bg-primary/10 text-primary" : "border-border hover:bg-pink"}`}
                    >
                      ✕
                    </button>
                    {HAIR_TIE_COLORS.map((o) => (
                      <Swatch
                        key={o.id}
                        color={o.id}
                        label={o.name}
                        on={(look.hairTieColor ?? DEFAULT_HAIR_TIE) === o.id}
                        onClick={() => set({ hairTieColor: o.id })}
                      />
                    ))}
                  </Group>
                )}
              </>
            )}
            {tab === "face" && (
              <Group title="기분·표정">
                {EXPRESSIONS.map((o) => <Chip key={o.id} on={look.expression === o.id} onClick={() => set({ expression: o.id })}>{o.name}</Chip>)}
              </Group>
            )}
            {tab === "fashion" && (
              <>
                <Btn onClick={() => nav({ to: "/gacha" })} className="w-full">🎁 패션 뽑기</Btn>
                <Group title="상의 색상">
                  {OUTFIT_COLORS.map((c) => <Swatch key={c} color={c} label="상의" on={look.top === c} onClick={() => set({ top: c })} />)}
                </Group>
                <Group title="하의 색상">
                  {OUTFIT_COLORS.map((c) => <Swatch key={c} color={c} label="하의" on={look.bottom === c} onClick={() => set({ bottom: c })} />)}
                </Group>
                <Group title="신발 색상">
                  {OUTFIT_COLORS.map((c) => <Swatch key={c} color={c} label="신발" on={look.shoes === c} onClick={() => set({ shoes: c })} />)}
                </Group>
                {FASHION_SLOTS.map((slot) => (
                  <Group key={slot} title={SLOT_NAMES[slot]}>
                    <Chip on={look[slot] === "none"} onClick={() => set({ [slot]: "none" })}>없음</Chip>
                    {visibleFashion(ownedFashion).filter((f) => f.slot === slot).map((f) => {
                      const ok = canWear(ownedFashion, slot, f.value);
                      return (
                        <Chip key={f.id} on={look[slot] === f.value} onClick={() => set({ [slot]: f.value })}>
                          {f.emoji} {f.name}
                          <span className="ml-1 text-[10px] opacity-70">{ok ? (f.source === "default" ? "기본" : "보유") : "🔒 잠김"}</span>
                          {f.limited && <span className="ml-1 rounded-full bg-butter px-1.5 text-[10px]">한정</span>}
                        </Chip>
                      );
                    })}
                  </Group>
                ))}
                <p className="text-xs text-muted-foreground">
                  🔒 잠긴 아이템은 미리 입어볼 수만 있어요. 패션 뽑기나 보상으로 얻을 수 있어요.
                  모자를 쓰면 머리띠는 가려져요.
                </p>
              </>
            )}
          </div>
        </section>
      </main>

      <footer className="sticky bottom-0 flex flex-col items-center gap-2 bg-background/80 p-4 backdrop-blur">
        {locked.length > 0 && (
          <p className="text-sm text-destructive">잠긴 아이템({locked.map((f) => f.name).join(", ")})을 벗어야 저장할 수 있어요</p>
        )}
        <div className="flex gap-3">
          <Btn variant="ghost" onClick={back}>취소</Btn>
          <Btn onClick={save} disabled={locked.length > 0}>💾 저장하기</Btn>
        </div>
      </footer>
    </div>
  );
}

function Loading() {
  return <div className="flex h-full min-h-[420px] items-center justify-center text-muted-foreground"><span className="animate-pulse font-display">캐릭터를 불러오는 중…</span></div>;
}
function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="mb-2 font-display">{title}</h3>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}
function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} aria-pressed={on} className={`rounded-2xl px-3 py-2 text-sm transition ${on ? "bg-primary text-primary-foreground shadow-pop" : "bg-muted hover:bg-pink"}`}>{children}</button>
  );
}
function Swatch({ color, label, on, onClick }: { color: string; label: string; on: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} aria-label={label} aria-pressed={on} title={label}
      className={`h-10 w-10 rounded-full border-2 transition ${on ? "scale-110 border-primary" : "border-border"}`}
      style={{ background: color }} />
  );
}
