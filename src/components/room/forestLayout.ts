/**
 * Pure, deterministic layout of the autumn harvest village exterior (Stages 7-1-1 ~ 7-1-5):
 * maple tree groves (uniform-color domes per tree), soft roots, layered fallen leaves, miniature forest decorations,
 * golden wheat field, pumpkin patch with vines, cute scarecrow, and partial low wooden fences.
 * No three.js import (SSR-safe, unit-testable). Everything stays outside the room footprint.
 */
import type { RoomBounds } from "@/lib/placement";

export type V3 = [number, number, number];
export interface ForestInstance { p: V3; r: V3; s: V3; c?: string }

export interface WheatStalk {
  x: number;
  z: number;
  h: number;
  leanX: number;
  leanZ: number;
  rotY: number;
  phase: number;
  headColor: string;
}

export interface PatchPumpkin {
  x: number;
  z: number;
  r: number;
  hScale: number;
  rotY: number;
  color: string;
}

export interface FarmZone {
  x: number;
  z: number;
  rx: number;
  rz: number;
  kind: "wheat" | "pumpkin";
}

export interface LeafPileSpec {
  x: number;
  z: number;
  radius: number;
  height: number;
  leafCount: number;
}

export interface ForestLayout {
  trees: { x: number; z: number; sc: number; hs: number; grove: number; color: string }[];
  trunks: ForestInstance[];
  roots: ForestInstance[];
  foliage: ForestInstance[];
  leaves: ForestInstance[];
  /** Stage 7-1-8: 7 pure-leaf maple piles (no dome/mound mesh underneath) */
  leafPiles: LeafPileSpec[];
  acornNuts: ForestInstance[];
  acornCaps: ForestInstance[];
  mushroomStems: ForestInstance[];
  mushroomCaps: ForestInstance[];
  pumpkins: ForestInstance[];
  pumpkinStems: ForestInstance[];
  stones: ForestInstance[];
  grass: ForestInstance[];
  /** Stage 7-1-5 ~ 7-1-7 harvest village elements */
  farmZones: FarmZone[];
  wheat: WheatStalk[];
  patchPumpkins: PatchPumpkin[];
  patchVines: ForestInstance[];
  patchLeaves: ForestInstance[];
  scarecrow: { x: number; z: number; rotY: number };
  fencePosts: ForestInstance[];
  fenceRails: ForestInstance[];
  /** Exact fence post runs (for rail-to-post connection verification in tests). */
  fenceRuns: [number, number][][];
  /** Groves (centre + member count) for tests / tooling. */
  groves: { x: number; z: number; count: number }[];
}

export const AUTUMN_LEAF_COLORS = ["#D98B50", "#F2C477", "#B86D55", "#E5A35C", "#C9703F", "#F5DA8E"];
const LEAF_PICK = [0, 0, 1, 1, 2, 2, 3, 4, 5];

/**
 * Per-tree canopy colors (Stage 7-1-5): each tree uses ONE consistent color across its merged domes so
 * interpenetrating spheres never show other-color blotches, while the 15 trees preserve a rich orange/gold/red mix.
 */
const TREE_COLORS = [
  "#D98B50", // maple orange
  "#F0BE68", // golden yellow
  "#B86D55", // brick red
  "#E39B58", // warm amber
  "#C77452", // coral terracotta
  "#EBB45E", // honey gold
  "#D48148", // autumn tangerine
  "#B4664F", // deep brick red
];

// Cleanly separated plump canopy domes (no near-coplanar grazing overlap): [x, y, z, radius]
const DOMES: [number, number, number, number][] = [
  [0, 2.58, 0, 0.90],
  [-0.64, 2.12, 0.28, 0.70],
  [0.66, 2.18, -0.22, 0.72],
  [0.34, 2.02, 0.56, 0.62],
  [-0.42, 2.22, -0.52, 0.64],
  [0.10, 2.94, 0.14, 0.56],
];

