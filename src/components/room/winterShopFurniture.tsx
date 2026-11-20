import * as THREE from "three";
import { Mat, RBox, SnowflakeOrnament } from "./Models";
import {
  WINTER_FURNITURE_PALETTE,
  getWinterArchGeo,
  getWinterFleeceTex,
} from "./winterFurniture";

/**
 * Winter (겨울) designs for all 16 purchasable personal-room furniture pieces (Stage 8-3).
 * Registered through themeSystem `furnitureRenderers` so ONLY the winter theme renders them.
 * Preserves exact catalog footprints, surface heights (roundtable 0.68, sidetable 0.58, bookshelf 1.80,
 * dresser 0.92, vanity 0.78, tvstand 0.52), cushion snapping, and sofa seating.
 */
const C = {
  ...WINTER_FURNITURE_PALETTE,
  pine: "#5C836B",
  pineLight: "#769D84",
  pineTip: "#E8F0F4",
  stemGreen: "#6B8F6E",
  soil: "#6B4E3B",
  mirror: "#D8E6F0",
  tvScreen: "#4B5D73",
  warmGlow: "#FFE394",
} as const;

/* ---------- Shared Snowflake Silhouette & Planar UV Helpers ---------- */

/** Traces a softly rounded 6-lobed snowflake silhouette (never sharp/spiky) of nominal radius `r`. */
function traceSoftSnowflake(target: THREE.Shape | CanvasRenderingContext2D, r: number, isCanvas: boolean) {
  const steps = 96;
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    // Soft plump 6-lobed blossom-snowflake curve: gentle rounded tips & shallow valleys
    const rad = r * (0.84 + 0.14 * Math.cos(6 * a) + 0.02 * Math.cos(12 * a));
    const x = Math.cos(a) * rad;
    const y = Math.sin(a) * rad;
    if (i === 0) target.moveTo(x, y);
    else target.lineTo(x, y);
  }
  if (isCanvas) (target as CanvasRenderingContext2D).closePath();
  else (target as THREE.Shape).closePath();
}

/** Computes bounding-box-normalized planar top-down UVs for horizontal X-Z geometry. */
function applyPlanarTopUVs(g: THREE.BufferGeometry) {
  g.computeBoundingBox();
  const bb = g.boundingBox!;
  const w = bb.max.x - bb.min.x || 1;
  const d = bb.max.z - bb.min.z || 1;
  const pos = g.attributes["position"]!;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    uv[i * 2] = (pos.getX(i) - bb.min.x) / w;
    uv[i * 2 + 1] = 1 - (pos.getZ(i) - bb.min.z) / d;
  }
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
}

/* ---------- Cached Procedural Textures (SSR-safe, zero per-frame allocations) ---------- */

let winterTableTexCache: THREE.CanvasTexture | null = null;
/** Ivory tabletop texture with subtle pale sky-blue snowflake motif clipped strictly inside the 6-lobed outline. */
function getWinterTableTex(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  if (winterTableTexCache) return winterTableTexCache;
  const S = 512;
  const cv = document.createElement("canvas");
  cv.width = cv.height = S;
  const g = cv.getContext("2d");
  if (!g) return null;
  g.fillStyle = C.ivory;
  g.fillRect(0, 0, S, S);

  g.save();
  g.translate(S / 2, S / 2);
  g.beginPath();
  traceSoftSnowflake(g, S * 0.48, true);
  g.clip();

  // Soft pale sky-blue inset rim
  g.strokeStyle = "rgba(197,222,239,0.72)";
  g.lineWidth = 14;
  g.beginPath();
  traceSoftSnowflake(g, S * 0.43, true);
  g.stroke();

  // Delicate 6-branch ice-blue center motif well inside the silhouette
  g.strokeStyle = "rgba(156,174,201,0.45)";
  g.lineCap = "round";
  g.lineWidth = 6;
  for (let i = 0; i < 6; i++) {
    g.save();
    g.rotate((i * Math.PI) / 3);
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(0, -S * 0.30);
    g.stroke();
    g.lineWidth = 4.5;
    g.beginPath();
    g.moveTo(-22, -S * 0.21);
    g.lineTo(0, -S * 0.16);
    g.lineTo(22, -S * 0.21);
    g.stroke();
    g.restore();
  }
  g.fillStyle = "rgba(197,222,239,0.65)";
  g.beginPath();
  g.arc(0, 0, 20, 0, Math.PI * 2);
  g.fill();
  g.restore();

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  winterTableTexCache = tex;
  return tex;
}

let winterRugTexCache: THREE.CanvasTexture | null = null;
/** Ivory wool-fleece rug texture with pale sky-blue border & snowflake pattern strictly clipped inside silhouette. */
function getWinterRugTex(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  if (winterRugTexCache) return winterRugTexCache;
  const S = 512;
  const cv = document.createElement("canvas");
  cv.width = cv.height = S;
  const g = cv.getContext("2d");
  if (!g) return null;
  g.fillStyle = C.snow;
  g.fillRect(0, 0, S, S);

  // Soft wool fleece tufts across entire rug
  let seed = 8301;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 360; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const r = 6 + rand() * 10;
    g.fillStyle = "rgba(156,174,201,0.12)";
    g.beginPath(); g.arc(x + 2, y + 2, r, 0, Math.PI * 2); g.fill();
    g.fillStyle = "rgba(255,255,255,0.45)";
    g.beginPath(); g.arc(x, y, r * 0.85, 0, Math.PI * 2); g.fill();
  }

  // Clip all decorative patterns strictly inside the 6-lobed snowflake outline
  g.save();
  g.translate(S / 2, S / 2);
  g.beginPath();
  traceSoftSnowflake(g, S * 0.47, true);
  g.clip();

  // Pale sky-blue border band
  g.strokeStyle = "rgba(197,222,239,0.88)";
  g.lineWidth = 22;
  g.beginPath();
  traceSoftSnowflake(g, S * 0.42, true);
  g.stroke();

  // Subtle dashed stitch ring
  g.strokeStyle = "rgba(156,174,201,0.52)";
  g.lineWidth = 4;
  g.setLineDash([12, 10]);
  g.beginPath();
  traceSoftSnowflake(g, S * 0.35, true);
  g.stroke();
  g.setLineDash([]);

  // Soft interior snowflake embroidery
  g.strokeStyle = "rgba(156,174,201,0.42)";
  g.lineCap = "round";
  g.lineWidth = 7;
  for (let i = 0; i < 6; i++) {
    g.save();
    g.rotate((i * Math.PI) / 3);
    g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -S * 0.27); g.stroke();
    g.lineWidth = 5;
    g.beginPath(); g.moveTo(-24, -S * 0.19); g.lineTo(0, -S * 0.13); g.lineTo(24, -S * 0.19); g.stroke();
    g.restore();
  }
  g.fillStyle = "rgba(197,222,239,0.72)";
  g.beginPath(); g.arc(0, 0, 24, 0, Math.PI * 2); g.fill();
  g.restore();

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  winterRugTexCache = tex;
  return tex;
}

/** Polar radius multiplier in [0.61, 1.00] for a 6-branch snowflake with paired rounded side twigs (18 total peaks). */
export function branchedSnowflakeRadius(angle: number): number {
  const sector = Math.PI / 3; // 60 deg
  let phi = ((angle % sector) + sector) % sector;
  if (phi > sector / 2) phi -= sector; // phi in [-30 deg, +30 deg]
  const mainArm = 0.36 * Math.exp(-((phi / 0.115) ** 2));
  const twigPos = 0.288; // ~16.5 deg on each side of main arm
  const sideTwigs =
    0.17 * Math.exp(-(((phi - twigPos) / 0.088) ** 2)) +
    0.17 * Math.exp(-(((phi + twigPos) / 0.088) ** 2));
  return (0.56 + mainArm + sideTwigs) / 0.92;
}

/** Traces a closed 6-branch rounded snowflake shape (central body + 6 primary arms + 12 paired rounded side twigs). */
function traceBranchedSnowflake(target: THREE.Shape, r: number, segs = 144) {
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const rad = r * branchedSnowflakeRadius(a);
    const x = Math.cos(a) * rad;
    const y = Math.sin(a) * rad;
    if (i === 0) target.moveTo(x, y);
    else target.lineTo(x, y);
  }
  target.closePath();
}

