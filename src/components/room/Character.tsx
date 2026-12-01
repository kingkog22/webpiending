// Modular human character. Each visual slot (hair, eyes, expression, hat, glasses,
// headband, outfit) is looked up from a registry so parts can be swapped
// individually by the 캐릭터 꾸미기 screen. All parts are children of the head /
// body groups, so they move with every pose (walk, sit, lie).
import { useRef, type ReactNode } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";

export type HairId = "short" | "bob" | "long" | "ponytail" | "pigtails" | "bun" | "doublebun" | "apple" | "spiky";
export type PigtailPos = "high" | "low";
export type BangsId = "v" | "straight";
export type EyeShapeId = "dot" | "round" | "crescent";
export type ExpressionId = "default" | "smile" | "heart" | "cry" | "angry" | "blank" | "excited" | "hungry" | "sleepy" | "surprised" | "blep";
export type HatId = "none" | "beanie" | "beret" | "straw" | "partycone" | "starcrown" | "frog" | "chick" | "witch" | "headset";
export type NeckId = "none" | "scarf" | "pastelscarf" | "starnecklace";
export type BackId = "none" | "angelwings" | "devilwings" | "fairywings" | "cloudcape" | "redcape" | "cattail" | "rabbittail";
export type BagId = "none" | "bearpack" | "crossbag" | "rabbitpack" | "schoolbag";
export type HandId = "none" | "starwand" | "royalwand" | "balloon" | "clover" | "icecream";
export type GlassesId = "none" | "round" | "square" | "sun" | "eyepatch" | "heartsun" | "starsun" | "monocle";
export type HeadbandId = "none" | "bunny" | "cat" | "flowerpin" | "starpin" | "bigribbon" | "flowercrown" | "devilhorns" | "halo" | "mapleleaf";

export interface CharacterLook {
  skin: string;
  hair: HairId;
  hairColor: string;
  eyeShape: EyeShapeId;
  eyeColor: string;
  expression: ExpressionId;
  top: string; // outfit color
  bottom: string;
  shoes: string;
  hat: HatId;
  glasses: GlassesId;
  headband: HeadbandId;
  /** 목 장식; older saved looks have no value → merged with DEFAULT_LOOK ("none") */
  neck: NeckId;
  /** 등 장식; older saved looks have no value → merged with DEFAULT_LOOK ("none") */
  back: BackId;
  /** 가방; older saved looks have no value → merged with DEFAULT_LOOK ("none") */
  bag: BagId;
  /** 손 아이템; older saved looks have no value → merged with DEFAULT_LOOK ("none") */
  hand: HandId;
  /** 볼터치 색상 (hex | "none"); older saved looks without value or true default to "#ffb3bd", false → "none" */
  blush?: string | boolean;
  /** 머리끈 색상 (hex | "none" for ponytail / pigtails / bun / doublebun / apple); older saved looks default to "#ff9fb8" */
  hairTieColor?: string;
  /** 양갈래 머리 묶음 위치 ("high" | "low"); older saved looks default to "high" */
  pigtailPos?: PigtailPos;
  /** 앞머리 모양 ("v" | "straight"); older saved looks default to "v" */
  bangs?: BangsId;
}

export const DEFAULT_LOOK: CharacterLook = {
  skin: "#ffe6d5",
  hair: "bob",
  hairColor: "#7a5644",
  eyeShape: "dot",
  eyeColor: "#3d2c24",
  expression: "default",
  top: "#ffb7c5",
  bottom: "#c6d8fb",
  shoes: "#fff6e0",
  hat: "none",
  glasses: "none",
  headband: "none",
  neck: "none",
  back: "none",
  bag: "none",
  hand: "none",
};

// Soft pastel figurine shading: render-time only — saved color values are never mutated.
// Nudged slightly toward warm cream with a gentle self-glow so faces stay readable in dark themes,
// while differentiated matte/satin roughness gives hair strands and beveled garments clean depth.
const WARM = new THREE.Color("#fff1e0");
const SHADE_DARK = new THREE.Color("#3b2a22");
const SHADE_LIGHT = new THREE.Color("#fff9f0");
const toneCache = new Map<string, { c: string; e: string }>();
const tone = (c: string, eScale = 0.11) => {
  const key = `${c}|${eScale}`;
  let t = toneCache.get(key);
  if (!t) {
    const col = new THREE.Color(c).lerp(WARM, 0.1);
    t = { c: `#${col.getHexString()}`, e: `#${col.clone().multiplyScalar(eScale).getHexString()}` };
    toneCache.set(key, t);
  }
  return t;
};
const shadeCache = new Map<string, string>();
/** Subtle lighter (+amt) or deeper (-amt) pastel variant for collars, cuffs, hems, and soles. */
const shade = (c: string, amt: number) => {
  const key = `${c}|${amt}`;
  let out = shadeCache.get(key);
  if (!out) {
    const col = new THREE.Color(c).lerp(amt >= 0 ? SHADE_LIGHT : SHADE_DARK, Math.abs(amt));
    out = `#${col.getHexString()}`;
    shadeCache.set(key, out);
  }
  return out;
};
const Soft = ({ c, roughness = 0.86, env = 0.72, glow = 0.11, side = THREE.FrontSide }: { c: string; roughness?: number; env?: number; glow?: number; side?: THREE.Side }) => {
  const t = tone(c, glow);
  return <meshStandardMaterial color={t.c} emissive={t.e} roughness={roughness} metalness={0} envMapIntensity={env} side={side} />;
};
const Ink = ({ c = "#4a3428" }: { c?: string }) => <meshBasicMaterial color={c} />;

const HEAD_Y = 0.926;
const HEAD_SCALE = 0.93;
const HEAD_R = 0.33;

/* ---------- procedural hair & SD garment builders (pure math, SSR/test safe) ---------- */
const RAINBOW = ["#ff9aa2", "#ffc58f", "#ffe89a", "#b5ead7", "#9ec9f5", "#c7b3f0"];
let rainbowTex: THREE.CanvasTexture | null = null;
const getRainbow = () => {
  if (!rainbowTex) {
    const cv = document.createElement("canvas");
    cv.width = 4; cv.height = 128;
    const g = cv.getContext("2d")!;
    const gr = g.createLinearGradient(0, 0, 0, 128);
    RAINBOW.forEach((c, i) => gr.addColorStop(i / (RAINBOW.length - 1), c));
    g.fillStyle = gr; g.fillRect(0, 0, 4, 128);
    rainbowTex = new THREE.CanvasTexture(cv);
    rainbowTex.colorSpace = THREE.SRGBColorSpace;
  }
  return rainbowTex;
};
/** Hair material: soft satin-matte finish so layered strands catch gentle overhead highlights. */
const Hm = ({ c, doubleSide = false }: { c: string; doubleSide?: boolean }) => {
  const side = doubleSide ? THREE.DoubleSide : THREE.FrontSide;
  return c === "rainbow"
    ? <meshStandardMaterial map={getRainbow()} emissive="#221a18" roughness={0.72} metalness={0.02} envMapIntensity={0.85} side={side} />
    : <Soft c={c} roughness={0.72} env={0.85} glow={0.09} side={side} />;
};

const UP = new THREE.Vector3(0, 1, 0);

/** Vertical UV in head space so rainbow gradients flow seamlessly across crown, bangs, sides, and back. */
const hairV = (y: number) => THREE.MathUtils.clamp((y + 0.42) / 0.82, 0.04, 0.98);

const smoothstep = (e0: number, e1: number, x: number) => {
  const t = THREE.MathUtils.clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

/**
 * Unified seamless chibi hair shell (crown + smooth full bangs + single narrow parting notch
 * + temple/sideburn curve + back hair) built as one continuous solid-rimmed mesh so there is
 * never a step, bump, or gap between bangs, top, sides, and back.
 */
const hairDomeGeo = ({
  frontCut = 0.408,
  sideCut = 0.46,
  backCut = 0.67,
  sideStart = 0.88,
  sideEnd = 1.52,
  backStart = 1.52,
  backEnd = 2.38,
  partAz = 0.09,
  partW = 0.115,
  partDepth = 0.068,
  scale = [1.06, 1.01, 1.06] as [number, number, number],
  offset = [0, 0.032, -0.015] as [number, number, number],
  flare = 0,
  /** 0 = spherical hug below equator; >0 = light straight bob drape on sides while back hugs the skull */
  straightDrop = 0,
  /** straight-drape amount at the back when straightDrop > 0 (lower = hugs occiput/nape naturally) */
  backDrop = 0.12,
  outerRings = 22,
  segs = 96,
}: {
  frontCut?: number;
  sideCut?: number;
  backCut?: number;
  sideStart?: number;
  sideEnd?: number;
  backStart?: number;
  backEnd?: number;
  partAz?: number;
  partW?: number;
  partDepth?: number;
  scale?: [number, number, number];
  offset?: [number, number, number];
  flare?: number;
  straightDrop?: number;
  backDrop?: number;
  outerRings?: number;
  segs?: number;
} = {}) => {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const cols = segs + 1;
  const totalRings = outerRings + 3; // +3 rings form a smooth beveled solid thickness tucked into the head

  for (let i = 0; i <= totalRings; i++) {
    const isBevel = i > outerRings;
    const u = isBevel ? 1 : i / outerRings;
    // Bevel steps around the lower hair edge: crisp lightweight hem for straight bob, soft tuck for caps
    const bevelStep = i - outerRings;
    const thDelta = straightDrop > 0
      ? (bevelStep === 1 ? 0.006 : bevelStep === 2 ? 0.002 : bevelStep === 3 ? -0.018 : 0)
      : (bevelStep === 1 ? 0.011 : bevelStep === 2 ? 0.003 : bevelStep === 3 ? -0.022 : 0);
    const rimMul = straightDrop > 0
      ? (bevelStep === 1 ? 0.992 : bevelStep === 2 ? 0.968 : bevelStep === 3 ? 0.935 : 1)
      : (bevelStep === 1 ? 0.986 : bevelStep === 2 ? 0.948 : bevelStep === 3 ? 0.895 : 1);
    // Gentle C-curl fullness on the sides & back for long (softly rounding back in near the hem)
    const midBell = flare * Math.sin(u * Math.PI * 0.94) * Math.pow(u, 0.75);

    for (let j = 0; j <= segs; j++) {
      const a = -Math.PI + (j / segs) * Math.PI * 2; // 0 = front (+z), ±π/2 = ears, ±π = back (-z)
      const absA = Math.abs(a);

      // Level full-bang line across the forehead, then one smooth monotonic curve over temple/ear into the back
      const toSide = smoothstep(sideStart, sideEnd, absA);
      const toBack = smoothstep(backStart, backEnd, absA);
      let cut = THREE.MathUtils.lerp(frontCut, sideCut, toSide);
      cut = THREE.MathUtils.lerp(cut, backCut, toBack);

      // Single small, crisp inverted-V parting gap slightly off-center on the full bangs
      if (partDepth > 0 && partW > 0) {
        const dp = Math.abs(a - partAz) / partW;
        if (dp < 1) cut -= partDepth * (1 - smoothstep(0, 1, Math.pow(dp, 0.85)));
      }

      const th = Math.max(0, u * Math.PI * cut + thDelta);
      const sideBackWeight = smoothstep(0.86, 1.24, absA);
      const rBoost = (1 + midBell * sideBackWeight) * rimMul;

      let horizR = Math.sin(th);
      if (straightDrop > 0 && th > Math.PI / 2) {
        const dropT = (th - Math.PI / 2) / (Math.PI / 2);
        const straightR = 1 - 0.08 * dropT;
        // Sides fall in a neat light straight bob; back blends smoothly into the natural head curve
        const localDrop = THREE.MathUtils.lerp(straightDrop, backDrop, smoothstep(1.85, 2.55, absA));
        horizR = THREE.MathUtils.lerp(horizR, straightR, localDrop * sideBackWeight);
      }

      const sx = horizR * Math.sin(a);
      const sy = Math.cos(th);
      const sz = horizR * Math.cos(a);

      const vx = sx * HEAD_R * scale[0] * rBoost + offset[0];
      const vy = sy * HEAD_R * scale[1] * rimMul + offset[1];
      const vz = sz * HEAD_R * scale[2] * rBoost + offset[2];

      positions.push(vx, vy, vz);
      uvs.push(j / segs, hairV(vy));
    }
  }

  for (let i = 0; i < totalRings; i++) {
    for (let j = 0; j < segs; j++) {
      const v00 = i * cols + j;
      const v10 = (i + 1) * cols + j;
      const v01 = i * cols + (j + 1);
      const v11 = (i + 1) * cols + (j + 1);
      indices.push(v00, v10, v11, v00, v11, v01);
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
};

/**
 * Sculpted curved hair lock along a 3D CatmullRomCurve3.
 * Uses a broad pillowed cross-section that stays smooth and full, then rounds off softly
 * into a plump chibi curve at the tip (no sharp or spiky points).
 */
interface StrandSpec {
  pts: [number, number, number][];
  w: number;
  d: number;
  rootScale?: number;
  /** normalized position (0..1) where the rounded tip begins */
  taperStart?: number;
  /** rounding exponent at the tip (~0.5 = smooth round chibi curve, higher = more pointed) */
  tipRound?: number;
  /** optional hair-tie waist position (0..1) where the bundle cinches cleanly inside the tie band */
  cinchAt?: number;
  /** waist scale factor at `cinchAt` (default 0.5) */
  cinchScale?: number;
  /** true = symmetric full-round cross-section (fills hair-tie rings solidly with zero underside gap) */
  roundCross?: boolean;
  center?: [number, number, number];
  segs?: number;
  radial?: number;
}
const strandGeo = ({
  pts,
  w,
  d,
  rootScale = 0.84,
  taperStart = 0.74,
  tipRound = 0.52,
  cinchAt,
  cinchScale = 0.5,
  roundCross = false,
  center = [0, 0.02, -0.02],
  segs = 18,
  radial = 12,
}: StrandSpec) => {
  const curve = new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)), false, "catmullrom", 0.5);
  const cVec = new THREE.Vector3(center[0], center[1], center[2]);
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const cols = radial + 1;
  const fallback = new THREE.Vector3(0, 0, 1);

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const p = curve.getPoint(t);
    const tangent = curve.getTangent(t).normalize();

    const out = p.clone().sub(cVec);
    out.addScaledVector(tangent, -out.dot(tangent));
    if (out.lengthSq() < 1e-5) {
      out.copy(fallback).addScaledVector(tangent, -fallback.dot(tangent));
      if (out.lengthSq() < 1e-5) out.set(1, 0, 0);
    }
    const normal = out.normalize();
    const binormal = new THREE.Vector3().crossVectors(tangent, normal).normalize();

    let s: number;
    if (t < 0.08) {
      s = Math.max(0.02, Math.sin((t / 0.08) * (Math.PI / 2)) * rootScale);
    } else if (t < taperStart) {
      const u = (t - 0.08) / Math.max(0.01, taperStart - 0.08);
      s = rootScale + (1 - rootScale) * Math.sin(Math.min(1, u * 1.4) * (Math.PI / 2));
    } else {
      const u = (t - taperStart) / Math.max(0.01, 1 - taperStart);
      s = Math.max(0.015, Math.pow(Math.max(0, 1 - u * u), tipRound));
    }
    if (cinchAt !== undefined) {
      const c = Math.exp(-Math.pow((t - cinchAt) / 0.12, 2));
      s *= THREE.MathUtils.lerp(1, cinchScale, c);
    }

    const tipFlat = t > taperStart ? 1 - 0.25 * ((t - taperStart) / Math.max(0.01, 1 - taperStart)) : 1;
    const rx = w * s;
    const ryOut = d * s * tipFlat;
    const ryIn = d * (roundCross ? 1 : 0.6) * s * tipFlat;

    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const ry = sa >= 0 ? ryOut : ryIn;
      const vx = p.x + binormal.x * (ca * rx) + normal.x * (sa * ry);
      const vy = p.y + binormal.y * (ca * rx) + normal.y * (sa * ry);
      const vz = p.z + binormal.z * (ca * rx) + normal.z * (sa * ry);
      positions.push(vx, vy, vz);
      uvs.push(j / radial, hairV(vy));
    }
  }

  for (let i = 0; i < segs; i++) {
    for (let j = 0; j < radial; j++) {
      const v00 = i * cols + j;
      const v10 = (i + 1) * cols + j;
      const v01 = i * cols + (j + 1);
      const v11 = (i + 1) * cols + (j + 1);
      indices.push(v00, v10, v11, v00, v11, v01);
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
};

/** Mirror a strand spec left ↔ right across the X=0 plane. */
const mirrorStrand = (spec: StrandSpec): StrandSpec => ({
  ...spec,
  pts: spec.pts.map(([x, y, z]) => [-x, y, z] as [number, number, number]),
});

/** Build a LatheGeometry with consistent head-space rainbow UVs if requested. */
const lathe = (pts: [number, number][], segs = 24, hairUvYOffset?: number) => {
  const g = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), segs);
  if (hairUvYOffset !== undefined) {
    const pos = g.attributes["position"]!;
    const uv = g.attributes["uv"]!;
    for (let i = 0; i < pos.count; i++) uv.setY(i, hairV(pos.getY(i) + hairUvYOffset));
    uv.needsUpdate = true;
  }
  g.computeVertexNormals();
  return g;
};

