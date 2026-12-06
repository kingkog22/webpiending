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

const DEFAULT_WALL_MARGIN = 0.08;
const FLUSH_BACK_MARGIN = 0.01;
const FLUSH_SIDE_MARGIN = 0.02;
const FLUSH_OPEN_EDGE_MARGIN = 0.06;

/**
 * Keep-out zone in front of the left-wall door (`[bounds.minX + 0.02, 0, 2.2]`, frame width 1.1m, knob & inward swing).
 * Blocks any floor-level furniture from overlapping the door frame, handle, or entryway.
 */
export function doorBlockedRect(bounds: RoomBounds = DEFAULT_BOUNDS): Rect {
  const depthFromWall = 0.75; // covers frame, knob (0.22m), and inward swing clearance
  const zSpan = 1.2; // covers door frame z = 1.65..2.75 with margin (1.60..2.80)
  return {
    x: bounds.minX + depthFromWall / 2,
    z: 2.2,
    w: depthFromWall,
    d: zSpan,
  };
}

/** True when a floor-level placement overlaps the left-wall door keep-out zone. */
export function isInDoorBlockedZone(
  p: Pick<Placement, "furnitureId" | "x" | "z" | "rot" | "on">,
  bounds: RoomBounds = DEFAULT_BOUNDS,
): boolean {
  if (p.on) return false;
  const def = furnitureById(p.furnitureId);
  if (!def || def.kind === "cushion") return false;
  return overlap(footRect(p), doorBlockedRect(bounds));
}

/** Computes valid [minX, maxX, minZ, maxZ] center clamp limits for a furniture piece at its current rotation. */
export function roomClampLimits(
  p: Pick<Placement, "furnitureId" | "rot">,
  b: RoomBounds = DEFAULT_BOUNDS,
): RoomBounds {
  const def = furnitureById(p.furnitureId);
  const r = footRect({ ...p, x: 0, z: 0 });
  if (def?.wallBackExtent === undefined) {
    const mx = r.w / 2 + DEFAULT_WALL_MARGIN;
    const mz = r.d / 2 + DEFAULT_WALL_MARGIN;
    return { minX: b.minX + mx, maxX: b.maxX - mx, minZ: b.minZ + mz, maxZ: b.maxZ - mz };
  }
  // Normalized quarter turn: 0 => local -z faces back wall (-z); 1 => local -z faces left wall (-x)
  const q = ((Math.round(p.rot / (Math.PI / 2)) % 4) + 4) % 4;
  const backOffset = def.wallBackExtent + FLUSH_BACK_MARGIN;
  return {
    minX: b.minX + (q === 1 ? backOffset : r.w / 2 + FLUSH_SIDE_MARGIN),
    maxX: b.maxX - r.w / 2 - FLUSH_OPEN_EDGE_MARGIN,
    minZ: b.minZ + (q === 0 ? backOffset : r.d / 2 + FLUSH_SIDE_MARGIN),
    maxZ: b.maxZ - r.d / 2 - FLUSH_OPEN_EDGE_MARGIN,
  };
}

function clampToRoom(
  x: number,
  z: number,
  p: Pick<Placement, "furnitureId" | "rot">,
  b: RoomBounds = DEFAULT_BOUNDS,
): [number, number] {
  const lim = roomClampLimits(p, b);
  return [THREE.MathUtils.clamp(x, lim.minX, lim.maxX), THREE.MathUtils.clamp(z, lim.minZ, lim.maxZ)];
}

function rayAt(ray: THREE.Ray, h: number): [number, number] | null {
  if (Math.abs(ray.direction.y) < 1e-4) return null;
  const t = (h - ray.origin.y) / ray.direction.y;
  if (t < 0) return null;
  return [ray.origin.x + ray.direction.x * t, ray.origin.z + ray.direction.z * t];
}

