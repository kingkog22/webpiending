// Fashion random draw — pure rules (no React/store). Can move to a server function unchanged.
import { GACHA_POOL, GACHA_RULES, type FashionCatalogItem, type FashionRarity } from "./character";

export type GachaPayment = "clover" | "ticket";
export interface GachaRecord {
  id: string;
  at: number;
  payment: GachaPayment;
  cost: number;
  itemId: string;
  rarity: FashionRarity;
}
export const RARITIES: FashionRarity[] = ["common", "rare", "very_rare"];
export const RARITY_NAMES: Record<FashionRarity, string> = { common: "일반", rare: "희귀", very_rare: "매우 희귀" };

/** pool = gacha catalog items (not retired, not default/attendance/streak) the user doesn't own */
export const unownedPool = (owned: string[]): FashionCatalogItem[] => GACHA_POOL.filter((f) => !owned.includes(f.id));

/** effective tier rates after dropping tiers with nothing left (proportional redistribution) */
export function effectiveRates(owned: string[]): Record<FashionRarity, number> {
  const pool = unownedPool(owned);
  const live = RARITIES.filter((r) => pool.some((f) => f.rarity === r));
  const sum = live.reduce((a, r) => a + GACHA_RULES.rates[r], 0);
  return Object.fromEntries(RARITIES.map((r) => [r, live.includes(r) && sum > 0 ? GACHA_RULES.rates[r] / sum : 0])) as Record<FashionRarity, number>;
}

/** tier first, then uniform within tier. Returns null when everything is owned. */
export function pickItem(owned: string[], rng: () => number = Math.random): FashionCatalogItem | null {
  const pool = unownedPool(owned);
  if (!pool.length) return null;
  const rates = effectiveRates(owned);
  let roll = rng(), tier: FashionRarity = RARITIES.filter((r) => rates[r] > 0).at(-1)!;
  for (const r of RARITIES) { if (rates[r] <= 0) continue; if (roll < rates[r]) { tier = r; break; } roll -= rates[r]; }
  const items = pool.filter((f) => f.rarity === tier);
  return items[Math.min(items.length - 1, Math.floor(rng() * items.length))] ?? null;
}

export interface Wallet { clovers: number; fashionTickets: number; ownedFashion: string[] }
export type DrawResult =
  | { ok: true; next: Wallet; record: GachaRecord; item: FashionCatalogItem }
  | { ok: false; reason: "funds" | "complete" };

/** one draw = check funds + pool, pick, deduct only the chosen payment, grant, record — all or nothing */
export function performDraw(w: Wallet, payment: GachaPayment, rng: () => number = Math.random, now = Date.now()): DrawResult {
  const cost = payment === "clover" ? GACHA_RULES.cloverCost : GACHA_RULES.ticketCost;
  if (payment === "clover" ? w.clovers < cost : w.fashionTickets < cost) return { ok: false, reason: "funds" };
  const item = pickItem(w.ownedFashion, rng);
  if (!item || w.ownedFashion.includes(item.id)) return { ok: false, reason: "complete" };
  const next: Wallet = {
    clovers: payment === "clover" ? w.clovers - cost : w.clovers,
    fashionTickets: payment === "ticket" ? w.fashionTickets - cost : w.fashionTickets,
    ownedFashion: [...w.ownedFashion, item.id],
  };
  const record: GachaRecord = { id: `g-${now}-${Math.floor(rng() * 1e9).toString(36)}`, at: now, payment, cost, itemId: item.id, rarity: item.rarity! };
  return { ok: true, next, record, item };
}
