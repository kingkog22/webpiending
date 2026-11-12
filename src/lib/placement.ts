// Furniture placement rules: floor vs. surface snapping and collision.
// Driven entirely by FurnitureDef.kind / footprint / surface, so new items only need catalog data.
import * as THREE from "three";
import { furnitureById } from "./catalog";
import type { Placement } from "./store";

export const ROOM_HALF = 3;
/** Floor rectangle the room occupies. Default = the original 6x6 room; bigger rooms grow toward +x/+z
 *  (away from the back/left walls) so saved coordinates never need to change. */
export interface RoomBounds { minX: number; maxX: number; minZ: number; maxZ: number }
export const DEFAULT_BOUNDS: RoomBounds = { minX: -ROOM_HALF, maxX: ROOM_HALF, minZ: -ROOM_HALF, maxZ: ROOM_HALF };
const EPS = 0.02;

interface Rect { x: number; z: number; w: number; d: number }

const quarter = (rot: number) => Math.abs(Math.round(rot / (Math.PI / 2))) % 2 === 1;
const rotate = (ox: number, oz: number, rot: number): [number, number] => [
  ox * Math.cos(rot) + oz * Math.sin(rot),
  -ox * Math.sin(rot) + oz * Math.cos(rot),
];
const size = (s: [number, number], rot: number): [number, number] => (quarter(rot) ? [s[1], s[0]] : s);

export function footRect(p: Pick<Placement, "furnitureId" | "x" | "z" | "rot">): Rect {
  const [w, d] = size(furnitureById(p.furnitureId)?.footprint ?? [1, 1], p.rot);
  return { x: p.x, z: p.z, w, d };
}
const overlap = (a: Rect, b: Rect) =>
  Math.abs(a.x - b.x) < (a.w + b.w) / 2 - EPS && Math.abs(a.z - b.z) < (a.d + b.d) / 2 - EPS;
const inside = (a: Rect, b: Rect) =>
  Math.abs(a.x - b.x) <= (b.w - a.w) / 2 + EPS && Math.abs(a.z - b.z) <= (b.d - a.d) / 2 + EPS;

interface SurfaceWorld { uid: string; height: number; rect: Rect; reserved: Rect[] }

function surfaces(placements: Placement[], exclude: string): SurfaceWorld[] {
  const out: SurfaceWorld[] = [];
  for (const p of placements) {
    if (p.uid === exclude) continue;
    const s = furnitureById(p.furnitureId)?.surface;
    if (!s) continue;
    const [ox, oz] = rotate(...(s.offset ?? [0, 0]), p.rot);
    const [w, d] = size(s.size, p.rot);
    out.push({
      uid: p.uid,
      height: (p.y ?? 0) + s.height,
      rect: { x: p.x + ox, z: p.z + oz, w, d },
      reserved: (s.reserved ?? []).map((r) => {
        const [rx, rz] = rotate(r.at[0], r.at[1], p.rot);
        const [rw, rd] = size(r.size, p.rot);
        return { x: p.x + rx, z: p.z + rz, w: rw, d: rd };
      }),
    });
  }
  return out.sort((a, b) => b.height - a.height);
}

function clampToRoom(x: number, z: number, r: Rect, b: RoomBounds = DEFAULT_BOUNDS): [number, number] {
  const mx = r.w / 2 + 0.08;
  const mz = r.d / 2 + 0.08;
  return [THREE.MathUtils.clamp(x, b.minX + mx, b.maxX - mx), THREE.MathUtils.clamp(z, b.minZ + mz, b.maxZ - mz)];
}

function rayAt(ray: THREE.Ray, h: number): [number, number] | null {
  if (Math.abs(ray.direction.y) < 1e-4) return null;
  const t = (h - ray.origin.y) / ray.direction.y;
  if (t < 0) return null;
  return [ray.origin.x + ray.direction.x * t, ray.origin.z + ray.direction.z * t];
}

/** Is `cand` free of collisions with everything sharing its support level? */
function isFree(cand: Placement, all: Placement[]): boolean {
  const def = furnitureById(cand.furnitureId);
  if (!def || def.kind === "flat") return true;
  const r = footRect(cand);
  const support = cand.on ?? null;
  for (const o of all) {
    if (o.uid === cand.uid || o.on === cand.uid) continue;
    const od = furnitureById(o.furnitureId);
    if (!od || od.kind === "flat") continue;
    if ((o.on ?? null) !== support) continue;
    if (overlap(r, footRect(o))) return false;
  }
  if (support) {
    const s = surfaces(all, cand.uid).find((q) => q.uid === support);
    if (s?.reserved.some((q) => overlap(r, q))) return false;
  }
  return true;
}