/** Is `cand` free of collisions with everything sharing its support level? */
function isFree(cand: Placement, all: Placement[], _bounds: RoomBounds = DEFAULT_BOUNDS): boolean {
  const def = furnitureById(cand.furnitureId);
  if (!def || def.kind === "flat" || def.kind === "cushion") return true;
  const r = footRect(cand);
  const support = cand.on ?? null;
  for (const o of all) {
    if (o.uid === cand.uid || o.on === cand.uid) continue;
    const od = furnitureById(o.furnitureId);
    if (!od || od.kind === "flat" || od.kind === "cushion") continue;
    if ((o.on ?? null) !== support) continue;
    if (overlap(r, footRect(o))) return false;
  }
  if (support) {
    const s = surfaces(all, cand.uid).find((q) => q.uid === support);
    if (s?.reserved.some((q) => overlap(r, q))) return false;
  }
  return true;
}

/** Designated snap points on bed and sofa for the cushion (`cushion`), away from character sit/lie spots. */
export const CUSHION_SNAPS: Record<"bed" | "sofa", { ox: number; oz: number; y: number; rotOffset: number }> = {
  bed: { ox: -0.38, oz: -0.55, y: 0.63, rotOffset: 0.18 },
  sofa: { ox: 0.55, oz: -0.08, y: 0.50, rotOffset: -0.22 },
};

export function snapCushionToHost(host: Placement, uid = "p-cushion"): Placement | null {
  const kind = host.furnitureId as "bed" | "sofa";
  const snap = CUSHION_SNAPS[kind];
  if (!snap) return null;
  const [rx, rz] = rotate(snap.ox, snap.oz, host.rot);
  return {
    uid,
    furnitureId: "cushion",
    x: host.x + rx,
    z: host.z + rz,
    y: (host.y ?? 0) + snap.y,
    rot: host.rot + snap.rotOffset,
    on: host.uid,
  };
}

/**
 * Places (or moves) the single `cushion` item onto a `bed` or `sofa` placement.
 * Replaces any existing `cushion` placement so it can never be placed on both simultaneously.
 */
export function placeCushionOn(all: Placement[], targetHostUidOrId: string, cushionUid?: string): Placement[] | null {
  const host = all.find((p) => p.uid === targetHostUidOrId || p.furnitureId === targetHostUidOrId);
  if (!host || (host.furnitureId !== "bed" && host.furnitureId !== "sofa")) return null;
  const existing = all.find((p) => p.furnitureId === "cushion");
  const snapped = snapCushionToHost(host, cushionUid ?? existing?.uid ?? `cushion-${Math.random().toString(36).slice(2, 8)}`);
  if (!snapped) return null;
  return [...all.filter((p) => p.furnitureId !== "cushion"), snapped];
}

/** Essential starter furniture that must always exist once in the personal room and cannot be stored/removed. */
export function isFixedPlacement(p: Pick<Placement, "uid" | "furnitureId">): boolean {
  return p.uid === "p-bed" || p.uid === "p-desk" || p.uid === "p-chair" || !!furnitureById(p.furnitureId)?.fixed;
}

/** Finds the active placement row in the room for a given `furnitureId` (both starter and purchased items). */
export function findPlacementByFurnitureId(all: Placement[], furnitureId: string): Placement | null {
  return all.find((p) => p.furnitureId === furnitureId) ?? null;
}

/** Whether a placement can be moved and rotated in decorating mode (true for bed/desk/chair and regular furniture). */
export function isMovablePlacement(p: Pick<Placement, "uid" | "furnitureId">): boolean {
  const def = furnitureById(p.furnitureId);
  if (!def) return false;
  if (def.fixed) return def.movable !== false;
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
  if (!p || !def || !isMovablePlacement(p)) return null;
  if (def.kind === "cushion") {
    // Cushion cannot be moved freely; dragging it over a bed or sofa snaps it to that host's designated point
    const hosts = all.filter((q) => q.furnitureId === "bed" || q.furnitureId === "sofa");
    for (const h of hosts) {
      const snapped = snapCushionToHost(h, p.uid);
      if (!snapped) continue;
      const hit = rayAt(ray, snapped.y ?? 0.5);
      if (hit && Math.hypot(hit[0] - h.x, hit[1] - h.z) <= 1.35) {
        return placeCushionOn(all, h.uid, p.uid);
      }
    }
    return null;
  }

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
    const [x, z] = clampToRoom(hit[0], hit[1], p, bounds);
    cand = { ...p, x, z, y: 0 };
    delete cand.on;
  }

  const wasFree = isFree(p, all, bounds);
  if (wasFree && !isFree(cand, all, bounds)) return null;

  const dx = cand.x - p.x, dz = cand.z - p.z, dy = (cand.y ?? 0) - (p.y ?? 0);
  return all.map((q) => {
    if (q.uid === uid) return cand!;
    if (q.on === uid) return { ...q, x: q.x + dx, z: q.z + dz, y: (q.y ?? 0) + dy }; // props & cushion ride along
    return q;
  });
}