/* ---------- pre-built hair meshes (all 8 hairstyles × V / straight bangs) ---------- */
const domePair = (opts: Parameters<typeof hairDomeGeo>[0]): Record<BangsId, THREE.BufferGeometry> => ({
  v: hairDomeGeo(opts),
  straight: hairDomeGeo({ ...opts, partDepth: 0 }),
});

// Seamless unified full-bang domes: each supports both V-notch ("v") and level full bangs ("straight")
const DOME_SHORT = domePair({ frontCut: 0.444, sideCut: 0.464, backCut: 0.468, sideStart: 0.78, sideEnd: 1.4, partAz: 0, partW: 0.108, partDepth: 0.072, scale: [1.046, 1.004, 1.046], offset: [0, 0.024, -0.004] });
const DOME_BOB = domePair({ frontCut: 0.442, sideCut: 0.67, backCut: 0.65, sideStart: 0.82, sideEnd: 1.24, backStart: 1.75, backEnd: 2.35, partAz: 0, partW: 0.108, partDepth: 0.072, scale: [1.036, 1.002, 1.038], offset: [0, 0.022, -0.005], straightDrop: 0.45, backDrop: 0.12 });
const DOME_UPDO = domePair({ frontCut: 0.442, sideCut: 0.468, backCut: 0.64, sideStart: 0.72, sideEnd: 1.55, backStart: 1.58, backEnd: 2.3, partAz: 0, partW: 0.108, partDepth: 0.068, scale: [1.05, 1.005, 1.05], offset: [0, 0.026, -0.01] });
const DOME_PIGTAILS_LOW = domePair({ frontCut: 0.442, sideCut: 0.56, backCut: 0.69, sideStart: 0.76, sideEnd: 1.48, backStart: 1.6, backEnd: 2.3, partAz: 0, partW: 0.108, partDepth: 0.068, scale: [1.05, 1.005, 1.05], offset: [0, 0.026, -0.01] });
const DOME_CURLY = domePair({ frontCut: 0.448, sideCut: 0.47, backCut: 0.64, sideStart: 0.72, sideEnd: 1.55, partAz: 0, partW: 0.1, partDepth: 0.056, scale: [1.05, 1.004, 1.05], offset: [0, 0.026, -0.01] });

// Unified seamless long straight hair: clears ears cleanly (no poke-through dot), drops in a clean
// straight vertical line along cheeks & back, and renders DoubleSide so no white gap shows from front
const longHairGeo = (partDepth: number) => {
  const outerRings = 38;
  const totalRings = outerRings + 3;
  const segs = 128;
  const cols = segs + 1;
  const rxBase = HEAD_R * 1.056; // clears ear tips (±0.342) cleanly so no skin dot pokes through the side
  const ryBase = HEAD_R * 1.002;
  const rzBase = HEAD_R * 1.04;
  const offY = 0.022;
  const offZ = -0.005;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= totalRings; i++) {
    const isBevel = i > outerRings;
    const u = isBevel ? 1 : i / outerRings;
    const bevelStep = i - outerRings;

    for (let j = 0; j <= segs; j++) {
      const a = -Math.PI + (j / segs) * Math.PI * 2;
      const absA = Math.abs(a);

      // Exact eye-level straight bangs + optional centered V notch across the forehead
      let bangCut = 0.442;
      if (partDepth > 0) {
        const dp = absA / 0.108;
        if (dp < 1) bangCut -= partDepth * (1 - smoothstep(0, 1, Math.pow(dp, 0.85)));
      }

      // Crisp, clean vertical drop right past the outer bangs without a ragged diagonal cheek fold
      const toSide = smoothstep(0.82, 1.1, absA);
      const toBack = smoothstep(1.5, 2.35, absA);

      const thEnd = THREE.MathUtils.lerp(Math.PI * bangCut, Math.PI / 2, toSide);
      const dropLen = toSide * THREE.MathUtils.lerp(0.5, 0.6, toBack);
      const arcSphere = thEnd * ryBase;
      const totalArc = arcSphere + dropLen;
      const s = u * totalArc;

      let horizR: number;
      let yBase: number;
      if (s <= arcSphere) {
        const th = s / ryBase;
        horizR = Math.sin(th);
        yBase = Math.cos(th) * ryBase;
      } else {
        const dy = s - arcSphere;
        // Clean nearly-straight vertical drape clearing shoulders, arms & torso back cleanly
        const d = THREE.MathUtils.clamp(dy / 0.6, 0, 1);
        const t = Math.pow(d, 0.94);
        const endR = THREE.MathUtils.lerp(0.83, 0.75, toBack);
        horizR = THREE.MathUtils.lerp(Math.sin(thEnd), endR, t);
        yBase = Math.cos(thEnd) * ryBase - dy;
      }

      // Gentle flush bevel: tucks cleanly on forehead bangs, stays smooth and thin along the long side/back edge
      const bangRim = bevelStep === 1 ? 0.99 : bevelStep === 2 ? 0.955 : bevelStep === 3 ? 0.905 : 1;
      const skirtRim = bevelStep === 1 ? 0.994 : bevelStep === 2 ? 0.978 : bevelStep === 3 ? 0.958 : 1;
      const rimMul = THREE.MathUtils.lerp(bangRim, skirtRim, toSide);
      const yBevel = bevelStep === 1
        ? -0.0025
        : bevelStep === 2
          ? -0.001
          : bevelStep === 3
            ? THREE.MathUtils.lerp(0.005, 0.01, toSide)
            : 0;

      const vx = horizR * Math.sin(a) * rxBase * rimMul;
      const vy = yBase + yBevel + offY;
      const vz = horizR * Math.cos(a) * rzBase * rimMul + offZ;

      positions.push(vx, vy, vz);
      uvs.push(j / segs, hairV(vy));
    }
  }

  for (let i = 0; i < totalRings; i++) {
    for (let j = 0; j < segs; j++) {
      const v00 = i * cols + j;
      const v10 = (i + 1) * cols + j;
      const v01 = i * cols + (j + 1);
      const v11 = (i + 1) * cols + (j + 1);
      indices.push(v00, v10, v11, v00, v11, v01);
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
};
const LONG_HAIR: Record<BangsId, THREE.BufferGeometry> = {
  v: longHairGeo(0.072),
  straight: longHairGeo(0),
};

// Ponytail: center placed well below the arch [0, -0.45, -0.15] so the curve frame never flips/twists
// behind the hair tie; fills the tie's inner opening solidly (r ≈ 0.06) while keeping the outer tie (0.098) clear
const PONYTAIL_STRANDS: THREE.BufferGeometry[] = [
  strandGeo({
    pts: [[0, 0.11, -0.25], [0, 0.12, -0.355], [0, 0.115, -0.44], [0, -0.025, -0.485], [0, -0.2, -0.455], [0, -0.33, -0.4]],
    w: 0.132,
    d: 0.116,
    rootScale: 0.86,
    cinchAt: 0.17,
    cinchScale: 0.56,
    taperStart: 0.74,
    tipRound: 0.52,
    center: [0, -0.45, -0.15],
    segs: 24,
    radial: 20,
  }),
];

// Pigtails (high / 위): slim tucked root inside DOME_UPDO (never pokes through the crown above the tie),
// filling the hair tie inner hole (0.045) solidly (r ≈ 0.054) while leaving the colored tie (0.079) crisp
const PIGTAIL_HIGH_STRANDS: THREE.BufferGeometry[] = (
  [
    {
      pts: [[0.19, 0.18, -0.076], [0.296, 0.236, -0.085], [0.378, 0.184, -0.09], [0.422, 0.065, -0.09], [0.42, -0.065, -0.082], [0.388, -0.165, -0.07]],
      w: 0.108,
      d: 0.1,
      rootScale: 0.58,
      cinchAt: 0.22,
      cinchScale: 0.72,
      roundCross: true,
      center: [0, -0.45, -0.08],
      taperStart: 0.72,
      tipRound: 0.54,
      segs: 26,
      radial: 20,
    },
  ] satisfies StrandSpec[]
).flatMap((s) => [strandGeo(s), strandGeo(mirrorStrand(s))]);

const HIGH_TIES = [-1, 1].map((s) => ({
  s,
  q: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(s * 0.88, 0.45, -0.08).normalize()),
}));

// Pigtails (low / 아래): slim tucked root inside DOME_PIGTAILS_LOW, solid inside low tie (0.043) with clear colored ring (0.077)
const PIGTAIL_LOW_STRANDS: THREE.BufferGeometry[] = (
  [
    {
      pts: [[0.205, -0.032, -0.14], [0.308, -0.118, -0.154], [0.362, -0.225, -0.15], [0.364, -0.335, -0.136], [0.33, -0.43, -0.114]],
      w: 0.104,
      d: 0.096,
      rootScale: 0.58,
      cinchAt: 0.24,
      cinchScale: 0.72,
      roundCross: true,
      center: [0, -0.15, 0.35],
      taperStart: 0.72,
      tipRound: 0.54,
      segs: 26,
      radial: 20,
    },
  ] satisfies StrandSpec[]
).flatMap((s) => [strandGeo(s), strandGeo(mirrorStrand(s))]);

const LOW_TIES = [-1, 1].map((s) => ({
  s,
  q: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(s * 0.58, -0.81, -0.05).normalize()),
}));

// Bun: soft oblate chignon resting cleanly on the crown with a pinched waist for the visible hair tie
const BUN_GEO = lathe([
  [0.001, -0.055], [0.078, -0.05], [0.106, -0.018], [0.132, 0.024], [0.14, 0.068], [0.122, 0.112], [0.074, 0.14], [0.001, 0.148],
], 24, 0.36);

// Double bun (만두머리): two plump symmetrical buns perched at ~45° upper diagonals with clear colored tie rings
const DOUBLE_BUN_GEO = lathe([
  [0.001, -0.055],
  [0.078, -0.048],
  [0.094, -0.012],
  [0.128, 0.028],
  [0.142, 0.078],
  [0.134, 0.128],
  [0.104, 0.168],
  [0.056, 0.19],
  [0.001, 0.196],
], 24, 0.28);
const DOUBLE_BUNS = [-1, 1].map((s) => ({
  s,
  p: [s * 0.24, 0.252, -0.057] as [number, number, number],
  q: new THREE.Quaternion().setFromUnitVectors(UP, new THREE.Vector3(s * 0.72, 0.68, -0.14).normalize()),
}));

// Apple topknot (사과머리): snug crown hair tie + upright gather stem + 3 cute fountain sprout strands
const APPLE_STEM_GEO = lathe([
  [0.001, -0.05],
  [0.056, -0.04],
  [0.044, -0.008],
  [0.044, 0.014],
  [0.052, 0.052],
  [0.042, 0.078],
  [0.001, 0.086],
], 18, 0.366);
const APPLE_STRANDS: THREE.BufferGeometry[] = [
  ...[
    {
      pts: [[0, 0.358, 0.012], [0.012, 0.44, 0.014], [0.088, 0.515, 0.024], [0.162, 0.478, 0.032]],
      w: 0.052,
      d: 0.048,
      rootScale: 0.62,
      roundCross: true,
      taperStart: 0.62,
      tipRound: 0.52,
      center: [0, 0.35, 0.5],
      segs: 20,
      radial: 16,
    } satisfies StrandSpec,
  ].flatMap((s) => [strandGeo(s), strandGeo(mirrorStrand(s))]),
  strandGeo({
    pts: [[0, 0.358, 0.012], [0, 0.455, 0.004], [0.012, 0.548, -0.056], [0.018, 0.522, -0.132]],
    w: 0.054,
    d: 0.05,
    rootScale: 0.62,
    roundCross: true,
    taperStart: 0.62,
    tipRound: 0.52,
    center: [0.5, 0.35, 0],
    segs: 20,
    radial: 16,
  }),
];

// Spiky: clean straight clay-sculpted hair spikes tapering smoothly to crisp tips (no bent hooks/antlers)
const SPIKE_GEO = lathe([
  [0.001, -0.036],
  [0.09, -0.028],
  [0.085, 0.0],
  [0.07, 0.04],
  [0.052, 0.084],
  [0.035, 0.128],
  [0.019, 0.164],
  [0.007, 0.188],
  [0.002, 0.198],
  [0.001, 0.2],
], 16, 0.26);
const spikeOnDome = (degTh: number, degAz: number, r: number, len: number, embed = 0.045) => {
  const th = (degTh * Math.PI) / 180;
  const az = (degAz * Math.PI) / 180;
  const dir = new THREE.Vector3(Math.sin(th) * Math.sin(az), Math.cos(th), Math.sin(th) * Math.cos(az)).normalize();
  const p: [number, number, number] = [
    dir.x * (HEAD_R * 1.05 - embed),
    0.026 + dir.y * (HEAD_R * 1.005 - embed),
    -0.01 + dir.z * (HEAD_R * 1.05 - embed),
  ];
  return {
    p,
    q: new THREE.Quaternion().setFromUnitVectors(UP, dir),
    s: [r / 0.085, len / 0.2, r / 0.085] as [number, number, number],
  };
};
const SPIKY_SPIKES = [
  // center crest (front-top → upper-back → mid-back)
  spikeOnDome(8, 0, 0.09, 0.205),
  spikeOnDome(40, 180, 0.09, 0.198),
  spikeOnDome(78, 180, 0.086, 0.17),
  // front-visible symmetrical side fan
  ...[-1, 1].flatMap((s) => [
    spikeOnDome(36, s * 78, 0.086, 0.195),
    spikeOnDome(68, s * 88, 0.08, 0.175),
    // balanced back-diagonal pairs
    spikeOnDome(46, s * 134, 0.084, 0.185),
    spikeOnDome(78, s * 134, 0.08, 0.17),
  ]),
];

const renderStrands = (geos: THREE.BufferGeometry[], c: string, prefix: string) =>
  geos.map((g, i) => (
    <mesh key={`${prefix}-${i}`} geometry={g} castShadow>
      <Hm c={c} />
    </mesh>
  ));

/* ---------- sculpted SD body & garment geometries ---------- */
// Continuous head + smooth chin-to-neck fillet (exact HEAD_R sphere from y >= -0.20 up to crown,
// then flows seamlessly into a slender neck tucked inside the collar with zero double-chin crease)
const HEAD_GEO = (() => {
  const pts: [number, number][] = [
    [0.001, -0.355],
    [0.066, -0.355],
    [0.065, -0.332],
    [0.068, -0.316],
    [0.084, -0.304],
    [0.122, -0.295],
    [0.168, -0.276],
    [0.214, -0.246],
    [0.239, -0.226],
  ];
  const steps = 26;
  const startTh = (128 * Math.PI) / 180;
  for (let i = 0; i <= steps; i++) {
    const th = startTh * (1 - i / steps);
    pts.push([Math.max(0.001, HEAD_R * Math.sin(th)), HEAD_R * Math.cos(th)]);
  }
  return lathe(pts, 36);
})();

