/**
 * Pure, deterministic layout of the winter snow village exterior (Stage 8-1 / 8-1-1):
 * frozen pond, wooden sled, snowy signpost, snowman, cozy winter cabin, campfire rest area
 * (benches + logs), independent Christmas tree + gift group (upper-right), outdoor lanterns,
 * fallen branches, snow-covered shrubs, footprints (cabin door -> campfire), snow-covered
 * conifer groves, snow mounds, and snow-dusted stones.
 * No three.js import (SSR-safe, unit-testable). Everything stays outside the room footprint.
 */
import type { RoomBounds } from "@/lib/placement";

export type V3 = [number, number, number];
export interface WinterInstance { p: V3; r: V3; s: V3; c?: string }

export interface ConiferTree {
  x: number;
  z: number;
  sc: number;
  hs: number;
  rotY: number;
  grove: number;
}

export interface FallenBranchSpec {
  x: number;
  z: number;
  rotY: number;
  length: number;
  radius: number;
  curved: boolean;
  forked: boolean;
  snowDusted: boolean;
  color: string;
}

export interface SnowyShrubSpec {
  x: number;
  z: number;
  rotY: number;
  scale: number;
  heightScale: number;
  color: string;
}

export interface FootprintSpec {
  x: number;
  z: number;
  rotY: number;
  side: "L" | "R";
}

export interface LanternSpec {
  x: number;
  y?: number;
  z: number;
  rotY: number;
  anchor: "cabin" | "pond" | "tree";
}

export interface SnowDriftSpec {
  x: number;
  z: number;
  rotY: number;
  sx: number;
  sy: number;
  sz: number;
  variant: 0 | 1 | 2;
}

export interface WinterLayout {
  pond: { x: number; z: number; rx: number; rz: number };
  sled: { x: number; z: number; rotY: number };
  signpost: { x: number; z: number; rotY: number };
  snowman: { x: number; z: number; rotY: number };
  /** Organic low snow drifts clustered around the snowman (replaces round snowballs in Stage 8-1-2) */
  snowDrifts: SnowDriftSpec[];
  cabin: { x: number; z: number; rotY: number };
  campfire: { x: number; z: number };
  benches: { x: number; z: number; rotY: number }[];
  firewoodPile: { x: number; z: number; rotY: number };
  /** Independent Christmas tree + gifts group on the open right-side snow area (Stage 8-1-2) */
  christmasTree: { x: number; y: number; z: number; rotY: number };
  lanterns: LanternSpec[];
  branches: FallenBranchSpec[];
  shrubs: SnowyShrubSpec[];
  footprints: FootprintSpec[];
  conifers: ConiferTree[];
  coniferTrunks: WinterInstance[];
  coniferTiers: WinterInstance[];
  coniferSnowCaps: WinterInstance[];
  snowMounds: WinterInstance[];
  snowRocks: WinterInstance[];
  rockSnowCaps: WinterInstance[];
  groves: { x: number; z: number; count: number }[];
}