/**
 * Finds a guaranteed non-colliding placement spot for a furniture item (or snaps to sofa/bed for cushion).
 * Returns `null` if the item is already placed or if no free spot exists in the room.
 */
export function findFreePlacementSpot(all: Placement[], furnitureId: string, bounds: RoomBounds = DEFAULT_BOUNDS): Placement | null {
  const def = furnitureById(furnitureId);
  if (!def || def.fixed) return null;
  if (all.some((p) => p.furnitureId === furnitureId)) return null;

  if (def.kind === "cushion") {
    const host = all.find((p) => p.furnitureId === "sofa") ?? all.find((p) => p.furnitureId === "bed");
    if (!host) return null;
    return snapCushionToHost(host, `cushion-${Math.random().toString(36).slice(2, 8)}`);
  }

  const uid = `${furnitureId}-${Math.random().toString(36).slice(2, 8)}`;
  const base: Placement = { uid, furnitureId, x: 0.5, z: 0.8, rot: 0, y: 0 };

  // 1. Search radial rings around room center first
  for (let r = 0; r <= 2.6; r += 0.35) {
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 4) {
      for (const rot of [0, Math.PI / 2]) {
        const rotBase = { ...base, rot };
        const [x, z] = clampToRoom(0.5 + Math.cos(a) * r, 0.8 + Math.sin(a) * r, rotBase, bounds);
        const c: Placement = { ...rotBase, x, z };
        if (isFree(c, all, bounds)) return c;
      }
      if (r === 0) break;
    }
  }

  // 2. Full-room fine grid scan across bounds
  for (const rot of [0, Math.PI / 2]) {
    const rotBase = { ...base, rot };
    const lim = roomClampLimits(rotBase, bounds);
    for (let z = lim.minZ; z <= lim.maxZ + 1e-4; z += 0.25) {
      for (let x = lim.minX; x <= lim.maxX + 1e-4; x += 0.25) {
        const c: Placement = { ...rotBase, x: Math.min(x, lim.maxX), z: Math.min(z, lim.maxZ) };
        if (isFree(c, all, bounds)) return c;
      }
    }
  }

  // 3. For "top" props (lamp, plant, frame), check available tabletop surfaces if floor is full
  if (def.kind === "top") {
    for (const s of surfaces(all, uid)) {
      const c: Placement = { ...base, x: s.rect.x, z: s.rect.z, y: s.height, on: s.uid };
      const onSurf = nearestOnSurface(c, s, all);
      if (onSurf) return onSurf;
    }
  }

  return null;
}

/** Find a free floor spot near the room centre for a newly placed item (or snap to bed/sofa if cushion). */
export function findFreeSpot(all: Placement[], furnitureId: string, bounds: RoomBounds = DEFAULT_BOUNDS): Placement {
  const found = findFreePlacementSpot(all, furnitureId, bounds);
  if (found) return found;
  const def = furnitureById(furnitureId);
  if (def?.kind === "cushion") {
    const host = all.find((p) => p.furnitureId === "bed") ?? all.find((p) => p.furnitureId === "sofa");
    if (host) {
      const snapped = snapCushionToHost(host, Math.random().toString(36).slice(2));
      if (snapped) return snapped;
    }
  }
  return { uid: Math.random().toString(36).slice(2), furnitureId, x: 0.5, z: 0.8, rot: 0, y: 0 };
}