// Continuous rounded chibi torso: smooth neck-to-shoulder slope & flush waist transition (no protruding rings)
const TORSO_GEO = lathe([
  [0.001, 0.32], [0.144, 0.32], [0.156, 0.332], [0.172, 0.36],
  [0.184, 0.415], [0.182, 0.48], [0.168, 0.535], [0.144, 0.578],
  [0.112, 0.608], [0.069, 0.624], [0.001, 0.624],
], 28);

// Matching oval hip/waist bridge nestled seamlessly against TORSO_GEO so top flows smoothly into pants
const HIP_GEO = lathe([
  [0.001, 0.242], [0.078, 0.246], [0.122, 0.268], [0.144, 0.302],
  [0.152, 0.332], [0.146, 0.358], [0.001, 0.36],
], 24);

// Smoothly rounded sleeve flowing continuously from the sloped shoulder into the wrist
const SLEEVE_GEO = lathe([
  [0.001, -0.166], [0.04, -0.166], [0.047, -0.156], [0.05, -0.08],
  [0.052, -0.005], [0.048, 0.018], [0.032, 0.036], [0.001, 0.042],
], 20);

// Sleek gently tapered trouser leg flowing smoothly from the hip into the shoe
const LEG_GEO = lathe([
  [0.001, -0.236], [0.048, -0.236], [0.052, -0.2], [0.058, -0.105],
  [0.062, -0.015], [0.054, 0.028], [0.001, 0.042],
], 20);

// Single seamless rounded chibi shoe (flat bottom at y = -0.298 → world y ≈ 0.002, smooth ankle wrap)
const SHOE_GEO = lathe([
  [0.001, -0.298], [0.064, -0.298], [0.074, -0.29], [0.076, -0.27],
  [0.068, -0.244], [0.056, -0.222], [0.046, -0.214], [0.001, -0.214],
], 22);

