/**
 * Pure, deterministic layout of the spring cherry-blossom meadow & picnic exterior (Stage 8-6):
 * 14 cherry blossom trees in 5 natural groves (trunks, branches, roots, multi-lobe pink canopies,
 * fallen petal clusters), right-front picnic meadow, back-side emerald spring pond (lily pads,
 * water lilies, shoreline stones), gentle green hills, partial light-wood fences, 3D wildflowers,
 * low shrubs, grass tufts, stones, and 4 butterfly flight paths.
 * No three.js import (SSR-safe, unit-testable). Everything stays strictly outside the room footprint.
 * Explicitly excludes: swings, stepping-stone paths, rabbits/animals, and cabins/buildings.
 */
import type { RoomBounds } from "@/lib/placement";

export type V3 = [number, number, number];
export interface SpringInstance { p: V3; r: V3; s: V3; c?: string }

export interface CherryTreeSpec {
  x: number;
  z: number;
  sc: number;
  hs: number;
  rotY: number;
  grove: number;
}

export interface ButterflyPathSpec {
  cx: number;
  cz: number;
  rx: number;
  rz: number;
  baseY: number;
  speed: number;
  phase: number;
  color: string;
}

export interface SpringLayout {
  picnic: { x: number; z: number; rotY: number };
  pond: { x: number; z: number; rx: number; rz: number };
  pondRocks: SpringInstance[];
  lilyPads: { x: number; z: number; r: number; rotY: number }[];
  waterLilies: { x: number; z: number; sc: number; rotY: number }[];
  trees: CherryTreeSpec[];
  trunks: SpringInstance[];
  roots: SpringInstance[];
  branches: SpringInstance[];
  canopies: SpringInstance[];
  fallenPetals: SpringInstance[];
  hills: SpringInstance[];
  stones: SpringInstance[];
  wildflowerStems: SpringInstance[];
  wildflowerHeads: SpringInstance[];
  grassTufts: SpringInstance[];
  fencePosts: SpringInstance[];
  fenceRails: SpringInstance[];
  fenceRuns: [number, number][][];
  butterflies: ButterflyPathSpec[];
  groves: { x: number; z: number; count: number }[];
}