export function buildForestLayout(
  B: RoomBounds,
  groundY: number,
  opts: { treeCount: number; scatterLeaves: number; small?: boolean },
): ForestLayout {
  const small = !!opts.small;
  let seed = 4242;
  const rand = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  const range = (a: number, b: number) => a + rand() * (b - a);
  const pick = <T,>(arr: T[]): T => arr[Math.floor(rand() * arr.length)]!;
  const cz = (B.minZ + B.maxZ) / 2;
  const cx = (B.minX + B.maxX) / 2;
  const inRoom = (x: number, z: number, m: number) => x > B.minX - m && x < B.maxX + m && z > B.minZ - m && z < B.maxZ + m;

  // ---- Stage 7-1-6: Harvest village farm zones positioned in the unoccluded upper-right & mid-right screen zones ----
  // Default isometric camera at (8.5, 7.8, 8.5) looking at (0, 0.9, 0): screen-right is (+x, -z).
  // Back-right wall edge projects to ndcX ≈ +0.547. Placing wheat at (cx+3.4, minZ-3.6) and scarecrow at (cx+4.35, minZ-2.65)
  // puts both at ndcX ≈ +0.62..+0.88, ndcY ≈ -0.08..+0.30 (100% clear of walls & top-right HUD), with pumpkin patch right below.
  const wheatZone: FarmZone = { x: cx + 3.4, z: B.minZ - 3.6, rx: 1.65, rz: 1.35, kind: "wheat" };
  const pumpkinZone: FarmZone = { x: B.maxX + 2.6, z: B.minZ - 0.5, rx: 1.55, rz: 1.25, kind: "pumpkin" };
  const farmZones: FarmZone[] = [wheatZone, pumpkinZone];
  const inFarm = (x: number, z: number, pad: number) =>
    farmZones.some((fz) => ((x - fz.x) / (fz.rx + pad)) ** 2 + ((z - fz.z) / (fz.rz + pad)) ** 2 < 1);

  // ---- groves: 2~4 trees each, 15 trees total, varied size/height/rotation/colour ----
  const groveDefs: { x: number; z: number; kind: "nuts" | "harvest"; trees: [number, number, number, number][] }[] = [
    { x: B.minX - 7.2, z: cz + 0.8, kind: "nuts", trees: [[0, 0, 0.95, 1.1], [-1.9, 1.7, 0.72, 0.9], [1.5, 2.3, 0.6, 0.85], [-0.5, -2.2, 0.8, 1.0]] },
    { x: B.minX - 5.6, z: cz + 6.8, kind: "nuts", trees: [[0, 0, 0.66, 0.95], [1.9, 1.0, 0.5, 0.85]] },
    { x: B.minX - 4.8, z: B.minZ - 6.2, kind: "nuts", trees: [[0, 0, 0.85, 1.05], [-2.0, -0.9, 0.62, 0.9], [1.9, -1.6, 0.7, 1.0]] },
    { x: cx + 1.8, z: B.minZ - 7.4, kind: "harvest", trees: [[0, 0, 0.95, 1.15], [2.3, 1.2, 0.7, 0.9], [-2.2, 0.8, 0.64, 0.85], [0.8, -2.3, 0.78, 1.0]] },
    { x: cx + 8.2, z: B.minZ - 5.2, kind: "harvest", trees: [[0, 0, 0.72, 0.95], [1.8, 1.5, 0.55, 0.85]] },
  ];

  const trees: ForestLayout["trees"] = [];
  const trunks: ForestInstance[] = [];
  const roots: ForestInstance[] = [];
  const foliage: ForestInstance[] = [];
  const leaves: ForestInstance[] = [];
  const groveCounts = groveDefs.map(() => 0);

  // Naturally layered fallen leaves clustered around each tree base (no fake mound mesh underneath)
  const treeLeaf = (tx: number, tz: number, R: number, inner: boolean) => {
    const ang = rand() * Math.PI * 2;
    const d = inner
      ? R * (0.18 + Math.sqrt(rand()) * 0.88)
      : R * (0.9 + rand() * rand() * 1.9);
    const x = tx + Math.cos(ang) * d, z = tz + Math.sin(ang) * d;
    if (inRoom(x, z, 1.1) || inFarm(x, z, 0.15)) return;
    const normD = Math.min(1, d / (R * 1.1));
    const lift = inner ? 0.048 * (1 - normD) * (1 - normD) : 0;
    const tilt = inner ? 0.16 : 0.05;
    const sc = range(0.28, 0.48);
    leaves.push({
      p: [x, groundY + 0.02 + lift + rand() * 0.018, z],
      r: [-Math.PI / 2 + range(-tilt, tilt), range(-tilt, tilt), rand() * Math.PI * 2],
      s: [sc, sc, sc],
      c: AUTUMN_LEAF_COLORS[LEAF_PICK[Math.floor(rand() * LEAF_PICK.length)]!]!,
    });
  };

  groveDefs.forEach((g, gi) => {
    for (const [dx, dz, sc, hs] of g.trees) {
      if (trees.length >= opts.treeCount) break;
      const x = g.x + dx, z = g.z + dz;
      const treeColor = TREE_COLORS[(trees.length * 3 + gi) % TREE_COLORS.length]!;
      const rotY = rand() * Math.PI * 2;
      const cs = Math.cos(rotY), sn = Math.sin(rotY);
      trees.push({ x, z, sc, hs, grove: gi, color: treeColor });
      groveCounts[gi]!++;
      trunks.push({ p: [x, groundY + 1.05 * hs * sc - 0.06, z], r: [0, rotY, 0], s: [sc, hs * sc, sc] });

      // 4 soft organic miniature tree roots flaring from the trunk base into the soil (same bark material as trunk)
      for (let r = 0; r < 4; r++) {
        const ra = rotY + (r * Math.PI) / 2 + range(-0.34, 0.34);
        const reach = (0.22 + rand() * 0.06) * sc;
        const len = (0.28 + rand() * 0.08) * sc;
        const thick = (0.09 + rand() * 0.025) * sc;
        roots.push({
          p: [x + Math.sin(ra) * reach, groundY + 0.028 * sc, z + Math.cos(ra) * reach],
          r: [0.34, ra, 0],
          s: [thick, thick * 0.82, len],
        });
      }

      // Uniform color across all domes of this tree -> zero inter-dome color blotches
      for (const [ox, oy, oz, r] of DOMES) {
        const rr = r * sc * (0.9 + 0.1 * hs);
        foliage.push({
          p: [x + (ox * cs + oz * sn) * sc, groundY + oy * sc * hs, z + (-ox * sn + oz * cs) * sc],
          r: [0, rand() * Math.PI, 0],
          s: [rr * 1.08, rr * 0.88, rr * 1.08],
          c: treeColor,
        });
      }

      // Rich layered maple leaves right around the trunk & roots, thinning naturally outward
      const R = 1.35 * sc + 0.4;
      const innerN = small ? 10 : 18;
      const outerN = small ? 4 : 7;
      for (let k = 0; k < innerN; k++) treeLeaf(x, z, R, true);
      for (let k = 0; k < outerN; k++) treeLeaf(x, z, R, false);
    }
  });

  // ---- scattered fallen leaves: grove drift + sparse leaves around the room ----
  const total = Math.max(24, opts.scatterLeaves);
  const flat = (x: number, z: number) => {
    const sc = range(0.24, 0.46);
    leaves.push({
      p: [x, groundY + 0.018 + rand() * 0.014, z],
      r: [-Math.PI / 2, 0, rand() * Math.PI * 2],
      s: [sc, sc, sc],
      c: AUTUMN_LEAF_COLORS[LEAF_PICK[Math.floor(rand() * LEAF_PICK.length)]!]!,
    });
  };
  const nGrove = Math.round(total * 0.52), nRoom = total - nGrove;
  for (let i = 0; i < nGrove; i++) {
    const g = groveDefs[Math.floor(rand() * groveDefs.length)]!;
    for (let k = 0; k < 10; k++) {
      const a = rand() * Math.PI * 2, d = 1.2 + rand() * rand() * 5;
      const x = g.x + Math.cos(a) * d, z = g.z + Math.sin(a) * d;
      if (!inRoom(x, z, 1.2) && !inFarm(x, z, 0.1)) { flat(x, z); break; }
    }
  }
  for (let i = 0; i < nRoom; i++) {
    for (let k = 0; k < 14; k++) {
      const x = range(B.minX - 4.5, B.maxX + 4.5), z = range(B.minZ - 4.5, B.maxZ + 4.5);
      if (!inRoom(x, z, 1.1) && !inFarm(x, z, 0.1)) { flat(x, z); break; }
    }
  }

  // ---- miniature forest decorations (strictly outside room, trunks, and farm zones) ----
  const trunkClear = (x: number, z: number) => trees.every((t) => (x - t.x) ** 2 + (z - t.z) ** 2 > (0.45 + 0.5 * t.sc) ** 2);
  const spot = (g: { x: number; z: number }, rMin: number, rMax: number): [number, number] | null => {
    for (let k = 0; k < 16; k++) {
      const a = rand() * Math.PI * 2, d = range(rMin, rMax);
      const x = g.x + Math.cos(a) * d, z = g.z + Math.sin(a) * d;
      if (!inRoom(x, z, 1.3) && !inFarm(x, z, 0.85) && trunkClear(x, z)) return [x, z];
    }
    return null;
  };
  const acornNuts: ForestInstance[] = [], acornCaps: ForestInstance[] = [];
  const mushroomStems: ForestInstance[] = [], mushroomCaps: ForestInstance[] = [];
  const pumpkins: ForestInstance[] = [], pumpkinStems: ForestInstance[] = [];
  const stones: ForestInstance[] = [], grass: ForestInstance[] = [];
  const yaw = (): V3 => [0, rand() * Math.PI * 2, 0];

  const addAcorn = (x: number, z: number) => {
    const k = range(0.8, 1.2);
    acornNuts.push({ p: [x, groundY + 0.09 * k, z], r: yaw(), s: [0.085 * k, 0.115 * k, 0.085 * k], c: "#C99A5E" });
    acornCaps.push({ p: [x, groundY + 0.17 * k, z], r: yaw(), s: [0.098 * k, 0.058 * k, 0.098 * k], c: "#8C6240" });
  };
  const addMushroom = (x: number, z: number) => {
    const k = range(0.8, 1.3);
    mushroomStems.push({ p: [x, groundY + 0.08 * k, z], r: yaw(), s: [k, k, k], c: "#F3E6D0" });
    mushroomCaps.push({ p: [x, groundY + 0.17 * k, z], r: yaw(), s: [0.15 * k, 0.09 * k, 0.15 * k], c: pick(["#C45A48", "#D9803E", "#E0A558"]) });
  };
  const addPumpkin = (x: number, z: number) => {
    const k = range(0.8, 1.25);
    pumpkins.push({ p: [x, groundY + 0.15 * k, z], r: yaw(), s: [0.24 * k, 0.18 * k, 0.24 * k], c: pick(["#E58A3C", "#D9772F", "#EBA04A"]) });
    pumpkinStems.push({ p: [x, groundY + 0.3 * k, z], r: yaw(), s: [k, k, k], c: "#7C6A3A" });
  };
  const addStone = (x: number, z: number) => {
    const k = range(0.7, 1.4);
    stones.push({ p: [x, groundY + 0.045 * k, z], r: yaw(), s: [0.2 * k, 0.12 * k, 0.17 * k], c: pick(["#BDB09E", "#CDBFA8", "#A89C8A"]) });
  };
  const addTuft = (x: number, z: number) => {
    const blades = 3 + Math.floor(rand() * 3);
    for (let b = 0; b < blades; b++) {
      const len = range(0.32, 0.56), tx = range(-0.38, 0.38), tz = range(-0.38, 0.38);
      grass.push({
        p: [x + range(-0.09, 0.09), groundY + (len / 2) * Math.cos(Math.max(Math.abs(tx), Math.abs(tz))) - 0.02, z + range(-0.09, 0.09)],
        r: [tx, rand() * Math.PI, tz], s: [1, len, 1], c: pick(["#B5B45F", "#999F54", "#C9B66B", "#D7C685"]),
      });
    }
  };
  const place = (gi: number, n: number, rMin: number, rMax: number, fn: (x: number, z: number) => void) => {
    for (let i = 0; i < n; i++) { const s = spot(groveDefs[gi]!, rMin, rMax); if (s) fn(s[0], s[1]); }
  };
  place(0, 4, 1.8, 4.2, addAcorn); place(1, 2, 1.5, 3.2, addAcorn); place(2, 3, 1.8, 4.0, addAcorn);
  place(0, 2, 2.0, 4.2, addMushroom); place(2, 1, 2.0, 3.8, addMushroom);
  place(3, 3, 1.8, 4.2, addMushroom); place(4, 2, 1.5, 3.2, addMushroom);
  place(3, 3, 2.0, 4.4, addPumpkin); place(4, 2, 1.6, 3.4, addPumpkin);
  for (let i = 0; i < 12; i++) place(i % groveDefs.length, 1, 2.2, 5.0, addStone);
  for (let i = 0; i < 26; i++) place(i % groveDefs.length, 1, 1.6, 5.0, addTuft);
  // Extra 3D grass tufts around open meadow edges near the room (outside room & farm zones)
  const meadowTuftSpots: [number, number][] = [
    [B.minX - 2.2, cz + 3.4], [B.minX - 3.6, cz + 1.8], [B.minX - 1.8, B.maxZ + 2.1],
    [cx - 1.4, B.maxZ + 2.4], [cx + 2.2, B.maxZ + 2.2], [B.maxX + 2.1, cz + 2.4],
    [B.maxX + 4.2, cz + 1.4], [B.minX - 4.4, cz + 5.1], [cx + 0.4, B.minZ - 2.3],
    [B.minX - 2.4, B.minZ - 2.6],
  ];
  for (const [gx, gz] of meadowTuftSpots) {
    if (!inRoom(gx, gz, 1.1) && !inFarm(gx, gz, 0.5) && trunkClear(gx, gz)) addTuft(gx, gz);
  }

  // ---- Stage 7-1-8: 7 pure-leaf heaped maple leaf piles (no dome/mound underneath) ----
  // Placed across both tree-adjacent clearings and open meadow spaces around the room
  const pileConfigs: { x: number; z: number; radius: number; height: number; count: number; palette: string[] }[] = [
    // 1. Left-side open meadow (clearly visible beside left wall)
    { x: B.minX - 2.8, z: cz + 2.4, radius: 0.92, height: 0.21, count: 38, palette: ["#D98B50", "#F2C477", "#B86D55", "#F5DA8E"] },
    // 2. Front-left meadow near lower grove
    { x: B.minX - 4.2, z: B.maxZ + 1.8, radius: 0.85, height: 0.19, count: 34, palette: ["#E5A35C", "#F5DA8E", "#D98B50", "#B86D55"] },
    // 3. Left grove edge
    { x: B.minX - 6.6, z: cz + 3.4, radius: 1.02, height: 0.23, count: 42, palette: ["#B86D55", "#D98B50", "#C9703F", "#F2C477"] },
    // 4. Front-right open clearing (below pumpkin patch)
    { x: B.maxX + 2.2, z: cz + 1.9, radius: 0.82, height: 0.18, count: 34, palette: ["#F2C477", "#D98B50", "#F5DA8E", "#B86D55"] },
    // 5. Front-center-left open meadow
    { x: cx - 1.9, z: B.maxZ + 2.1, radius: 0.72, height: 0.16, count: 28, palette: ["#D98B50", "#F5DA8E", "#E5A35C", "#B86D55"] },
    // 6. Back-left grove clearing
    { x: B.minX - 3.6, z: B.minZ - 3.4, radius: 0.94, height: 0.21, count: 36, palette: ["#C9703F", "#B86D55", "#D98B50", "#F2C477"] },
    // 7. Right-outer grove edge (beyond pumpkin patch)
    { x: B.maxX + 5.2, z: B.minZ - 3.4, radius: 0.86, height: 0.19, count: 32, palette: ["#F2C477", "#E5A35C", "#D98B50", "#B86D55"] },
  ];

  const leafPiles: LeafPileSpec[] = [];
  for (const pc of pileConfigs) {
    const n = small ? Math.round(pc.count * 0.55) : pc.count;
    leafPiles.push({ x: pc.x, z: pc.z, radius: pc.radius, height: pc.height, leafCount: n });
    for (let i = 0; i < n; i++) {
      const frac = i / n;
      const ang = rand() * Math.PI * 2;
      let d: number, y: number, tilt: number, sc: number;
      if (frac < 0.55) {
        // Dense heaped core: multiple overlapping vertical layers with varied 3D tilts
        d = pc.radius * Math.sqrt(rand()) * 0.56;
        const norm = 1 - d / (pc.radius * 0.85);
        const layer = 0.25 + (frac / 0.55) * 0.75;
        y = groundY + 0.022 + pc.height * norm * norm * layer + rand() * 0.022;
        tilt = 0.42;
        sc = range(0.32, 0.48);
      } else if (frac < 0.80) {
        // Sloping mid skirt
        d = pc.radius * range(0.46, 0.94);
        const norm = Math.max(0, 1 - d / pc.radius);
        y = groundY + 0.02 + pc.height * 0.42 * norm + rand() * 0.018;
        tilt = 0.24;
        sc = range(0.28, 0.44);
      } else {
        // Naturally scattered edge leaves fading into the meadow
        d = pc.radius * range(0.88, 1.55);
        y = groundY + 0.018 + rand() * 0.012;
        tilt = 0.06;
        sc = range(0.24, 0.38);
      }
      const lx = pc.x + Math.cos(ang) * d;
      const lz = pc.z + Math.sin(ang) * d;
      if (inRoom(lx, lz, 1.05)) continue;
      leaves.push({
        p: [lx, y, lz],
        r: [-Math.PI / 2 + range(-tilt, tilt), range(-tilt, tilt), rand() * Math.PI * 2],
        s: [sc, sc, sc],
        c: pc.palette[i % pc.palette.length]!,
      });
    }
  }

  // ---- Stage 7-1-6: Golden wheat field & scarecrow (upper-right of default camera view, unoccluded by room walls) ----
  const scarecrow = { x: cx + 4.35, z: B.minZ - 2.65, rotY: 0.78 };
  const wheat: WheatStalk[] = [];
  const wheatHeadColors = ["#E5BD64", "#DCAF52", "#ECC975", "#D4A349"];
  const cols = small ? 8 : 11;
  const rows = small ? 8 : 10;
  for (let ri = 0; ri < rows; ri++) {
    for (let ci = 0; ci < cols; ci++) {
      const nx = ((ci + 0.5) / cols) * 2 - 1;
      const nz = ((ri + 0.5) / rows) * 2 - 1;
      // Soft rounded patch silhouette (no rigid rectangle)
      if (nx * nx + nz * nz > 0.92 + rand() * 0.16) continue;
      const x = wheatZone.x + nx * (wheatZone.rx * 0.88) + range(-0.12, 0.12);
      const z = wheatZone.z + nz * (wheatZone.rz * 0.88) + range(-0.12, 0.12);
      if (inRoom(x, z, 1.15)) continue;
      if ((x - scarecrow.x) ** 2 + (z - scarecrow.z) ** 2 < 0.68 ** 2) continue;
      wheat.push({
        x,
        z,
        h: range(0.76, 1.16),
        leanX: range(-0.14, 0.14),
        leanZ: range(-0.14, 0.14),
        rotY: rand() * Math.PI * 2,
        phase: rand() * Math.PI * 2,
        headColor: pick(wheatHeadColors),
      });
    }
  }

  // ---- Stage 7-1-6: Small pumpkin patch (slightly below wheat field on right side: 6 varied ribbed pumpkins + olive vines) ----
  const patchSpecs: [number, number, number, number, string][] = [
    [-0.78, -0.32, 0.35, 0.78, "#E38236"],
    [0.12, -0.45, 0.29, 0.82, "#EC9846"],
    [0.88, -0.10, 0.33, 0.76, "#D8732D"],
    [-0.38, 0.42, 0.26, 0.84, "#E9903E"],
    [0.48, 0.40, 0.24, 0.82, "#DF7C33"],
    [-1.05, 0.28, 0.22, 0.85, "#EEA24E"],
  ];
  const patchPumpkins: PatchPumpkin[] = patchSpecs.map(([dx, dz, r, hScale, color]) => ({
    x: pumpkinZone.x + dx,
    z: pumpkinZone.z + dz,
    r,
    hScale,
    rotY: rand() * Math.PI * 2,
    color,
  }));

  const patchVines: ForestInstance[] = [];
  const patchLeaves: ForestInstance[] = [];
  const vinePaths: [number, number][][] = [
    [[-1.05, 0.28], [-0.78, -0.32], [-0.38, 0.42], [0.12, -0.45], [0.48, 0.40], [0.88, -0.10]],
    [[-0.85, -0.52], [-0.25, -0.15], [0.42, -0.36], [0.95, 0.28]],
  ];
  for (const vp of vinePaths) {
    for (let i = 0; i < vp.length - 1; i++) {
      const [ax, az] = vp[i]!, [bx, bz] = vp[i + 1]!;
      const x1 = pumpkinZone.x + ax, z1 = pumpkinZone.z + az;
      const x2 = pumpkinZone.x + bx, z2 = pumpkinZone.z + bz;
      const steps = 4;
      for (let s = 0; s < steps; s++) {
        const t1 = s / steps, t2 = (s + 1) / steps;
        const bend = Math.sin(t1 * Math.PI) * 0.16 * (i % 2 === 0 ? 1 : -1);
        const px1 = x1 + (x2 - x1) * t1 + bend, pz1 = z1 + (z2 - z1) * t1 + bend * 0.5;
        const px2 = x1 + (x2 - x1) * t2 + bend * 0.8, pz2 = z1 + (z2 - z1) * t2 + bend * 0.4;
        const mx = (px1 + px2) / 2, mz = (pz1 + pz2) / 2;
        const dx = px2 - px1, dz = pz2 - pz1;
        const len = Math.hypot(dx, dz) + 0.04;
        // XYZ Euler: R_y(atan2(-dz, dx)) * R_z(-PI/2) aligns local +Y cylinder exactly along (dx, 0, dz)
        const yawAng = Math.atan2(-dz, dx);
        patchVines.push({
          p: [mx, groundY + 0.026, mz],
          r: [0, yawAng, -Math.PI / 2],
          s: [0.026, len, 0.026],
          c: "#728252",
        });
        if (s % 2 === 0) {
          const side = (i + s) % 2 === 0 ? 1 : -1;
          const lsc = range(0.16, 0.25);
          patchLeaves.push({
            p: [mx + side * 0.18, groundY + 0.032 + rand() * 0.01, mz - side * 0.12],
            r: [-Math.PI / 2 + range(-0.1, 0.1), range(-0.1, 0.1), rand() * Math.PI * 2],
            s: [lsc, lsc * 0.85, 1],
            c: pick(["#798A56", "#879761", "#6D7E4E"]),
          });
        }
      }
    }
  }

  // ---- Stage 7-1-7: Warm light-wood partial fences with exact post-to-post rail alignment ----
  // Root cause of 7-1-5/6 floating rails: Euler [PI/2, ang, 0] in Three.js default 'XYZ' order applies R_y(ang)
  // around the cylinder's own Y axis (no-op) before R_x(PI/2), locking every rail to the Z axis!
  // Fix: [0, Math.atan2(-dz, dx), -Math.PI / 2] rotates local +Y to +X via R_z(-PI/2), then yaws to exact (dx, 0, dz).
  const fencePosts: ForestInstance[] = [];
  const fenceRails: ForestInstance[] = [];
  const fenceRuns: [number, number][][] = [
    // Wheat field partial L-frame (open toward room & camera for entrance)
    [
      [wheatZone.x - 0.85, wheatZone.z - wheatZone.rz - 0.16],
      [wheatZone.x + 0.55, wheatZone.z - wheatZone.rz - 0.16],
      [wheatZone.x + wheatZone.rx + 0.16, wheatZone.z - wheatZone.rz - 0.16],
      [wheatZone.x + wheatZone.rx + 0.16, wheatZone.z + 0.45],
    ],
    // Pumpkin patch partial L-frame (open toward room & wheat field for entrance)
    [
      [pumpkinZone.x + pumpkinZone.rx + 0.16, pumpkinZone.z - 0.85],
      [pumpkinZone.x + pumpkinZone.rx + 0.16, pumpkinZone.z + pumpkinZone.rz + 0.16],
      [pumpkinZone.x + 0.25, pumpkinZone.z + pumpkinZone.rz + 0.16],
    ],
  ];

  const postHeight = 0.56;
  const postEmbed = 0.06; // firmly anchored below groundY (zero gap)
  for (const pts of fenceRuns) {
    for (let i = 0; i < pts.length; i++) {
      const [px, pz] = pts[i]!;
      fencePosts.push({
        p: [px, groundY + postHeight / 2 - postEmbed, pz],
        r: [0, 0, 0],
        s: [0.072, postHeight, 0.072],
        c: "#C59365",
      });
      if (i < pts.length - 1) {
        const [qx, qz] = pts[i + 1]!;
        const mx = (px + qx) / 2;
        const mz = (pz + qz) / 2;
        const dx = qx - px;
        const dz = qz - pz;
        const dist = Math.hypot(dx, dz);
        const yawAng = Math.atan2(-dz, dx);
        for (const ry of [0.19, 0.37]) {
          fenceRails.push({
            p: [mx, groundY + ry, mz],
            r: [0, yawAng, -Math.PI / 2],
            s: [0.036, dist, 0.036],
            c: "#D3A476",
          });
        }
      }
    }
  }

  return {
    trees, trunks, roots, foliage, leaves, leafPiles,
    acornNuts, acornCaps, mushroomStems, mushroomCaps, pumpkins, pumpkinStems, stones, grass,
    farmZones, wheat, patchPumpkins, patchVines, patchLeaves, scarecrow, fencePosts, fenceRails, fenceRuns,
    groves: groveDefs.map((g, i) => ({ x: g.x, z: g.z, count: groveCounts[i]! })),
  };
}