const HAIR: Record<HairId, (c: string, tie: string | null, pigtailPos: PigtailPos, bangs: BangsId) => ReactNode> = {
  short: (c, _tie, _p, bangs) => (
    <group>
      <mesh geometry={DOME_SHORT[bangs]} castShadow><Hm c={c} /></mesh>
    </group>
  ),
  bob: (c, _tie, _p, bangs) => (
    <group>
      <mesh geometry={DOME_BOB[bangs]} castShadow><Hm c={c} /></mesh>
    </group>
  ),
  long: (c, _tie, _p, bangs) => (
    <group>
      <mesh geometry={LONG_HAIR[bangs]} castShadow><Hm c={c} doubleSide /></mesh>
    </group>
  ),
  ponytail: (c, tie, _p, bangs) => (
    <group>
      <mesh geometry={DOME_UPDO[bangs]} castShadow><Hm c={c} /></mesh>
      {tie && (
        <mesh position={[0, 0.12, -0.355]} rotation={[0.25, 0, 0]} castShadow>
          <torusGeometry args={[0.074, 0.024, 14, 24]} />
          <Soft c={tie} roughness={0.78} />
        </mesh>
      )}
      {renderStrands(PONYTAIL_STRANDS, c, "pt")}
    </group>
  ),
  pigtails: (c, tie, pigtailPos, bangs) => (
    pigtailPos === "low" ? (
      <group>
        <mesh geometry={DOME_PIGTAILS_LOW[bangs]} castShadow><Hm c={c} /></mesh>
        {tie && LOW_TIES.map(({ s, q }) => (
          <mesh key={s} position={[s * 0.308, -0.118, -0.154]} quaternion={q} castShadow>
            <torusGeometry args={[0.06, 0.017, 14, 22]} />
            <Soft c={tie} roughness={0.78} />
          </mesh>
        ))}
        {renderStrands(PIGTAIL_LOW_STRANDS, c, "ttl")}
      </group>
    ) : (
      <group>
        <mesh geometry={DOME_UPDO[bangs]} castShadow><Hm c={c} /></mesh>
        {tie && HIGH_TIES.map(({ s, q }) => (
          <mesh key={s} position={[s * 0.296, 0.236, -0.085]} quaternion={q} castShadow>
            <torusGeometry args={[0.062, 0.017, 14, 22]} />
            <Soft c={tie} roughness={0.78} />
          </mesh>
        ))}
        {renderStrands(PIGTAIL_HIGH_STRANDS, c, "tth")}
      </group>
    )
  ),
  bun: (c, tie, _p, bangs) => (
    <group>
      <mesh geometry={DOME_UPDO[bangs]} castShadow><Hm c={c} /></mesh>
      <mesh position={[0, 0.362, -0.075]} geometry={BUN_GEO} castShadow><Hm c={c} /></mesh>
      {tie && (
        <mesh position={[0, 0.352, -0.075]} rotation={[Math.PI / 2 - 0.16, 0, 0]} castShadow>
          <torusGeometry args={[0.118, 0.023, 12, 24]} />
          <Soft c={tie} roughness={0.78} />
        </mesh>
      )}
    </group>
  ),
  doublebun: (c, tie, _p, bangs) => (
    <group>
      <mesh geometry={DOME_UPDO[bangs]} castShadow><Hm c={c} /></mesh>
      {DOUBLE_BUNS.map(({ s, p, q }) => (
        <group key={s} position={p} quaternion={q}>
          <mesh geometry={DOUBLE_BUN_GEO} castShadow><Hm c={c} /></mesh>
          {tie && (
            <mesh position={[0, 0.004, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
              <torusGeometry args={[0.108, 0.022, 14, 24]} />
              <Soft c={tie} roughness={0.78} />
            </mesh>
          )}
        </group>
      ))}
    </group>
  ),
  apple: (c, tie, _p, bangs) => (
    <group>
      <mesh geometry={DOME_UPDO[bangs]} castShadow><Hm c={c} /></mesh>
      <mesh position={[0, 0.366, 0.012]} geometry={APPLE_STEM_GEO} castShadow><Hm c={c} /></mesh>
      {tie && (
        <mesh position={[0, 0.366, 0.012]} rotation={[Math.PI / 2, 0, 0]} castShadow>
          <torusGeometry args={[0.056, 0.021, 14, 24]} />
          <Soft c={tie} roughness={0.78} />
        </mesh>
      )}
      {renderStrands(APPLE_STRANDS, c, "ap")}
    </group>
  ),
  spiky: (c, _tie, _p, bangs) => (
    <group>
      <mesh geometry={DOME_UPDO[bangs]} castShadow><Hm c={c} /></mesh>
      {SPIKY_SPIKES.map((sp, i) => (
        <mesh key={i} geometry={SPIKE_GEO} position={sp.p} quaternion={sp.q} scale={sp.s} castShadow>
          <Hm c={c} />
        </mesh>
      ))}
    </group>
  ),
};

/* ---------- eyes + expression registry (face sits on +z of head) ---------- */
const Z = HEAD_R - 0.02;
type EyeFn = (x: number) => ReactNode;
/** z of the head surface at (x, y), so eyes sit flush against the curved face even from side profile */
const zs = (x: number, y: number) => Math.sqrt(HEAD_R * HEAD_R - x * x - y * y);
/** Position + tangent orientation on the spherical face at (x, y) pushed radially by `off` */
const facePose = (x: number, y: number, off = 0): { p: [number, number, number]; r: [number, number, number] } => {
  const z = zs(x, y);
  const k = (HEAD_R + off) / HEAD_R;
  return { p: [x * k, y * k, z * k], r: [-Math.atan2(y, z), Math.atan2(x, z), 0] };
};
const EYE_HEART_GEO = (() => {
  const h = new THREE.Shape();
  h.moveTo(0, -0.46);
  h.bezierCurveTo(-0.15, -0.28, -0.54, -0.06, -0.48, 0.22);
  h.bezierCurveTo(-0.42, 0.5, -0.08, 0.52, 0, 0.28);
  h.bezierCurveTo(0.08, 0.52, 0.42, 0.5, 0.48, 0.22);
  h.bezierCurveTo(0.54, -0.06, 0.15, -0.28, 0, -0.46);
  const g = new THREE.ExtrudeGeometry(h, {
    depth: 0.1,
    bevelEnabled: true,
    bevelThickness: 0.045,
    bevelSize: 0.035,
    bevelSegments: 2,
    curveSegments: 10,
  });
  g.translate(0, -0.02, -0.03);
  g.scale(0.08, 0.08, 0.08);
  return g;
})();

// 3D teardrop mesh for the crying expression (pointed top, plump rounded bottom)
const TEAR_GEO = lathe([
  [0.001, -0.022], [0.011, -0.019], [0.017, -0.01], [0.015, 0.002],
  [0.0085, 0.014], [0.003, 0.023], [0.001, 0.026],
], 14);

const crescentEye = (c: string): EyeFn => (x) => {
  const f = facePose(x, 0.0, 0.001);
  return (
    <mesh key={x} position={f.p} rotation={f.r} scale={[1, 1, 0.35]}>
      <torusGeometry args={[0.042, 0.017, 8, 14, Math.PI]} /><Ink c={c} />
    </mesh>
  );
};
const EYE_SHAPES: Record<EyeShapeId, (color: string) => EyeFn> = {
  // 기본 눈: soft flush dot hugging the curved face
  dot: (c) => (x) => {
    const f = facePose(x, 0.02, -0.004);
    return <mesh key={x} position={f.p} rotation={f.r} scale={[1, 1, 0.28]}><sphereGeometry args={[0.032, 12, 10]} /><Ink c={c} /></mesh>;
  },
  // 동그란 눈: tall oval with flush white highlight aligned to the face curvature (clears bangs cleanly)
  round: (c) => (x) => {
    const f = facePose(x, 0.018, -0.006);
    return (
      <group key={x} position={f.p} rotation={f.r}>
        <mesh scale={[1, 1.18, 0.22]}><sphereGeometry args={[0.052, 16, 14]} /><Ink c={c} /></mesh>
        <mesh position={[0.015, 0.024, 0.0105]} scale={[1, 1, 0.25]}><sphereGeometry args={[0.015, 10, 8]} /><Ink c="#ffffff" /></mesh>
      </group>
    );
  },
  // 반달 눈 (kept for legacy saved looks; selectable under 기분·표정)
  crescent: crescentEye,
};
/** Unified visual stroke thickness for all mouth lines and eyebrows across every expression */
const LINE_THICK = 0.01;
const LINE_TUBE = LINE_THICK / 2;

const lineEye = (x: number, rot = 0, c = "#3d2c24", y = 0.02) => {
  const f = facePose(x, y, 0.001);
  return (
    <group key={`l${x}-${y}`} position={f.p} rotation={f.r}>
      <mesh rotation={[0, 0, rot]}><boxGeometry args={[0.08, 0.015, 0.008]} /><Ink c={c} /></mesh>
    </group>
  );
};
const brow = (x: number, rot: number, c: string, y: number, w = 0.076) => {
  const f = facePose(x, y, 0.002);
  return (
    <group key={`b${x}-${y}`} position={f.p} rotation={f.r}>
      <mesh rotation={[0, 0, rot]}><boxGeometry args={[w, LINE_THICK, 0.008]} /><Ink c={c} /></mesh>
    </group>
  );
};
const arcMouth = (open = false, color?: string) => (
  <mesh position={[0, -0.09, Z]} rotation={[0, 0, Math.PI]}>
    <torusGeometry args={[0.045, LINE_TUBE, 8, 16, Math.PI]} />
    <Ink c={color ?? (open ? "#c24a5a" : "#3d2c24")} />
  </mesh>
);
/** gentle shallow smile curve aligned along the lower face curvature with exact LINE_THICK stroke */
const softSmileMouth = (c = "#3d2c24") => {
  const f = facePose(0, -0.072, 0.003);
  return (
    <group position={f.p} rotation={f.r}>
      <mesh position={[0, 0.026, 0]} rotation={[0, 0, Math.PI + 0.525]} scale={[1, 1, 0.45]}>
        <torusGeometry args={[0.056, LINE_TUBE, 8, 16, Math.PI - 1.05]} />
        <Ink c={c} />
      </mesh>
    </group>
  );
};
/** upward arc "^" eye; `r` = size */
const arcEye = (x: number, c: string, r = 0.035, y = 0.01) => {
  const f = facePose(x, y, 0.001);
  return <mesh key={`a${x}`} position={f.p} rotation={f.r} scale={[1, 1, 0.38]}><torusGeometry args={[r, 0.012, 6, 12, Math.PI]} /><Ink c={c} /></mesh>;
};
/** downward arc (sleepy, half-closed lid) */
const lidEye = (x: number, c: string) => {
  const f = facePose(x, 0.03, 0.001);
  return (
    <group key={`d${x}`} position={f.p} rotation={f.r}>
      <mesh rotation={[0, 0, Math.PI]} scale={[1, 1, 0.38]}><torusGeometry args={[0.035, 0.012, 6, 12, Math.PI]} /><Ink c={c} /></mesh>
    </group>
  );
};
const flatMouth = (w = 0.07) => <mesh position={[0, -0.08, Z + 0.012]}><boxGeometry args={[w, LINE_THICK, 0.01]} /><Ink /></mesh>;
/** downward-curving frown/sad arch tilted along the lower face curvature so the center never clips inside the head */
const frownMouth = () => {
  const f = facePose(0, -0.1, 0.004);
  return (
    <mesh position={f.p} rotation={f.r} scale={[1, 1, 0.45]}>
      <torusGeometry args={[0.04, LINE_TUBE, 8, 16, Math.PI]} />
      <Ink />
    </mesh>
  );
};
/**
 * Each expression draws its own eyes + mouth. Only "default" uses the base eye shape chosen
 * under 외형, so picking 기본 표정 restores it.
 */
const EXPRESSIONS: Record<ExpressionId, (eye: EyeFn, ec: string) => ReactNode> = {
  default: (eye) => <>{eye(-0.11)}{eye(0.11)}{flatMouth(0.06)}</>,
  smile: (_e, ec) => <>{arcEye(-0.11, ec)}{arcEye(0.11, ec)}{arcMouth()}</>,
  heart: () => (
    <>
      {[-0.11, 0.11].map((x) => {
        const f = facePose(x, 0.012, -0.001);
        return (
          <group key={x} position={f.p} rotation={f.r}>
            <mesh geometry={EYE_HEART_GEO}>
              <meshStandardMaterial color="#e60012" emissive="#b3000e" emissiveIntensity={0.65} roughness={0.7} metalness={0} envMapIntensity={0.04} toneMapped={false} />
            </mesh>
            <mesh position={[0.013, 0.013, 0.009]} scale={[1, 1, 0.35]}>
              <sphereGeometry args={[0.0075, 8, 8]} />
              <meshBasicMaterial color="#ffffff" toneMapped={false} />
            </mesh>
          </group>
        );
      })}
      {arcMouth(false, "#181818")}
    </>
  ),
  excited: (_e, ec) => (
    <>
      {arcEye(-0.11, ec, 0.045, 0.02)}{arcEye(0.11, ec, 0.045, 0.02)}
      <mesh position={[0, -0.09, Z]}><sphereGeometry args={[0.05, 12, 12]} /><Ink c="#c24a5a" /></mesh>
    </>
  ),
  cry: (_e, ec) => (
    <>
      {lineEye(-0.11, -0.3, ec)}{lineEye(0.11, 0.3, ec)}
      {[-1, 1].map((s) => {
        const main = facePose(s * 0.125, -0.036, 0.001);
        const drop = facePose(s * 0.136, -0.074, 0.001);
        return (
          <group key={s}>
            <group position={main.p} rotation={main.r}>
              <mesh geometry={TEAR_GEO} rotation={[0, 0, s * 0.08]} scale={[1, 1, 0.48]}>
                <Soft c="#7ec8ff" roughness={0.42} glow={0.18} />
              </mesh>
              <mesh position={[0.004, -0.006, 0.008]} scale={[1, 1.2, 0.35]}>
                <sphereGeometry args={[0.0042, 8, 8]} />
                <Ink c="#ffffff" />
              </mesh>
            </group>
            <group position={drop.p} rotation={drop.r}>
              <mesh geometry={TEAR_GEO} rotation={[0, 0, s * 0.1]} scale={[0.58, 0.58, 0.42]}>
                <Soft c="#8fd3ff" roughness={0.42} glow={0.18} />
              </mesh>
            </group>
          </group>
        );
      })}
      {frownMouth()}
    </>
  ),
  angry: (_e, ec) => (
    <>
      {[-0.11, 0.11].map((x) => {
        const f = facePose(x, 0.0, -0.003);
        return <mesh key={x} position={f.p} rotation={f.r} scale={[1, 1, 0.3]}><sphereGeometry args={[0.028, 10, 10]} /><Ink c={ec} /></mesh>;
      })}
      {brow(-0.11, -0.45, ec, 0.065, 0.08)}{brow(0.11, 0.45, ec, 0.065, 0.08)}
      {frownMouth()}
    </>
  ),
  blank: (_e, ec) => <>{lineEye(-0.11, 0, ec)}{lineEye(0.11, 0, ec)}{flatMouth()}</>,
  hungry: (_e, ec) => (
    <>
      {EYE_SHAPES.round(ec)(-0.11)}{EYE_SHAPES.round(ec)(0.11)}
      <mesh position={[0, -0.09, Z]} scale={[1, 1.3, 0.5]}><sphereGeometry args={[0.04, 12, 12]} /><Ink c="#c24a5a" /></mesh>
      <mesh position={[0.03, -0.13, Z]}><sphereGeometry args={[0.015, 8, 8]} /><meshBasicMaterial color="#8fc8f5" /></mesh>
    </>
  ),
  sleepy: (_e, ec) => <>{lidEye(-0.11, ec)}{lidEye(0.11, ec)}<mesh position={[0, -0.08, Z]}><sphereGeometry args={[0.02, 8, 8]} /><Ink /></mesh></>,
  surprised: (_e, ec) => {
    const mouth = facePose(0, -0.092, 0.002);
    return (
      <>
        {[-0.11, 0.11].map((x) => {
          const f = facePose(x, 0.012, -0.003);
          return (
            <group key={x} position={f.p} rotation={f.r}>
              <mesh scale={[1, 1.04, 0.16]}><sphereGeometry args={[0.048, 16, 14]} /><Ink c="#ffffff" /></mesh>
              <mesh position={[0, 0, 0.005]} scale={[1, 1.04, 0.3]}><torusGeometry args={[0.048, 0.006, 8, 22]} /><Ink c={ec} /></mesh>
              <mesh position={[0, 0, 0.006]} scale={[1, 1.04, 0.24]}><sphereGeometry args={[0.026, 14, 12]} /><Ink c={ec} /></mesh>
              <mesh position={[0.009, 0.01, 0.011]} scale={[1, 1, 0.24]}><sphereGeometry args={[0.0085, 8, 8]} /><Ink c="#ffffff" /></mesh>
            </group>
          );
        })}
        <group position={mouth.p} rotation={mouth.r}>
          <mesh scale={[0.88, 1.08, 0.28]}><sphereGeometry args={[0.024, 14, 12]} /><Ink c="#c24a5a" /></mesh>
          <mesh position={[0, 0, 0.004]} scale={[0.88, 1.08, 0.35]}><torusGeometry args={[0.024, LINE_TUBE, 8, 18]} /><Ink c="#3d2c24" /></mesh>
        </group>
      </>
    );
  },
  blep: (_e, ec) => {
    const tongue = facePose(0.026, -0.104, 0.005);
    return (
      <>
        {[-1, 1].map((s) => {
          const f = facePose(s * 0.11, 0.004, 0.001);
          return (
            <group key={s} position={f.p} rotation={f.r}>
              <mesh position={[0, 0.012, 0]} rotation={[0, 0, s * 0.43]}><boxGeometry args={[0.058, 0.013, 0.008]} /><Ink c={ec} /></mesh>
              <mesh position={[0, -0.012, 0]} rotation={[0, 0, -s * 0.43]}><boxGeometry args={[0.058, 0.013, 0.008]} /><Ink c={ec} /></mesh>
              <mesh position={[-s * 0.025, 0, 0]} scale={[1, 1, 0.5]}><sphereGeometry args={[0.007, 8, 8]} /><Ink c={ec} /></mesh>
            </group>
          );
        })}
        {softSmileMouth()}
        <group position={tongue.p} rotation={tongue.r}>
          <group rotation={[0, 0, 0.28]}>
            <mesh scale={[1.05, 1, 0.46]}>
              <capsuleGeometry args={[0.019, 0.016, 8, 12]} />
              <Soft c="#ff7e96" roughness={0.55} glow={0.14} />
            </mesh>
            <mesh position={[0, 0.003, 0.008]}><boxGeometry args={[0.0035, 0.022, 0.004]} /><Ink c="#d9566e" /></mesh>
          </group>
        </group>
      </>
    );
  },
};

/* ---------- accessory registries ---------- */
const starGeo = (r: number, depth: number) => {
  const sh = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2, rr = i % 2 ? r * 0.5 : r;
    if (i) sh.lineTo(Math.sin(a) * rr, Math.cos(a) * rr); else sh.moveTo(0, rr);
  }
  const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 1 });
  g.translate(0, 0, -depth / 2);
  return g;
};
const STAR_BIG = starGeo(0.05, 0.02), STAR_SMALL = starGeo(0.037, 0.016);
// Straw sun hat: airy rounded crown flowing seamlessly into a jaunty, gently upturned wide brim
// Points ordered bottom-to-top so Three.js LatheGeometry generates outward-facing normals
const STRAW_HAT_GEO = lathe([
  [0.335, 0.016],
  [0.415, 0.005],
  [0.49, 0.002],
  [0.552, 0.012],
  [0.548, 0.024],
  [0.495, 0.014],
  [0.425, 0.018],
  [0.358, 0.028],
  [0.332, 0.045],
  [0.318, 0.11],
  [0.298, 0.188],
  [0.255, 0.252],
  [0.185, 0.298],
  [0.095, 0.324],
  [0.001, 0.332],
], 32);
const HATS: Record<HatId, ReactNode> = {
  none: null,
  beanie: (
    <group position={[0, 0.036, -0.008]} rotation={[-0.08, 0, 0]}>
      {/* snug knit crown hugging the hair dome with a cozy folded cuff rim */}
      <mesh scale={[1.01, 0.99, 1.01]} castShadow>
        <sphereGeometry args={[HEAD_R * 1.085, 26, 16, 0, Math.PI * 2, 0, Math.PI * 0.44]} />
        <Soft c="#ffe39a" />
      </mesh>
      <mesh position={[0, 0.068, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
        <torusGeometry args={[0.344, 0.024, 12, 32]} />
        <Soft c="#f7d47c" />
      </mesh>
      <mesh position={[0, 0.365, -0.01]} castShadow>
        <sphereGeometry args={[0.062, 12, 10]} />
        <Soft c="#fff6e0" />
      </mesh>
    </group>
  ),
  beret: (
    <group position={[0.04, 0.3, -0.02]} rotation={[0, 0, -0.2]}>
      <mesh scale={[1, 0.32, 1]}><sphereGeometry args={[0.32, 20, 14]} /><Soft c="#d9cdf3" /></mesh>
      <mesh position={[0, 0.11, 0]}><cylinderGeometry args={[0.02, 0.02, 0.05, 8]} /><Soft c="#b8a6e0" /></mesh>
    </group>
  ),
  straw: (
    <group position={[0, 0.125, -0.014]} rotation={[-0.12, 0, 0]}>
      <mesh geometry={STRAW_HAT_GEO} castShadow><Soft c="#f3dfae" /></mesh>
      {/* flush pink ribbon band matched to STRAW_HAT_GEO's exact 32-seg taper & seated cleanly into the brim crease */}
      <mesh position={[0, 0.068, 0]}><cylinderGeometry args={[0.327, 0.339, 0.052, 32, 1, true]} /><Soft c="#ffb3c6" /></mesh>
      <group position={[0.239, 0.068, 0.239]} rotation={[0, Math.PI / 4, 0]}>
        <mesh position={[-0.04, 0, 0]} scale={[1, 0.7, 0.5]}><sphereGeometry args={[0.045, 10, 8]} /><Soft c="#ffb3c6" /></mesh>
        <mesh position={[0.04, 0, 0]} scale={[1, 0.7, 0.5]}><sphereGeometry args={[0.045, 10, 8]} /><Soft c="#ffb3c6" /></mesh>
        <mesh><sphereGeometry args={[0.022, 8, 8]} /><Soft c="#ff9fb5" /></mesh>
      </group>
    </group>
  ),
  starcrown: (
    <group position={[0, 0.33, -0.02]} rotation={[-0.12, 0, 0]}>
      <mesh><cylinderGeometry args={[0.14, 0.13, 0.08, 12]} /><Soft c="#f3dc9c" /></mesh>
      <mesh position={[0, -0.035, 0]}><torusGeometry args={[0.135, 0.014, 6, 20]} /><Soft c="#fff1c2" /></mesh>
      {[0, 1, 2, 3, 4].map((i) => {
        const a = (i / 5) * Math.PI * 2;
        const big = i === 0;
        return (
          <group key={i} position={[Math.sin(a) * 0.125, 0.03, Math.cos(a) * 0.125]} rotation={[0, a, 0]}>
            {/* short post rooted in the band, star sits on top of it */}
            <mesh position={[0, 0.03, 0]}><cylinderGeometry args={[0.018, 0.03, 0.06, 6]} /><Soft c="#f3dc9c" /></mesh>
            <mesh position={[0, big ? 0.09 : 0.08, 0]} geometry={big ? STAR_BIG : STAR_SMALL}><Soft c={big ? "#ffe58a" : "#fff1c2"} /></mesh>
          </group>
        );
      })}
      <mesh position={[0, 0, 0.135]}><sphereGeometry args={[0.02, 8, 6]} /><Soft c="#d9c7f5" /></mesh>
    </group>
  ),
  partycone: (
    <group position={[0.05, 0.32, -0.02]} rotation={[-0.1, 0, -0.18]}>
      <mesh position={[0, 0.14, 0]}><coneGeometry args={[0.12, 0.3, 14]} /><Soft c="#d9c7f5" /></mesh>
      {([[0.05, 0.08, 0.09], [-0.06, 0.13, 0.07], [0.02, 0.2, 0.055]] as [number, number, number][]).map(([x, y, z], i) => (
        <mesh key={i} position={[x, y, z]} rotation={[0, 0, Math.PI / 4]} scale={[1, 1, 0.4]}><octahedronGeometry args={[0.022]} /><Soft c="#fff1a8" /></mesh>
      ))}
      <mesh position={[0, 0.3, 0]}><sphereGeometry args={[0.035, 10, 8]} /><Soft c="#ffb3c6" /></mesh>
    </group>
  ),
  frog: (
    <group>
      {/* cozy green frog knit cap hugging the crown */}
      <mesh position={[0, 0.1, 0]}><sphereGeometry args={[HEAD_R + 0.042, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.46]} /><Soft c="#8fd694" /></mesh>
      <mesh position={[0, 0.145, 0]} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[HEAD_R + 0.036, 0.022, 10, 26]} /><Soft c="#7bc780" /></mesh>
      {/* two big pop-up frog eyes */}
      {[-1, 1].map((s) => (
        <group key={s} position={[s * 0.145, 0.365, 0.14]}>
          <mesh><sphereGeometry args={[0.076, 16, 12]} /><Soft c="#8fd694" /></mesh>
          <mesh position={[0, 0.004, 0.048]} scale={[1, 1, 0.65]}><sphereGeometry args={[0.052, 14, 10]} /><Soft c="#ffffff" /></mesh>
          <mesh position={[0, 0.004, 0.072]} scale={[1, 1, 0.45]}><sphereGeometry args={[0.029, 12, 10]} /><Ink c="#2a2422" /></mesh>
          <mesh position={[0.01, 0.012, 0.084]} scale={[1, 1, 0.4]}><sphereGeometry args={[0.009, 8, 8]} /><Ink c="#ffffff" /></mesh>
        </group>
      ))}
      {[-1, 1].map((s) => (
        <mesh key={`fb${s}`} position={[s * 0.175, 0.215, 0.315]} rotation={[0.1, s * 0.45, 0]} scale={[1.25, 0.72, 0.3]}>
          <sphereGeometry args={[0.028, 10, 8]} /><Soft c="#ffb3c6" />
        </mesh>
      ))}
    </group>
  ),
  chick: (
    <group>
      {/* sunny pastel yellow chick cap + tiny top feather tufts */}
      <mesh position={[0, 0.1, 0]}><sphereGeometry args={[HEAD_R + 0.042, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.46]} /><Soft c="#ffe37a" /></mesh>
      <mesh position={[0, 0.145, 0]} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[HEAD_R + 0.036, 0.02, 10, 26]} /><Soft c="#f7d55e" /></mesh>
      <mesh position={[-0.018, 0.485, 0.01]} rotation={[0.1, 0, 0.28]} scale={[0.7, 1.35, 0.7]}><sphereGeometry args={[0.032, 10, 8]} /><Soft c="#ffe37a" /></mesh>
      <mesh position={[0.022, 0.478, 0.01]} rotation={[0.1, 0, -0.34]} scale={[0.65, 1.15, 0.65]}><sphereGeometry args={[0.028, 10, 8]} /><Soft c="#ffe37a" /></mesh>
      {/* cute chick face on front of cap: beak, eyes & rosy cheeks */}
      <mesh position={[0, 0.235, 0.355]} rotation={[Math.PI / 2 + 0.15, 0, 0]} scale={[1.15, 1, 0.72]}>
        <coneGeometry args={[0.038, 0.072, 10]} /><Soft c="#ff9c47" />
      </mesh>
      {[-1, 1].map((s) => (
        <group key={s}>
          <mesh position={[s * 0.09, 0.28, 0.315]} scale={[1, 1, 0.45]}><sphereGeometry args={[0.02, 10, 8]} /><Ink c="#3d2c24" /></mesh>
          <mesh position={[s * 0.145, 0.225, 0.31]} rotation={[0.1, s * 0.4, 0]} scale={[1.2, 0.72, 0.3]}>
            <sphereGeometry args={[0.024, 10, 8]} /><Soft c="#ffadc2" />
          </mesh>
        </group>
      ))}
    </group>
  ),
  witch: (
    <group position={[0, 0.26, -0.015]} rotation={[-0.1, 0, -0.08]}>
      {/* wide purple witch brim + single clean pointed cone (no extra secondary tip cone) */}
      <mesh position={[0, 0, 0]} castShadow><cylinderGeometry args={[0.47, 0.49, 0.026, 28]} /><Soft c="#4e3770" /></mesh>
      <mesh position={[0, 0.215, 0]} castShadow><coneGeometry args={[0.245, 0.44, 24]} /><Soft c="#5a4080" /></mesh>
      {/* lavender ribbon band + golden front buckle */}
      <mesh position={[0, 0.042, 0]}><cylinderGeometry args={[0.228, 0.242, 0.058, 24, 1, true]} /><Soft c="#e6a8d7" /></mesh>
      <mesh position={[0, 0.042, 0.234]}><boxGeometry args={[0.074, 0.06, 0.016]} /><Soft c="#ffd55a" roughness={0.4} /></mesh>
      <mesh position={[0, 0.042, 0.242]}><boxGeometry args={[0.038, 0.032, 0.01]} /><Soft c="#5a4080" /></mesh>
    </group>
  ),
  headset: (
    <group>
      {/* flush cushioned over-ear headband hugging the crown directly into both ear cups */}
      <mesh position={[0, 0.016, -0.008]} scale={[1.055, 1.035, 1]} castShadow>
        <torusGeometry args={[HEAD_R, 0.02, 12, 30, Math.PI]} />
        <Soft c="#fff6f0" />
      </mesh>
      <mesh position={[0, 0.016, -0.008]} scale={[1.04, 1.02, 1]}>
        <torusGeometry args={[HEAD_R, 0.014, 10, 28, Math.PI]} />
        <Soft c="#9fe2c8" />
      </mesh>
      {/* plush left & right ear cups seated flush against the ears & side hair */}
      {[-1, 1].map((s) => (
        <group key={s} position={[s * 0.342, -0.002, -0.008]}>
          <mesh position={[-s * 0.018, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.084, 0.084, 0.036, 18]} /><Soft c="#ffb7c5" />
          </mesh>
          <mesh position={[s * 0.01, 0, 0]} scale={[0.5, 1, 1]} castShadow>
            <sphereGeometry args={[0.09, 16, 14]} /><Soft c="#fff6f0" />
          </mesh>
          <mesh position={[s * 0.048, 0, 0]} rotation={[0, Math.PI / 2, 0]}>
            <torusGeometry args={[0.056, 0.01, 8, 20]} /><Soft c="#9fe2c8" />
          </mesh>
        </group>
      ))}
    </group>
  ),
};
const frame = "#5b4636";
const HEART = (() => {
  const h = new THREE.Shape();
  h.moveTo(0, -0.5); h.bezierCurveTo(-0.15, -0.3, -0.55, -0.1, -0.5, 0.2);
  h.bezierCurveTo(-0.45, 0.5, -0.1, 0.55, 0, 0.3); h.bezierCurveTo(0.1, 0.55, 0.45, 0.5, 0.5, 0.2);
  h.bezierCurveTo(0.55, -0.1, 0.15, -0.3, 0, -0.5);
  return h;
})();
const heartGeo = (size: number, depth: number) => {
  const g = new THREE.ExtrudeGeometry(HEART, { depth: depth / size, bevelEnabled: false, curveSegments: 6 });
  g.scale(size, size, size);
  return g;
};
const HEART_FRAME = heartGeo(0.16, 0.012), HEART_LENS = heartGeo(0.125, 0.008);
const STAR_SUN_FRAME = starGeo(0.086, 0.012), STAR_SUN_LENS = starGeo(0.064, 0.008);
const GLASSES: Record<GlassesId, ReactNode> = {
  none: null,
  round: (
    <group position={[0, 0.02, Z + 0.03]}>
      <mesh position={[-0.11, 0, 0]}><torusGeometry args={[0.065, 0.0042, 8, 24]} /><Ink c={frame} /></mesh>
      <mesh position={[0.11, 0, 0]}><torusGeometry args={[0.065, 0.0042, 8, 24]} /><Ink c={frame} /></mesh>
      <mesh><boxGeometry args={[0.094, 0.006, 0.006]} /><Ink c={frame} /></mesh>
    </group>
  ),
  square: (
    <group position={[0, 0.02, Z + 0.03]}>
      {[-0.11, 0.11].map((x) => (
        <mesh key={x} position={[x, 0, 0]} rotation={[0, 0, Math.PI / 4]}><torusGeometry args={[0.075, 0.0042, 4, 4]} /><Ink c={frame} /></mesh>
      ))}
      <mesh><boxGeometry args={[0.116, 0.006, 0.006]} /><Ink c={frame} /></mesh>
    </group>
  ),
  sun: (
    <group position={[0, 0.02, Z + 0.03]}>
      {[-0.11, 0.11].map((x) => (
        <mesh key={x} position={[x, 0, 0]} scale={[1, 0.8, 0.25]}><sphereGeometry args={[0.07, 14, 10]} /><Ink c="#6b4f5c" /></mesh>
      ))}
      <mesh><boxGeometry args={[0.06, 0.012, 0.01]} /><Ink c="#6b4f5c" /></mesh>
    </group>
  ),
  heartsun: (
    <group position={[0, 0.02, Z + 0.02]}>
      {[-0.11, 0.11].map((x) => (
        <group key={x} position={[x, 0, 0]}>
          <mesh geometry={HEART_FRAME}><Ink c="#ff9fb8" /></mesh>
          <mesh geometry={HEART_LENS} position={[0, 0.003, 0.008]}><Ink c="#d9b8ea" /></mesh>
        </group>
      ))}
      <mesh position={[0, 0.02, 0.008]}><boxGeometry args={[0.05, 0.012, 0.01]} /><Ink c="#ff9fb8" /></mesh>
    </group>
  ),
  eyepatch: (
    // covers the character's own left eye (+x, since the face looks toward +z)
    <group>
      <mesh position={[0.11, 0.0, Z + 0.015]} scale={[1, 0.85, 0.22]}><sphereGeometry args={[0.075, 14, 10]} /><Soft c="#fbf6ec" /></mesh>
    </group>
  ),
  starsun: (
    <group position={[0, 0.02, Z + 0.026]}>
      {[-0.11, 0.11].map((x) => (
        <group key={x} position={[x, 0, 0]}>
          <mesh geometry={STAR_SUN_FRAME}><Ink c="#ffd859" /></mesh>
          <mesh geometry={STAR_SUN_LENS} position={[0, 0, 0.007]}><Ink c="#7e6bc4" /></mesh>
        </group>
      ))}
      <mesh position={[0, 0.006, 0.004]}><boxGeometry args={[0.06, 0.012, 0.01]} /><Ink c="#ffd859" /></mesh>
    </group>
  ),
  monocle: (
    <group position={[0, 0.02, Z + 0.03]}>
      <group position={[0.11, 0, 0]}>
        <mesh><torusGeometry args={[0.066, 0.009, 8, 22]} /><meshStandardMaterial color="#f2c94c" roughness={0.32} metalness={0.4} /></mesh>
        <mesh scale={[1, 1, 0.12]}><sphereGeometry args={[0.062, 16, 12]} /><meshBasicMaterial color="#d8f2ff" transparent opacity={0.28} /></mesh>
        {/* dainty gold chain curving down toward the cheek */}
        {([[0.066, -0.01, -0.006], [0.082, -0.032, -0.016], [0.095, -0.058, -0.028], [0.105, -0.084, -0.042], [0.112, -0.11, -0.058]] as [number, number, number][]).map((p, i) => (
          <mesh key={i} position={p}><sphereGeometry args={[0.0065, 8, 8]} /><meshStandardMaterial color="#f2c94c" roughness={0.35} metalness={0.4} /></mesh>
        ))}
      </group>
    </group>
  ),
};
// hair pins sit on the hair-cap ellipsoid surface; local +z = surface normal, back just touching the hair
/** point on the hair-cap ellipsoid in direction (x,y,z), pushed `off` along the normal; q maps `axis` onto the normal */
const onCap = (x: number, y: number, z: number, off: number, axis = new THREE.Vector3(0, 0, 1)) => {
  const c = new THREE.Vector3(0, 0.06, -0.02), r = new THREE.Vector3(HEAD_R * 1.04, HEAD_R * 0.95, HEAD_R * 1.04);
  const d = new THREE.Vector3(x, y, z).normalize();
  const t = 1 / Math.sqrt((d.x / r.x) ** 2 + (d.y / r.y) ** 2 + (d.z / r.z) ** 2);
  const n = new THREE.Vector3(d.x / r.x ** 2, d.y / r.y ** 2, d.z / r.z ** 2).normalize();
  const p = c.clone().addScaledVector(d, t).addScaledVector(n, off);
  return { p: [p.x, p.y, p.z] as [number, number, number], q: new THREE.Quaternion().setFromUnitVectors(axis, n) };
};
const PIN = (() => {
  const c = new THREE.Vector3(0, 0.06, -0.02), r = new THREE.Vector3(HEAD_R * 1.04, HEAD_R * 0.95, HEAD_R * 1.04);
  const d = new THREE.Vector3(0.75, 0.45, 0.45).normalize();
  const t = 1 / Math.sqrt((d.x / r.x) ** 2 + (d.y / r.y) ** 2 + (d.z / r.z) ** 2);
  const n = new THREE.Vector3(d.x / r.x ** 2, d.y / r.y ** 2, d.z / r.z ** 2).normalize();
  const p = c.clone().addScaledVector(d, t).addScaledVector(n, 0.01);
  return { p: [p.x, p.y, p.z] as [number, number, number], q: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n) };
})();
const FLOWER_CROWN = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
  const a = (i / 8) * Math.PI * 2;
  return { ...onCap(Math.sin(a), 0.95, Math.cos(a), 0.012), c: ["#ffb3c6", "#d9c7f5", "#fff1d0"][i % 3]!, leaf: onCap(Math.sin(a + Math.PI / 8), 0.95, Math.cos(a + Math.PI / 8), 0.004) };
});
/** cylinder/capsule segment from a to b (local +y along the segment) */
const seg = (a: THREE.Vector3, b: THREE.Vector3) => {
  const d = b.clone().sub(a);
  return { p: a.clone().add(b).multiplyScalar(0.5).toArray() as [number, number, number], q: new THREE.Quaternion().setFromUnitVectors(UP, d.clone().normalize()), len: d.length() };
};
/** horn: 6 tapered pieces along a curve rising up, then bending outward (s = side) */
const hornSegs = (s: number) => {
  const N = 6;
  const pt = (t: number) => new THREE.Vector3(s * 0.085 * t * t, -0.012 + 0.2 * t, -0.025 * t * t);
  const r = (t: number) => 0.046 * (1 - t) + 0.004;
  return Array.from({ length: N }, (_, i) => {
    const t0 = i / N, t1 = (i + 1) / N;
    // slight overlap so the pieces read as one smooth horn
    return { ...seg(pt(Math.max(0, t0 - 0.02)), pt(t1)), r0: r(t0), r1: r(t1), tip: i === N - 1 };
  });
};