let ivoryKnitTexCache: THREE.CanvasTexture | null = null;
/** Soft ivory knit texture for the lamp shade & indoor tree knit basket. */
function getIvoryKnitTex(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  if (ivoryKnitTexCache) return ivoryKnitTexCache;
  const S = 256;
  const cv = document.createElement("canvas");
  cv.width = cv.height = S;
  const g = cv.getContext("2d");
  if (!g) return null;
  g.fillStyle = C.snow;
  g.fillRect(0, 0, S, S);
  const colW = 32;
  g.lineCap = "round";
  for (let col = 0; col < 8; col++) {
    const x = col * colW;
    g.strokeStyle = "rgba(182,172,158,0.28)";
    g.lineWidth = 2;
    g.beginPath(); g.moveTo(x, 0); g.lineTo(x, S); g.stroke();
    for (let y = 12; y < S; y += 22) {
      g.strokeStyle = "rgba(255,255,255,0.65)";
      g.lineWidth = 3.2;
      g.beginPath();
      g.moveTo(x + 6, y - 5); g.lineTo(x + colW / 2, y + 4); g.lineTo(x + colW - 6, y - 5);
      g.stroke();
      g.strokeStyle = "rgba(170,162,150,0.22)";
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(x + 6, y + 1); g.lineTo(x + colW / 2, y + 9); g.lineTo(x + colW - 6, y + 1);
      g.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 1.5);
  ivoryKnitTexCache = tex;
  return tex;
}

let winterPaintingTexCache: THREE.CanvasTexture | null = null;
/** Storybook winter village illustration (snowy cabin, evergreens, sky-blue dusk & falling snow) for WinterFrame. */
function getWinterPaintingTex(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  if (winterPaintingTexCache) return winterPaintingTexCache;
  const W = 256, H = 256;
  const cv = document.createElement("canvas");
  cv.width = W; cv.height = H;
  const g = cv.getContext("2d");
  if (!g) return null;

  // Soft pale sky-blue winter sky gradient
  const sky = g.createLinearGradient(0, 0, 0, H * 0.7);
  sky.addColorStop(0, "#AFCDE5");
  sky.addColorStop(1, "#E8F2FA");
  g.fillStyle = sky;
  g.fillRect(0, 0, W, H);

  // Rolling white snow hills
  g.fillStyle = "#E4EDF6";
  g.beginPath(); g.arc(70, 235, 115, Math.PI, Math.PI * 2); g.fill();
  g.fillStyle = "#F7F5EF";
  g.beginPath(); g.arc(190, 245, 130, Math.PI, Math.PI * 2); g.fill();
  g.fillRect(0, 185, W, 80);

  // Background snow-dusted conifers
  const drawPine = (x: number, y: number, s: number) => {
    g.fillStyle = "#5B816A";
    for (let k = 0; k < 3; k++) {
      const ty = y - k * 18 * s;
      const hw = (26 - k * 5) * s;
      g.beginPath(); g.moveTo(x, ty - 28 * s); g.lineTo(x - hw, ty); g.lineTo(x + hw, ty); g.closePath(); g.fill();
      g.fillStyle = "#F7F5EF";
      g.beginPath(); g.moveTo(x, ty - 28 * s); g.lineTo(x - hw * 0.55, ty - 12 * s); g.lineTo(x + hw * 0.55, ty - 12 * s); g.closePath(); g.fill();
      g.fillStyle = "#5B816A";
    }
  };
  drawPine(54, 192, 0.95);
  drawPine(92, 186, 0.72);
  drawPine(208, 194, 0.90);

  // Cozy snowy wooden cabin in the center-right
  g.fillStyle = "#A97D56";
  g.fillRect(118, 146, 62, 44);
  g.fillStyle = "#7B563A";
  g.beginPath(); g.moveTo(110, 148); g.lineTo(149, 118); g.lineTo(188, 148); g.closePath(); g.fill();
  // Thick snow roof cap
  g.strokeStyle = "#F7F5EF";
  g.lineWidth = 8;
  g.lineCap = "round";
  g.beginPath(); g.moveTo(111, 146); g.lineTo(149, 117); g.lineTo(187, 146); g.stroke();
  // Warm glowing cabin windows & chimney
  g.fillStyle = "#8C6958";
  g.fillRect(162, 115, 11, 20);
  g.fillStyle = "#FFE394";
  g.fillRect(128, 158, 16, 16);
  g.fillRect(154, 158, 16, 16);
  // Gentle smoke puffs
  g.fillStyle = "rgba(255,255,255,0.65)";
  for (const [sx, sy, sr] of [[170, 104, 6], [178, 92, 8], [188, 79, 10]] as const) {
    g.beginPath(); g.arc(sx, sy, sr, 0, Math.PI * 2); g.fill();
  }
  // Falling white snowflakes
  g.fillStyle = "rgba(255,255,255,0.88)";
  for (let i = 0; i < 24; i++) {
    const fx = (i * 47 + 19) % W;
    const fy = (i * 37 + 13) % (H * 0.72);
    g.beginPath(); g.arc(fx, fy, 1.8 + (i % 3) * 0.9, 0, Math.PI * 2); g.fill();
  }

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  winterPaintingTexCache = tex;
  return tex;
}

/* ---------- Cached Custom Geometries (exported for regression tests) ---------- */

let bookshelfArchTopGeoCache: THREE.ExtrudeGeometry | null = null;
/** Solid closed curved arch roof cap for WinterBookshelf (full depth z in [-0.26, +0.26], zero front protrusion). */
function getWinterBookshelfArchTopGeo(): THREE.ExtrudeGeometry {
  if (bookshelfArchTopGeoCache) return bookshelfArchTopGeoCache;
  const outerRx = 0.68, outerRy = 0.36;
  const innerRx = 0.59, innerRy = 0.27;
  const s = new THREE.Shape();
  s.absellipse(0, 0, outerRx, outerRy, 0, Math.PI, false);
  s.lineTo(-innerRx, 0);
  s.absellipse(0, 0, innerRx, innerRy, Math.PI, 0, true);
  s.closePath();
  const depth = 0.50;
  const g = new THREE.ExtrudeGeometry(s, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.010,
    bevelSegments: 2,
    curveSegments: 28,
  });
  g.translate(0, 0, -depth / 2);
  g.computeVertexNormals();
  bookshelfArchTopGeoCache = g;
  return g;
}

let vanityMirrorFrameGeoCache: THREE.ExtrudeGeometry | null = null;
let vanityMirrorAccentGeoCache: THREE.ExtrudeGeometry | null = null;
/** Closed 360° 6-branch snowflake mirror frame & inner ice-blue accent for WinterVanity (Stage 8-3-1). */
function getVanitySnowflakeMirrorGeos(): { frame: THREE.ExtrudeGeometry; accent: THREE.ExtrudeGeometry } {
  if (!vanityMirrorFrameGeoCache) {
    const s = new THREE.Shape();
    traceBranchedSnowflake(s, 0.30, 144);
    const depth = 0.032;
    const g = new THREE.ExtrudeGeometry(s, {
      depth,
      bevelEnabled: true,
      bevelThickness: 0.008,
      bevelSize: 0.006,
      bevelSegments: 2,
    });
    g.translate(0, 0, -depth / 2);
    g.computeVertexNormals();
    vanityMirrorFrameGeoCache = g;
  }
  if (!vanityMirrorAccentGeoCache) {
    const s = new THREE.Shape();
    traceBranchedSnowflake(s, 0.255, 144);
    const depth = 0.012;
    const g = new THREE.ExtrudeGeometry(s, {
      depth,
      bevelEnabled: true,
      bevelThickness: 0.004,
      bevelSize: 0.004,
      bevelSegments: 2,
    });
    g.translate(0, 0, -depth / 2);
    g.computeVertexNormals();
    vanityMirrorAccentGeoCache = g;
  }
  return { frame: vanityMirrorFrameGeoCache, accent: vanityMirrorAccentGeoCache };
}

let snowflakeTableGeoCache: THREE.ExtrudeGeometry | null = null;
/** Softly rounded 6-lobed snowflake tabletop slab (top face at y = +0.0275, centered at y=0). */
function getSnowflakeTableGeo(): THREE.ExtrudeGeometry {
  if (snowflakeTableGeoCache) return snowflakeTableGeoCache;
  const s = new THREE.Shape();
  traceSoftSnowflake(s, 0.54, false);
  const g = new THREE.ExtrudeGeometry(s, {
    depth: 0.032,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.012,
    bevelSegments: 3,
    curveSegments: 16,
  });
  g.rotateX(-Math.PI / 2);
  g.center();
  applyPlanarTopUVs(g);
  g.computeVertexNormals();
  snowflakeTableGeoCache = g;
  return g;
}

