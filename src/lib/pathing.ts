// Grid A* pathfinding for room characters. Floor-standing furniture blocks
// movement; flat items (rugs) and props resting on other furniture do not.
import { furnitureById } from "./catalog";
import { DEFAULT_BOUNDS, footRect, type RoomBounds } from "./placement";
import type { Placement } from "./store";

const CELL = 0.15;
export const BODY_R = 0.24;
const WALL_MARGIN = 0.28;

type Grid = Uint8Array; // 1 = blocked

// Grid is square (N x N) covering the room's larger side, starting at its min corner.
let N = 40, OX = -3, OZ = -3, B: RoomBounds = DEFAULT_BOUNDS;
function setBounds(b: RoomBounds) {
  B = b; OX = b.minX; OZ = b.minZ;
  N = Math.round(Math.max(b.maxX - b.minX, b.maxZ - b.minZ) / CELL);
}
const toCell = (v: number, o = OX) => Math.min(N - 1, Math.max(0, Math.floor((v - o) / CELL)));
const toWorld = (i: number, o = OX) => o + (i + 0.5) * CELL;

export function buildGrid(placements: Placement[], bounds: RoomBounds = DEFAULT_BOUNDS): Grid {
  setBounds(bounds);
  const g = new Uint8Array(N * N);
  const rects = placements
    .filter((p) => {
      const def = furnitureById(p.furnitureId);
      return !p.on && Boolean(def) && def!.kind !== "flat";
    })
    .map(footRect);
  for (let i = 0; i < N; i++)
    for (let j = 0; j < N; j++) {
      const x = toWorld(i, OX), z = toWorld(j, OZ);
      let b = x < B.minX + WALL_MARGIN || x > B.maxX - WALL_MARGIN || z < B.minZ + WALL_MARGIN || z > B.maxZ - WALL_MARGIN;
      if (!b) b = rects.some((r) => Math.abs(x - r.x) < r.w / 2 + BODY_R && Math.abs(z - r.z) < r.d / 2 + BODY_R);
      g[i * N + j] = b ? 1 : 0;
    }
  return g;
}

function nearestFree(g: Grid, ci: number, cj: number): [number, number] | null {
  if (!g[ci * N + cj]) return [ci, cj];
  for (let r = 1; r < N; r++)
    for (let di = -r; di <= r; di++)
      for (let dj = -r; dj <= r; dj++) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
        const i = ci + di, j = cj + dj;
        if (i >= 0 && j >= 0 && i < N && j < N && !g[i * N + j]) return [i, j];
      }
  return null;
}

function lineFree(g: Grid, ax: number, az: number, bx: number, bz: number) {
  const steps = Math.ceil(Math.hypot(bx - ax, bz - az) / (CELL / 2));
  for (let s = 1; s <= steps; s++) {
    const t = s / steps;
    if (g[toCell(ax + (bx - ax) * t, OX) * N + toCell(az + (bz - az) * t, OZ)]) return false;
  }
  return true;
}

/** Returns waypoints from (sx,sz) to the reachable point closest to (tx,tz); [] if unreachable. */
export function findPath(placements: Placement[], sx: number, sz: number, tx: number, tz: number, bounds: RoomBounds = DEFAULT_BOUNDS): [number, number][] {
  const g = buildGrid(placements, bounds);
  const start = nearestFree(g, toCell(sx, OX), toCell(sz, OZ));
  const goal = nearestFree(g, toCell(tx, OX), toCell(tz, OZ));
  if (!start || !goal) return [];
  const si = start[0] * N + start[1], gi = goal[0] * N + goal[1];
  const cost = new Float32Array(N * N).fill(Infinity);
  const prev = new Int32Array(N * N).fill(-1);
  const open: number[] = [si];
  const h = (k: number) => Math.hypot(Math.floor(k / N) - goal[0], (k % N) - goal[1]);
  cost[si] = 0;
  const closed = new Uint8Array(N * N);
  while (open.length) {
    let bi = 0;
    for (let k = 1; k < open.length; k++) if (cost[open[k]!]! + h(open[k]!) < cost[open[bi]!]! + h(open[bi]!)) bi = k;
    const cur = open.splice(bi, 1)[0]!;
    if (cur === gi) break;
    if (closed[cur]) continue;
    closed[cur] = 1;
    const ci = Math.floor(cur / N), cj = cur % N;
    for (let di = -1; di <= 1; di++)
      for (let dj = -1; dj <= 1; dj++) {
        if (!di && !dj) continue;
        const i = ci + di, j = cj + dj;
        if (i < 0 || j < 0 || i >= N || j >= N) continue;
        const k = i * N + j;
        if (g[k] || closed[k]) continue;
        if (di && dj && (g[ci * N + j] || g[i * N + cj])) continue; // no corner cutting
        const c = cost[cur]! + (di && dj ? Math.SQRT2 : 1);
        if (c < cost[k]!) { cost[k] = c; prev[k] = cur; open.push(k); }
      }
  }
  if (si !== gi && prev[gi] === -1) return [];
  const cells: [number, number][] = [];
  for (let k = gi; k !== -1 && k !== si; k = prev[k]!) cells.unshift([toWorld(Math.floor(k / N), OX), toWorld(k % N, OZ)]);
  // exact target if its cell was free
  if (goal[0] === toCell(tx, OX) && goal[1] === toCell(tz, OZ) && cells.length) cells[cells.length - 1] = [tx, tz];
  // string-pull: drop waypoints visible from the previous kept point
  const out: [number, number][] = [];
  let ax = sx, az = sz;
  for (let k = 0; k < cells.length; k++) {
    const next = cells[k + 1];
    if (next && lineFree(g, ax, az, next[0], next[1])) continue;
    out.push(cells[k]!);
    [ax, az] = cells[k]!;
  }
  return out;
}