const HORNS = [-1, 1].map((s) => ({ s, ...onCap(s * 0.55, 1, 0.2, -0.01, new THREE.Vector3(0, 1, 0)) }));
/** maple leaf: 5 pointed lobes with notched edges, flat back on z=0 (extruded toward +z) */
// one flat maple leaf: 7 pointed lobes (big top, two upper, two side, two small low), stem notch at the bottom
const MAPLE_LOBES = [[-35, 0.42], [5, 0.72], [48, 0.9], [90, 1], [132, 0.9], [175, 0.72], [215, 0.42]] as const;
const MAPLE_GEO = (() => {
  const sh = new THREE.Shape();
  const pts: [number, number][] = [];
  const at = (deg: number, r: number): [number, number] => [Math.cos((deg * Math.PI) / 180) * r, Math.sin((deg * Math.PI) / 180) * r];
  MAPLE_LOBES.forEach(([deg, r], i) => {
    pts.push(at(deg - 13, r * 0.55), at(deg - 6, r * 0.8), at(deg, r), at(deg + 6, r * 0.8), at(deg + 13, r * 0.55));
    const next = MAPLE_LOBES[i + 1];
    pts.push(next ? at((deg + next[0]) / 2, 0.36) : at(270, 0.12));
  });
  sh.moveTo(pts[0]![0], pts[0]![1]);
  pts.slice(1).forEach(([x, y]) => sh.lineTo(x, y));
  sh.closePath();
  return new THREE.ExtrudeGeometry(sh, { depth: 0.22, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.03, bevelSegments: 1 });
})();
const MAPLE_S = 0.075;
const MAPLE_PIN = onCap(0.75, 0.5, 0.4, 0.004);
const HEADBANDS: Record<HeadbandId, ReactNode> = {
  none: null,
  bigribbon: (
    <group>
      {/* flush band hugging the hair-dome curvature symmetrically (tilted gently forward so ribbon & band meet cleanly) */}
      <group position={[0, 0.022, -0.006]} rotation={[0.12, 0, 0]} scale={[1.032, 1.004, 1]}>
        <mesh rotation={[0, 0, 0.22]}>
          <torusGeometry args={[HEAD_R, 0.011, 8, 30, Math.PI - 0.44]} />
          <Soft c="#ff9fb0" />
        </mesh>
      </group>
      {/* centered big ribbon seated directly on top of the band with zero gap or awkward lean */}
      <group position={[0, 0.354, 0.036]} rotation={[0.12, 0, 0]}>
        <mesh position={[-0.1, 0.01, 0]} rotation={[0, 0, 0.25]} scale={[1, 0.72, 0.5]}><sphereGeometry args={[0.11, 12, 10]} /><Soft c="#ffa9b8" /></mesh>
        <mesh position={[0.1, 0.01, 0]} rotation={[0, 0, -0.25]} scale={[1, 0.72, 0.5]}><sphereGeometry args={[0.11, 12, 10]} /><Soft c="#ffa9b8" /></mesh>
        <mesh position={[-0.05, -0.08, 0.01]} rotation={[0, 0, -0.5]} scale={[0.5, 1, 0.35]}><sphereGeometry args={[0.06, 8, 8]} /><Soft c="#ff9fb0" /></mesh>
        <mesh position={[0.05, -0.08, 0.01]} rotation={[0, 0, 0.5]} scale={[0.5, 1, 0.35]}><sphereGeometry args={[0.06, 8, 8]} /><Soft c="#ff9fb0" /></mesh>
        <mesh position={[0, 0, 0.02]} scale={[1, 1, 0.8]}><sphereGeometry args={[0.045, 10, 10]} /><Soft c="#ff8aa0" /></mesh>
      </group>
    </group>
  ),
  flowercrown: (
    <group>
      {FLOWER_CROWN.map((f, i) => (
        <group key={i}>
          <group position={f.p} quaternion={f.q}>
            {[0, 1, 2, 3, 4].map((k) => {
              const a = (k / 5) * Math.PI * 2;
              return <mesh key={k} position={[Math.cos(a) * 0.028, Math.sin(a) * 0.028, 0]} scale={[1, 1, 0.5]}><sphereGeometry args={[0.024, 7, 5]} /><Soft c={f.c} /></mesh>;
            })}
            <mesh position={[0, 0, 0.01]}><sphereGeometry args={[0.018, 7, 5]} /><Soft c="#fff1a8" /></mesh>
          </group>
          <group position={f.leaf.p} quaternion={f.leaf.q}>
            <mesh scale={[1.6, 0.7, 0.35]}><sphereGeometry args={[0.022, 6, 4]} /><Soft c="#b9e4c0" /></mesh>
          </group>
        </group>
      ))}
    </group>
  ),
  devilhorns: (
    <group>
      {HORNS.map((h) => (
        <group key={h.s} position={h.p} quaternion={h.q}>
          {/* tapered crimson horn: thick round root on the hair, curving up and outward to a sharp tip */}
          {hornSegs(h.s).map((g, i) => (
            <mesh key={i} position={g.p} quaternion={g.q}>
              {g.tip ? <coneGeometry args={[g.r0, g.len, 7]} /> : <cylinderGeometry args={[g.r1, g.r0, g.len, 7]} />}
              <Soft c={i === 0 ? "#b3172a" : "#c8202e"} />
            </mesh>
          ))}
        </group>
      ))}
    </group>
  ),
  halo: (
    <mesh position={[0, 0.46, -0.03]} rotation={[Math.PI / 2 - 0.3, 0, 0]}><torusGeometry args={[0.15, 0.022, 8, 24]} /><Soft c="#ffe7a3" /></mesh>
  ),
  bunny: (
    <group>
      {/* flush headband arc hugging the hair dome cleanly beneath the bunny ears */}
      <group position={[0, 0.024, -0.016]} scale={[1.038, 1.006, 1]}>
        <mesh rotation={[0, 0, 0.21]}>
          <torusGeometry args={[HEAD_R, 0.012, 8, 30, Math.PI - 0.42]} />
          <Soft c="#fff6f0" />
        </mesh>
      </group>
      {[-1, 1].map((s) => (
        <group key={s} position={[s * 0.12, 0.4, -0.02]} rotation={[0, 0, -s * 0.18]}>
          <mesh scale={[1, 1, 0.55]}><capsuleGeometry args={[0.055, 0.2, 6, 10]} /><Soft c="#fff6f0" /></mesh>
          <mesh position={[0, 0, 0.025]} scale={[0.6, 0.85, 0.3]}><capsuleGeometry args={[0.05, 0.18, 6, 10]} /><Soft c="#ffc2d1" /></mesh>
        </group>
      ))}
    </group>
  ),
  cat: (
    <group>
      {/* flush headband arc hugging the hair dome cleanly beneath the cat ears */}
      <group position={[0, 0.024, -0.012]} scale={[1.038, 1.006, 1]}>
        <mesh rotation={[0, 0, 0.21]}>
          <torusGeometry args={[HEAD_R, 0.012, 8, 30, Math.PI - 0.42]} />
          <Soft c="#3d2c24" />
        </mesh>
      </group>
      {[-1, 1].map((s) => (
        <group key={s} position={[s * 0.21, 0.355, -0.012]} rotation={[0, 0, -s * 0.44]}>
          <mesh rotation={[0, Math.PI / 4, 0]} scale={[1.15, 1, 0.52]} castShadow><coneGeometry args={[0.165, 0.31, 4]} /><Soft c="#3d2c24" /></mesh>
          <mesh position={[0, -0.012, 0.036]} rotation={[0, Math.PI / 4, 0]} scale={[0.68, 0.72, 0.32]}><coneGeometry args={[0.165, 0.31, 4]} /><Soft c="#ffc2d1" /></mesh>
        </group>
      ))}
    </group>
  ),
  flowerpin: (
    <group position={PIN.p} quaternion={PIN.q}>
      {[0, 1, 2, 3, 4].map((i) => {
        const a = (i / 5) * Math.PI * 2;
        return <mesh key={i} position={[Math.cos(a) * 0.04, Math.sin(a) * 0.04, 0]} scale={[1, 1, 0.45]}><sphereGeometry args={[0.032, 8, 6]} /><Soft c="#ffb3c6" /></mesh>;
      })}
      <mesh position={[0, 0, 0.012]}><sphereGeometry args={[0.026, 8, 6]} /><Soft c="#fff1a8" /></mesh>
    </group>
  ),
  mapleleaf: (
    <group position={MAPLE_PIN.p} quaternion={MAPLE_PIN.q}>
      <group rotation={[0, 0, 0.3]}>
        <mesh scale={[MAPLE_S, MAPLE_S, 0.06]} geometry={MAPLE_GEO}><Soft c="#e0703e" /></mesh>
        {/* soft red blush near the center, deep orange tips come from the base color */}
        <mesh position={[0, 0.012, 0.0165]} scale={[1, 1, 0.15]}><sphereGeometry args={[0.022, 10, 8]} /><Soft c="#cf5a3a" /></mesh>
        {/* 5 thin dark-brown veins from the center to the main lobe tips */}
        {MAPLE_LOBES.slice(1, 6).map(([deg, r]) => {
          const a = (deg * Math.PI) / 180, len = r * MAPLE_S * 0.78;
          return <mesh key={deg} position={[Math.cos(a) * len / 2, Math.sin(a) * len / 2, 0.0175]} rotation={[0, 0, a - Math.PI / 2]}><boxGeometry args={[0.0028, len, 0.002]} /><Soft c="#6b3f26" /></mesh>;
        })}
        {/* short brown stem */}
        <mesh position={[0.003, -0.02, 0.008]} rotation={[0, 0, 0.15]}><cylinderGeometry args={[0.0028, 0.0035, 0.032, 6]} /><Soft c="#7a4a2c" /></mesh>
      </group>
    </group>
  ),
  starpin: (
    <group position={PIN.p} quaternion={PIN.q}>
      {[0, 1, 2, 3, 4].map((i) => {
        const a = (i / 5) * Math.PI * 2;
        return <mesh key={i} position={[Math.sin(a) * 0.04, Math.cos(a) * 0.04, 0]} rotation={[0, 0, -a]} scale={[1, 1, 0.75]}><coneGeometry args={[0.03, 0.06, 6]} /><Soft c="#ffe58a" /></mesh>;
      })}
      <mesh scale={[1, 1, 0.7]}><sphereGeometry args={[0.04, 10, 8]} /><Soft c="#ffe58a" /></mesh>
    </group>
  ),
};