/** Rotating a surface item re-checks space and clamps to room bounds; props drop to floor if needed, while a cushion stays snapped to its rotated host. */
export function rotatePlacement(all: Placement[], uid: string, bounds: RoomBounds = DEFAULT_BOUNDS): Placement[] {
  const p = all.find((q) => q.uid === uid);
  if (!p || !isMovablePlacement(p) || furnitureById(p.furnitureId)?.kind === "cushion") return all;
  const rawRot = { ...p, rot: p.rot + Math.PI / 2 };
  const [cx, cz] = (p.y ?? 0) === 0 ? clampToRoom(rawRot.x, rawRot.z, rawRot, bounds) : [rawRot.x, rawRot.z];
  const c = { ...rawRot, x: cx, z: cz };
  const rest = all.filter((q) => q.uid !== uid && q.on !== uid);
  if (isFree(p, all, bounds) && !isFree(c, all, bounds)) return all;
  const kids = all.filter((q) => q.on === uid).map((q) => {
    if (furnitureById(q.furnitureId)?.kind === "cushion") {
      return snapCushionToHost(c, q.uid) ?? q;
    }
    const k = { ...q, y: 0 };
    delete k.on;
    return k;
  });
  return [...rest, c, ...kids];
}

/** Removes a placement. Fixed items cannot be removed; if a sofa with a cushion is removed, the cushion is also stored (never dropped to floor). */
export interface PlacementEditOptions {
  /** Allow removing/restoring items marked `fixed: true` in catalog (used in shared rooms where desk/chair are storable). */
  allowFixed?: boolean;
  /** Match initial baseline strictly by placement `uid` instead of falling back to `furnitureId` (safe for multi-instance shared rooms). */
  matchByUidOnly?: boolean;
}

export function removePlacement(
  all: Placement[],
  uid: string,
  options?: PlacementEditOptions,
): Placement[] {
  const target = all.find((q) => q.uid === uid);
  if (!target || (!options?.allowFixed && isFixedPlacement(target))) return all;
  return all
    .filter((q) => q.uid !== uid && !(q.on === uid && furnitureById(q.furnitureId)?.kind === "cushion"))
    .map((q) => { if (q.on !== uid) return q; const k = { ...q, y: 0 }; delete k.on; return k; });
}

/** Deep-clones a placement list so undo snapshots are never mutated in place. */
export function clonePlacements(list: Placement[]): Placement[] {
  return list.map((p) => ({ ...p }));
}

/** Checks whether two placement lists represent the exact same room state (position, height, rotation, and support attachment). */
export function arePlacementsEqual(a: Placement[], b: Placement[]): boolean {
  if (a.length !== b.length) return false;
  for (const pa of a) {
    const pb = b.find((q) => q.uid === pa.uid && q.furnitureId === pa.furnitureId);
    if (!pb) return false;
    if (Math.abs(pa.x - pb.x) > 1e-5) return false;
    if (Math.abs(pa.z - pb.z) > 1e-5) return false;
    if (Math.abs((pa.y ?? 0) - (pb.y ?? 0)) > 1e-5) return false;
    if (Math.abs(pa.rot - pb.rot) > 1e-5) return false;
    if ((pa.on ?? null) !== (pb.on ?? null)) return false;
  }
  return true;
}

/**
 * Applies a candidate placement change and updates the 1-step undo snapshot only when the change actually succeeds.
 * Failed or no-op changes preserve the existing `prevUndo` snapshot untouched.
 */
export function applyPlacementChangeWithUndo(
  current: Placement[],
  next: Placement[] | null,
  prevUndo: Placement[] | null,
): { placements: Placement[]; undoSnapshot: Placement[] | null; changed: boolean } {
  if (!next || arePlacementsEqual(current, next)) {
    return { placements: current, undoSnapshot: prevUndo, changed: false };
  }
  return {
    placements: clonePlacements(next),
    undoSnapshot: clonePlacements(current),
    changed: true,
  };
}

/**
 * Restores the 1-step undo snapshot once and clears the undo history to `null` so consecutive undos are prevented.
 */
export function performPlacementUndo(
  current: Placement[],
  undoSnapshot: Placement[] | null,
): { placements: Placement[]; undoSnapshot: null; restored: boolean } {
  if (!undoSnapshot) {
    return { placements: current, undoSnapshot: null, restored: false };
  }
  return {
    placements: clonePlacements(undoSnapshot),
    undoSnapshot: null,
    restored: true,
  };
}

/**
 * Checks whether the currently selected furniture `uid` is already identical to its initial state
 * recorded when decorating mode started.
 * - If the item was newly placed during this decorating session (not in `initialPlacements`), returns `false` (can be restored to unplaced).
 * - If the item was present in `initialPlacements`, returns `true` only when `x, z, y, rot, on` match.
 */