let snowflakeRugGeoCache: THREE.ExtrudeGeometry | null = null;
/** Softly rounded 6-lobed snowflake floor rug (2.0 x 1.6 footprint, planar UVs). */
function getSnowflakeRugGeo(): THREE.ExtrudeGeometry {
  if (snowflakeRugGeoCache) return snowflakeRugGeoCache;
  const s = new THREE.Shape();
  traceSoftSnowflake(s, 0.92, false);
  const g = new THREE.ExtrudeGeometry(s, {
    depth: 0.010,
    bevelEnabled: true,
    bevelThickness: 0.005,
    bevelSize: 0.010,
    bevelSegments: 2,
    curveSegments: 16,
  });
  g.rotateX(-Math.PI / 2);
  g.scale(1.06, 1, 0.86);
  g.center();
  applyPlanarTopUVs(g);
  g.computeVertexNormals();
  snowflakeRugGeoCache = g;
  return g;
}

let snowflakeCushionGeoCache: THREE.BufferGeometry | null = null;
/**
 * Watertight 3D puffed 6-branch snowflake pillow cushion (Stage 8-3-1):
 * - Single closed manifold mesh where top & bottom halves share the exact equator ring at y = 0 (ZERO gap/seam!)
 * - True 6-branch rounded snowflake silhouette with 12 paired side twigs (`branchedSnowflakeRadius`)
 * - Plump soft pillow height (~0.18m) fitting cleanly within catalog 0.42 x 0.42 footprint.
 */
export function getSnowflakeCushionGeo(): THREE.BufferGeometry {
  if (snowflakeCushionGeoCache) return snowflakeCushionGeoCache;
  const rings = 9;
  const segs = 120;
  const maxR = 0.21;
  const halfH = 0.092;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  // Ring 0: top pole (index 0)
  positions.push(0, halfH, 0);
  uvs.push(0.5, 0.5);

  // Rings 1..rings-1: upper dome (u in (0, 1))
  for (let r = 1; r < rings; r++) {
    const u = r / rings;
    const dome = Math.pow(Math.max(0, 1 - u * u), 0.55);
    for (let s = 0; s < segs; s++) {
      const a = (s / segs) * Math.PI * 2;
      const rad = maxR * u * branchedSnowflakeRadius(a);
      const x = Math.cos(a) * rad;
      const z = Math.sin(a) * rad;
      positions.push(x, halfH * dome, z);
      uvs.push(0.5 + x * 2.2, 0.5 + z * 2.2);
    }
  }

  // Equator ring at y = 0 (SHARED between upper & lower halves -> 100% watertight, zero gap!)
  const eqStart = positions.length / 3;
  for (let s = 0; s < segs; s++) {
    const a = (s / segs) * Math.PI * 2;
    const rad = maxR * branchedSnowflakeRadius(a);
    const x = Math.cos(a) * rad;
    const z = Math.sin(a) * rad;
    positions.push(x, 0, z);
    uvs.push(0.5 + x * 2.2, 0.5 + z * 2.2);
  }

  // Lower dome rings (u from (rings-1)/rings down to 1/rings)
  for (let r = rings - 1; r >= 1; r--) {
    const u = r / rings;
    const dome = Math.pow(Math.max(0, 1 - u * u), 0.55);
    for (let s = 0; s < segs; s++) {
      const a = (s / segs) * Math.PI * 2;
      const rad = maxR * u * branchedSnowflakeRadius(a);
      const x = Math.cos(a) * rad;
      const z = Math.sin(a) * rad;
      positions.push(x, -halfH * dome, z);
      uvs.push(0.5 + x * 2.2, 0.5 + z * 2.2);
    }
  }

  // Bottom pole
  const bottomPoleIdx = positions.length / 3;
  positions.push(0, -halfH, 0);
  uvs.push(0.5, 0.5);

  // Connect top pole -> ring 1
  for (let s = 0; s < segs; s++) {
    const sn = (s + 1) % segs;
    indices.push(0, 1 + sn, 1 + s);
  }
  // Connect all consecutive rings from ring 1 through equator down to last lower ring
  const totalRings = rings * 2 - 1; // (rings-1) upper + 1 equator + (rings-1) lower
  for (let r = 0; r < totalRings - 1; r++) {
    const r0 = 1 + r * segs;
    const r1 = 1 + (r + 1) * segs;
    for (let s = 0; s < segs; s++) {
      const sn = (s + 1) % segs;
      indices.push(r0 + s, r0 + sn, r1 + sn);
      indices.push(r0 + s, r1 + sn, r1 + s);
    }
  }
  // Connect last lower ring -> bottom pole
  const lastRingStart = 1 + (totalRings - 1) * segs;
  for (let s = 0; s < segs; s++) {
    const sn = (s + 1) % segs;
    indices.push(bottomPoleIdx, lastRingStart + s, lastRingStart + sn);
  }

  // Sanity: keep eqStart referenced for watertight geometry verification
  void eqStart;
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  snowflakeCushionGeoCache = g;
  return g;
}

/** Exported distinct snowflake layouts per panel for WinterPartition regression tests (4 / 6 / 5 flakes). */
export const WINTER_PARTITION_LAYOUTS: readonly (readonly [number, number, number][])[] = [
  // Panel 0 (4 snowflakes)
  [[-0.10, 0.58, 0.56], [0.09, 0.84, 0.44], [-0.06, 1.08, 0.62], [0.08, 1.32, 0.48]],
  // Panel 1 (6 snowflakes)
  [[0.0, 0.48, 0.46], [-0.11, 0.72, 0.54], [0.10, 0.88, 0.42], [-0.08, 1.12, 0.48], [0.09, 1.24, 0.58], [0.0, 1.44, 0.44]],
  // Panel 2 (5 snowflakes)
  [[0.08, 0.54, 0.52], [-0.09, 0.78, 0.60], [0.07, 1.02, 0.44], [-0.07, 1.26, 0.50], [0.05, 1.42, 0.42]],
] as const;

/** Exported dimensional constants for WinterFullMirror rear-stand & hinge bracket regression tests (Stage 8-3-1). */
export const WINTER_MIRROR_SPEC = {
  frameOriginY: 0.03,
  frameOriginZ: 0.05,
  frameTiltX: -0.10,
  frameHalfDepth: 0.038, // outerArch depth = 0.076 -> rear surface at local z = -0.038
  standPivotY: 1.08,
  standPivotZ: -0.125,
  standTiltX: 0.28,
  standLength: 1.08 / Math.cos(0.28), // exact floor contact y = 0
  bracketFrontZ: -0.088, // tucked 4mm into mirror backplate (68mm behind front glass)
  bracketRearZ: -0.125,  // meets standPivotZ with zero gap
} as const;

/** Exported dimensional constants for WinterVanity snowflake mirror & rear support posts (Stage 8-3-1). */
export const WINTER_VANITY_MIRROR_SPEC = {
  tableTopY: 0.78,
  mirrorGroupZ: -0.22,
  mirrorCenterY: 0.36,
  mirrorHalfDepth: 0.016, // extruded frame depth 0.032 -> front glass at +0.022, rear face at -0.016
  postLocalZ: -0.030,     // strictly behind mirror rear face (-0.016)
  postRadius: 0.015,      // frontmost edge at -0.015 (1mm seat into rear face, 37mm behind front glass!)
  postHeight: 0.28,
} as const;

/** Exported dimensional constants for WinterTvStand open shelf gift boxes (Stage 8-3-1). */
export const WINTER_TV_GIFTS_SPEC = {
  shelfTopY: 0.331,
  ceilingY: 0.470,
  cubbyHalfW: 0.26,
  gifts: [
    { x: -0.095, z: 0.04, w: 0.125, h: 0.100, d: 0.115, rotY: 0.22, wrap: C.ice, rib: C.snow },
    { x: 0.095, z: 0.01, w: 0.105, h: 0.084, d: 0.098, rotY: -0.34, wrap: C.snow, rib: C.dusty },
  ],
} as const;

/* =========================================================
 * 01. WINTER SOFA (50 clovers, footprint 2.0 x 0.9)
 * - Stage 8-3-1: 3 white 6-branch snowflake backrest ornaments; decorative left pillow & right blanket removed
 * - Preserves character seating & purchasable cushion snapping
 * ========================================================= */