/** 목 장식: parented to the torso body so scarves & necklaces hug the neck/upper-chest seam cleanly. */
const NECKS: Record<NeckId, ReactNode> = {
  none: null,
  scarf: (
    <group>
      {/* cozy double-layered knit wrap hugging the neck-to-chest curve with zero gap */}
      <mesh position={[0, 0.616, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[1.08, 0.98, 1.08]} castShadow>
        <torusGeometry args={[0.102, 0.036, 16, 28]} />
        <Soft c="#fff4e4" roughness={0.9} />
      </mesh>
      <mesh position={[0, 0.604, 0.002]} rotation={[Math.PI / 2 + 0.06, 0.04, 0]} scale={[1.08, 0.98, 1]} castShadow>
        <torusGeometry args={[0.114, 0.025, 14, 26]} />
        <Soft c="#fae7d0" roughness={0.9} />
      </mesh>
      {/* short, forward-tilted front scarf tail resting cleanly proud of the upper chest (never clips belly) */}
      <group position={[0.052, 0.596, 0.15]} rotation={[-0.42, 0.16, 0.06]}>
        <mesh position={[0, -0.052, 0]} castShadow>
          <boxGeometry args={[0.072, 0.106, 0.024]} />
          <Soft c="#fff4e4" roughness={0.9} />
        </mesh>
        {/* soft rounded side edges on the knit scarf tail */}
        {[-0.036, 0.036].map((x) => (
          <mesh key={x} position={[x, -0.052, 0]}>
            <cylinderGeometry args={[0.012, 0.012, 0.106, 8]} />
            <Soft c="#fff4e4" roughness={0.9} />
          </mesh>
        ))}
        {/* coral-rose stripe band wrapping cleanly around the tail */}
        <mesh position={[0, -0.082, 0]}>
          <boxGeometry args={[0.078, 0.016, 0.028]} />
          <Soft c="#e88b9c" roughness={0.88} />
        </mesh>
        {/* 3 intact pink fringes attached directly to the hem, well clear of the shirt surface */}
        {[-0.024, 0, 0.024].map((dx) => (
          <mesh key={dx} position={[dx, -0.118, 0]} castShadow>
            <capsuleGeometry args={[0.0075, 0.016, 6, 8]} />
            <Soft c="#e88b9c" roughness={0.9} />
          </mesh>
        ))}
      </group>
      {/* shorter tucked secondary scarf end on the upper-left chest */}
      <group position={[-0.044, 0.594, 0.146]} rotation={[-0.44, -0.18, -0.12]}>
        <mesh position={[0, -0.032, 0]} castShadow>
          <boxGeometry args={[0.056, 0.064, 0.02]} />
          <Soft c="#fae7d0" roughness={0.9} />
        </mesh>
        <mesh position={[0, -0.048, 0]}>
          <boxGeometry args={[0.06, 0.013, 0.024]} />
          <Soft c="#e88b9c" roughness={0.88} />
        </mesh>
      </group>
    </group>
  ),
  pastelscarf: (
    <group>
      {/* soft pastel sky-blue & lavender neckerchief hugging the collar smoothly */}
      <mesh position={[0, 0.612, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[1.07, 0.96, 1]} castShadow>
        <torusGeometry args={[0.102, 0.022, 14, 28]} />
        <Soft c="#a9d6f5" roughness={0.86} />
      </mesh>
      <mesh position={[0, 0.596, 0.002]} rotation={[Math.PI / 2, 0, 0]} scale={[1.07, 0.96, 1]}>
        <torusGeometry args={[0.118, 0.013, 12, 26]} />
        <Soft c="#d9c7f5" roughness={0.86} />
      </mesh>
      {/* cute rounded side-front knot & softly fluttering kerchief ends along the chest */}
      <group position={[0.042, 0.586, 0.13]} rotation={[-0.38, 0.25, 0]}>
        <mesh castShadow><sphereGeometry args={[0.024, 12, 10]} /><Soft c="#93c8ee" roughness={0.84} /></mesh>
        <mesh position={[0.024, -0.046, 0.008]} rotation={[0, 0, 0.32]} scale={[0.62, 1.2, 0.3]} castShadow>
          <sphereGeometry args={[0.036, 12, 10]} /><Soft c="#a9d6f5" roughness={0.86} />
        </mesh>
        <mesh position={[-0.02, -0.036, 0.004]} rotation={[0, 0, -0.32]} scale={[0.55, 1.0, 0.28]} castShadow>
          <sphereGeometry args={[0.032, 12, 10]} /><Soft c="#d9c7f5" roughness={0.86} />
        </mesh>
      </group>
    </group>
  ),
  starnecklace: (
    <group>
      {/* ultra-slim delicate gold chain resting naturally along the collarbone neckline */}
      <mesh position={[0, 0.604, 0.015]} rotation={[Math.PI / 2 + 0.12, 0, 0]} scale={[1.07, 0.97, 1]} castShadow>
        <torusGeometry args={[0.112, 0.0032, 10, 36]} />
        <meshStandardMaterial color="#f5d26b" roughness={0.36} metalness={0.28} />
      </mesh>
      {/* tiny gold bail ring + cute clay-gold star pendant sitting cleanly against the upper chest */}
      <mesh position={[0, 0.585, 0.127]}>
        <torusGeometry args={[0.0065, 0.0022, 8, 12]} />
        <meshStandardMaterial color="#f5d26b" roughness={0.36} metalness={0.28} />
      </mesh>
      <group position={[0, 0.562, 0.141]} rotation={[-0.36, 0, 0]}>
        <mesh scale={[0.78, 0.78, 0.85]} geometry={STAR_SMALL} castShadow>
          <meshStandardMaterial color="#ffe066" emissive="#c99500" emissiveIntensity={0.22} roughness={0.38} metalness={0.18} />
        </mesh>
        <mesh position={[0, 0, 0.01]}><sphereGeometry args={[0.0065, 8, 8]} /><Soft c="#fff9e6" /></mesh>
      </group>
    </group>
  ),
};

// Cat tail (등 장식): playful S-curved tail sweeping back & outward so its curve/tip peeks out cleanly even from front view
const CAT_TAIL_GEO = strandGeo({
  pts: [[0, -0.175, 0.055], [0.065, -0.165, -0.055], [0.185, -0.095, -0.135], [0.285, 0.025, -0.155], [0.245, 0.135, -0.12]],
  w: 0.037,
  d: 0.037,
  rootScale: 0.82,
  roundCross: true,
  taperStart: 0.78,
  tipRound: 0.48,
  center: [0.12, -0.02, 0.45],
  segs: 26,
  radial: 16,
});
const RABBIT_TAIL_PUFFS: [number, number, number][] = [
  [0.048, 0.028, -0.024],
  [-0.048, 0.028, -0.024],
  [0.038, -0.032, -0.028],
  [-0.038, -0.032, -0.028],
  [0, 0.046, -0.026],
  [0, -0.01, -0.052],
];

/** 등 장식: parented to the torso (not the head) so wings and tails follow walk/sit/lie.
 *  Local wing frame: +x = outward, +y = up; wings spread past the arms so they read from the front. */
const wingPair = (part: ReactNode) => [-1, 1].map((s) => (
  <group key={s} position={[s * 0.05, 0, 0]} rotation={[0, s * 0.16, 0]} scale={[s, 1, 1]}>{part}</group>
));
// angel: one soft rounded wing (upper curve rising outward, rounded tip, 4 scalloped feather tips below),
// plus two smaller inner layers in slightly different creams to suggest overlapping feather rows.
const angelShape = (k: number) => {
  const sh = new THREE.Shape();
  const P = (x: number, y: number) => [x * k, y * k] as const;
  sh.moveTo(...P(0, 0.05));
  sh.bezierCurveTo(...P(0.12, 0.2), ...P(0.3, 0.32), ...P(0.42, 0.26));
  sh.quadraticCurveTo(...P(0.5, 0.2), ...P(0.46, 0.1));
  // scalloped lower edge: each feather tip bulges down/outward
  sh.quadraticCurveTo(...P(0.47, 0.0), ...P(0.38, 0.0));
  sh.quadraticCurveTo(...P(0.36, -0.1), ...P(0.26, -0.06));
  sh.quadraticCurveTo(...P(0.22, -0.14), ...P(0.13, -0.07));
  sh.quadraticCurveTo(...P(0.07, -0.11), ...P(0.02, -0.03));
  sh.lineTo(...P(0, 0.05));
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.018, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 2, curveSegments: 8 });
  g.translate(0, 0, -0.009);
  return g;
};
const ANGEL_LAYERS = [
  { g: angelShape(1), c: "#fbf2e1", z: 0, y: 0 },
  { g: angelShape(0.74), c: "#fff8ec", z: 0.02, y: 0.04 },
  { g: angelShape(0.46), c: "#fffdf7", z: 0.038, y: 0.08 },
];
// devil: bat wing — bones from back root to wrist and spike tip, fingers fan out, scalloped membrane between
const DW = { root: new THREE.Vector3(0, 0.02, 0), wrist: new THREE.Vector3(0.28, 0.22, 0), tip: new THREE.Vector3(0.54, 0.34, 0), f: [new THREE.Vector3(0.5, -0.06, 0), new THREE.Vector3(0.34, -0.16, 0), new THREE.Vector3(0.15, -0.13, 0)] };
const devilMembrane = (() => {
  const sh = new THREE.Shape();
  sh.moveTo(0, 0.03); sh.lineTo(DW.wrist.x, DW.wrist.y); sh.lineTo(DW.tip.x, DW.tip.y);
  sh.quadraticCurveTo(0.43, 0.1, DW.f[0]!.x, DW.f[0]!.y);
  sh.quadraticCurveTo(0.38, 0.0, DW.f[1]!.x, DW.f[1]!.y);
  sh.quadraticCurveTo(0.22, -0.03, DW.f[2]!.x, DW.f[2]!.y);
  sh.quadraticCurveTo(0.07, -0.02, 0, -0.04);
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.014, bevelEnabled: false, curveSegments: 6 });
  g.translate(0, 0, -0.007);
  return g;
})();
const DEVIL_BONES = [seg(DW.root, DW.wrist), seg(DW.wrist, DW.tip), ...DW.f.map((f) => seg(DW.wrist, f))];
// Fairy wings: delicate translucent upper & lower butterfly-petal wings
const FAIRY_UP = (() => {
  const sh = new THREE.Shape();
  sh.moveTo(0, 0.02);
  sh.bezierCurveTo(0.12, 0.22, 0.34, 0.36, 0.44, 0.24);
  sh.bezierCurveTo(0.5, 0.14, 0.42, -0.02, 0.22, -0.04);
  sh.quadraticCurveTo(0.08, -0.04, 0, 0.02);
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.01, bevelEnabled: true, bevelThickness: 0.005, bevelSize: 0.005, bevelSegments: 1, curveSegments: 10 });
  g.translate(0, 0, -0.005);
  return g;
})();
const FAIRY_LO = (() => {
  const sh = new THREE.Shape();
  sh.moveTo(0, -0.02);
  sh.bezierCurveTo(0.16, -0.02, 0.34, -0.1, 0.32, -0.22);
  sh.bezierCurveTo(0.3, -0.32, 0.14, -0.28, 0.04, -0.14);
  sh.lineTo(0, -0.02);
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.01, bevelEnabled: true, bevelThickness: 0.005, bevelSize: 0.005, bevelSegments: 1, curveSegments: 10 });
  g.translate(0, 0, -0.005);
  return g;
})();
// Cloud cape: longer billowing curved mantle clearing torso & legs cleanly + wrap-around cloud collar & scalloped hem
const CLOUD_CAPE_GEO = (() => {
  const g = new THREE.CylinderGeometry(0.155, 0.295, 0.42, 26, 1, true, Math.PI * 0.54, Math.PI * 0.92);
  g.translate(0, -0.11, 0.145);
  return g;
})();
const CLOUD_CAPE_COLLAR: [number, number, number, number][] = [
  [-0.062, 0.084, 0.278, 0.042],
  [0.062, 0.084, 0.278, 0.042],
  [-0.118, 0.088, 0.214, 0.048],
  [0.118, 0.088, 0.214, 0.048],
  [-0.116, 0.092, 0.124, 0.054],
  [0.116, 0.092, 0.124, 0.054],
  [-0.056, 0.094, 0.078, 0.056],
  [0.056, 0.094, 0.078, 0.056],
  [0, 0.096, 0.062, 0.058],
];
const CLOUD_CAPE_HEM: [number, number, number, number][] = [
  [0, -0.318, -0.15, 0.072],
  [-0.122, -0.314, -0.122, 0.068],
  [0.122, -0.314, -0.122, 0.068],
  [-0.222, -0.308, -0.044, 0.062],
  [0.222, -0.308, -0.044, 0.062],
  [-0.282, -0.3, 0.064, 0.056],
  [0.282, -0.3, 0.064, 0.056],
];