export function isFurnitureAtInitialState(
  currentPlacements: Placement[],
  initialPlacements: Placement[],
  uid: string,
  options?: PlacementEditOptions,
): boolean {
  const cur = currentPlacements.find((p) => p.uid === uid);
  if (!cur) return true;
  const init = options?.matchByUidOnly
    ? initialPlacements.find((p) => p.uid === cur.uid)
    : initialPlacements.find((p) => p.uid === cur.uid || p.furnitureId === cur.furnitureId);
  if (!init) return false; // newly placed after decorating started -> can be restored to unplaced
  if (Math.abs(cur.x - init.x) > 1e-5) return false;
  if (Math.abs(cur.z - init.z) > 1e-5) return false;
  if (Math.abs((cur.y ?? 0) - (init.y ?? 0)) > 1e-5) return false;
  if (Math.abs(cur.rot - init.rot) > 1e-5) return false;
  if ((cur.on ?? null) !== (init.on ?? null)) return false;
  return true;
}

export type RestoreInitialResult =
  | { ok: true; placements: Placement[]; removed: boolean }
  | { ok: false; reason: "unchanged" | "conflict"; message: string };

/**
 * Restores only the selected furniture `uid` back to its initial decorating-session state
 * without affecting other furniture changes:
 * - If newly placed after decorating mode started, restores it to unplaced state (`removed: true`).
 * - If present at the start of decorating mode, restores its initial position, rotation, and surface/cushion attachment.
 * - If another furniture piece now occupies the initial spot, aborts and returns `reason: "conflict"`.
 */