/** Clamp a prop onto the surface and, if that spot is taken, search outward for the closest free one. */
function nearestOnSurface(c: Placement, s: SurfaceWorld, all: Placement[]): Placement | null {
  const r = footRect(c);
  const mx = Math.max(0, (s.rect.w - r.w) / 2), mz = Math.max(0, (s.rect.d - r.d) / 2);
  const cx = THREE.MathUtils.clamp(c.x, s.rect.x - mx, s.rect.x + mx);
  const cz = THREE.MathUtils.clamp(c.z, s.rect.z - mz, s.rect.z + mz);
  for (let rad = 0; rad <= 0.6; rad += 0.05) {
    const n = rad === 0 ? 1 : Math.ceil((rad * Math.PI * 2) / 0.05);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const t: Placement = { ...c, x: cx + Math.cos(a) * rad, z: cz + Math.sin(a) * rad };
      if (inside(footRect(t), s.rect) && isFree(t, all)) return t;
    }
  }
  return null;
}

/**
 * Move placement `uid` toward where the pointer `ray` points. Returns the new
 * placement list, or null when the spot is blocked (caller keeps the old one).
 */
export function movePlacement(all: Placement[], uid: string, ray: THREE.Ray, bounds: RoomBounds = DEFAULT_BOUNDS): Placement[] | null {
  const p = all.find((q) => q.uid === uid);
  const def = p && furnitureById(p.furnitureId);
  if (!p || !def) return null;

  let cand: Placement | null = null;
  if (def.kind === "top") {
    for (const s of surfaces(all, uid)) {
      if (all.some((q) => q.uid === s.uid && q.on === uid)) continue;
      const hit = rayAt(ray, s.height);
      if (!hit) continue;
      const c: Placement = { ...p, x: hit[0], z: hit[1], y: s.height, on: s.uid };
      if (!inside({ ...footRect(c), w: 0, d: 0 }, s.rect)) continue; // cursor not over this surface
      cand = nearestOnSurface(c, s, all);
      if (cand) break;
    }
  }
  if (!cand) {
    const hit = rayAt(ray, 0);
    if (!hit) return null;
    const [x, z] = clampToRoom(hit[0], hit[1], footRect(p), bounds);
    cand = { ...p, x, z, y: 0 };
    delete cand.on;
  }

  const wasFree = isFree(p, all);
  if (wasFree && !isFree(cand, all)) return null;

  const dx = cand.x - p.x, dz = cand.z - p.z, dy = (cand.y ?? 0) - (p.y ?? 0);
  return all.map((q) => {
    if (q.uid === uid) return cand!;
    if (q.on === uid) return { ...q, x: q.x + dx, z: q.z + dz, y: (q.y ?? 0) + dy }; // props ride along
    return q;
  });
}

/** Find a free floor spot near the room centre for a newly placed item. */
export function findFreeSpot(all: Placement[], furnitureId: string): Placement {
  const base: Placement = { uid: Math.random().toString(36).slice(2), furnitureId, x: 0.5, z: 0.8, rot: 0, y: 0 };
  for (let r = 0; r <= 2.6; r += 0.4) {
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 4) {
      const [x, z] = clampToRoom(0.5 + Math.cos(a) * r, 0.8 + Math.sin(a) * r, footRect(base));
      const c = { ...base, x, z };
      if (isFree(c, all)) return c;
      if (r === 0) break;
    }
  }
  return base;
}

/** Rotating a surface item re-checks space; props on it are dropped back to the floor if they no longer fit. */
export function rotatePlacement(all: Placement[], uid: string): Placement[] {
  const p = all.find((q) => q.uid === uid);
  if (!p) return all;
  const c = { ...p, rot: p.rot + Math.PI / 2 };
  const rest = all.filter((q) => q.uid !== uid && q.on !== uid);
  if (isFree(p, all) && !isFree(c, all)) return all;
  const kids = all.filter((q) => q.on === uid).map((q) => { const k = { ...q, y: 0 }; delete k.on; return k; });
  return [...rest, c, ...kids];
}

export function removePlacement(all: Placement[], uid: string): Placement[] {
  return all
    .filter((q) => q.uid !== uid)
    .map((q) => { if (q.on !== uid) return q; const k = { ...q, y: 0 }; delete k.on; return k; });
}