// Prince red cape: long soft draped mantle with gentle vertical folds & gold hem trim (clears shoes & floor)
const buildCapeGeo = (yTop: number, yBot: number, rTop: number, rBot: number, zOff: number) => {
  const rings = 14, segs = 28, cols = segs + 1;
  const aSpan = Math.PI * 0.96;
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    const y = THREE.MathUtils.lerp(yTop, yBot, t);
    const baseR = THREE.MathUtils.lerp(rTop, rBot, Math.pow(t, 0.92));
    const rippleAmp = 0.015 * Math.pow(t, 1.3);
    for (let j = 0; j <= segs; j++) {
      const u = j / segs;
      const a = Math.PI - aSpan / 2 + u * aSpan; // centered at π (-z)
      const r = baseR + rippleAmp * Math.cos((u - 0.5) * Math.PI * 6);
      pos.push(r * Math.sin(a), y, r * Math.cos(a) + zOff);
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < segs; j++) {
      const a = i * cols + j, b = (i + 1) * cols + j, c = i * cols + j + 1, d = (i + 1) * cols + j + 1;
      idx.push(a, b, d, a, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
};
const RED_CAPE_GEO = buildCapeGeo(0.098, -0.375, 0.148, 0.318, 0.155);
const RED_CAPE_TRIM_GEO = buildCapeGeo(-0.34, -0.378, 0.308, 0.323, 0.155);

const BACKS: Record<BackId, ReactNode> = {
  none: null,
  angelwings: (
    <group>
      {wingPair(
        <group>
          {ANGEL_LAYERS.map((l, i) => (
            <mesh key={i} geometry={l.g} position={[0, l.y, l.z]}><Soft c={l.c} /></mesh>
          ))}
        </group>,
      )}
    </group>
  ),
  devilwings: (
    <group>
      {wingPair(
        <group>
          <mesh geometry={devilMembrane}><Soft c="#8e1b24" /></mesh>
          {DEVIL_BONES.map((g, i) => (
            <mesh key={i} position={g.p} quaternion={g.q}><cylinderGeometry args={[i < 2 ? 0.016 : 0.012, i < 2 ? 0.02 : 0.014, g.len, 6]} /><Soft c="#2a1416" /></mesh>
          ))}
          {/* sharp claw at the top spike */}
          <mesh position={[DW.tip.x + 0.02, DW.tip.y + 0.012, 0]} rotation={[0, 0, -1.1]}><coneGeometry args={[0.018, 0.06, 6]} /><Soft c="#2a1416" /></mesh>
          <mesh position={[DW.wrist.toArray()[0], DW.wrist.toArray()[1], DW.wrist.toArray()[2]]}><sphereGeometry args={[0.022, 6, 5]} /><Soft c="#2a1416" /></mesh>
        </group>,
      )}
    </group>
  ),
  fairywings: (
    <group>
      {wingPair(
        <group>
          <mesh geometry={FAIRY_UP}>
            <meshStandardMaterial color="#bfefff" emissive="#84d2f6" emissiveIntensity={0.25} roughness={0.25} transparent opacity={0.76} />
          </mesh>
          <mesh geometry={FAIRY_LO}>
            <meshStandardMaterial color="#e6c8ff" emissive="#c490f5" emissiveIntensity={0.22} roughness={0.25} transparent opacity={0.76} />
          </mesh>
          <mesh position={[0.22, 0.14, 0.01]}><sphereGeometry args={[0.028, 10, 8]} /><meshBasicMaterial color="#ffffff" transparent opacity={0.75} /></mesh>
          <mesh position={[0.17, -0.14, 0.01]}><sphereGeometry args={[0.02, 10, 8]} /><meshBasicMaterial color="#fff6c2" transparent opacity={0.8} /></mesh>
        </group>,
      )}
    </group>
  ),
  cloudcape: (
    <group>
      <mesh geometry={CLOUD_CAPE_GEO} castShadow><Soft c="#f4f8ff" roughness={0.9} side={THREE.DoubleSide} /></mesh>
      {/* plush wrap-around cloud collar hugging neck & shoulders + front star clasp */}
      {CLOUD_CAPE_COLLAR.map(([x, y, z, r], i) => (
        <mesh key={`cc${i}`} position={[x, y, z]} castShadow><sphereGeometry args={[r, 12, 10]} /><Soft c="#ffffff" roughness={0.92} /></mesh>
      ))}
      <mesh position={[0, 0.08, 0.305]} scale={[0.78, 0.78, 0.85]} geometry={STAR_SMALL}><Soft c="#ffe58a" /></mesh>
      {/* scalloped cloud-puff bottom hem */}
      {CLOUD_CAPE_HEM.map(([x, y, z, r], i) => (
        <mesh key={`ch${i}`} position={[x, y, z]} castShadow><sphereGeometry args={[r, 14, 12]} /><Soft c="#ffffff" roughness={0.92} /></mesh>
      ))}
    </group>
  ),
  redcape: (
    <group>
      {/* royal crimson velvet prince cape + gold hem border */}
      <mesh geometry={RED_CAPE_GEO} castShadow><Soft c="#cf2438" roughness={0.78} side={THREE.DoubleSide} /></mesh>
      <mesh geometry={RED_CAPE_TRIM_GEO}><Soft c="#f5cf64" roughness={0.5} side={THREE.DoubleSide} /></mesh>
      {/* full wrap-around royal collar hugging neck & shoulders cleanly below the chin */}
      <mesh position={[0, 0.092, 0.18]} rotation={[Math.PI / 2, 0, 0]} scale={[1.1, 1, 1.05]} castShadow>
        <torusGeometry args={[0.104, 0.026, 14, 28]} />
        <Soft c="#b81c2e" roughness={0.8} />
      </mesh>
      {/* gold upper rim along the back & sides of the royal collar */}
      <mesh position={[0, 0.11, 0.178]} rotation={[-Math.PI / 2, 0, Math.PI * 0.06]} scale={[1.08, 0.98, 1]}>
        <torusGeometry args={[0.106, 0.011, 10, 26, Math.PI * 0.88]} />
        <Soft c="#f5cf64" roughness={0.46} />
      </mesh>
      {/* twin golden shoulder clasps & front collar medallion */}
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * 0.118, 0.088, 0.235]} castShadow>
          <sphereGeometry args={[0.022, 10, 8]} />
          <meshStandardMaterial color="#f5cf64" roughness={0.36} metalness={0.32} />
        </mesh>
      ))}
      <mesh position={[0, 0.076, 0.292]} scale={[1.25, 0.85, 0.65]} castShadow>
        <sphereGeometry args={[0.018, 10, 8]} />
        <meshStandardMaterial color="#f5cf64" roughness={0.36} metalness={0.32} />
      </mesh>
    </group>
  ),
  cattail: (
    <group>
      <mesh geometry={CAT_TAIL_GEO} castShadow><Soft c="#3d2c24" roughness={0.82} /></mesh>
      <mesh position={[0.245, 0.132, -0.121]} castShadow><sphereGeometry args={[0.026, 12, 10]} /><Soft c="#fff6ec" roughness={0.86} /></mesh>
    </group>
  ),
  rabbittail: (
    <group position={[0, -0.172, -0.032]}>
      <mesh castShadow><sphereGeometry args={[0.092, 18, 14]} /><Soft c="#fff6f0" roughness={0.9} /></mesh>
      {RABBIT_TAIL_PUFFS.map((p, i) => (
        <mesh key={i} position={p} castShadow><sphereGeometry args={[0.056, 12, 10]} /><Soft c="#fff6f0" roughness={0.9} /></mesh>
      ))}
    </group>
  ),
};

/** Reusable dual shoulder straps hugging the rounded torso & upper chest cleanly for backpacks. */
const BackpackStraps = ({ c }: { c: string }) => (
  <>
    {[-1, 1].map((s) => (
      <mesh key={s} position={[s * 0.118, 0.485, -0.006]} rotation={[0, Math.PI / 2, 0]} scale={[1.09, 0.88, 1]} castShadow>
        <torusGeometry args={[0.138, 0.015, 8, 22]} />
        <Soft c={c} roughness={0.84} />
      </mesh>
    ))}
  </>
);

/** Helper for soft beveled clay rectangular bags/flaps/pockets with smoothly rounded corners. */
const roundedBagGeo = (w: number, h: number, r: number, depth: number, bevel: number) => {
  const hw = w / 2, hh = h / 2;
  const sh = new THREE.Shape();
  sh.moveTo(-hw + r, -hh);
  sh.lineTo(hw - r, -hh);
  sh.quadraticCurveTo(hw, -hh, hw, -hh + r);
  sh.lineTo(hw, hh - r);
  sh.quadraticCurveTo(hw, hh, hw - r, hh);
  sh.lineTo(-hw + r, hh);
  sh.quadraticCurveTo(-hw, hh, -hw, hh - r);
  sh.lineTo(-hw, -hh + r);
  sh.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
  const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 8 });
  g.translate(0, 0, -depth / 2);
  return g;
};

// Crossbody strap: closed 3D spline hugging TORSO_GEO flush from right shoulder across chest/back directly into the left-hip pouch
const CROSSBAG_STRAP_GEO = new THREE.TubeGeometry(
  new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.098, 0.604, 0.0),
    new THREE.Vector3(0.064, 0.562, 0.135),
    new THREE.Vector3(-0.016, 0.484, 0.172),
    new THREE.Vector3(-0.108, 0.408, 0.148),
    new THREE.Vector3(-0.162, 0.346, 0.052),
    new THREE.Vector3(-0.132, 0.394, -0.118),
    new THREE.Vector3(-0.018, 0.484, -0.172),
    new THREE.Vector3(0.064, 0.562, -0.134),
  ], true, "catmullrom", 0.5),
  48,
  0.0115,
  8,
  true,
);
const CROSSBAG_POUCH_GEO = roundedBagGeo(0.092, 0.078, 0.022, 0.032, 0.012);
const CROSSBAG_FLAP_GEO = roundedBagGeo(0.094, 0.042, 0.016, 0.014, 0.008);
const SCHOOLBAG_BODY_GEO = roundedBagGeo(0.204, 0.2, 0.046, 0.076, 0.02);
const SCHOOLBAG_FLAP_GEO = roundedBagGeo(0.198, 0.104, 0.042, 0.024, 0.014);
const SCHOOLBAG_POCKET_GEO = roundedBagGeo(0.136, 0.066, 0.022, 0.018, 0.01);

/** 가방: parented to the torso so backpacks and crossbody bags hug shoulders/back/hip seamlessly. */
const BAGS: Record<BagId, ReactNode> = {
  none: null,
  bearpack: (
    <group>
      <BackpackStraps c="#9a653e" />
      <group position={[0, 0.455, -0.205]}>
        <mesh scale={[1.1, 1.05, 0.68]} castShadow><sphereGeometry args={[0.115, 18, 14]} /><Soft c="#b67d52" /></mesh>
        {[-1, 1].map((s) => (
          <group key={s} position={[s * 0.082, 0.105, -0.01]}>
            <mesh castShadow><sphereGeometry args={[0.042, 12, 10]} /><Soft c="#b67d52" /></mesh>
            <mesh position={[0, 0, -0.022]} scale={[1, 1, 0.6]}><sphereGeometry args={[0.024, 10, 8]} /><Soft c="#ebd1b5" /></mesh>
          </group>
        ))}
        <mesh position={[0, -0.012, -0.072]} scale={[1.15, 0.85, 0.55]}><sphereGeometry args={[0.042, 12, 10]} /><Soft c="#f7e4cc" /></mesh>
        <mesh position={[0, -0.002, -0.094]}><sphereGeometry args={[0.012, 8, 8]} /><Ink c="#3d2c24" /></mesh>
        {[-0.042, 0.042].map((x) => (
          <mesh key={x} position={[x, 0.028, -0.074]}><sphereGeometry args={[0.012, 8, 8]} /><Ink c="#3d2c24" /></mesh>
        ))}
      </group>
    </group>
  ),
  crossbag: (
    <group>
      {/* flush diagonal crossbody strap hugging shoulder, chest & back right into the left-hip pouch */}
      <mesh geometry={CROSSBAG_STRAP_GEO} castShadow><Soft c="#d9975e" roughness={0.8} /></mesh>
      {/* softly rounded mini pouch nestled naturally on the left hip */}
      <group position={[-0.168, 0.312, 0.056]} rotation={[0.06, -0.62, -0.1]}>
        <mesh geometry={CROSSBAG_POUCH_GEO} castShadow><Soft c="#f2c594" /></mesh>
        <mesh position={[0, 0.022, 0.018]} geometry={CROSSBAG_FLAP_GEO} castShadow><Soft c="#df9f66" /></mesh>
        <mesh position={[0, 0.004, 0.034]}><sphereGeometry args={[0.011, 10, 8]} /><meshStandardMaterial color="#ffd55a" roughness={0.35} metalness={0.35} /></mesh>
      </group>
    </group>
  ),
  rabbitpack: (
    <group>
      <BackpackStraps c="#f2afc0" />
      <group position={[0, 0.455, -0.205]}>
        <mesh scale={[1.05, 1.08, 0.66]} castShadow><sphereGeometry args={[0.112, 18, 14]} /><Soft c="#fff6f0" /></mesh>
        <mesh position={[0, -0.04, -0.068]} scale={[1.1, 0.72, 0.45]}><sphereGeometry args={[0.054, 12, 10]} /><Soft c="#ffd0dc" /></mesh>
        {[-1, 1].map((s) => (
          <group key={s} position={[s * 0.048, 0.145, -0.01]} rotation={[0, 0, -s * 0.16]}>
            <mesh scale={[1, 1, 0.58]} castShadow><capsuleGeometry args={[0.028, 0.095, 6, 10]} /><Soft c="#fff6f0" /></mesh>
            <mesh position={[0, 0, -0.014]} scale={[0.58, 0.82, 0.32]}><capsuleGeometry args={[0.026, 0.082, 6, 10]} /><Soft c="#ffc2d1" /></mesh>
          </group>
        ))}
        {[-0.038, 0.038].map((x) => (
          <mesh key={x} position={[x, 0.03, -0.072]}><sphereGeometry args={[0.011, 8, 8]} /><Ink c="#3d2c24" /></mesh>
        ))}
        <mesh position={[0, 0.012, -0.076]}><sphereGeometry args={[0.009, 8, 8]} /><Soft c="#ff9fb8" /></mesh>
      </group>
    </group>
  ),
  schoolbag: (
    <group>
      <BackpackStraps c="#5b7fb0" />
      {/* softly rounded clay school satchel blending smoothly into the side/back shoulder straps */}
      <group position={[0, 0.464, -0.202]}>
        <mesh geometry={SCHOOLBAG_BODY_GEO} castShadow><Soft c="#6f96c8" /></mesh>
        <mesh position={[0, 0.058, -0.038]} geometry={SCHOOLBAG_FLAP_GEO} castShadow><Soft c="#5b7fb0" /></mesh>
        <mesh position={[0, 0.125, 0.005]}><torusGeometry args={[0.032, 0.009, 8, 18, Math.PI]} /><Soft c="#5b7fb0" /></mesh>
        <mesh position={[0, -0.044, -0.056]} geometry={SCHOOLBAG_POCKET_GEO} castShadow><Soft c="#fff4e0" /></mesh>
        <mesh position={[0, 0.004, -0.064]} scale={[1.15, 1, 0.65]}><sphereGeometry args={[0.015, 10, 8]} /><meshStandardMaterial color="#f5c84c" roughness={0.35} metalness={0.35} /></mesh>
        {/* smooth lower-side strap anchor tabs joining the straps cleanly into the rounded bag body */}
        {[-1, 1].map((s) => (
          <mesh key={s} position={[s * 0.112, -0.068, 0.036]} rotation={[0.45, 0, s * 0.2]} scale={[0.85, 1, 1.35]}>
            <capsuleGeometry args={[0.014, 0.034, 6, 8]} />
            <Soft c="#5b7fb0" roughness={0.84} />
          </mesh>
        ))}
      </group>
    </group>
  ),
};