export function buildSpringLayout(
  B: RoomBounds,
  groundY: number,
  opts: { treeCount: number; small?: boolean },
): SpringLayout {
  let seed = 8601;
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

  // ---- Primary landmarks verified against default camera (8.5, 7.8, 8.5 -> 0, 0.9, 0, fov 38) ----
  // Right-front lawn: cherry-blossom picnic mat + basket + lunchbox + drinks
  const picnic = { x: B.maxX + 2.4, z: cz - 0.85, rotY: -0.34 };
  // Back-side (upper-left in default camera): vibrant emerald spring pond
  const pond = { x: B.minX - 3.6, z: cz + 1.85, rx: 1.78, rz: 1.35 };

  const inPond = (x: number, z: number, pad: number) =>
    ((x - pond.x) / (pond.rx + pad)) ** 2 + ((z - pond.z) / (pond.rz + pad)) ** 2 < 1;
  // Stage 8-6-1: expanded picnic mat (2.55 x 1.99m) -> keep grass/flowers/hills cleanly outside mat footprint
  const nearPicnic = (x: number, z: number, pad: number) =>
    Math.hypot(x - picnic.x, z - picnic.z) < 1.95 + pad;
  const nearLandmark = (x: number, z: number, pad: number) =>
    inPond(x, z, pad) || nearPicnic(x, z, pad);

  // ---- Pond shoreline natural stones, 6 lily pads & 3 pink water lilies ----
  const pondRocks: SpringInstance[] = [];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + range(-0.14, 0.14);
    const wob = 1 + 0.12 * Math.sin(2 * a + 0.4) + 0.08 * Math.cos(3 * a - 0.6);
    const rx = pond.x + Math.cos(a) * pond.rx * wob * 1.03;
    const rz = pond.z - Math.sin(a) * pond.rz * wob * 1.03;
    const sc = range(0.18, 0.30);
    pondRocks.push({
      p: [rx, groundY + sc * 0.34, rz],
      r: [range(-0.1, 0.1), rand() * Math.PI * 2, range(-0.1, 0.1)],
      s: [sc * 1.25, sc * 0.68, sc * 0.96],
      c: pick(["#A6ACA8", "#949C98", "#B5B9B3"]),
    });
  }
  const lilyPads = [
    { x: pond.x - 0.62, z: pond.z - 0.25, r: 0.24, rotY: 0.4 },
    { x: pond.x - 0.22, z: pond.z - 0.48, r: 0.19, rotY: 1.8 },
    { x: pond.x + 0.55, z: pond.z + 0.28, r: 0.25, rotY: 2.7 },
    { x: pond.x + 0.82, z: pond.z - 0.12, r: 0.18, rotY: -0.9 },
    { x: pond.x - 0.45, z: pond.z + 0.44, r: 0.21, rotY: 1.2 },
    { x: pond.x + 0.12, z: pond.z + 0.52, r: 0.17, rotY: -2.1 },
  ];
  const waterLilies = [
    { x: pond.x - 0.62, z: pond.z - 0.25, sc: 1.0, rotY: 0.3 },
    { x: pond.x + 0.55, z: pond.z + 0.28, sc: 0.92, rotY: 1.6 },
    { x: pond.x - 0.45, z: pond.z + 0.44, sc: 0.85, rotY: -1.1 },
  ];

  // ---- 14 Cherry Blossom Trees in 5 natural groves (varied height, crown width & pink shades) ----
  const groveDefs: { x: number; z: number; trees: [number, number, number, number][] }[] = [
    // Back-left behind pond (3 trees)
    { x: B.minX - 6.8, z: cz - 1.2, trees: [[0, 0, 1.06, 1.12], [-1.7, 2.2, 0.84, 0.96], [1.5, -2.2, 0.92, 1.04]] },
    // Lower-left framing front-left meadow (2 trees)
    { x: B.minX - 2.6, z: B.maxZ + 3.4, trees: [[0, 0, 0.82, 0.98], [-2.2, 1.3, 0.68, 0.88]] },
    // Far back-left corner behind room (3 trees)
    { x: B.minX - 2.8, z: B.minZ - 5.4, trees: [[0, 0, 1.0, 1.1], [-2.3, -1.2, 0.78, 0.96], [2.4, -1.5, 0.88, 1.04]] },
    // Back-right behind room (3 trees)
    { x: cx + 2.4, z: B.minZ - 5.8, trees: [[0, 0, 1.04, 1.14], [2.6, -1.1, 0.86, 1.02], [-2.1, -0.8, 0.76, 0.94]] },
    // Outer-right behind picnic area (3 trees)
    { x: B.maxX + 5.8, z: B.minZ - 2.6, trees: [[0, 0, 0.96, 1.08], [1.9, 2.2, 0.78, 0.95], [-1.2, -2.5, 0.84, 1.0]] },
  ];

  // Stage 8-6-3: Flat textured spring meadow (matching Autumn's terrain structure) — removes untextured sphere hill
  // domes that created sharp ground seams & inconsistent tree grounding across the 14 cherry trees.
  const hills: SpringInstance[] = [];
  const terrainSurfaceY = (_x: number, _z: number) => groundY;

  const trees: CherryTreeSpec[] = [];
  const trunks: SpringInstance[] = [];
  const roots: SpringInstance[] = [];
  const branches: SpringInstance[] = [];
  const canopies: SpringInstance[] = [];
  const fallenPetals: SpringInstance[] = [];
  const groveCounts = groveDefs.map(() => 0);
  const blossomCols = ["#F5B9CA", "#F9CEDB", "#E99AB5", "#FCE1EA", "#F2A8BF"];

  groveDefs.forEach((g, gi) => {
    for (const [dx, dz, sc, hs] of g.trees) {
      if (trees.length >= opts.treeCount) break;
      const x = g.x + dx;
      const z = g.z + dz;
      const rotY = rand() * Math.PI * 2;
      const baseY = terrainSurfaceY(x, z);
      trees.push({ x, z, sc, hs, rotY, grove: gi });
      groveCounts[gi]!++;

      // Stage 8-6-3: Unified with Autumn's tapered cylinder trunk (<cylinderGeometry args={[0.14, 0.27, 2.12, 12]} />)
      // embedded 6cm cleanly into groundY, preserving Spring's cherry bark color (#8B6248) and tree proportions.
      const trunkH = 1.85 * sc * hs;
      const trunkScaleY = trunkH / 2.12;
      const trunkScaleR = 0.90 * sc;
      trunks.push({
        p: [x, baseY + trunkH * 0.5 - 0.06, z],
        r: [0, rotY, 0],
        s: [trunkScaleR, trunkScaleY, trunkScaleR],
        c: "#8B6248",
      });

      // Stage 8-6-3: 4 soft organic flared roots per tree (identical structure to Autumn's forestLayout),
      // tilting downward from the trunk base cleanly into groundY with identical exposure across all 14 trees.
      for (let r = 0; r < 4; r++) {
        const ra = rotY + (r * Math.PI) / 2 + range(-0.34, 0.34);
        const reach = (0.20 + rand() * 0.05) * sc;
        const len = (0.26 + rand() * 0.07) * sc;
        const thick = (0.085 + rand() * 0.022) * sc;
        roots.push({
          p: [x + Math.sin(ra) * reach, baseY + 0.026 * sc, z + Math.cos(ra) * reach],
          r: [0.34, ra, 0],
          s: [thick, thick * 0.82, len],
          c: "#8B6248",
        });
      }

      // 3 angled wooden limbs extending from upper trunk into the blossom clusters
      const crownBaseY = baseY + trunkH * 0.72;
      for (let bi = 0; bi < 3; bi++) {
        const ba = rotY + (bi * Math.PI * 2) / 3 + 0.35;
        const bLen = 0.75 * sc;
        branches.push({
          p: [
            x + Math.cos(ba) * bLen * 0.42,
            crownBaseY + bLen * 0.36,
            z + Math.sin(ba) * bLen * 0.42,
          ],
          r: [Math.sin(ba) * 0.62, 0, -Math.cos(ba) * 0.62],
          s: [0.09 * sc, bLen, 0.09 * sc],
          c: "#8B6248",
        });
      }

      // Multi-lobe irregular cherry-blossom canopy (7 varied-scale clusters mixing 3 pink tones)
      const clusterSpecs: [number, number, number, number, number][] = [
        [0.0, 0.56, 0.0, 0.92, 0.66],
        [0.64, 0.24, 0.28, 0.72, 0.54],
        [-0.62, 0.30, 0.22, 0.76, 0.56],
        [0.18, 0.28, -0.66, 0.74, 0.54],
        [-0.36, 0.18, -0.52, 0.64, 0.48],
        [0.48, 0.48, -0.26, 0.58, 0.46],
        [-0.42, 0.52, 0.34, 0.56, 0.44],
      ];
      const ca = Math.cos(rotY), sa = Math.sin(rotY);
      clusterSpecs.forEach(([ox, oy, oz, crx, cry], ci) => {
        const rx = ox * ca - oz * sa;
        const rz = ox * sa + oz * ca;
        canopies.push({
          p: [x + rx * sc, crownBaseY + (0.28 + oy) * sc * hs, z + rz * sc],
          r: [range(-0.15, 0.15), rand() * Math.PI, range(-0.15, 0.15)],
          s: [crx * sc * range(0.92, 1.08), cry * sc * hs * range(0.92, 1.08), crx * sc * range(0.88, 1.06)],
          c: blossomCols[(trees.length + ci) % blossomCols.length]!,
        });
      });

      // Fallen cherry petals scattered organically beneath each tree
      const petalPerTree = opts.small ? 6 : 11;
      for (let pi = 0; pi < petalPerTree; pi++) {
        const pa = rand() * Math.PI * 2;
        const pd = range(0.45, 2.25) * sc;
        const px = x + Math.cos(pa) * pd;
        const pz = z + Math.sin(pa) * pd;
        if (!inRoom(px, pz, 0.5) && !inPond(px, pz, 0.15) && !nearPicnic(px, pz, 0.05)) {
          const ps = range(0.08, 0.14);
          fallenPetals.push({
            p: [px, terrainSurfaceY(px, pz) + 0.015 + (pi % 3) * 0.002, pz],
            r: [-Math.PI / 2, 0, rand() * Math.PI * 2],
            s: [ps, ps * 0.72, 1],
            c: blossomCols[(pi + trees.length) % blossomCols.length]!,
          });
        }
      }
    }
  });

  // ---- Partial light-wood/ivory fences along 2 outer meadow edges (exact XYZ Euler connection) ----
  const fenceRuns: [number, number][][] = [
    // Back-left meadow edge framing cherry grove
    [
      [B.minX - 4.8, B.minZ - 2.4],
      [B.minX - 3.6, B.minZ - 3.1],
      [B.minX - 2.3, B.minZ - 3.4],
    ],
    // Right-back edge framing behind picnic meadow
    [
      [B.maxX + 3.2, B.minZ - 3.4],
      [B.maxX + 4.4, B.minZ - 2.6],
      [B.maxX + 5.2, B.minZ - 1.4],
    ],
  ];
  const fencePosts: SpringInstance[] = [];
  const fenceRails: SpringInstance[] = [];
  const postH = 0.52;
  const postEmbed = 0.06;
  for (const run of fenceRuns) {
    for (let i = 0; i < run.length; i++) {
      const [px, pz] = run[i]!;
      fencePosts.push({
        p: [px, groundY + postH / 2 - postEmbed, pz],
        r: [0, 0, 0],
        s: [0.065, postH, 0.065],
        c: "#EFE3CE",
      });
      if (i < run.length - 1) {
        const [qx, qz] = run[i + 1]!;
        const mx = (px + qx) / 2;
        const mz = (pz + qz) / 2;
        const dx = qx - px;
        const dz = qz - pz;
        const dist = Math.hypot(dx, dz);
        const yawAng = Math.atan2(-dz, dx);
        for (const ry of [0.17, 0.35]) {
          fenceRails.push({
            p: [mx, groundY + ry, mz],
            r: [0, yawAng, -Math.PI / 2],
            s: [0.032, dist, 0.032],
            c: "#F7EFE0",
          });
        }
      }
    }
  }

  const trunkClear = (x: number, z: number, extra = 0) =>
    trees.every((t) => Math.hypot(x - t.x, z - t.z) > 0.7 + 0.35 * t.sc + extra);

  // ---- Natural stones, 3D wildflowers (white daisies & yellow buttercups), grass tufts (shrubs removed in Stage 8-6-1) ----
  const stones: SpringInstance[] = [];
  for (let i = 0; i < 10; i++) {
    for (let k = 0; k < 12; k++) {
      const x = range(B.minX - 6.5, B.maxX + 6.5);
      const z = range(B.minZ - 6.5, B.maxZ + 4.8);
      if (!inRoom(x, z, 1.1) && !nearLandmark(x, z, 0.35) && trunkClear(x, z)) {
        const sc = range(0.14, 0.26);
        stones.push({
          p: [x, groundY + sc * 0.38, z],
          r: [0, rand() * Math.PI * 2, 0],
          s: [sc * 1.25, sc * 0.68, sc * 0.95],
          c: pick(["#B4B8B2", "#A2A8A3", "#C2C4BD"]),
        });
        break;
      }
    }
  }

  const wildflowerStems: SpringInstance[] = [];
  const wildflowerHeads: SpringInstance[] = [];
  const flowerClusters: [number, number][] = [
    [B.minX - 2.2, cz + 0.2],
    [B.minX - 1.5, B.maxZ + 1.8],
    [cx + 0.2, B.maxZ + 2.2],
    [B.maxX + 1.6, B.maxZ + 1.6],
    [B.maxX + 3.4, cz + 1.8],
    [B.maxX + 1.8, B.minZ - 2.6],
    [cx - 0.6, B.minZ - 2.8],
    [B.minX - 5.1, cz + 3.6],
    [B.minX - 3.6, cz - 1.2],
    [B.maxX + 4.6, cz - 2.6],
  ];
  const perCluster = opts.small ? 4 : 6;
  for (const [fx, fz] of flowerClusters) {
    for (let i = 0; i < perCluster; i++) {
      const a = rand() * Math.PI * 2;
      const d = range(0.12, 0.95);
      const x = fx + Math.cos(a) * d;
      const z = fz + Math.sin(a) * d;
      if (!inRoom(x, z, 0.65) && !nearLandmark(x, z, 0.18) && trunkClear(x, z)) {
        const h = range(0.13, 0.22);
        wildflowerStems.push({
          p: [x, groundY + h * 0.5, z],
          r: [range(-0.12, 0.12), rand() * Math.PI, range(-0.12, 0.12)],
          s: [0.014, h, 0.014],
          c: "#6FA350",
        });
        const hs = range(0.055, 0.085);
        wildflowerHeads.push({
          p: [x, groundY + h + hs * 0.35, z],
          r: [0, rand() * Math.PI * 2, 0],
          s: [hs, hs * 0.55, hs],
          c: i % 2 === 0 ? "#FFF8E7" : "#F8DE7E",
        });
      }
    }
  }

  // Extra scattered fallen petals in front/side meadow pockets
  const extraPetals = opts.small ? 18 : 32;
  for (let i = 0; i < extraPetals; i++) {
    const x = range(B.minX - 5.5, B.maxX + 5.5);
    const z = range(B.minZ - 5.5, B.maxZ + 4.5);
    if (!inRoom(x, z, 0.6) && !inPond(x, z, 0.15) && !nearPicnic(x, z, 0.1)) {
      const ps = range(0.075, 0.125);
      fallenPetals.push({
        p: [x, groundY + 0.014 + (i % 3) * 0.002, z],
        r: [-Math.PI / 2, 0, rand() * Math.PI * 2],
        s: [ps, ps * 0.7, 1],
        c: blossomCols[i % blossomCols.length]!,
      });
    }
  }

  const grassTufts: SpringInstance[] = [];
  const grassCount = opts.small ? 45 : 85;
  for (let i = 0; i < grassCount; i++) {
    const x = range(B.minX - 6.8, B.maxX + 6.8);
    const z = range(B.minZ - 6.8, B.maxZ + 5.2);
    if (!inRoom(x, z, 0.55) && !inPond(x, z, 0.08) && !nearPicnic(x, z, 0.15)) {
      const h = range(0.11, 0.22);
      grassTufts.push({
        p: [x, groundY + h * 0.46, z],
        r: [range(-0.18, 0.18), rand() * Math.PI * 2, range(-0.18, 0.18)],
        s: [1.1, h, 1.1],
        c: pick(["#8FBE63", "#A4CF6D", "#7BAE54"]),
      });
    }
  }

  // ---- 4 Cute Butterflies gliding near wildflowers, pond & picnic (strictly outside room) ----
  const butterflies: ButterflyPathSpec[] = [
    { cx: B.minX - 4.4, cz: cz + 3.2, rx: 0.95, rz: 0.72, baseY: groundY + 0.95, speed: 0.58, phase: 0.0, color: "#F7B4CA" },
    { cx: picnic.x + 0.4, cz: picnic.z + 1.5, rx: 0.85, rz: 0.68, baseY: groundY + 1.05, speed: 0.52, phase: 1.6, color: "#FCE07E" },
    { cx: cx - 0.5, cz: B.minZ - 3.6, rx: 1.05, rz: 0.62, baseY: groundY + 1.15, speed: 0.48, phase: 3.1, color: "#F5B9CA" },
    { cx: B.maxX + 3.8, cz: cz - 2.8, rx: 0.88, rz: 0.74, baseY: groundY + 1.10, speed: 0.55, phase: 4.7, color: "#FFF09E" },
  ];

  return {
    picnic,
    pond,
    pondRocks,
    lilyPads,
    waterLilies,
    trees,
    trunks,
    roots,
    branches,
    canopies,
    fallenPetals,
    hills,
    stones,
    wildflowerStems,
    wildflowerHeads,
    grassTufts,
    fencePosts,
    fenceRails,
    fenceRuns,
    butterflies,
    groves: groveDefs.map((g, i) => ({ x: g.x, z: g.z, count: groveCounts[i]! })),
  };
}
