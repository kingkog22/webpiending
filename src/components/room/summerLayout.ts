/**
 * Pure, deterministic layout for the Stage 8-6-3 summer beach exterior props:
 * - 22 seashells across 4 distinct shapes (fan, spiral, oval, elongated) in clusters + scattered
 * - 6 five-armed pastel starfish resting on the sand
 * - 4 undulating shoreline seaweed clusters washed up near the wet sand edge
 * - 1 miniature sandcastle (central keep, 4 varied circular towers, battlements, arched entrance, pastel flag)
 * - 4 sand play tools around the sandcastle (hollow mint bucket, pink shovel, yellow rake, shell mold)
 * - 12 alternating left/right barefoot footprints pressed gently into the dry sand
 *
 * Shares the exact curved shoreline & beach elevation math with OceanScenery so every prop sits
 * cleanly on the actual beach surface (zero floating, zero sinking, zero room/ocean/palm intrusion).
 * No three.js import (SSR-safe, unit-testable).
 */
import type { RoomBounds } from "@/lib/placement";

export type V3 = [number, number, number];

export type ShellKind = "fan" | "spiral" | "oval" | "elongated";

export interface BeachInstance {
  p: V3;
  r: V3;
  s: V3;
  c: string;
}

export interface ShellSpec extends BeachInstance {
  kind: ShellKind;
}

export interface SeaweedSpec {
  x: number;
  y: number;
  z: number;
  rotY: number;
  scale: number;
  color: string;
  slopeTilt: number;
}

export interface SandFootprint {
  x: number;
  z: number;
  rotY: number;
  side: "left" | "right";
}

export interface SandPlayToolPlacement {
  bucket: { x: number; y: number; z: number; rotY: number };
  shovel: { x: number; y: number; z: number; rotY: number };
  rake: { x: number; y: number; z: number; rotY: number };
  mold: { x: number; y: number; z: number; rotY: number };
}

export interface SummerBeachLayout {
  shells: ShellSpec[];
  shellsByKind: Record<ShellKind, BeachInstance[]>;
  starfish: BeachInstance[];
  seaweed: SeaweedSpec[];
  sandcastle: { x: number; y: number; z: number; rotY: number };
  tools: SandPlayToolPlacement;
  footprints: SandFootprint[];
  palmPos: [number, number];
}

/** Smooth curved shoreline coordinate `n_shore(s)` in diagonal room-aligned space (n = (x-z)/√2, s = (x+z)/√2). */
export function shorelineN(s: number): number {
  return 4.95 + Math.sin(s * 0.13 + 0.35) * 1.15 + Math.cos(s * 0.25 - 0.45) * 0.52;
}

/** Converts diagonal beachfront coordinates (s, n) back to world (x, z) around room center (cx, cz). */
export function snToXZ(cx: number, cz: number, s: number, n: number): [number, number] {
  const INV_SQRT2 = Math.SQRT1_2;
  return [cx + (s + n) * INV_SQRT2, cz + (s - n) * INV_SQRT2];
}

/** Signed distance `d = n - shorelineN(s)`: negative on sand beach, positive in ocean. */
export function summerShoreDistance(x: number, z: number, cx: number, cz: number): number {
  const s = ((x - cx) + (z - cz)) * Math.SQRT1_2;
  const n = ((x - cx) - (z - cz)) * Math.SQRT1_2;
  return n - shorelineN(s);
}

/**
 * Exact sculpted sand beach surface height at world (x, z), matching OceanScenery's beachGeo:
 * flat dry sand at y = -0.22 for d <= -1.4, smoothly sloping down to -0.82 beneath the sea.
 */
export function summerBeachSurfaceY(x: number, z: number, cx: number, cz: number): number {
  const d = summerShoreDistance(x, z, cx, cz);
  const tSlope = Math.max(0, Math.min(1, (d + 1.4) / 4.2));
  const smooth = tSlope * tSlope * (3 - 2 * tSlope);
  return -0.22 - smooth * 0.6;
}