/** 손 아이템: parented directly to the right hand so items swing & move naturally with idle/walk/sit/lie. */
const HANDS: Record<HandId, ReactNode> = {
  none: null,
  starwand: (
    <group position={[0.014, -0.014, 0.028]} rotation={[0.32, 0, -0.46]}>
      <mesh position={[0, 0.088, 0]} castShadow><cylinderGeometry args={[0.01, 0.012, 0.22, 10]} /><Soft c="#ff9fb8" /></mesh>
      <mesh position={[0, -0.024, 0]}><sphereGeometry args={[0.017, 10, 8]} /><Soft c="#ffe066" /></mesh>
      <mesh position={[0, 0.172, 0]} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[0.02, 0.006, 8, 14]} /><Soft c="#ffe066" /></mesh>
      <mesh position={[0, 0.222, 0]} scale={[1.38, 1.38, 1.1]} geometry={STAR_BIG} castShadow>
        <meshStandardMaterial color="#ffe066" emissive="#d9a400" emissiveIntensity={0.28} roughness={0.4} metalness={0.1} />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * 0.032, 0.162, 0]} rotation={[0, 0, -s * 0.4]} scale={[1.2, 0.55, 0.35]}>
          <sphereGeometry args={[0.022, 8, 8]} /><Soft c="#fff6e8" />
        </mesh>
      ))}
    </group>
  ),
  royalwand: (
    <group position={[0.014, -0.014, 0.028]} rotation={[0.32, 0, -0.46]}>
      {/* cream & gold royal scepter shaft gripped cleanly at the hand */}
      <mesh position={[0, 0.092, 0]} castShadow><cylinderGeometry args={[0.011, 0.013, 0.23, 12]} /><Soft c="#fff4e2" /></mesh>
      <mesh position={[0, -0.024, 0]}><sphereGeometry args={[0.018, 10, 8]} /><meshStandardMaterial color="#f5cf64" roughness={0.36} metalness={0.3} /></mesh>
      <mesh position={[0, 0.048, 0]} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[0.014, 0.0045, 8, 16]} /><meshStandardMaterial color="#f5cf64" roughness={0.36} metalness={0.3} /></mesh>
      <mesh position={[0, 0.184, 0]} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[0.024, 0.007, 8, 18]} /><meshStandardMaterial color="#f5cf64" roughness={0.36} metalness={0.3} /></mesh>
      {/* cute rounded golden crown cup cradling a ruby-red royal gem */}
      <mesh position={[0, 0.206, 0]} castShadow><cylinderGeometry args={[0.036, 0.024, 0.028, 14]} /><meshStandardMaterial color="#f5cf64" roughness={0.38} metalness={0.28} /></mesh>
      {([[0.032, 0], [-0.032, 0], [0, 0.032], [0, -0.032]] as [number, number][]).map(([x, z], i) => (
        <mesh key={i} position={[x, 0.226, z]}><sphereGeometry args={[0.011, 8, 8]} /><Soft c="#ffe58a" /></mesh>
      ))}
      <mesh position={[0, 0.242, 0]} castShadow>
        <sphereGeometry args={[0.038, 16, 14]} />
        <meshStandardMaterial color="#dc243c" emissive="#7a0d1c" emissiveIntensity={0.28} roughness={0.32} metalness={0.08} />
      </mesh>
      <mesh position={[0.012, 0.256, 0.03]}><sphereGeometry args={[0.0085, 8, 8]} /><Ink c="#ffffff" /></mesh>
      <mesh position={[0, 0.242, 0]}><torusGeometry args={[0.046, 0.0065, 10, 22]} /><meshStandardMaterial color="#f5cf64" roughness={0.36} metalness={0.3} /></mesh>
      <mesh position={[0, 0.292, 0]}><sphereGeometry args={[0.012, 10, 8]} /><Soft c="#ffe58a" /></mesh>
    </group>
  ),
  balloon: (
    <group>
      {/* string anchored right in the hand grip and rising cleanly out & up clear of hair and face */}
      <mesh position={[0.132, 0.26, 0.029]} rotation={[0.023, 0, -0.428]}><cylinderGeometry args={[0.004, 0.004, 0.598, 6]} /><Soft c="#fff6ec" /></mesh>
      <group position={[0.285, 0.66, 0.04]} rotation={[0, 0, -0.22]}>
        <mesh scale={[0.92, 1.12, 0.92]} castShadow>
          <sphereGeometry args={[0.115, 18, 14]} />
          <Soft c="#ff7a90" roughness={0.42} glow={0.14} />
        </mesh>
        <mesh position={[-0.036, 0.042, 0.078]} rotation={[0.2, -0.3, 0.4]} scale={[0.6, 1.15, 0.35]}>
          <sphereGeometry args={[0.024, 10, 8]} /><Ink c="#ffffff" />
        </mesh>
        <mesh position={[0, -0.132, 0]}><coneGeometry args={[0.018, 0.026, 8]} /><Soft c="#e8647b" /></mesh>
      </group>
    </group>
  ),
  clover: (
    <group position={[0.012, -0.012, 0.028]} rotation={[0.14, 0, -0.26]}>
      <mesh position={[0, 0.075, 0]} castShadow><cylinderGeometry args={[0.0085, 0.01, 0.18, 8]} /><Soft c="#5cae68" /></mesh>
      <group position={[0, 0.175, 0]} rotation={[-0.14, 0, 0.26]}>
        {[0, 1, 2, 3].map((i) => {
          const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
          return (
            <mesh key={i} position={[Math.cos(a) * 0.034, Math.sin(a) * 0.034, 0]} rotation={[0, 0, a]} scale={[1.15, 0.92, 0.4]} castShadow>
              <sphereGeometry args={[0.03, 12, 10]} /><Soft c="#6bc776" />
            </mesh>
          );
        })}
        <mesh position={[0, 0, 0.008]}><sphereGeometry args={[0.014, 8, 8]} /><Soft c="#a8e89e" /></mesh>
      </group>
    </group>
  ),
  icecream: (
    <group position={[0.006, 0.006, 0.02]} rotation={[0.2, 0, -0.24]}>
      {/* crisp waffle cone gripped neatly in hand + strawberry & vanilla double scoop + cherry */}
      <mesh position={[0, 0.035, 0]} rotation={[Math.PI, 0, 0]} castShadow><coneGeometry args={[0.042, 0.125, 14]} /><Soft c="#e6b373" /></mesh>
      <mesh position={[0, 0.105, 0]} castShadow><sphereGeometry args={[0.046, 14, 12]} /><Soft c="#ffadc2" /></mesh>
      <mesh position={[0, 0.095, 0]} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[0.04, 0.01, 8, 16]} /><Soft c="#ffadc2" /></mesh>
      <mesh position={[0, 0.155, 0]} castShadow><sphereGeometry args={[0.034, 14, 12]} /><Soft c="#fff6e5" /></mesh>
      <mesh position={[0.008, 0.188, 0.006]}><sphereGeometry args={[0.013, 10, 8]} /><Soft c="#e62238" roughness={0.45} /></mesh>
    </group>
  ),
};

export type CharacterPose = "idle" | "walk" | "sit" | "lie";

export function Character({ color, bob = true, look, pose = "idle" }: { color?: string | undefined; bob?: boolean; look?: Partial<CharacterLook> | undefined; pose?: CharacterPose }) {
  const L: CharacterLook = { ...DEFAULT_LOOK, ...(color ? { top: color } : {}), ...look };
  const ref = useRef<THREE.Group>(null);
  const legs = useRef<(THREE.Group | null)[]>([]);
  const arms = useRef<(THREE.Group | null)[]>([]);
  useFrame(({ clock }, dt) => {
    const t = clock.elapsedTime;
    const k = 1 - Math.exp(-14 * Math.min(dt, 0.05));
    const g = ref.current;
    if (g) {
      // lying: tip backwards around the feet so the face points up and the head goes toward local -z
      const tilt = pose === "lie" ? -Math.PI / 2 : 0;
      g.rotation.x += (tilt - g.rotation.x) * (1 - Math.exp(-6 * Math.min(dt, 0.05)));
      const y = pose === "lie" ? 0.3 : pose === "sit" ? 0.22 : pose === "walk" ? Math.abs(Math.sin(t * 9)) * 0.05 : bob ? Math.abs(Math.sin(t * 2.2)) * 0.04 : 0;
      g.position.y += (y - g.position.y) * (pose === "walk" ? 1 : k);
    }
    legs.current.forEach((l, i) => {
      if (!l) return;
      const s = i ? 1 : -1;
      const target = pose === "sit" ? -Math.PI / 2 : pose === "walk" ? Math.sin(t * 9) * 0.6 * s : 0;
      l.rotation.x += (target - l.rotation.x) * k;
    });
    arms.current.forEach((a, i) => {
      if (!a) return;
      const s = i ? 1 : -1;
      const target = pose === "walk" ? -Math.sin(t * 9) * 0.5 * s : pose === "sit" ? -0.5 : pose === "lie" ? 0.15 : 0;
      a.rotation.x += (target - a.rotation.x) * k;
    });
  });
  const eye = (EYE_SHAPES[L.eyeShape] ?? EYE_SHAPES.dot)(L.eyeColor);
  // hats sit over the hair; hide bulky top hair parts that would poke through
  const hatId: HatId = HATS[L.hat] !== undefined ? L.hat : "none";
  const hairId: HairId = !HAIR[L.hair] ? "short" : !["none", "partycone", "starcrown"].includes(hatId) && ["bun", "doublebun", "apple", "spiky"].includes(L.hair) ? "short" : L.hair;
  const headband: HeadbandId = HEADBANDS[L.headband] !== undefined ? L.headband : "none";
  const earInner = shade(L.skin, -0.09);
  const blushColor = L.blush === false || L.blush === "none" ? null : typeof L.blush === "string" ? L.blush : "#ffb3bd";
  const hairTie = L.hairTieColor === "none" ? null : (L.hairTieColor ?? "#ff9fb8");
  const pigtailPos: PigtailPos = L.pigtailPos === "low" ? "low" : "high";
  const bangs: BangsId = L.bangs === "straight" ? "straight" : "v";
  return (
    <group ref={ref}>
      {/* seamless oval hip base matching the torso footprint so top flows cleanly into pants */}
      <mesh geometry={HIP_GEO} scale={[1.04, 1, 0.92]} castShadow>
        <Soft c={L.bottom} />
      </mesh>
      {/* smooth legs + seamless rounded shoes, pivoting at the hip */}
      {[-0.076, 0.076].map((x, i) => (
        <group key={x} ref={(el) => { legs.current[i] = el; }} position={[x, 0.3, 0]}>
          <mesh geometry={LEG_GEO} castShadow><Soft c={L.bottom} /></mesh>
          <mesh geometry={SHOE_GEO} position={[0, 0, 0.016]} scale={[0.88, 1, 1.22]} castShadow>
            <Soft c={L.shoes} roughness={0.82} />
          </mesh>
        </group>
      ))}
      {/* continuous rounded chibi top flowing cleanly from neck through shoulders to waist */}
      <mesh geometry={TORSO_GEO} scale={[1.04, 1, 0.92]} castShadow receiveShadow>
        <Soft c={L.top} />
      </mesh>
      {/* 목 장식 — hugs the neck & upper-chest seam cleanly */}
      <group key={`n-${L.neck}`}>{NECKS[L.neck] ?? null}</group>
      {/* 가방 — hugs shoulders, back, or crossbody hip cleanly */}
      <group key={`bg-${L.bag}`} scale={pose === "lie" && L.bag !== "crossbag" ? [1, 1, 0.45] : [1, 1, 1]}>{BAGS[L.bag] ?? null}</group>
      {/* 등 장식 — on the torso back; flattened while lying so it doesn't cut deep into the bed */}
      <group key={`k-${L.back}`} position={[0, 0.52, -0.18]} scale={pose === "lie" ? [0.85, 0.85, 0.3] : [1, 1, 1]}>{BACKS[L.back] ?? null}</group>
      {/* smooth sloped shoulders + sleeves + rounded chibi hands, swinging at the shoulder */}
      {[-1, 1].map((s, i) => (
        <group key={s} ref={(el) => { arms.current[i] = el; }} position={[s * 0.136, 0.548, 0]}>
          {/* shoulder pivot sits neatly inside the rounded upper torso so neck→shoulder→arm forms one curve */}
          <group rotation={[0, 0, s * 0.23]}>
            <mesh geometry={SLEEVE_GEO} castShadow><Soft c={L.top} /></mesh>
            <mesh position={[0, -0.178, 0]} scale={[0.88, 1, 0.84]} castShadow>
              <sphereGeometry args={[0.047, 12, 10]} />
              <Soft c={L.skin} />
            </mesh>
            {s === 1 && (
              <group key={`hd-${L.hand}`} position={[0, -0.178, 0]} rotation={[0, 0, -0.23]}>
                {HANDS[L.hand] ?? null}
              </group>
            )}
          </group>
        </group>
      ))}
      {/* head + seamless neck — every hair/face/accessory part is parented here so it follows all poses */}
      <group position={[0, HEAD_Y, 0]} scale={HEAD_SCALE}>
        <mesh geometry={HEAD_GEO} castShadow receiveShadow><Soft c={L.skin} /></mesh>
        {[-1, 1].map((s) => (
          <group key={s} position={[s * 0.302, -0.005, -0.01]} rotation={[0, -s * 0.16, 0]}>
            <mesh scale={[0.72, 1, 0.56]} castShadow><sphereGeometry args={[0.056, 12, 10]} /><Soft c={L.skin} /></mesh>
            <mesh position={[s * 0.005, -0.002, 0.022]} scale={[0.45, 0.62, 0.22]}><sphereGeometry args={[0.044, 10, 8]} /><Soft c={earInner} /></mesh>
          </group>
        ))}
        <group key={`h-${hairId}-${bangs}-${hairId === "pigtails" ? pigtailPos : "d"}-${hairTie ? "t" : "nt"}-${L.hairColor === "rainbow" ? "rb" : "c"}`}>{HAIR[hairId](L.hairColor, hairTie, pigtailPos, bangs)}</group>
        <group key={`e-${L.expression}-${L.eyeShape}`}>{(EXPRESSIONS[L.expression] ?? EXPRESSIONS.default)(eye, L.eyeColor)}</group>
        <group key={`bl-${blushColor ?? "none"}`}>
          {blushColor && [-1, 1].map((s) => (
            <mesh key={`blush-${s}`} position={[s * 0.185, -0.052, 0.268]} rotation={[0.14, s * 0.58, 0]} scale={[1.25, 0.72, 0.24]}>
              <sphereGeometry args={[0.04, 12, 10]} />
              <meshBasicMaterial color={blushColor} transparent opacity={0.62} />
            </mesh>
          ))}
        </group>
        <group key={`g-${L.glasses}`}>{GLASSES[L.glasses]}</group>
        <group key={`b-${hatId === "none" ? headband : "none"}`}>{hatId === "none" && HEADBANDS[headband]}</group>
        <group key={`t-${hatId}`}>{HATS[hatId]}</group>
      </group>
    </group>
  );
}