export function WinterSofa() {
  return (
    <group>
      {/* 4 bright warm-wood tapered legs */}
      {([[-0.84, -0.34], [0.84, -0.34], [-0.84, 0.34], [0.84, 0.34]] as [number, number][]).map(([x, z], i) => (
        <mesh key={i} position={[x, 0.07, z]} castShadow>
          <cylinderGeometry args={[0.044, 0.034, 0.14, 14]} />
          <Mat color={C.woodDark} rough={0.84} />
        </mesh>
      ))}
      {/* Bright warm-wood lower base frame */}
      <RBox p={[0, 0.19, 0]} s={[1.92, 0.14, 0.84]} c={C.wood} rad={0.045} r={0.84} />
      {/* Plump ice-blue fabric seat cushions (preserves exact seating height ~0.46m & cushion snap) */}
      {[-0.42, 0.42].map((x) => (
        <RBox key={x} p={[x, 0.35, 0.04]} s={[0.82, 0.22, 0.68]} c={C.ice} rad={0.08} r={0.92} />
      ))}
      {/* Rounded puffy ice-blue backrest */}
      <RBox p={[0, 0.66, -0.31]} s={[1.76, 0.56, 0.24]} c={C.ice} rad={0.09} r={0.92} />
      {/* 3 larger rounded white 6-branch snowflake ornaments neatly aligned on backrest front */}
      {[-0.50, 0, 0.50].map((x) => (
        <SnowflakeOrnament key={x} color={C.snow} position={[x, 0.68, -0.186]} scale={1.02} />
      ))}
      {/* Rounded armrests */}
      {[-0.89, 0.89].map((x) => (
        <group key={x}>
          <RBox p={[x, 0.42, 0]} s={[0.16, 0.44, 0.80]} c={C.ice} rad={0.055} r={0.92} />
          <mesh position={[x, 0.64, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
            <cylinderGeometry args={[0.068, 0.068, 0.72, 16]} />
            <Mat color={C.iceSoft} rough={0.92} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/* =========================================================
 * 02. WINTER ROUND TABLE (50 clovers, footprint 1.1 x 1.1, surface.height = 0.68m)
 * ========================================================= */
export function WinterRoundTable() {
  const topGeo = getSnowflakeTableGeo();
  const topTex = getWinterTableTex();
  return (
    <group>
      {/* Broad softly rounded warm-wood pedestal base */}
      <mesh position={[0, 0.035, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.31, 0.35, 0.07, 28]} />
        <Mat color={C.wood} rough={0.84} />
      </mesh>
      <mesh position={[0, 0.075, 0]} castShadow>
        <cylinderGeometry args={[0.14, 0.22, 0.05, 22]} />
        <Mat color={C.woodDark} rough={0.84} />
      </mesh>
      {/* Thick warm-wood central pedestal column seamlessly joining base to tabletop */}
      <mesh position={[0, 0.36, 0]} castShadow>
        <cylinderGeometry args={[0.095, 0.115, 0.56, 22]} />
        <Mat color={C.wood} rough={0.84} />
      </mesh>
      <mesh position={[0, 0.62, 0]}>
        <cylinderGeometry args={[0.16, 0.10, 0.045, 20]} />
        <Mat color={C.woodDark} rough={0.84} />
      </mesh>
      {/* Softly rounded 6-lobed snowflake tabletop (exact top y = 0.68m) */}
      <mesh geometry={topGeo} position={[0, 0.652, 0]} castShadow receiveShadow>
        <meshStandardMaterial color="#ffffff" {...(topTex ? { map: topTex } : { color: C.ivory })} roughness={0.86} />
      </mesh>
    </group>
  );
}

/* =========================================================
 * 03. WINTER SIDE TABLE (50 clovers, footprint 0.7 x 0.7, surface.height = 0.58m)
 * ========================================================= */
export function WinterSideTable() {
  return (
    <group>
      {/* Warm-wood circular plinth base */}
      <mesh position={[0, 0.025, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.25, 0.27, 0.05, 24]} />
        <Mat color={C.wood} rough={0.84} />
      </mesh>
      {/* Lower rounded snow-white body tier (subtle snowman-inspired 2-tier silhouette) */}
      <mesh position={[0, 0.18, 0]} scale={[0.27, 0.16, 0.27]} castShadow receiveShadow>
        <sphereGeometry args={[1, 24, 16]} />
        <Mat color={C.snow} rough={0.88} />
      </mesh>
      {/* Soft ice-blue waist trim ring smoothly bridging lower & upper tiers */}
      <mesh position={[0, 0.315, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
        <torusGeometry args={[0.205, 0.022, 10, 28]} />
        <Mat color={C.ice} rough={0.88} />
      </mesh>
      {/* Upper rounded snow-white body tier (snowman head with cute eyes & softly rounded carrot nose) */}
      <mesh position={[0, 0.425, 0]} scale={[0.225, 0.125, 0.225]} castShadow receiveShadow>
        <sphereGeometry args={[1, 24, 16]} />
        <Mat color={C.snow} rough={0.88} />
      </mesh>
      {/* Two symmetrical small dark coal eyes seated flush on the curved snowman head */}
      {[-0.064, 0.064].map((ex) => (
        <mesh key={ex} position={[ex, 0.448, 0.212]} castShadow>
          <sphereGeometry args={[0.017, 10, 8]} />
          <Mat color="#3E4552" rough={0.78} />
        </mesh>
      ))}
      {/* Softly rounded miniature orange carrot nose centered below the eyes */}
      <group position={[0, 0.418, 0.224]}>
        <mesh position={[0, 0, 0.022]} rotation={[Math.PI / 2, 0, 0]} castShadow>
          <coneGeometry args={[0.021, 0.068, 12]} />
          <Mat color="#E88B45" rough={0.86} />
        </mesh>
        <mesh position={[0, 0, 0.054]}>
          <sphereGeometry args={[0.008, 8, 8]} />
          <Mat color="#E88B45" rough={0.86} />
        </mesh>
      </group>
      {/* Circular ice-blue tabletop cleanly seated on upper tier (exact top y = 0.58m) */}
      <mesh position={[0, 0.555, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.33, 0.32, 0.05, 28]} />
        <Mat color={C.ice} rough={0.84} />
      </mesh>
    </group>
  );
}

/* =========================================================
 * 04. WINTER BOOKSHELF (100 clovers, footprint 1.4 x 0.6, surface.height = 1.80m)
 * ========================================================= */
export function WinterBookshelf() {
  const backPlate = getWinterArchGeo(1.36, 1.36, 0.36, 0.06, 0.012);
  const archTopGeo = getWinterBookshelfArchTopGeo();
  return (
    <group>
      {/* 4 short warm-wood legs */}
      {([[-0.56, -0.20], [0.56, -0.20], [-0.56, 0.20], [0.56, 0.20]] as [number, number][]).map(([x, z], i) => (
        <mesh key={i} position={[x, 0.05, z]} castShadow>
          <cylinderGeometry args={[0.042, 0.036, 0.10, 12]} />
          <Mat color={C.woodDark} rough={0.84} />
        </mesh>
      ))}
      {/* Solid 360° closed ivory arched backplate (spans bottom y=0.08 up to exact top y=1.80m) */}
      <mesh geometry={backPlate} position={[0, 0.08, -0.23]} castShadow receiveShadow>
        <Mat color={C.ivory} rough={0.88} />
      </mesh>
      {/* Left & right solid ivory side walls + bottom base */}
      {[-0.635, 0.635].map((x) => (
        <RBox key={x} p={[x, 0.78, 0]} s={[0.09, 1.38, 0.52]} c={C.ivory} rad={0.022} r={0.86} />
      ))}
      <RBox p={[0, 0.125, 0]} s={[1.34, 0.09, 0.54]} c={C.ivory} rad={0.022} r={0.86} />
      {/* Closed arched top hood cleanly connecting side walls & backplate across full depth (zero front protrusion) */}
      <mesh geometry={archTopGeo} position={[0, 1.44, 0]} castShadow receiveShadow>
        <Mat color={C.ivory} rough={0.86} />
      </mesh>
      {/* 3 Ice-blue interior shelves */}
      {[0.50, 0.90, 1.30].map((y) => (
        <RBox key={y} p={[0, y, 0.02]} s={[1.20, 0.045, 0.44]} c={C.ice} rad={0.012} r={0.86} />
      ))}
      {/* Shelf 1 (y=0.17): Neat row of ivory, dusty-blue & silver books */}
      {[
        [-0.46, 0.10, 0.24, C.dusty, 0], [-0.36, 0.08, 0.27, C.snow, 0],
        [-0.27, 0.09, 0.22, C.silver, 0], [-0.15, 0.08, 0.25, C.iceDeep, -0.18],
        [0.24, 0.09, 0.24, C.dustyDeep, 0], [0.35, 0.10, 0.26, C.snow, 0], [0.46, 0.08, 0.23, C.ice, 0],
      ].map(([x, w, h, col, rz], i) => (
        <group key={`b1-${i}`} position={[x as number, 0.17 + (h as number) / 2, 0.02]} rotation={[0, 0, rz as number]}>
          <RBox p={[0, 0, 0]} s={[w as number, h as number, 0.30]} c={col as string} rad={0.01} r={0.86} />
        </group>
      ))}
      {/* Shelf 2 (y=0.525): Books on right + cozy small knit yarn ball & folded knit pouch on left */}
      {[
        [0.18, 0.09, 0.24, C.snow, 0], [0.28, 0.08, 0.26, C.dusty, 0], [0.39, 0.09, 0.22, C.silver, 0.16],
      ].map(([x, w, h, col, rz], i) => (
        <group key={`b2-${i}`} position={[x as number, 0.525 + (h as number) / 2, 0.02]} rotation={[0, 0, rz as number]}>
          <RBox p={[0, 0, 0]} s={[w as number, h as number, 0.28]} c={col as string} rad={0.01} r={0.86} />
        </group>
      ))}
      <mesh position={[-0.36, 0.61, 0.04]} castShadow>
        <sphereGeometry args={[0.085, 14, 12]} />
        <Mat color={C.ice} rough={0.94} />
      </mesh>
      <RBox p={[-0.14, 0.565, 0.04]} s={[0.20, 0.075, 0.22]} c={C.snow} rad={0.028} r={0.94} />
      {/* Shelf 3 (y=0.925): Mini snowman figurine in center + books on left */}
      {[[-0.44, 0.09, 0.25, C.dustyDeep], [-0.34, 0.08, 0.22, C.silver]].map(([x, w, h, col], i) => (
        <RBox key={`b3-${i}`} p={[x as number, 0.925 + (h as number) / 2, 0.02]} s={[w as number, h as number, 0.28]} c={col as string} rad={0.01} r={0.86} />
      ))}
      <group position={[0.16, 0.925, 0.04]}>
        <mesh position={[0, 0.075, 0]} castShadow><sphereGeometry args={[0.082, 14, 10]} /><Mat color={C.snow} rough={0.92} /></mesh>
        <mesh position={[0, 0.185, 0]} castShadow><sphereGeometry args={[0.058, 14, 10]} /><Mat color={C.snow} rough={0.92} /></mesh>
        <mesh position={[0, 0.135, 0]} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[0.056, 0.014, 8, 16]} /><Mat color={C.iceDeep} rough={0.9} /></mesh>
        <mesh position={[0, 0.185, 0.062]} rotation={[Math.PI / 2, 0, 0]}><coneGeometry args={[0.010, 0.036, 8]} /><Mat color="#E68A45" rough={0.88} /></mesh>
      </group>
      {/* Top arch shelf (y=1.325): 3 small winter books stacked flat */}
      <RBox p={[0, 1.355, 0.02]} s={[0.32, 0.05, 0.24]} c={C.dusty} rad={0.012} r={0.86} />
      <RBox p={[0.02, 1.405, 0.02]} s={[0.26, 0.048, 0.22]} c={C.snow} rad={0.012} r={0.86} />
    </group>
  );
}

/* =========================================================
 * 05. WINTER WARDROBE (100 clovers, footprint 1.4 x 0.8)
 * ========================================================= */
export function WinterWardrobe() {
  return (
    <group>
      {/* 4 bright warm-wood legs */}
      {([[-0.56, -0.28], [0.56, -0.28], [-0.56, 0.28], [0.56, 0.28]] as [number, number][]).map(([x, z], i) => (
        <mesh key={i} position={[x, 0.07, z]} castShadow>
          <cylinderGeometry args={[0.048, 0.038, 0.14, 14]} />
          <Mat color={C.wood} rough={0.84} />
        </mesh>
      ))}
      {/* Ivory outer rounded shell frame */}
      <RBox p={[0, 1.02, 0]} s={[1.36, 1.78, 0.74]} c={C.ivory} rad={0.07} r={0.86} />
      {/* Dusty-blue double doors cleanly proud on front (+z) with crisp center gap */}
      {[-0.31, 0.31].map((x, idx) => (
        <group key={x} position={[x, 1.02, 0.372]}>
          <RBox p={[0, 0, 0]} s={[0.58, 1.60, 0.032]} c={C.dusty} rad={0.026} r={0.86} />
          {/* Subtle recessed/raised ivory decorative molding frame */}
          <RBox p={[0, 0, 0.018]} s={[0.46, 1.42, 0.010]} c={C.dustyDeep} rad={0.016} r={0.88} />
          {/* Silver snowflake door handles near center seam */}
          <mesh position={[idx === 0 ? 0.21 : -0.21, 0, 0.026]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.010, 0.012, 0.018, 10]} />
            <Mat color={C.silver} rough={0.72} />
          </mesh>
          <SnowflakeOrnament color={C.silver} position={[idx === 0 ? 0.21 : -0.21, 0, 0.038]} scale={0.76} />
        </group>
      ))}
      {/* Soft ivory top cornice trim */}
      <RBox p={[0, 1.91, 0]} s={[1.40, 0.06, 0.78]} c={C.snow} rad={0.03} r={0.86} />
    </group>
  );
}

/* =========================================================
 * 06. WINTER DRESSER (100 clovers, footprint 1.2 x 0.65, surface.height = 0.92m)
 * ========================================================= */
export function WinterDresser() {
  const drawerCols = [C.dusty, C.ice, C.snow] as const;
  return (
    <group>
      {/* 4 short warm-wood legs */}
      {([[-0.48, -0.22], [0.48, -0.22], [-0.48, 0.22], [0.48, 0.22]] as [number, number][]).map(([x, z], i) => (
        <mesh key={i} position={[x, 0.065, z]} castShadow>
          <cylinderGeometry args={[0.042, 0.034, 0.13, 14]} />
          <Mat color={C.woodDark} rough={0.84} />
        </mesh>
      ))}
      {/* Ivory cabinet body */}
      <RBox p={[0, 0.50, 0]} s={[1.14, 0.75, 0.58]} c={C.ivory} rad={0.04} r={0.86} />
      {/* Bright warm-wood tabletop (exact top y = 0.92m) */}
      <RBox p={[0, 0.89, 0]} s={[1.20, 0.06, 0.64]} c={C.wood} rad={0.028} r={0.84} />
      {/* 3 colorful winter drawers (dusty-blue, ice-blue, snow-white) with stemmed ivory round knobs */}
      {[0.27, 0.50, 0.73].map((y, idx) => (
        <group key={y} position={[0, y, 0.295]}>
          <RBox p={[0, 0, 0]} s={[1.00, 0.19, 0.032]} c={drawerCols[idx]!} rad={0.018} r={0.88} />
          {[-0.24, 0.24].map((kx) => (
            <group key={kx} position={[kx, 0, 0.018]}>
              <mesh rotation={[Math.PI / 2, 0, 0]}>
                <cylinderGeometry args={[0.010, 0.012, 0.018, 10]} />
                <Mat color={C.woodDark} rough={0.84} />
              </mesh>
              <mesh position={[0, 0, 0.016]} castShadow>
                <sphereGeometry args={[0.024, 12, 10]} />
                <Mat color={C.ivory} rough={0.84} />
              </mesh>
            </group>
          ))}
        </group>
      ))}
    </group>
  );
}

/* =========================================================
 * 07. WINTER LAMP (50 clovers, footprint 0.45 x 0.45, kind: "top")
 * ========================================================= */
export function WinterLamp() {
  const knitTex = getIvoryKnitTex();
  return (
    <group>
      {/* Bright warm-wood circular base & slender pole */}
      <mesh position={[0, 0.025, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.145, 0.16, 0.05, 24]} />
        <Mat color={C.wood} rough={0.84} />
      </mesh>
      <mesh position={[0, 0.25, 0]} castShadow>
        <cylinderGeometry args={[0.024, 0.032, 0.42, 14]} />
        <Mat color={C.wood} rough={0.84} />
      </mesh>
      {/* Soft rounded ivory knit lamp shade */}
      <mesh position={[0, 0.48, 0]} castShadow>
        <cylinderGeometry args={[0.14, 0.195, 0.22, 24, 1, false]} />
        <meshStandardMaterial
          color="#ffffff"
          {...(knitTex ? { map: knitTex } : { color: C.snow })}
          emissive="#FFF0C8"
          emissiveIntensity={0.28}
          roughness={0.92}
        />
      </mesh>
      {/* Subtle ice-blue trim rings at top & bottom of shade */}
      <mesh position={[0, 0.59, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.14, 0.010, 8, 24]} />
        <Mat color={C.ice} rough={0.88} />
      </mesh>
      <mesh position={[0, 0.37, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.195, 0.010, 8, 24]} />
        <Mat color={C.ice} rough={0.88} />
      </mesh>
      {/* Warm glowing inner bulb & strictly localized low-range point light */}
      <mesh position={[0, 0.43, 0]}>
        <sphereGeometry args={[0.048, 12, 10]} />
        <meshStandardMaterial color={C.warmGlow} emissive="#FFD56B" emissiveIntensity={1.1} roughness={0.4} />
      </mesh>
      <pointLight position={[0, 0.42, 0]} color="#FFE3A0" intensity={0.22} distance={1.6} decay={2} />
    </group>
  );
}

/* =========================================================
 * 08. WINTER RUG (50 clovers, footprint 2.0 x 1.6, kind: "flat")
 * ========================================================= */
export function WinterRug() {
  const geo = getSnowflakeRugGeo();
  const tex = getWinterRugTex();
  return (
    <group>
      <mesh geometry={geo} position={[0, 0.012, 0]} receiveShadow>
        <meshStandardMaterial color="#ffffff" {...(tex ? { map: tex } : { color: C.snow })} roughness={0.96} />
      </mesh>
    </group>
  );
}

/* =========================================================
 * 09. WINTER PLANT — Christmas Rose (Helleborus niger) (50 clovers, footprint 0.6 x 0.6, kind: "top")
 * ========================================================= */
export function WinterPlant() {
  // 4 Christmas Rose blooms at varied heights & gentle tilts, rooted cleanly in brown soil
  const blooms: { x: number; z: number; h: number; tiltX: number; tiltZ: number; rotY: number; sc: number }[] = [
    { x: 0.0, z: 0.0, h: 0.21, tiltX: 0.14, tiltZ: 0.04, rotY: 0.2, sc: 1.06 },
    { x: -0.055, z: 0.038, h: 0.165, tiltX: 0.34, tiltZ: 0.26, rotY: 1.1, sc: 0.94 },
    { x: 0.058, z: 0.025, h: 0.18, tiltX: 0.28, tiltZ: -0.28, rotY: -0.8, sc: 0.98 },
    { x: -0.015, z: -0.055, h: 0.17, tiltX: -0.26, tiltZ: 0.12, rotY: 2.5, sc: 0.92 },
  ];
  return (
    <group>
      {/* Ivory ceramic saucer */}
      <mesh position={[0, 0.016, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.175, 0.155, 0.032, 24]} />
        <Mat color={C.ivory} rough={0.82} />
      </mesh>
      {/* Ice-blue ceramic pot */}
      <mesh position={[0, 0.14, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.165, 0.125, 0.23, 24]} />
        <Mat color={C.ice} rough={0.74} />
      </mesh>
      <mesh position={[0, 0.252, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
        <torusGeometry args={[0.160, 0.018, 10, 24]} />
        <Mat color={C.iceSoft} rough={0.74} />
      </mesh>
      {/* Dark brown soil surface strictly proud above pot interior (zero white protrusion) */}
      <mesh position={[0, 0.258, 0]} receiveShadow>
        <cylinderGeometry args={[0.148, 0.145, 0.016, 22]} />
        <Mat color={C.soil} rough={0.96} />
      </mesh>
      {/* Broad deep-green Christmas Rose basal leaves fanning gracefully around stems */}
      {[0, 1, 2, 3, 4, 5, 6].map((i) => {
        const a = (i / 7) * Math.PI * 2 + 0.25;
        return (
          <group key={`leaf-${i}`} position={[Math.cos(a) * 0.04, 0.262, Math.sin(a) * 0.04]} rotation={[0, -a, 0]}>
            <mesh position={[0.058, 0.036, 0]} rotation={[0, 0, -0.52]} scale={[0.068, 0.012, 0.046]} castShadow>
              <sphereGeometry args={[1, 12, 8]} />
              <Mat color={i % 2 === 0 ? "#3E694B" : "#4A7858"} rough={0.88} />
            </mesh>
          </group>
        );
      })}
      {/* 4 Christmas Rose flowers: sturdy green stem, 5 rounded white petals & pale-yellow center stamens */}
      {blooms.map((b, i) => (
        <group key={`rose-${i}`} position={[b.x, 0.258, b.z]} rotation={[b.tiltX * 0.45, b.rotY, b.tiltZ * 0.45]}>
          <mesh position={[0, b.h * 0.5, 0]} castShadow>
            <cylinderGeometry args={[0.008, 0.010, b.h, 8]} />
            <Mat color="#537A58" rough={0.86} />
          </mesh>
          {/* Open 5-petal white Christmas Rose blossom */}
          <group position={[0, b.h, 0]} rotation={[b.tiltX * 0.75, 0, b.tiltZ * 0.75]} scale={b.sc}>
            {/* Small green calyx seated underneath petals (never pokes through) */}
            <mesh position={[0, -0.012, 0]}>
              <sphereGeometry args={[0.020, 10, 8]} />
              <Mat color="#5E8762" rough={0.88} />
            </mesh>
            {/* 5 softly rounded overlapping white petals */}
            {[0, 1, 2, 3, 4].map((p) => {
              const pa = (p * Math.PI * 2) / 5;
              return (
                <group key={p} rotation={[0, pa, 0]}>
                  <mesh position={[0.036, 0.006, 0]} rotation={[0, 0, 0.24]} scale={[0.036, 0.010, 0.032]} castShadow>
                    <sphereGeometry args={[1, 12, 10]} />
                    <Mat color={C.ivory} rough={0.88} />
                  </mesh>
                </group>
              );
            })}
            {/* Pale-yellow stamen cluster nestled neatly inside the petal cup */}
            <mesh position={[0, 0.008, 0]} scale={[1, 0.65, 1]}>
              <sphereGeometry args={[0.017, 10, 8]} />
              <Mat color="#F5DC78" rough={0.85} />
            </mesh>
            {[0, 1, 2, 3, 4].map((st) => {
              const sa = (st * Math.PI * 2) / 5 + 0.3;
              return (
                <mesh key={`st-${st}`} position={[Math.cos(sa) * 0.016, 0.014, Math.sin(sa) * 0.016]}>
                  <sphereGeometry args={[0.0055, 6, 6]} />
                  <Mat color="#FCE892" rough={0.82} />
                </mesh>
              );
            })}
          </group>
        </group>
      ))}
    </group>
  );
}

/* =========================================================
 * 10. WINTER PARTITION (100 clovers, footprint 1.5 x 0.25)
 * ========================================================= */
export function WinterPartition() {
  const panelArch = getWinterArchGeo(0.46, 1.38, 0.24, 0.044, 0.012);
  const insetArch = getWinterArchGeo(0.38, 1.28, 0.19, 0.052, 0.008);
  const panels: [number, number, number][] = [
    [-0.47, 0.04, 0.18],
    [0, -0.04, 0],
    [0.47, 0.04, -0.18],
  ];
  return (
    <group>
      {panels.map(([px, pz, ry], idx) => (
        <group key={idx} position={[px, 0, pz]} rotation={[0, ry, 0]}>
          {/* Solid 360° closed ivory arch frame + proud sky-blue inner panel on BOTH front & back */}
          <mesh geometry={panelArch} position={[0, 0.04, 0]} castShadow receiveShadow>
            <Mat color={C.ivory} rough={0.86} />
          </mesh>
          <mesh geometry={insetArch} position={[0, 0.10, 0]} castShadow receiveShadow>
            <Mat color={C.iceSoft} rough={0.9} />
          </mesh>
          {/* Short warm-wood bottom feet */}
          {[-0.16, 0.16].map((fx) => (
            <mesh key={fx} position={[fx, 0.02, 0]}>
              <cylinderGeometry args={[0.022, 0.020, 0.04, 10]} />
              <Mat color={C.woodDark} rough={0.84} />
            </mesh>
          ))}
          {/* Distinct white snowflake layout per panel on BOTH front (+z) and back (-z), strictly inside inner panel */}
          {([-0.030, 0.030] as const).map((fz) =>
            WINTER_PARTITION_LAYOUTS[idx]!.map(([sx, sy, sc], fi) => (
              <SnowflakeOrnament
                key={`${fz}-${fi}`}
                color={C.snow}
                position={[sx, sy, fz]}
                rotation={[0, fz < 0 ? Math.PI : 0, fi * 0.25]}
                scale={sc}
              />
            )),
          )}
        </group>
      ))}
    </group>
  );
}

/* =========================================================
 * 11. WINTER FRAME (50 clovers, footprint 0.5 x 0.35, kind: "top")
 * ========================================================= */
export function WinterFrame() {
  const artTex = getWinterPaintingTex();
  return (
    <group>
      {/* Slightly reclined standing picture frame (360° closed with rear kickstand) */}
      <group position={[0, 0.21, 0.02]} rotation={[-0.14, 0, 0]}>
        {/* Outer warm-wood frame */}
        <RBox p={[0, 0, 0]} s={[0.42, 0.40, 0.036]} c={C.wood} rad={0.016} r={0.84} />
        {/* Inner ivory mat border */}
        <RBox p={[0, 0, 0.015]} s={[0.34, 0.32, 0.012]} c={C.ivory} rad={0.008} r={0.88} />
        {/* Procedural winter village illustration */}
        <mesh position={[0, 0, 0.023]}>
          <planeGeometry args={[0.28, 0.26]} />
          <meshStandardMaterial color="#ffffff" {...(artTex ? { map: artTex } : { color: C.ice })} roughness={0.82} />
        </mesh>
      </group>
      {/* Rear wooden kickstand solidly anchored behind frame */}
      <mesh position={[0, 0.14, -0.075]} rotation={[0.36, 0, 0]} castShadow>
        <boxGeometry args={[0.08, 0.28, 0.022]} />
        <Mat color={C.woodDark} rough={0.86} />
      </mesh>
    </group>
  );
}

/* =========================================================
 * 12. WINTER FULL MIRROR (100 clovers, footprint 0.75 x 0.45)
 * ========================================================= */
export function WinterFullMirror() {
  const M = WINTER_MIRROR_SPEC;
  const outerArch = getWinterArchGeo(0.68, 1.24, 0.34, 0.076, 0.018);
  const innerArch = getWinterArchGeo(0.56, 1.16, 0.28, 0.016, 0.006);
  const glassArch = getWinterArchGeo(0.50, 1.11, 0.25, 0.008, 0.002);
  return (
    <group>
      {/* Reclined arched mirror frame (360° solid backplate) */}
      <group position={[0, 0.03, 0.05]} rotation={[M.frameTiltX, 0, 0]}>
        <mesh geometry={outerArch} castShadow receiveShadow>
          <Mat color={C.ice} rough={0.84} />
        </mesh>
        {/* Ivory inner border frame cleanly proud on front */}
        <mesh geometry={innerArch} position={[0, 0.05, 0.036]} castShadow>
          <Mat color={C.ivory} rough={0.86} />
        </mesh>
        {/* Cool pale blue-gray reflective mirror surface */}
        <mesh geometry={glassArch} position={[0, 0.08, 0.044]}>
          <meshStandardMaterial color={C.mirror} roughness={0.14} metalness={0.38} />
        </mesh>
        {/* Small white snowflake accent tucked on upper-right arch */}
        <SnowflakeOrnament color={C.snow} position={[0.20, 1.44, 0.048]} scale={0.78} />
      </group>
      {/* Solid rear wooden hinge brackets connecting mirror backplate cleanly to rear stand (zero gap, zero front pierce) */}
      {[-0.22, 0.22].map((x) => {
        const len = Math.abs(M.bracketFrontZ - M.bracketRearZ);
        const midZ = (M.bracketFrontZ + M.bracketRearZ) / 2;
        return (
          <mesh key={`h-${x}`} position={[x, M.standPivotY, midZ]} castShadow>
            <boxGeometry args={[0.044, 0.048, len + 0.012]} />
            <Mat color={C.woodDark} rough={0.84} />
          </mesh>
        );
      })}
      {/* Sturdy rear folding stand anchored at hinge brackets & touching floor y = 0 */}
      <group position={[0, M.standPivotY, M.standPivotZ]} rotation={[M.standTiltX, 0, 0]}>
        {[-0.22, 0.22].map((x) => (
          <mesh key={x} position={[x, -M.standLength / 2, 0]} castShadow>
            <cylinderGeometry args={[0.022, 0.020, M.standLength, 10]} />
            <Mat color={C.woodDark} rough={0.84} />
          </mesh>
        ))}
        <mesh position={[0, -M.standLength * 0.55, 0]} rotation={[0, 0, Math.PI / 2]}>
          <capsuleGeometry args={[0.016, 0.40, 4, 10]} />
          <Mat color={C.woodDark} rough={0.84} />
        </mesh>
      </group>
    </group>
  );
}

/* =========================================================
 * 13. WINTER VANITY (180 clovers, footprint 1.3 x 0.7, surface.height = 0.78m)
 * - Stage 8-3-1: 6-branch snowflake mirror (360° finished) + rear wood supports strictly behind mirror backplate
 * ========================================================= */
export function WinterVanity() {
  const V = WINTER_VANITY_MIRROR_SPEC;
  const mirrorGeos = getVanitySnowflakeMirrorGeos();
  return (
    <group>
      {/* 4 tapered warm-wood legs */}
      {([[-0.56, -0.25], [0.56, -0.25], [-0.56, 0.25], [0.56, 0.25]] as [number, number][]).map(([x, z], i) => (
        <mesh key={i} position={[x, 0.32, z]} castShadow>
          <cylinderGeometry args={[0.040, 0.030, 0.64, 14]} />
          <Mat color={C.wood} rough={0.84} />
        </mesh>
      ))}
      {/* Ivory drawer apron */}
      <RBox p={[0, 0.66, 0]} s={[1.18, 0.15, 0.56]} c={C.ivory} rad={0.028} r={0.86} />
      {/* Rounded bright warm-wood tabletop (exact top y = 0.78m) */}
      <RBox p={[0, 0.752, 0]} s={[1.26, 0.056, 0.66]} c={C.wood} rad={0.028} r={0.84} />
      {/* 2 ice-blue drawers with round ivory knobs */}
      {[-0.29, 0.29].map((x) => (
        <group key={x} position={[x, 0.66, 0.285]}>
          <RBox p={[0, 0, 0]} s={[0.50, 0.108, 0.026]} c={C.ice} rad={0.012} r={0.88} />
          <mesh position={[0, 0, 0.022]} castShadow>
            <sphereGeometry args={[0.020, 10, 8]} />
            <Mat color={C.ivory} rough={0.84} />
          </mesh>
        </group>
      ))}
      {/* 6-branch snowflake tabletop mirror in reserved back area [0, 0.78, -0.22] */}
      <group position={[0, V.tableTopY, V.mirrorGroupZ]}>
        {/* Two warm-wood rear support posts seated squarely on tabletop & behind mirror backplate (ZERO front pierce!) */}
        {[-0.11, 0.11].map((x) => (
          <mesh key={x} position={[x, V.postHeight / 2, V.postLocalZ]} castShadow>
            <cylinderGeometry args={[V.postRadius, V.postRadius + 0.003, V.postHeight, 12]} />
            <Mat color={C.woodDark} rough={0.84} />
          </mesh>
        ))}
        {/* Neat rear horizontal brace tucked behind lower snowflake body */}
        <mesh position={[0, V.postHeight - 0.03, V.postLocalZ]} rotation={[0, 0, Math.PI / 2]} castShadow>
          <capsuleGeometry args={[0.013, 0.22, 4, 10]} />
          <Mat color={C.woodDark} rough={0.84} />
        </mesh>
        {/* Closed 360° 6-branch snowflake mirror frame (ivory outer + ice-blue inner accent + wide central mirror glass) */}
        <group position={[0, V.mirrorCenterY, 0]}>
          <mesh geometry={mirrorGeos.frame} castShadow receiveShadow>
            <Mat color={C.ivory} rough={0.86} />
          </mesh>
          <mesh geometry={mirrorGeos.accent} position={[0, 0, 0.014]} castShadow>
            <Mat color={C.ice} rough={0.86} />
          </mesh>
          <mesh position={[0, 0, 0.022]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.178, 0.178, 0.008, 32]} />
            <meshStandardMaterial color={C.mirror} roughness={0.14} metalness={0.38} />
          </mesh>
        </group>
      </group>
      {/* Cute tabletop cosmetics seated squarely on y = 0.78m */}
      {/* Pastel-blue perfume bottle */}
      <group position={[-0.44, 0.78, -0.04]}>
        <RBox p={[0, 0.055, 0]} s={[0.085, 0.11, 0.065]} c={C.ice} rad={0.018} r={0.5} />
        <mesh position={[0, 0.128, 0]}><cylinderGeometry args={[0.018, 0.018, 0.036, 10]} /><Mat color={C.silver} rough={0.6} /></mesh>
      </group>
      {/* Ivory cream jar */}
      <group position={[-0.31, 0.78, 0.08]}>
        <mesh position={[0, 0.03, 0]} castShadow><cylinderGeometry args={[0.045, 0.045, 0.06, 16]} /><Mat color={C.snow} rough={0.84} /></mesh>
        <mesh position={[0, 0.066, 0]}><cylinderGeometry args={[0.048, 0.048, 0.016, 16]} /><Mat color={C.dusty} rough={0.84} /></mesh>
      </group>
      {/* Small wooden hairbrush */}
      <group position={[0.42, 0.794, 0.06]} rotation={[0, -0.45, 0]}>
        <mesh scale={[0.055, 0.016, 0.08]} castShadow><sphereGeometry args={[1, 12, 8]} /><Mat color={C.wood} rough={0.84} /></mesh>
        <mesh position={[0, 0, 0.11]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.012, 0.015, 0.11, 8]} /><Mat color={C.wood} rough={0.84} /></mesh>
      </group>
    </group>
  );
}

/* =========================================================
 * 14. WINTER INDOOR TREE (180 clovers, footprint 1.1 x 1.1)
 * - Compact lush indoor winter conifer in an ivory cable-knit basket (NO Christmas star/lights/gifts)
 * ========================================================= */
export function WinterIndoorTree() {
  const basketTex = getIvoryKnitTex();
  return (
    <group>
      {/* Ivory cable-knit planter basket */}
      <mesh position={[0, 0.17, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.28, 0.23, 0.34, 24]} />
        <meshStandardMaterial color="#ffffff" {...(basketTex ? { map: basketTex } : { color: C.snow })} roughness={0.94} />
      </mesh>
      <mesh position={[0, 0.34, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
        <torusGeometry args={[0.275, 0.026, 10, 28]} />
        <Mat color={C.ivory} rough={0.92} />
      </mesh>
      {/* Natural brown soil surface cleanly proud above basket interior (zero white poke-through) */}
      <mesh position={[0, 0.348, 0]} receiveShadow>
        <cylinderGeometry args={[0.255, 0.25, 0.018, 22]} />
        <Mat color={C.soil} rough={0.96} />
      </mesh>
      {/* Warm wood trunk rooted cleanly into soil */}
      <mesh position={[0, 0.56, 0]} castShadow>
        <cylinderGeometry args={[0.055, 0.072, 0.44, 12]} />
        <Mat color={C.woodDark} rough={0.9} />
      </mesh>
      {/* 4 lush soft-green evergreen tiers with subtle frosted white leaf tips (non-Christmas winter decor) */}
      {[
        [0.74, 0.48, 0.48],
        [1.04, 0.39, 0.44],
        [1.32, 0.30, 0.40],
        [1.56, 0.19, 0.32],
      ].map(([y, r, h], i) => (
        <group key={i} position={[0, y!, 0]}>
          <mesh castShadow receiveShadow>
            <coneGeometry args={[r!, h!, 16]} />
            <Mat color={i % 2 === 0 ? C.pine : C.pineLight} rough={0.92} />
          </mesh>
          <mesh position={[0, h! * 0.25, 0]}>
            <coneGeometry args={[r! * 0.68, h! * 0.48, 16]} />
            <Mat color={C.pineTip} rough={0.94} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/* =========================================================
 * 15. WINTER TV & STAND (180 clovers, footprint 1.8 x 0.65, surface.height = 0.52m)
 * ========================================================= */
export function WinterTvStand() {
  return (
    <group>
      {/* 4 short warm-wood legs */}
      {([[-0.78, -0.22], [0.78, -0.22], [-0.78, 0.22], [0.78, 0.22]] as [number, number][]).map(([x, z], i) => (
        <mesh key={i} position={[x, 0.055, z]} castShadow>
          <cylinderGeometry args={[0.042, 0.034, 0.11, 12]} />
          <Mat color={C.woodDark} rough={0.84} />
        </mesh>
      ))}
      {/* Console outer panels with genuine recessed center storage cavity (zero overlapping coplanar boards) */}
      <RBox p={[0, 0.135, 0]} s={[1.74, 0.05, 0.58]} c={C.wood} rad={0.018} r={0.84} />
      <RBox p={[0, 0.495, 0]} s={[1.76, 0.05, 0.60]} c={C.wood} rad={0.022} r={0.84} />
      {[-0.84, 0.84].map((x) => (
        <RBox key={x} p={[x, 0.315, 0]} s={[0.06, 0.34, 0.56]} c={C.wood} rad={0.015} r={0.84} />
      ))}
      <RBox p={[0, 0.315, -0.265]} s={[1.64, 0.34, 0.04]} c={C.ivory} rad={0.01} r={0.88} />
      {/* Inner dividers & horizontal shelf inside open center cubby */}
      {[-0.28, 0.28].map((x) => (
        <RBox key={x} p={[x, 0.315, 0.01]} s={[0.04, 0.32, 0.52]} c={C.woodDark} rad={0.008} r={0.86} />
      ))}
      <RBox p={[0, 0.315, 0.01]} s={[0.52, 0.032, 0.48]} c={C.iceSoft} rad={0.008} r={0.88} />
      {/* 2 cute winter gift boxes seated squarely on the open center shelf (y = 0.331, Stage 8-3-1) */}
      {WINTER_TV_GIFTS_SPEC.gifts.map((gf, gi) => (
        <group
          key={`gift-${gi}`}
          position={[gf.x, WINTER_TV_GIFTS_SPEC.shelfTopY + gf.h / 2, gf.z]}
          rotation={[0, gf.rotY, 0]}
        >
          <RBox p={[0, 0, 0]} s={[gf.w, gf.h, gf.d]} c={gf.wrap} rad={0.008} r={0.86} />
          <mesh><boxGeometry args={[gf.w + 0.006, gf.h + 0.006, 0.018]} /><Mat color={gf.rib} rough={0.8} /></mesh>
          <mesh><boxGeometry args={[0.018, gf.h + 0.006, gf.d + 0.006]} /><Mat color={gf.rib} rough={0.8} /></mesh>
          {/* Tiny twin ribbon loops on top */}
          {[-0.016, 0.016].map((bx) => (
            <mesh key={bx} position={[bx, gf.h / 2 + 0.010, 0]} rotation={[0, 0, bx < 0 ? 0.35 : -0.35]} scale={[1.2, 0.7, 0.8]}>
              <sphereGeometry args={[0.014, 8, 6]} />
              <Mat color={gf.rib} rough={0.8} />
            </mesh>
          ))}
        </group>
      ))}
      {/* Left & right closed storage compartments (ivory door + ice-blue accent + small wood handle) */}
      {[-0.56, 0.56].map((x) => (
        <group key={x} position={[x, 0.315, 0.275]}>
          <RBox p={[0, 0, 0]} s={[0.50, 0.30, 0.032]} c={C.ivory} rad={0.016} r={0.86} />
          <RBox p={[0, 0, 0.018]} s={[0.38, 0.20, 0.010]} c={C.ice} rad={0.008} r={0.88} />
          <mesh position={[x < 0 ? 0.16 : -0.16, 0, 0.028]} castShadow>
            <sphereGeometry args={[0.018, 10, 8]} />
            <Mat color={C.woodDark} rough={0.84} />
          </mesh>
        </group>
      ))}
      {/* Dusty-blue retro TV seated solidly on console top y = 0.52m */}
      <group position={[0, 0.52, -0.02]}>
        {/* Sturdy TV base feet */}
        {[-0.32, 0.32].map((x) => (
          <RBox key={x} p={[x, 0.022, 0]} s={[0.14, 0.044, 0.24]} c={C.woodDark} rad={0.012} r={0.84} />
        ))}
        {/* Rounded dusty-blue retro TV cabinet */}
        <RBox p={[0, 0.38, 0]} s={[1.04, 0.68, 0.32]} c={C.dusty} rad={0.065} r={0.84} />
        {/* Rounded ivory screen bezel cleanly proud on front (+z) */}
        <RBox p={[-0.08, 0.38, 0.155]} s={[0.76, 0.54, 0.024]} c={C.ivory} rad={0.045} r={0.86} />
        {/* Cool blue-slate TV screen */}
        <RBox p={[-0.08, 0.38, 0.168]} s={[0.66, 0.44, 0.012]} c={C.tvScreen} rad={0.032} r={0.35} />
        {/* 2 small white 3D snowflake buttons cleanly attached to TV front right bezel (Stage 8-3-1) */}
        {[0.47, 0.33].map((dy) => (
          <group key={dy} position={[0.39, dy, 0.162]}>
            <mesh rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.010, 0.012, 0.014, 10]} />
              <Mat color={C.silver} rough={0.82} />
            </mesh>
            <SnowflakeOrnament color={C.snow} position={[0, 0, 0.010]} scale={0.44} />
          </group>
        ))}
        {/* Subtle speaker grille dots */}
        {[0.22, 0.18].map((dy) => (
          <RBox key={dy} p={[0.39, dy, 0.165]} s={[0.08, 0.014, 0.008]} c={C.dustyDeep} rad={0.004} r={0.88} />
        ))}
      </group>
    </group>
  );
}

/* =========================================================
 * 16. WINTER CUSHION (50 clovers, footprint 0.42 x 0.42, kind: "cushion", snaps to bed/sofa)
 * - Stage 8-3-1: Watertight closed 3D puffed 6-branch snowflake fleece cushion (zero seam gap, no floating piping/button)
 * ========================================================= */
export function WinterCushion() {
  const geo = getSnowflakeCushionGeo();
  const fleeceTex = getWinterFleeceTex();
  return (
    <group>
      <mesh geometry={geo} position={[0, 0.092, 0]} castShadow receiveShadow>
        <meshStandardMaterial color={C.ice} {...(fleeceTex ? { map: fleeceTex } : {})} roughness={0.96} />
      </mesh>
    </group>
  );
}