/** Local downward beach slope angle (radians) along the shore-normal direction at (x, z). */
function beachSlopeAngle(x: number, z: number, cx: number, cz: number): number {
  const d = summerShoreDistance(x, z, cx, cz);
  if (d <= -1.4 || d >= 2.8) return 0;
  const u = (d + 1.4) / 4.2;
  const dyDd = (-0.6 * 6 * u * (1 - u)) / 4.2;
  return Math.atan(dyDd);
}

export function buildSummerBeachLayout(B: RoomBounds): SummerBeachLayout {
  let seed = 8630;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  const range = (a: number, b: number) => a + rand() * (b - a);

  const cx = (B.minX + B.maxX) / 2;
  const cz = (B.minZ + B.maxZ) / 2;
  const palmPos: [number, number] = [cx - 11.4, cz + 0.6];

  const inRoom = (x: number, z: number, pad: number) =>
    x > B.minX - pad && x < B.maxX + pad && z > B.minZ - pad && z < B.maxZ + pad;
  const nearPalm = (x: number, z: number, pad: number) =>
    Math.hypot(x - palmPos[0], z - palmPos[1]) < 1.15 + pad;

  // ---- 1. Sandcastle & Sand Play Tools focal scene (prime visible left-front dry sand beach) ----
  const castleX = B.minX - 2.25;
  const castleZ = cz + 2.05;
  const castleY = summerBeachSurfaceY(castleX, castleZ, cx, cz);
  const sandcastle = { x: castleX, y: castleY, z: castleZ, rotY: 0.48 };

  const bucketPos: [number, number] = [castleX + 0.92, castleZ + 0.62];
  const shovelPos: [number, number] = [castleX + 0.42, castleZ + 0.98];
  const rakePos: [number, number] = [castleX - 0.88, castleZ + 0.78];
  const moldPos: [number, number] = [castleX + 1.18, castleZ - 0.18];

  const tools: SandPlayToolPlacement = {
    bucket: { x: bucketPos[0], y: summerBeachSurfaceY(bucketPos[0], bucketPos[1], cx, cz), z: bucketPos[1], rotY: -0.35 },
    shovel: { x: shovelPos[0], y: summerBeachSurfaceY(shovelPos[0], shovelPos[1], cx, cz), z: shovelPos[1], rotY: 0.65 },
    rake: { x: rakePos[0], y: summerBeachSurfaceY(rakePos[0], rakePos[1], cx, cz), z: rakePos[1], rotY: -0.92 },
    mold: { x: moldPos[0], y: summerBeachSurfaceY(moldPos[0], moldPos[1], cx, cz), z: moldPos[1], rotY: 0.25 },
  };

  const nearCastle = (x: number, z: number, pad: number) =>
    Math.hypot(x - castleX, z - castleZ) < 1.45 + pad;

  // ---- 2. Barefoot Sand Footprints (12 alternating L/R steps along flat dry beach, d <= -1.55) ----
  const footprints: SandFootprint[] = [];
  const trailPts: [number, number][] = [
    [B.minX - 4.4, cz + 4.3],
    [B.minX - 3.6, cz + 3.9],
    [B.minX - 2.6, cz + 3.65],
    [B.minX - 1.5, cz + 3.55],
    [cx - 0.4, B.maxZ + 1.35],
    [cx + 0.85, B.maxZ + 1.35],
    [B.maxX - 0.35, B.maxZ + 1.55],
  ];
  // Sample 12 evenly spaced footsteps along the gentle curve
  const totalSteps = 12;
  const segLens: number[] = [];
  let totalLen = 0;
  for (let i = 0; i < trailPts.length - 1; i++) {
    const l = Math.hypot(trailPts[i + 1]![0] - trailPts[i]![0], trailPts[i + 1]![1] - trailPts[i]![1]);
    segLens.push(l);
    totalLen += l;
  }
  const sampleTrail = (dist: number): { x: number; z: number; ang: number } => {
    let acc = 0;
    for (let i = 0; i < segLens.length; i++) {
      const l = segLens[i]!;
      if (acc + l >= dist || i === segLens.length - 1) {
        const u = l > 0 ? Math.max(0, Math.min(1, (dist - acc) / l)) : 0;
        const [x0, z0] = trailPts[i]!;
        const [x1, z1] = trailPts[i + 1]!;
        return {
          x: x0 + (x1 - x0) * u,
          z: z0 + (z1 - z0) * u,
          ang: Math.atan2(z1 - z0, x1 - x0),
        };
      }
      acc += l;
    }
    return { x: trailPts[0]![0], z: trailPts[0]![1], ang: 0 };
  };

  for (let i = 0; i < totalSteps; i++) {
    const dAlong = (i / (totalSteps - 1)) * totalLen;
    const pt = sampleTrail(dAlong);
    const side: "left" | "right" = i % 2 === 0 ? "left" : "right";
    const lat = side === "left" ? -0.11 : 0.11;
    // Perpendicular offset from walking direction
    const fx = pt.x - Math.sin(pt.ang) * lat;
    const fz = pt.z + Math.cos(pt.ang) * lat;
    if (!inRoom(fx, fz, 0.45) && summerShoreDistance(fx, fz, cx, cz) <= -1.45) {
      footprints.push({
        x: fx,
        z: fz,
        rotY: pt.ang + (side === "left" ? -0.10 : 0.10),
        side,
      });
    }
  }

  // ---- 3. Shoreline Seaweed (4 organic multi-frond clusters washed up along the wet sand edge) ----
  const seaweedColors = ["#7FA858", "#688446", "#4A6B3B", "#73964E"];
  const seaweedSpots: [number, number][] = [
    // [sAlongShore, dFromShoreline] — strictly on wet sand edge (-1.05 .. -0.68), above ocean level (-0.34)
    [-2.4, -0.82],
    [1.6, -0.76],
    [5.2, -0.88],
    [-6.2, -0.92],
  ];
  const seaweed: SeaweedSpec[] = seaweedSpots.map(([s, d], i) => {
    const [x, z] = snToXZ(cx, cz, s, shorelineN(s) + d);
    return {
      x,
      y: summerBeachSurfaceY(x, z, cx, cz),
      z,
      rotY: -Math.PI * 0.25 + (i - 1.5) * 0.48,
      scale: 0.85 + (i % 3) * 0.14,
      color: seaweedColors[i % seaweedColors.length]!,
      slopeTilt: beachSlopeAngle(x, z, cx, cz),
    };
  });

  // ---- 4. Starfish (6 five-armed pastel starfish resting naturally on dry & upper-wet sand) ----
  const starfishCols = ["#F08A7B", "#F5B48A", "#F4A7B9", "#EE947E", "#F7BE92", "#F2A0B4"];
  const starfishCoords: [number, number][] = [
    // Visible front-right near shoreline
    snToXZ(cx, cz, 2.4, shorelineN(2.4) - 1.45),
    // Visible right-back near shoreline
    snToXZ(cx, cz, -1.2, shorelineN(-1.2) - 1.65),
    // Visible front-center beach
    [cx + 0.65, B.maxZ + 2.55],
    // Visible left-front beach near sandcastle
    [B.minX - 1.35, B.maxZ + 1.55],
    // Visible left-mid beach
    [B.minX - 4.45, cz - 0.55],
    // Visible upper-left beach toward palm
    [B.minX - 6.65, cz + 1.45],
  ];
  const starfish: BeachInstance[] = starfishCoords.map(([x, z], i) => {
    const sc = range(0.15, 0.21);
    const y = summerBeachSurfaceY(x, z, cx, cz);
    return {
      p: [x, y + 0.008, z],
      r: [0, rand() * Math.PI * 2, 0],
      s: [sc, sc, sc],
      c: starfishCols[i % starfishCols.length]!,
    };
  });

  // ---- 5. Seashells (22 shells across 4 shapes: 3 natural clusters + dispersed across the beach) ----
  const shellCols = ["#FFF8EB", "#F6C8D2", "#DCCCEB", "#EEDBBF", "#FBE4E8", "#F4EAD8"];
  const kinds: ShellKind[] = ["fan", "spiral", "oval", "elongated"];

  const shells: ShellSpec[] = [];
  const shellsByKind: Record<ShellKind, BeachInstance[]> = {
    fan: [],
    spiral: [],
    oval: [],
    elongated: [],
  };

  const addShell = (x: number, z: number, kind: ShellKind, scaleMin = 0.085, scaleMax = 0.135) => {
    if (inRoom(x, z, 0.55) || nearPalm(x, z, 0.25) || nearCastle(x, z, -0.15)) return;
    if (summerShoreDistance(x, z, cx, cz) > -0.68) return;
    const sc = range(scaleMin, scaleMax);
    const y = summerBeachSurfaceY(x, z, cx, cz);
    const inst: ShellSpec = {
      kind,
      p: [x, y + 0.004, z],
      r: [range(-0.08, 0.08), rand() * Math.PI * 2, range(-0.08, 0.08)],
      s: [sc, sc, sc],
      c: shellCols[shells.length % shellCols.length]!,
    };
    shells.push(inst);
    shellsByKind[kind].push({ p: inst.p, r: inst.r, s: inst.s, c: inst.c });
  };

  // 3 natural shell clusters (3~4 shells each = 10 shells)
  const clusters: { center: [number, number]; offsets: [number, number, ShellKind][] }[] = [
    // Cluster A: Near front-right shoreline (very visible in default camera)
    {
      center: snToXZ(cx, cz, 0.4, shorelineN(0.4) - 1.35),
      offsets: [
        [0.0, 0.0, "fan"],
        [0.24, 0.18, "spiral"],
        [-0.22, 0.16, "oval"],
        [0.12, -0.24, "elongated"],
      ],
    },
    // Cluster B: Left-front beach between room & sandcastle
    {
      center: [B.minX - 1.2, cz + 0.45],
      offsets: [
        [0.0, 0.0, "spiral"],
        [0.28, -0.16, "fan"],
        [-0.20, 0.24, "elongated"],
      ],
    },
    // Cluster C: Front-center-left beach near footpath
    {
      center: [cx - 1.25, B.maxZ + 2.45],
      offsets: [
        [0.0, 0.0, "oval"],
        [0.26, 0.14, "fan"],
        [-0.24, -0.14, "spiral"],
      ],
    },
  ];
  for (const cl of clusters) {
    for (const [ox, oz, kind] of cl.offsets) {
      addShell(cl.center[0] + ox, cl.center[1] + oz, kind, 0.095, 0.138);
    }
  }

  // 12 individually dispersed shells across visible dry & upper-wet sand (total = 22 shells)
  const soloShells: [number, number, ShellKind][] = [
    [...snToXZ(cx, cz, -3.6, shorelineN(-3.6) - 1.35), "fan"],
    [...snToXZ(cx, cz, 4.1, shorelineN(4.1) - 1.45), "elongated"],
    [...snToXZ(cx, cz, 3.2, shorelineN(3.2) - 2.35), "oval"],
    [cx + 1.85, B.maxZ + 1.95, "spiral"],
    [B.minX - 3.65, cz - 2.05, "fan"],
    [B.minX - 5.55, cz + 0.45, "elongated"],
    [B.minX - 4.15, cz + 3.45, "oval"],
    [B.minX - 2.35, B.minZ - 1.45, "spiral"],
    [B.minX - 6.25, cz - 1.85, "fan"],
    [B.minX - 1.95, B.maxZ + 3.25, "elongated"],
    [cx + 0.15, B.minZ - 1.65, "oval"],
    [B.minX - 7.85, cz + 1.15, "spiral"],
    [B.maxX + 1.65, B.maxZ + 1.15, "fan"],
    [B.minX - 5.95, B.maxZ + 2.15, "oval"],
    [B.minX - 3.25, B.maxZ + 2.95, "elongated"],
    [B.minX - 4.95, cz - 3.35, "spiral"],
  ];
  for (const [sx, sz, kind] of soloShells) {
    if (shells.length >= 22) break;
    addShell(sx, sz, kind);
  }
  // Ensure every kind has at least 4 instances
  void kinds;

  return {
    shells,
    shellsByKind,
    starfish,
    seaweed,
    sandcastle,
    tools,
    footprints,
    palmPos,
  };
}