export function restoreFurnitureToInitial(
  currentPlacements: Placement[],
  initialPlacements: Placement[],
  uid: string,
  options?: PlacementEditOptions,
): RestoreInitialResult {
  const cur = currentPlacements.find((p) => p.uid === uid);
  if (!cur || isFurnitureAtInitialState(currentPlacements, initialPlacements, uid, options)) {
    return { ok: false, reason: "unchanged", message: "이미 최초 배치 상태예요." };
  }

  const init = options?.matchByUidOnly
    ? initialPlacements.find((p) => p.uid === cur.uid)
    : initialPlacements.find((p) => p.uid === cur.uid || p.furnitureId === cur.furnitureId);

  // 1. Newly placed during this decorating session -> restore to unplaced (inventory) state
  if (!init) {
    if (!options?.allowFixed && isFixedPlacement(cur)) {
      return { ok: false, reason: "unchanged", message: "기본 제공 가구는 보관할 수 없어요." };
    }
    return {
      ok: true,
      placements: removePlacement(currentPlacements, cur.uid, options),
      removed: true,
    };
  }

  const def = furnitureById(cur.furnitureId);

  // 2. Cushion: restore to its initial host (bed or sofa)
  if (def?.kind === "cushion") {
    const initHost = init.on ? initialPlacements.find((p) => p.uid === init.on) : undefined;
    const curHost = currentPlacements.find(
      (p) => p.uid === init.on || (initHost && p.furnitureId === initHost.furnitureId),
    );
    if (!curHost || (curHost.furnitureId !== "bed" && curHost.furnitureId !== "sofa")) {
      return {
        ok: false,
        reason: "conflict",
        message: "최초 위치의 가구가 현재 배치되어 있지 않아 되돌릴 수 없어요!",
      };
    }
    const next = placeCushionOn(currentPlacements, curHost.uid, cur.uid);
    if (!next) {
      return {
        ok: false,
        reason: "conflict",
        message: "최초 위치로 쿠션을 되돌릴 수 없어요!",
      };
    }
    return { ok: true, placements: next, removed: false };
  }

  // 3. Tabletop prop ("top") that was initially sitting on a parent surface furniture
  if (def?.kind === "top" && init.on) {
    const initParent = initialPlacements.find((p) => p.uid === init.on);
    const curParent = currentPlacements.find(
      (p) => p.uid === init.on || (initParent && p.furnitureId === initParent.furnitureId),
    );
    if (!curParent) {
      return {
        ok: false,
        reason: "conflict",
        message: "최초에 올려두었던 가구가 현재 배치되어 있지 않아 되돌릴 수 없어요!",
      };
    }
    const dRot = initParent ? curParent.rot - initParent.rot : 0;
    const relX = initParent ? init.x - initParent.x : 0;
    const relZ = initParent ? init.z - initParent.z : 0;
    const [rotRelX, rotRelZ] = rotate(relX, relZ, dRot);
    const surfDef = furnitureById(curParent.furnitureId)?.surface;
    const restoredY = (curParent.y ?? 0) + (surfDef?.height ?? init.y ?? 0);
    const cand: Placement = {
      uid: cur.uid,
      furnitureId: cur.furnitureId,
      x: initParent ? curParent.x + rotRelX : init.x,
      z: initParent ? curParent.z + rotRelZ : init.z,
      y: restoredY,
      rot: init.rot + dRot,
      on: curParent.uid,
    };
    const others = currentPlacements.filter((p) => p.uid !== cur.uid);
    if (!isFree(cand, others)) {
      return {
        ok: false,
        reason: "conflict",
        message: "최초 위치에 다른 가구가 배치되어 있어 되돌릴 수 없어요!",
      };
    }
    return {
      ok: true,
      placements: currentPlacements.map((p) => (p.uid === cur.uid ? cand : p)),
      removed: false,
    };
  }

  // 4. Floor / flat / floor-placed top furniture
  const cand: Placement = {
    uid: cur.uid,
    furnitureId: cur.furnitureId,
    x: init.x,
    z: init.z,
    y: init.y ?? 0,
    rot: init.rot,
  };
  const others = currentPlacements.filter((p) => p.uid !== cur.uid && p.on !== cur.uid);
  if (!isFree(cand, others)) {
    return {
      ok: false,
      reason: "conflict",
      message: "최초 위치에 다른 가구가 배치되어 있어 되돌릴 수 없어요!",
    };
  }

  const dRot = cand.rot - cur.rot;
  const dy = (cand.y ?? 0) - (cur.y ?? 0);
  const nextPlacements = currentPlacements.map((q) => {
    if (q.uid === cur.uid) return cand;
    if (q.on === cur.uid) {
      if (furnitureById(q.furnitureId)?.kind === "cushion") {
        return snapCushionToHost(cand, q.uid) ?? q;
      }
      const [rx, rz] = rotate(q.x - cur.x, q.z - cur.z, dRot);
      return {
        ...q,
        x: cand.x + rx,
        z: cand.z + rz,
        y: (q.y ?? 0) + dy,
        rot: q.rot + dRot,
      };
    }
    return q;
  });

  return { ok: true, placements: nextPlacements, removed: false };
}

export interface FloatingPopupLayoutInput {
  x: number;
  bottomY: number;
  topY: number;
  viewportW: number;
  viewportH: number;
  invOpen: boolean;
  popupWidth?: number;
  popupHeight?: number;
}

/**
 * Computes screen coordinates for the selected-furniture floating action popup,
 * clamping away from viewport edges, TopBar, bottom action buttons, and the open inventory drawer.
 */
export function computeFloatingPopupPosition(input: FloatingPopupLayoutInput): {
  left: number;
  top: number;
  placement: "below" | "above";
} {
  const popupW = input.popupWidth ?? 248;
  const popupH = input.popupHeight ?? 52;
  const halfW = popupW / 2;
  const marginX = 16;
  const minTop = 86; // below TopBar
  const bottomReserved = input.invOpen ? 344 : 96; // above bottom action bar & open inventory drawer
  const maxTop = Math.max(minTop, input.viewportH - bottomReserved - popupH);

  const minLeft = Math.min(halfW + marginX, input.viewportW / 2);
  const maxLeft = Math.max(minLeft, input.viewportW - halfW - marginX);
  const left = THREE.MathUtils.clamp(input.x, minLeft, maxLeft);

  const desiredBelow = input.bottomY + 10;
  if (desiredBelow <= maxTop) {
    return {
      left,
      top: Math.max(minTop, desiredBelow),
      placement: "below",
    };
  }
  const desiredAbove = input.topY - popupH - 10;
  return {
    left,
    top: THREE.MathUtils.clamp(desiredAbove, minTop, maxTop),
    placement: "above",
  };
}