export function buildWinterLayout(
  B: RoomBounds,
  groundY: number,
  opts: { treeCount: number; small?: boolean },
): WinterLayout {
  let seed = 8181;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  const range = (a: number, b: number) => a + rand() * (b - a);
  const pick = <T,>(arr: T[]): T => arr[Math.floor(rand() * arr.length)]!;
  const cx = (B.minX + B.maxX) / 2;
  const cz = (B.minZ + B.maxZ) / 2;
  const inRoom = (x: number, z: number, m: number) =>
    x > B.minX - m && x < B.maxX + m && z > B.minZ - m && z < B.maxZ + m;

  // ---- Landmarks verified against default isometric camera (8.5, 7.8, 8.5 -> 0, 0.9, 0, fov 38) ----
  // Upper-left: frozen pond + wooden sled + snowy wooden signpost
  const pond = { x: B.minX - 3.8, z: cz + 2.6, rx: 1.85, rz: 1.4 };
  const sled = { x: B.minX - 2.1, z: cz + 4.4, rotY: 0.55 };
  const signpost = { x: B.minX - 1.55, z: cz + 3.25, rotY: 0.35 };
  // Outer-left: cute snowman + nearby snowballs
  const snowman = { x: B.minX - 0.7, z: B.maxZ + 2.5, rotY: 0.85 };
  // Upper-right: winter cabin + campfire rest area with 2 wooden benches & firewood stack
  const cabin = { x: cx + 2.9, z: B.minZ - 4.1, rotY: 0.42 };
  const campfire = { x: cx + 4.4, z: B.minZ - 2.2 };
  const benches = [
    { x: campfire.x - 1.05, z: campfire.z + 0.55, rotY: 1.15 },
    { x: campfire.x + 0.65, z: campfire.z - 0.95, rotY: -0.58 },
  ];
  const firewoodPile = { x: campfire.x - 0.55, z: campfire.z - 1.15, rotY: 0.35 };
  // Upper-right (right & slightly forward of previous position, clear of cabin/conifers/campfire, inside 16:9 viewport)
  const christmasTreePos = { x: cx + 4.55, z: B.minZ - 5.95, rotY: 0.3 };

  // 2 warm outdoor lanterns (cabin & frozen pond; Christmas tree lantern removed in Stage 8-1-3)
  const lanterns: LanternSpec[] = [
    { x: cabin.x - 1.15, z: cabin.z + 1.15, rotY: 0.32, anchor: "cabin" },
    { x: pond.x + 1.75, z: pond.z - 1.15, rotY: -0.45, anchor: "pond" },
  ];

  const inPond = (x: number, z: number, pad: number) =>
    ((x - pond.x) / (pond.rx + pad)) ** 2 + ((z - pond.z) / (pond.rz + pad)) ** 2 < 1;

  const nearLandmark = (x: number, z: number, pad: number) =>
    inPond(x, z, pad) ||
    Math.hypot(x - sled.x, z - sled.z) < 1.3 + pad ||
    Math.hypot(x - signpost.x, z - signpost.z) < 0.8 + pad ||
    Math.hypot(x - snowman.x, z - snowman.z) < 1.3 + pad ||
    Math.hypot(x - cabin.x, z - cabin.z) < 2.2 + pad ||
    Math.hypot(x - campfire.x, z - campfire.z) < 2.0 + pad ||
    Math.hypot(x - christmasTreePos.x, z - christmasTreePos.z) < 1.85 + pad ||
    lanterns.some((l) => Math.hypot(x - l.x, z - l.z) < 0.75 + pad);

  // ---- Organic low snow drifts clustered naturally around the snowman (replaces round snowballs) ----
  // Base radius of snowman is 0.40m; drifts keep front belly buttons clear and never penetrate torso
  const snowDrifts: SnowDriftSpec[] = [
    // Soft low snow collar tucked gently behind-left & right of snowman base (height <= 0.095m so buttons stay clear)
    { x: snowman.x - 0.44, z: snowman.z + 0.14, rotY: 0.35, sx: 0.38, sy: 0.088, sz: 0.28, variant: 0 },
    { x: snowman.x + 0.42, z: snowman.z - 0.16, rotY: -0.65, sx: 0.34, sy: 0.082, sz: 0.26, variant: 1 },
    // Partially connected asymmetrical drifts to one side (leftover snow from building snowman)
    { x: snowman.x + 0.72, z: snowman.z + 0.28, rotY: 0.92, sx: 0.44, sy: 0.115, sz: 0.32, variant: 2 },
    { x: snowman.x + 0.96, z: snowman.z + 0.48, rotY: 2.15, sx: 0.31, sy: 0.085, sz: 0.24, variant: 0 },
    { x: snowman.x - 0.68, z: snowman.z + 0.46, rotY: -1.25, sx: 0.38, sy: 0.102, sz: 0.29, variant: 1 },
    // Small scattered snow piles slightly further out
    { x: snowman.x + 0.48, z: snowman.z - 0.66, rotY: 1.68, sx: 0.29, sy: 0.076, sz: 0.23, variant: 2 },
    { x: snowman.x - 0.36, z: snowman.z + 0.74, rotY: 0.18, sx: 0.32, sy: 0.078, sz: 0.22, variant: 0 },
  ];

  // ---- Snow-covered evergreen conifer groves around the outer perimeter (2~4 trees per grove) ----
  const groveDefs: { x: number; z: number; trees: [number, number, number, number][] }[] = [
    // Far-left behind pond
    { x: B.minX - 7.8, z: cz + 0.4, trees: [[0, 0, 1.0, 1.12], [-1.9, 1.8, 0.78, 0.96], [1.4, -2.1, 0.84, 1.04], [-1.2, -2.4, 0.68, 0.9]] },
    // Lower-left behind snowman
    { x: B.minX - 5.4, z: B.maxZ + 4.4, trees: [[0, 0, 0.78, 1.0], [2.1, 1.2, 0.62, 0.9]] },
    // Far back-left corner
    { x: B.minX - 4.4, z: B.minZ - 6.6, trees: [[0, 0, 0.94, 1.1], [-2.1, -1.1, 0.72, 0.95], [2.0, -1.4, 0.80, 1.02]] },
    // Far back-right behind cabin & framing the upper-right Christmas tree
    { x: cx + 1.4, z: B.minZ - 8.4, trees: [[0, 0, 1.02, 1.15], [2.4, -0.8, 0.82, 1.02], [-2.2, 0.5, 0.74, 0.94], [4.9, -0.3, 0.76, 0.98]] },
    // Far outer-right
    { x: B.maxX + 6.4, z: B.minZ - 3.6, trees: [[0, 0, 0.86, 1.05], [1.8, 1.8, 0.68, 0.92], [-0.9, -2.4, 0.72, 0.96]] },
  ];

  const conifers: ConiferTree[] = [];
  const coniferTrunks: WinterInstance[] = [];
  const coniferTiers: WinterInstance[] = [];
  const coniferSnowCaps: WinterInstance[] = [];
  const groveCounts = groveDefs.map(() => 0);
  const pineGreens = ["#3D6B4F", "#467558", "#355F46", "#4D7E5F"];

  groveDefs.forEach((g, gi) => {
    for (const [dx, dz, sc, hs] of g.trees) {
      if (conifers.length >= opts.treeCount) break;
      const x = g.x + dx;
      const z = g.z + dz;
      const rotY = rand() * Math.PI * 2;
      const col = pineGreens[(conifers.length + gi) % pineGreens.length]!;
      conifers.push({ x, z, sc, hs, rotY, grove: gi });
      groveCounts[gi]!++;

      // Warm brown trunk planted slightly below groundY (zero gap)
      const trunkH = 0.78 * sc * hs;
      coniferTrunks.push({
        p: [x, groundY + trunkH * 0.5 - 0.05, z],
        r: [0, rotY, 0],
        s: [0.16 * sc, trunkH, 0.16 * sc],
        c: "#7E5B40",
      });

      // 3 stacked evergreen cone tiers + clearly distinct plump snow cap perched on each tier
      const tierSpecs: [number, number, number][] = [
        [0.52, 0.96, 1.12],
        [1.18, 0.76, 1.02],
        [1.78, 0.54, 0.90],
      ];
      for (const [by, r, h] of tierSpecs) {
        const ty = groundY + (by + h * 0.5) * sc * hs;
        const tr = r * sc;
        const th = h * sc * hs;
        coniferTiers.push({
          p: [x, ty, z],
          r: [0, rotY, 0],
          s: [tr, th, tr],
          c: col,
        });
        coniferSnowCaps.push({
          p: [x, ty + th * 0.24, z],
          r: [0, rotY + 0.3, 0],
          s: [tr * 0.76, th * 0.54, tr * 0.76],
          c: "#F7F5EF",
        });
      }
    }
  });

  // ---- Soft undulating snow mounds around the outer snowfield (strictly outside room & pond) ----
  const snowMounds: WinterInstance[] = [];
  const moundCandidates: [number, number, number, number][] = [
    [B.minX - 6.2, cz - 3.6, 2.2, 0.28],
    [B.minX - 8.4, cz + 5.2, 2.5, 0.34],
    [B.minX - 2.6, B.maxZ + 4.8, 2.0, 0.24],
    [cx + 1.2, B.maxZ + 4.6, 2.2, 0.22],
    [B.maxX + 4.6, cz + 3.2, 2.3, 0.28],
    [B.maxX + 6.8, cz - 0.2, 2.6, 0.32],
    [cx - 2.4, B.minZ - 5.4, 2.4, 0.30],
    [cx + 6.9, B.minZ - 7.1, 2.4, 0.32],
    [B.minX - 6.8, B.minZ - 4.4, 2.3, 0.28],
    [B.minX - 1.6, B.minZ - 7.8, 2.6, 0.32],
  ];
  for (const [mx, mz, mr, mh] of moundCandidates) {
    if (!inRoom(mx, mz, 1.8) && !inPond(mx, mz, 0.6)) {
      snowMounds.push({
        p: [mx, groundY - mh * 0.28, mz],
        r: [0, rand() * Math.PI, 0],
        s: [mr, mh, mr * range(0.75, 1.05)],
        c: "#F4F6FA",
      });
    }
  }

  // Compute actual snow surface elevation at (x, z) including any overlapping snow mound so tree/gifts/lantern sit flush
  const snowSurfaceY = (x: number, z: number) => {
    let topY = groundY;
    for (const m of snowMounds) {
      const dx = x - m.p[0];
      const dz = z - m.p[2];
      const ca = Math.cos(-m.r[1]), sa = Math.sin(-m.r[1]);
      const lx = dx * ca - dz * sa;
      const lz = dx * sa + dz * ca;
      const u2 = (lx / m.s[0]) ** 2 + (lz / m.s[2]) ** 2;
      if (u2 < 1) {
        const y = m.p[1] + m.s[1] * Math.sqrt(1 - u2);
        if (y > topY) topY = y;
      }
    }
    return topY;
  };
  const christmasTree = {
    ...christmasTreePos,
    y: snowSurfaceY(christmasTreePos.x, christmasTreePos.z),
  };
  for (const l of lanterns) {
    l.y = snowSurfaceY(l.x, l.z);
  }

  const trunkClear = (x: number, z: number, extra = 0) =>
    conifers.every((t) => Math.hypot(x - t.x, z - t.z) > 0.72 + 0.4 * t.sc + extra);

  // ---- 5 Fallen wooden branches near conifer groves (varied length, curve, Y-fork & snow dusting) ----
  const branchCandidates: [number, number, number, number, number, boolean, boolean, boolean, string][] = [
    [B.minX - 5.5, cz - 1.5, 0.42, 0.78, 0.032, true, true, true, "#7A553A"],
    [B.minX - 4.8, B.maxZ + 3.2, -1.15, 0.64, 0.026, false, true, false, "#6A4830"],
    [B.minX - 2.5, B.minZ - 4.8, 1.85, 0.86, 0.035, true, false, true, "#876043"],
    [cx + 6.9, B.minZ - 3.6, -0.58, 0.68, 0.028, false, true, true, "#745036"],
    [B.maxX + 3.8, cz - 1.6, 2.35, 0.74, 0.030, true, false, false, "#6E4C34"],
  ];
  const branches: FallenBranchSpec[] = branchCandidates
    .filter(([x, z]) => !inRoom(x, z, 1.1) && !nearLandmark(x, z, 0.15) && trunkClear(x, z))
    .map(([x, z, rotY, length, radius, curved, forked, snowDusted, color]) => ({
      x, z, rotY, length, radius, curved, forked, snowDusted, color,
    }));

  // ---- 6 Low snow-capped evergreen shrubs in open pockets between conifers & snow mounds ----
  const shrubCandidates: [number, number, number, number, number, string][] = [
    [B.minX - 3.8, cz - 3.2, 0.4, 1.05, 0.96, "#3F6D50"],
    [B.minX - 6.4, cz + 4.9, 1.9, 0.92, 0.88, "#4A7A5B"],
    [B.minX - 2.3, B.maxZ + 3.9, 3.1, 0.86, 0.92, "#386348"],
    [cx - 1.1, B.minZ - 5.8, 0.9, 1.12, 1.04, "#437254"],
    [B.maxX + 2.8, cz + 1.8, 2.4, 0.96, 0.90, "#3D6A4E"],
    [B.maxX + 5.1, cz - 4.4, 4.2, 0.88, 0.94, "#4A785A"],
  ];
  const shrubs: SnowyShrubSpec[] = shrubCandidates
    .filter(([x, z]) =>
      !inRoom(x, z, 1.2) &&
      !nearLandmark(x, z, 0.15) &&
      trunkClear(x, z, 0.25) &&
      branches.every((b) => Math.hypot(x - b.x, z - b.z) > 0.9),
    )
    .map(([x, z, rotY, scale, heightScale, color]) => ({
      x, z, rotY, scale, heightScale, color,
    }));

  // ---- Alternating L/R footprints in the snow from the cabin front door to the campfire rest space ----
  // Cabin front door in local coords is (-0.36, 0, +0.845); start just outside step at (-0.36, 0, +1.18)
  const cosC = Math.cos(cabin.rotY);
  const sinC = Math.sin(cabin.rotY);
  const fpStart = { x: cabin.x + (-0.36) * cosC + 1.18 * sinC, z: cabin.z - (-0.36) * sinC + 1.18 * cosC };
  const fpCtrl = { x: (fpStart.x + campfire.x) * 0.5 - 0.25, z: (fpStart.z + campfire.z) * 0.5 + 0.08 };
  const fpEnd = { x: campfire.x - 0.68, z: campfire.z - 0.26 };
  const footprints: FootprintSpec[] = [];
  const stepCount = 9;
  for (let i = 0; i < stepCount; i++) {
    const t = i / (stepCount - 1);
    const omt = 1 - t;
    // Quadratic Bezier point & tangent
    const bx = omt * omt * fpStart.x + 2 * omt * t * fpCtrl.x + t * t * fpEnd.x;
    const bz = omt * omt * fpStart.z + 2 * omt * t * fpCtrl.z + t * t * fpEnd.z;
    const tx = 2 * omt * (fpCtrl.x - fpStart.x) + 2 * t * (fpEnd.x - fpCtrl.x);
    const tz = 2 * omt * (fpCtrl.z - fpStart.z) + 2 * t * (fpEnd.z - fpCtrl.z);
    const len = Math.hypot(tx, tz) || 1;
    const nx = -tz / len;
    const nz = tx / len;
    const side: "L" | "R" = i % 2 === 0 ? "L" : "R";
    const lat = (side === "L" ? 1 : -1) * 0.085;
    const jitter = (rand() - 0.5) * 0.03;
    const heading = Math.atan2(tz, tx) + (side === "L" ? 0.09 : -0.09) + (rand() - 0.5) * 0.08;
    footprints.push({
      x: bx + nx * lat + (tx / len) * jitter,
      z: bz + nz * lat + (tz / len) * jitter,
      rotY: heading,
      side,
    });
  }

  // ---- Snow-dusted stones (pinecones & fences removed in Stage 8-1-1) ----
  const snowRocks: WinterInstance[] = [];
  const rockSnowCaps: WinterInstance[] = [];
  for (let i = 0; i < 12; i++) {
    const g = groveDefs[i % groveDefs.length]!;
    for (let k = 0; k < 12; k++) {
      const a = rand() * Math.PI * 2;
      const d = range(2.0, 5.2);
      const x = g.x + Math.cos(a) * d;
      const z = g.z + Math.sin(a) * d;
      if (
        !inRoom(x, z, 1.3) &&
        !nearLandmark(x, z, 0.2) &&
        trunkClear(x, z) &&
        branches.every((b) => Math.hypot(x - b.x, z - b.z) > 0.85) &&
        shrubs.every((sh) => Math.hypot(x - sh.x, z - sh.z) > 0.95)
      ) {
        const sc = range(0.8, 1.35);
        const ry = rand() * Math.PI * 2;
        snowRocks.push({
          p: [x, groundY + 0.065 * sc, z],
          r: [0, ry, 0],
          s: [0.22 * sc, 0.14 * sc, 0.18 * sc],
          c: pick(["#9AA1AD", "#8B93A0", "#AAB0BA"]),
        });
        rockSnowCaps.push({
          p: [x, groundY + 0.135 * sc, z],
          r: [0, ry, 0],
          s: [0.16 * sc, 0.06 * sc, 0.13 * sc],
          c: "#F7F5EF",
        });
        break;
      }
    }
  }

  return {
    pond,
    sled,
    signpost,
    snowman,
    snowDrifts,
    cabin,
    campfire,
    benches,
    firewoodPile,
    christmasTree,
    lanterns,
    branches,
    shrubs,
    footprints,
    conifers,
    coniferTrunks,
    coniferTiers,
    coniferSnowCaps,
    snowMounds,
    snowRocks,
    rockSnowCaps,
    groves: groveDefs.map((g, i) => ({ x: g.x, z: g.z, count: groveCounts[i]! })),
  };
}
