import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { RoomBounds } from "@/lib/placement";
import type { FallenBranchSpec, LanternSpec, SnowDriftSpec, SnowyShrubSpec } from "./winterLayout";

const noRay = () => null;

/* ---------- Cached shared geometries & textures for winter village props ---------- */

let iceTexCache: THREE.CanvasTexture | null = null;
/** Soft static ice-blue frozen pond texture with subtle white crystalline streaks & highlights (no water waves). */
function getFrozenIceTex(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  if (iceTexCache) return iceTexCache;
  const S = 256;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d");
  if (!g) return null;
  const grd = g.createRadialGradient(S * 0.45, S * 0.42, 12, S * 0.5, S * 0.5, S * 0.52);
  grd.addColorStop(0, "#DCF0FB");
  grd.addColorStop(0.55, "#BEDCF0");
  grd.addColorStop(1, "#A3C7E2");
  g.fillStyle = grd;
  g.fillRect(0, 0, S, S);
  // Subtle diagonal white ice reflection streaks
  g.strokeStyle = "rgba(255,255,255,0.42)";
  g.lineCap = "round";
  g.lineWidth = 8;
  g.beginPath();
  g.moveTo(42, 168); g.lineTo(132, 62);
  g.moveTo(118, 198); g.lineTo(206, 94);
  g.stroke();
  g.strokeStyle = "rgba(255,255,255,0.28)";
  g.lineWidth = 2.2;
  g.beginPath();
  g.moveTo(64, 92); g.lineTo(118, 118); g.lineTo(156, 102);
  g.moveTo(138, 152); g.lineTo(188, 172);
  g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  iceTexCache = t;
  return t;
}

let pondGeoCache: THREE.ExtrudeGeometry | null = null;
/** Organic irregular frozen pond slab (flat top in X-Z plane, normalized planar UVs). */
function getPondGeo(): THREE.ExtrudeGeometry {
  if (pondGeoCache) return pondGeoCache;
  const s = new THREE.Shape();
  const steps = 40;
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const wob = 1 + 0.14 * Math.sin(2 * a + 0.5) + 0.08 * Math.cos(3 * a - 0.7) + 0.05 * Math.sin(5 * a + 1.1);
    const x = Math.cos(a) * wob;
    const y = Math.sin(a) * wob;
    if (i === 0) s.moveTo(x, y); else s.lineTo(x, y);
  }
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.024, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.03, bevelSegments: 2 });
  g.rotateX(-Math.PI / 2);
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
  g.computeVertexNormals();
  pondGeoCache = g;
  return pondGeoCache;
}

let sledRunnerGeoCache: THREE.ExtrudeGeometry | null = null;
/** Smoothly curved traditional wooden sled runner (1 continuous ExtrudeGeometry). */
function getSledRunnerGeo(): THREE.ExtrudeGeometry {
  if (sledRunnerGeoCache) return sledRunnerGeoCache;
  const ctrl = [
    new THREE.Vector2(-0.52, 0.025),
    new THREE.Vector2(0.0, 0.025),
    new THREE.Vector2(0.38, 0.032),
    new THREE.Vector2(0.54, 0.11),
    new THREE.Vector2(0.58, 0.22),
    new THREE.Vector2(0.50, 0.27),
  ];
  const pts = new THREE.SplineCurve(ctrl).getPoints(24);
  const halfT = 0.015;
  const outer: THREE.Vector2[] = [];
  const inner: THREE.Vector2[] = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!, prev = pts[Math.max(0, i - 1)]!, next = pts[Math.min(pts.length - 1, i + 1)]!;
    const tx = next.x - prev.x, ty = next.y - prev.y, len = Math.hypot(tx, ty) || 1;
    const nx = -ty / len, ny = tx / len;
    outer.push(new THREE.Vector2(p.x + nx * halfT, p.y + ny * halfT));
    inner.push(new THREE.Vector2(p.x - nx * halfT, p.y - ny * halfT));
  }
  const sh = new THREE.Shape();
  sh.moveTo(outer[0]!.x, outer[0]!.y);
  for (let i = 1; i < outer.length; i++) sh.lineTo(outer[i]!.x, outer[i]!.y);
  for (let i = inner.length - 1; i >= 0; i--) sh.lineTo(inner[i]!.x, inner[i]!.y);
  sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.028, bevelEnabled: true, bevelThickness: 0.005, bevelSize: 0.004, bevelSegments: 2 });
  g.translate(0, 0, -0.014);
  g.computeVertexNormals();
  sledRunnerGeoCache = g;
  return sledRunnerGeoCache;
}

let flameGeoCache: THREE.LatheGeometry | null = null;
/** Soft curved teardrop flame silhouette (NOT a harsh cone or sphere). */
function getFlameGeo(): THREE.LatheGeometry {
  if (flameGeoCache) return flameGeoCache;
  const pts: THREE.Vector2[] = [];
  const steps = 16;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    // Plump rounded base tapering gently into a curved flame tip
    const r = Math.sin(Math.pow(t, 0.72) * Math.PI) * (1 - 0.35 * t);
    pts.push(new THREE.Vector2(Math.max(0.002, r * 0.24), t * 0.62));
  }
  const g = new THREE.LatheGeometry(pts, 14);
  g.computeVertexNormals();
  flameGeoCache = g;
  return flameGeoCache;
}

let starGeoCache: THREE.ExtrudeGeometry | null = null;
/** 5-point golden star topper for the Christmas tree. */
function getStarGeo(): THREE.ExtrudeGeometry {
  if (starGeoCache) return starGeoCache;
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i * Math.PI) / 5 + Math.PI / 2;
    const r = i % 2 === 0 ? 0.16 : 0.072;
    const x = Math.cos(a) * r, y = Math.sin(a) * r;
    if (i === 0) s.moveTo(x, y); else s.lineTo(x, y);
  }
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.036, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.008, bevelSegments: 2 });
  g.translate(0, 0, -0.018);
  g.computeVertexNormals();
  starGeoCache = g;
  return starGeoCache;
}

let cabinGableGeoCache: THREE.ExtrudeGeometry | null = null;
/**
 * Exact triangular gable prism for WinterCabin (Stage 8-1-1 fix).
 * Spans x in [-0.96, +0.96], y in [1.30, 1.95], extruded along z in [-0.825, +0.825]
 * so both front (+z) and back (-z) gable walls sit flush inside the roof slopes and main walls
 * with zero protrusion or roof penetration.
 */
export function getCabinGableGeo(): THREE.ExtrudeGeometry {
  if (cabinGableGeoCache) return cabinGableGeoCache;
  const s = new THREE.Shape();
  s.moveTo(-0.96, 1.30);
  s.lineTo(0.96, 1.30);
  s.lineTo(0, 1.95);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: 1.65, bevelEnabled: false });
  g.translate(0, 0, -0.825);
  g.computeVertexNormals();
  cabinGableGeoCache = g;
  return cabinGableGeoCache;
}

let signArrowGeoCache: THREE.ExtrudeGeometry | null = null;
/** Softly beveled arrow-shaped wooden signboard for the snowy signpost. */
function getSignArrowGeo(): THREE.ExtrudeGeometry {
  if (signArrowGeoCache) return signArrowGeoCache;
  const s = new THREE.Shape();
  s.moveTo(-0.28, -0.095);
  s.lineTo(0.18, -0.095);
  s.lineTo(0.32, 0);
  s.lineTo(0.18, 0.095);
  s.lineTo(-0.28, 0.095);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.036, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 2 });
  g.translate(0, 0, -0.018);
  g.computeVertexNormals();
  signArrowGeoCache = g;
  return signArrowGeoCache;
}

let scarfKnitTexCache: THREE.CanvasTexture | null = null;
/** Subtle pastel sky-blue knit rib fabric texture for the snowman scarf. */
function getScarfKnitTex(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  if (scarfKnitTexCache) return scarfKnitTexCache;
  const S = 128;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d");
  if (!g) return null;
  g.fillStyle = "#9DC6E6";
  g.fillRect(0, 0, S, S);
  // Subtle rib stripes along scarf length + delicate knit V-stitches
  for (let y = 0; y < S; y += 8) {
    g.fillStyle = y % 16 === 0 ? "rgba(255,255,255,0.14)" : "rgba(92,130,166,0.12)";
    g.fillRect(0, y, S, 3);
  }
  g.strokeStyle = "rgba(255,255,255,0.18)";
  g.lineWidth = 1.2;
  for (let x = 0; x < S; x += 8) {
    for (let y = 0; y < S; y += 8) {
      g.beginPath();
      g.moveTo(x + 1, y + 2);
      g.lineTo(x + 4, y + 6);
      g.lineTo(x + 7, y + 2);
      g.stroke();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(4, 1);
  scarfKnitTexCache = t;
  return t;
}

/** Sweeps a rounded flat cloth ribbon along a 3D frame sequence with smooth UVs and closed endcaps. */
function buildClothRibbonGeo(
  frames: { p: THREE.Vector3; n: THREE.Vector3; b: THREE.Vector3; halfW: number; halfT: number }[],
): THREE.BufferGeometry {
  const ringPts = 10; // rounded flat cloth cross-section
  const segs = frames.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < segs; i++) {
    const f = frames[i]!;
    const u = i / (segs - 1);
    for (let j = 0; j < ringPts; j++) {
      const a = (j / ringPts) * Math.PI * 2;
      // Flat rectangular-ish cloth profile with softly rounded edges
      const ca = Math.cos(a), sa = Math.sin(a);
      const sx = Math.sign(ca) * Math.pow(Math.abs(ca), 0.55) * f.halfW;
      const sy = Math.sign(sa) * Math.pow(Math.abs(sa), 0.72) * f.halfT;
      const vx = f.p.x + f.b.x * sx + f.n.x * sy;
      const vy = f.p.y + f.b.y * sx + f.n.y * sy;
      const vz = f.p.z + f.b.z * sx + f.n.z * sy;
      positions.push(vx, vy, vz);
      uvs.push(u, j / ringPts);
    }
  }
  for (let i = 0; i < segs - 1; i++) {
    const r0 = i * ringPts;
    const r1 = (i + 1) * ringPts;
    for (let j = 0; j < ringPts; j++) {
      const jn = (j + 1) % ringPts;
      indices.push(r0 + j, r1 + j, r1 + jn);
      indices.push(r0 + j, r1 + jn, r0 + jn);
    }
  }
  // Endcaps (start & end) so the cloth ribbon is completely solid 360°
  const startCenterIdx = positions.length / 3;
  positions.push(frames[0]!.p.x, frames[0]!.p.y, frames[0]!.p.z);
  uvs.push(0, 0.5);
  for (let j = 0; j < ringPts; j++) {
    const jn = (j + 1) % ringPts;
    indices.push(startCenterIdx, jn, j);
  }
  const endCenterIdx = positions.length / 3;
  const lastRing = (segs - 1) * ringPts;
  positions.push(frames[segs - 1]!.p.x, frames[segs - 1]!.p.y, frames[segs - 1]!.p.z);
  uvs.push(1, 0.5);
  for (let j = 0; j < ringPts; j++) {
    const jn = (j + 1) % ringPts;
    indices.push(endCenterIdx, lastRing + j, lastRing + jn);
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

interface SnowmanScarfCache {
  /** Single continuous cloth ribbon (snug tilted neck wrap -> smooth front-right overlap fold -> contoured draped tail) */
  continuous: THREE.BufferGeometry;
  /** Alias kept for geometry inspection */
  collar: THREE.BufferGeometry;
  tail: THREE.BufferGeometry;
  fringeRoots: [number, number, number][];
}
let snowmanScarfCache: SnowmanScarfCache | null = null;
/**
 * Single continuous flat knit cloth scarf hugging the snowman's exact neck/head/torso curvature (Stage 8-1-2):
 * - Snug tilted flat cloth collar (no 8cm neck air gap, no torus tube look)
 * - Smoothly overlaps at front-right and bends continuously downward into the draped tail (ZERO disconnection!)
 * - Contoured over the plump lower snowball with zero head/torso penetration
 * - 5 small fringe tassel roots attached directly to the bottom hem.
 */
export function getSnowmanScarfGeos(): SnowmanScarfCache {
  if (snowmanScarfCache) return snowmanScarfCache;

  const snowmanSurfaceR = (y: number) => {
    const dyL = (y - 0.34) / (0.40 * 0.94);
    const rL = Math.abs(dyL) < 1 ? 0.40 * Math.sqrt(1 - dyL * dyL) : 0;
    const dyH = (y - 0.86) / (0.27 * 0.96);
    const rH = Math.abs(dyH) < 1 ? 0.27 * Math.sqrt(1 - dyH * dyH) : 0;
    return Math.max(rL, rH);
  };

  // Given a ribbon center radius r, height y, radial dir, band axis b, halfW, halfT,
  // nudge r outward just enough so every point on the inner face clears both snowballs by >= margin
  const ensureClearR = (
    y: number,
    rBase: number,
    bY: number,
    bRad: number,
    halfW: number,
    halfT: number,
    margin: number,
  ) => {
    let r = rBase;
    for (const s of [-1, -0.5, 0, 0.5, 1]) {
      const sampleY = y + bY * halfW * s;
      const surf = snowmanSurfaceR(sampleY);
      const req = surf + halfT + margin - bRad * halfW * s;
      if (req > r) r = req;
    }
    return r;
  };

  const frames: { p: THREE.Vector3; n: THREE.Vector3; b: THREE.Vector3; halfW: number; halfT: number }[] = [];

  // Phase 1: Snug tilted neck wrap (385° around neck, starting tucked at front-right a=0.42, overlapping cleanly at a=0.58)
  const cSteps = 44;
  const startA = 0.42;
  const endA = Math.PI * 2 + 0.58;
  const collarHalfW = 0.044;
  const collarHalfT = 0.011;
  // Tilted band axis follows the neck/upper-shoulder contour (inward at top, slightly outward at bottom) -> eliminates inner white gap!
  const tiltRad = -0.34;
  const tiltY = Math.sqrt(1 - tiltRad * tiltRad);

  let lastCollarA = endA;
  let lastCollarY = 0.652;
  let lastCollarR = 0.26;
  for (let i = 0; i <= cSteps; i++) {
    const t = i / cSteps;
    const a = startA + t * (endA - startA);
    const y = 0.660 - t * 0.014 + Math.sin(t * Math.PI * 2) * 0.005;
    const overlapBoost = t > 0.78 ? Math.pow((t - 0.78) / 0.22, 1.35) * 0.024 : 0;
    const r = ensureClearR(y, 0.236, tiltY, tiltRad, collarHalfW, collarHalfT, 0.007) + overlapBoost;
    const radial = new THREE.Vector3(Math.sin(a), 0, Math.cos(a)).normalize();
    const b = new THREE.Vector3(radial.x * tiltRad, tiltY, radial.z * tiltRad).normalize();
    const n = new THREE.Vector3(radial.x * tiltY, -tiltRad, radial.z * tiltY).normalize();
    frames.push({
      p: new THREE.Vector3(radial.x * r, y, radial.z * r),
      n,
      b,
      halfW: collarHalfW,
      halfT: collarHalfT,
    });
    lastCollarA = a;
    lastCollarY = y;
    lastCollarR = r;
  }

  // Phase 2 + 3: Smooth continuous bend from the exact overlap endpoint down into the contoured draped tail
  const tSteps = 26;
  const tailHalfT = 0.010;
  for (let i = 1; i <= tSteps; i++) {
    const t = i / tSteps;
    // Smooth ease-out bend (first ~28% smoothly transitions ribbon orientation from tilted-neck to draped-vertical)
    const bend = Math.min(1, t / 0.28);
    const smoothBend = bend * bend * (3 - 2 * bend);
    const y = lastCollarY - Math.pow(t, 1.08) * 0.325;
    const az = lastCollarA - t * 0.14 + Math.sin(t * Math.PI) * 0.05;
    const radial = new THREE.Vector3(Math.sin(az), 0, Math.cos(az)).normalize();
    const tang = new THREE.Vector3(Math.cos(az), 0, -Math.sin(az)).normalize();
    const bNeck = new THREE.Vector3(radial.x * tiltRad, tiltY, radial.z * tiltRad).normalize();
    // Smoothly rotate width axis b from bNeck -> tang so cloth folds naturally downward with zero seam!
    const b = bNeck.clone().lerp(tang, smoothBend).normalize();
    const n = radial.clone().add(new THREE.Vector3(0, 0.16 * (1 - t), 0)).normalize();
    const halfW = collarHalfW + t * 0.012;
    const flare = Math.pow(t, 2.3) * 0.032;
    const minR = ensureClearR(y, 0.24, b.y, b.dot(radial), halfW, tailHalfT, 0.014) + flare;
    const r = Math.max(minR, lastCollarR * (1 - smoothBend) + minR * smoothBend);
    frames.push({
      p: new THREE.Vector3(Math.sin(az) * r, y, Math.cos(az) * r),
      n,
      b,
      halfW,
      halfT: tailHalfT,
    });
  }

  const continuous = buildClothRibbonGeo(frames);
  const endFrame = frames[frames.length - 1]!;
  const fringeRoots: [number, number, number][] = [];
  for (let i = 0; i < 5; i++) {
    const frac = (i / 4) * 2 - 1;
    const offset = frac * (endFrame.halfW * 0.84);
    fringeRoots.push([
      endFrame.p.x + endFrame.b.x * offset,
      endFrame.p.y - 0.010,
      endFrame.p.z + endFrame.b.z * offset,
    ]);
  }

  snowmanScarfCache = { continuous, collar: continuous, tail: continuous, fringeRoots };
  return snowmanScarfCache;
}

/* ---------- Organic Multi-Lobe Snow Drift Geometry (around snowman, Stage 8-1-2) ---------- */
const snowDriftGeoCache: (THREE.BufferGeometry | null)[] = [null, null, null];
/**
 * Sculpted wide, low, organically undulating snowdrift mound with soft vertex-color shading
 * (snow white crest -> subtle pale gray-blue hollows/rim) and edges seated below y=0 (zero floating/Z-fighting).
 */
export function getSnowDriftGeo(variant: 0 | 1 | 2): THREE.BufferGeometry {
  if (snowDriftGeoCache[variant]) return snowDriftGeoCache[variant]!;
  const rings = 9;
  const segs = 28;
  const p1 = variant * 1.3 + 0.4;
  const p2 = variant * 2.1 - 0.7;
  const p3 = variant * 0.9 + 1.2;
  const offX = (variant - 1) * 0.16;
  const offZ = (variant === 1 ? 0.14 : -0.10);

  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const crestCol = new THREE.Color("#F7F5EF");
  const shadeCol = new THREE.Color("#DCE7F2");
  const tmpCol = new THREE.Color();

  // Center vertex
  positions.push(offX, 1.0, offZ);
  colors.push(crestCol.r, crestCol.g, crestCol.b);

  for (let r = 1; r <= rings; r++) {
    const u = r / rings; // 0..1 radial fraction
    for (let s = 0; s < segs; s++) {
      const a = (s / segs) * Math.PI * 2;
      const wob = 1 + 0.16 * Math.sin(2 * a + p1) + 0.10 * Math.cos(3 * a + p2) + 0.05 * Math.sin(5 * a + p3);
      const rad = u * wob;
      const x = Math.cos(a) * rad + offX * (1 - u);
      const z = Math.sin(a) * rad + offZ * (1 - u);
      // Smooth dome profile tapering gently below y=0 at outer rim so edges merge seamlessly into snow ground
      const baseH = Math.pow(Math.max(0, 1 - u * u), 1.45);
      const ripple = (1 - u) * u * 0.24 * Math.sin(3 * a + p2) * Math.cos(2 * a - p1);
      const y = baseH + ripple - 0.18 * Math.pow(u, 2.2);
      positions.push(x, y, z);

      // Subtle cool-blue shadow toward low hollows and outer edge
      const shadeT = Math.min(1, Math.max(0, 1 - baseH * 1.05 + (ripple < 0 ? 0.14 : 0)));
      tmpCol.copy(crestCol).lerp(shadeCol, shadeT * 0.72);
      colors.push(tmpCol.r, tmpCol.g, tmpCol.b);
    }
  }

  // Center fan
  for (let s = 0; s < segs; s++) {
    const sn = (s + 1) % segs;
    indices.push(0, 1 + sn, 1 + s);
  }
  // Ring quads
  for (let r = 1; r < rings; r++) {
    const r0 = 1 + (r - 1) * segs;
    const r1 = 1 + r * segs;
    for (let s = 0; s < segs; s++) {
      const sn = (s + 1) % segs;
      indices.push(r0 + s, r0 + sn, r1 + sn);
      indices.push(r0 + s, r1 + sn, r1 + s);
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  snowDriftGeoCache[variant] = g;
  return g;
}

/* ---------- Dedicated Chimney Smoke Texture & Component (Stage 8-1-2, isolated from campfire) ---------- */
let chimneySmokeTexCache: THREE.CanvasTexture | null = null;
/** Soft multi-lobe puffy smoke cloud alpha texture (no hard edge or dark outline). */
function getChimneySmokeTex(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  if (chimneySmokeTexCache) return chimneySmokeTexCache;
  const S = 128;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d");
  if (!g) return null;
  g.clearRect(0, 0, S, S);
  const puffs: [number, number, number, number][] = [
    [64, 64, 48, 0.92],
    [48, 58, 34, 0.65],
    [80, 62, 32, 0.62],
    [62, 48, 30, 0.58],
    [66, 76, 30, 0.52],
  ];
  for (const [px, py, r, a] of puffs) {
    const grd = g.createRadialGradient(px, py, 0, px, py, r);
    grd.addColorStop(0, `rgba(255,255,255,${a})`);
    grd.addColorStop(0.5, `rgba(255,255,255,${a * 0.58})`);
    grd.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grd;
    g.beginPath();
    g.arc(px, py, r, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  chimneySmokeTexCache = t;
  return t;
}

/** Exported configuration for WinterCabin chimney smoke so tests can verify position, contrast & visibility. */
export const CHIMNEY_SMOKE_CONFIG = {
  localMouthPos: [0.56, 2.36, -0.35] as [number, number, number],
  count: 11,
  color: "#9AA6B8",
  riseHeight: 2.65,
  speed: 0.17,
  baseScale: 0.30,
  growScale: 0.88,
  maxOpacity: 0.68,
  windX: 0.95,
  windZ: -0.42,
} as const;

function ChimneySmoke({ still }: { still: boolean }) {
  const tex = getChimneySmokeTex();
  const cfg = CHIMNEY_SMOKE_CONFIG;
  const smokeRefs = useRef<(THREE.Sprite | null)[]>([]);
  const seeds = useMemo(
    () =>
      Array.from({ length: cfg.count }, (_, i) => ({
        phase: i / cfg.count,
        driftX: ((i % 3) - 1) * 0.11,
        driftZ: (((i + 1) % 3) - 1) * 0.09,
      })),
    [cfg.count],
  );

  // Compute plume position, scale & opacity for a normalized life in [0, 1)
  const evalPuff = (life: number, i: number, t: number, s: { driftX: number; driftZ: number }) => {
    const windCurve = Math.pow(life, 1.35);
    const x = cfg.windX * windCurve + s.driftX * life + Math.sin(t * 1.15 + i * 1.3) * 0.08 * life;
    const y = life * cfg.riseHeight;
    const z = cfg.windZ * windCurve + s.driftZ * life + Math.cos(t * 0.95 + i * 1.1) * 0.07 * life;
    const sc = cfg.baseScale + Math.pow(life, 0.85) * cfg.growScale;
    // Crisp & clearly visible near chimney mouth (life ~0.08..0.28), then fades softly to 0 as it rises
    const fadeIn = Math.min(1, life / 0.10);
    const fadeOut = Math.pow(Math.max(0, 1 - life), 1.35);
    const opacity = fadeIn * fadeOut * cfg.maxOpacity;
    return { x, y, z, sc, opacity };
  };

  useFrame((state) => {
    if (still) return;
    const t = state.clock.elapsedTime;
    seeds.forEach((s, i) => {
      const sp = smokeRefs.current[i];
      if (!sp) return;
      const life = (t * cfg.speed + s.phase) % 1;
      const { x, y, z, sc, opacity } = evalPuff(life, i, t, s);
      sp.position.set(x, y, z);
      sp.scale.set(sc, sc, 1);
      (sp.material as THREE.SpriteMaterial).opacity = opacity;
    });
  });

  return (
    <group position={cfg.localMouthPos}>
      {seeds.map((s, i) => {
        // Static reduced-motion plume distributes puffs from 0.08..0.92 so smoke remains clearly visible when still=true
        const initLife = 0.08 + s.phase * 0.84;
        const { x, y, z, sc, opacity } = evalPuff(initLife, i, 0, s);
        return (
          <sprite
            key={i}
            ref={(r) => { smokeRefs.current[i] = r; }}
            position={[x, y, z]}
            scale={[sc, sc, 1]}
            raycast={noRay}
            renderOrder={2}
          >
            <spriteMaterial
              map={tex}
              color={cfg.color}
              transparent
              opacity={opacity}
              depthWrite={false}
              depthTest
            />
          </sprite>
        );
      })}
    </group>
  );
}

/* ---------- 1. Frozen Pond (upper-left, static reflective ice + snowy rim banks) ---------- */
export function FrozenPond({
  position,
  rx,
  rz,
}: {
  position: [number, number, number];
  rx: number;
  rz: number;
}) {
  const geo = getPondGeo();
  const iceTex = getFrozenIceTex();
  const snowBanks = useMemo(() => {
    const out: [number, number, number, number][] = [];
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const wob = 1 + 0.14 * Math.sin(2 * a + 0.5) + 0.08 * Math.cos(3 * a - 0.7);
      const bx = Math.cos(a) * rx * wob * 1.02;
      const bz = -Math.sin(a) * rz * wob * 1.02;
      out.push([bx, bz, 0.34 + (i % 3) * 0.08, 0.11 + (i % 2) * 0.04]);
    }
    return out;
  }, [rx, rz]);

  return (
    <group position={position}>
      {/* Static ice-blue frozen surface cleanly above snow ground (no wave animation, no Z-fighting) */}
      <mesh geometry={geo} position={[0, 0.012, 0]} scale={[rx, 1, rz]} raycast={noRay} receiveShadow>
        <meshStandardMaterial
          color="#ffffff"
          {...(iceTex ? { map: iceTex } : { color: "#C5DEEF" })}
          roughness={0.22}
          metalness={0.18}
        />
      </mesh>
      {/* Natural soft snow banks tucked around the pond rim */}
      {snowBanks.map(([bx, bz, sr, sh], i) => (
        <mesh key={i} position={[bx, sh * 0.35, bz]} scale={[sr, sh, sr * 0.85]} raycast={noRay}>
          <sphereGeometry args={[1, 12, 8]} />
          <meshStandardMaterial color="#F7F5EF" roughness={0.94} />
        </mesh>
      ))}
    </group>
  );
}

/* ---------- 2. Traditional Wooden Sled (beside frozen pond, all parts geometrically connected) ---------- */
export function WoodenSled({ position, rotY = 0 }: { position: [number, number, number]; rotY?: number }) {
  const runnerGeo = getSledRunnerGeo();
  const wood = "#B98A5F";
  const woodDark = "#8E6542";
  return (
    <group position={position} rotation={[0, rotY, 0]}>
      {/* Two curved runners */}
      {[-0.22, 0.22].map((z) => (
        <mesh key={z} geometry={runnerGeo} position={[0, 0, z]} raycast={noRay} castShadow>
          <meshStandardMaterial color={woodDark} roughness={0.86} />
        </mesh>
      ))}
      {/* 4 vertical stanchions connecting runners cleanly to the crossbars */}
      {([-0.34, 0.24] as const).map((x) =>
        ([-0.22, 0.22] as const).map((z) => (
          <mesh key={`${x}-${z}`} position={[x, 0.11, z]} raycast={noRay}>
            <cylinderGeometry args={[0.02, 0.022, 0.18, 8]} />
            <meshStandardMaterial color={woodDark} roughness={0.86} />
          </mesh>
        )),
      )}
      {/* 2 transverse crossbars + front curved handlebar connecting runner tips */}
      {[-0.34, 0.24].map((x) => (
        <mesh key={x} position={[x, 0.195, 0]} raycast={noRay}>
          <boxGeometry args={[0.045, 0.028, 0.48]} />
          <meshStandardMaterial color={woodDark} roughness={0.86} />
        </mesh>
      ))}
      <mesh position={[0.50, 0.27, 0]} rotation={[Math.PI / 2, 0, 0]} raycast={noRay}>
        <cylinderGeometry args={[0.015, 0.015, 0.46, 8]} />
        <meshStandardMaterial color={woodDark} roughness={0.86} />
      </mesh>
      {/* 5 warm wooden seat slats resting solidly on the crossbars */}
      {[-0.18, -0.09, 0, 0.09, 0.18].map((z) => (
        <mesh key={z} position={[-0.04, 0.218, z]} raycast={noRay} castShadow>
          <boxGeometry args={[0.82, 0.024, 0.072]} />
          <meshStandardMaterial color={wood} roughness={0.84} />
        </mesh>
      ))}
    </group>
  );
}

/* ---------- 3. Cozy Snow-Roofed Winter Cabin (upper-right, 360° solid finished + chimney smoke) ---------- */
export function WinterCabin({
  position,
  rotY = 0,
  still = false,
}: {
  position: [number, number, number];
  rotY?: number;
  still?: boolean;
}) {
  const gableGeo = getCabinGableGeo();
  const wallWood = "#A87C54";
  const darkWood = "#7B563A";
  const snow = "#F7F5EF";
  const glow = "#FFE394";
  return (
    <group position={position} rotation={[0, rotY, 0]}>
      {/* Stone foundation plinth firmly seated below groundY */}
      <mesh position={[0, 0.06, 0]} raycast={noRay}>
        <boxGeometry args={[2.12, 0.18, 1.82]} />
        <meshStandardMaterial color="#8E94A0" roughness={0.94} />
      </mesh>
      {/* Warm wooden cabin walls (solid 360°) */}
      <mesh position={[0, 0.72, 0]} raycast={noRay} castShadow>
        <boxGeometry args={[1.96, 1.18, 1.66]} />
        <meshStandardMaterial color={wallWood} roughness={0.88} />
      </mesh>
      {/* Corner log trim pillars */}
      {([-0.98, 0.98] as const).map((x) =>
        ([-0.83, 0.83] as const).map((z) => (
          <mesh key={`${x}-${z}`} position={[x, 0.72, z]} raycast={noRay}>
            <cylinderGeometry args={[0.065, 0.065, 1.2, 10]} />
            <meshStandardMaterial color={darkWood} roughness={0.88} />
          </mesh>
        )),
      )}
      {/* Solid extruded triangular gable prism (flush with front/back walls, tucked strictly inside roof slopes) */}
      <mesh geometry={gableGeo} raycast={noRay} castShadow>
        <meshStandardMaterial color={wallWood} roughness={0.88} />
      </mesh>
      {/* Pitched wooden roof slopes + thick rounded white snow blanket cleanly proud on top */}
      {([-1, 1] as const).map((side) => (
        <group key={side} position={[side * 0.62, 1.56, 0]} rotation={[0, 0, -side * 0.62]}>
          <mesh raycast={noRay} castShadow>
            <boxGeometry args={[1.48, 0.08, 2.02]} />
            <meshStandardMaterial color={darkWood} roughness={0.88} />
          </mesh>
          {/* Snow blanket cleanly above roof boards (no Z-fighting) */}
          <mesh position={[0, 0.075, 0]} raycast={noRay}>
            <boxGeometry args={[1.50, 0.09, 2.04]} />
            <meshStandardMaterial color={snow} roughness={0.94} />
          </mesh>
        </group>
      ))}
      {/* Rounded snow ridge cap along roof peak */}
      <mesh position={[0, 2.02, 0]} rotation={[Math.PI / 2, 0, 0]} raycast={noRay}>
        <capsuleGeometry args={[0.10, 1.90, 6, 12]} />
        <meshStandardMaterial color={snow} roughness={0.94} />
      </mesh>
      {/* Chimney with snow rim, dark recessed flue & softly rising wind-drifted smoke */}
      <mesh position={[0.56, 1.96, -0.35]} raycast={noRay}>
        <boxGeometry args={[0.30, 0.64, 0.30]} />
        <meshStandardMaterial color="#8A6958" roughness={0.92} />
      </mesh>
      <mesh position={[0.56, 2.30, -0.35]} raycast={noRay}>
        <boxGeometry args={[0.35, 0.08, 0.35]} />
        <meshStandardMaterial color={snow} roughness={0.94} />
      </mesh>
      <mesh position={[0.56, 2.345, -0.35]} raycast={noRay}>
        <boxGeometry args={[0.19, 0.01, 0.19]} />
        <meshStandardMaterial color="#3D3735" roughness={0.96} />
      </mesh>
      <ChimneySmoke still={still} />
      {/* Cute wooden front door (+z) */}
      <mesh position={[-0.36, 0.54, 0.845]} raycast={noRay}>
        <boxGeometry args={[0.48, 0.82, 0.04]} />
        <meshStandardMaterial color={darkWood} roughness={0.86} />
      </mesh>
      <mesh position={[-0.20, 0.52, 0.88]} raycast={noRay}>
        <sphereGeometry args={[0.032, 8, 8]} />
        <meshStandardMaterial color="#E6BD5A" roughness={0.5} />
      </mesh>
      {/* Warm glowing yellow windows (front, left, right & back for 360° charm — emissive only, no room light bleed) */}
      {[
        { p: [0.42, 0.72, 0.845] as [number, number, number], r: [0, 0, 0] as [number, number, number] },
        { p: [0.995, 0.72, 0] as [number, number, number], r: [0, Math.PI / 2, 0] as [number, number, number] },
        { p: [-0.995, 0.72, 0] as [number, number, number], r: [0, -Math.PI / 2, 0] as [number, number, number] },
        { p: [0, 0.72, -0.845] as [number, number, number], r: [0, Math.PI, 0] as [number, number, number] },
      ].map((w, i) => (
        <group key={i} position={w.p} rotation={w.r}>
          <mesh raycast={noRay}>
            <boxGeometry args={[0.44, 0.44, 0.035]} />
            <meshStandardMaterial color={darkWood} roughness={0.86} />
          </mesh>
          <mesh position={[0, 0, 0.022]} raycast={noRay}>
            <planeGeometry args={[0.34, 0.34]} />
            <meshStandardMaterial color={glow} emissive="#FFD26A" emissiveIntensity={0.75} roughness={0.5} />
          </mesh>
          {/* Window cross mullions */}
          <mesh position={[0, 0, 0.028]} raycast={noRay}><boxGeometry args={[0.34, 0.028, 0.014]} /><meshStandardMaterial color={darkWood} roughness={0.86} /></mesh>
          <mesh position={[0, 0, 0.028]} raycast={noRay}><boxGeometry args={[0.028, 0.34, 0.014]} /><meshStandardMaterial color={darkWood} roughness={0.86} /></mesh>
        </group>
      ))}
    </group>
  );
}

/* ---------- 4. Campfire & Rest Area (curved flame, soft rising smoke, embers, 2 benches, log pile) ---------- */
export function CampfireArea({
  position,
  benches,
  firewoodPile,
  groundY,
  still,
  dotTex,
}: {
  position: [number, number, number];
  benches: { x: number; z: number; rotY: number }[];
  firewoodPile: { x: number; z: number; rotY: number };
  groundY: number;
  still: boolean;
  dotTex: THREE.Texture | null;
}) {
  const flameGeo = getFlameGeo();
  const outerFlameRef = useRef<THREE.Mesh>(null);
  const midFlameRef = useRef<THREE.Mesh>(null);
  const innerFlameRef = useRef<THREE.Mesh>(null);
  const lightRef = useRef<THREE.PointLight>(null);
  const smokeRefs = useRef<(THREE.Sprite | null)[]>([]);
  const emberRefs = useRef<(THREE.Mesh | null)[]>([]);

  const smokeSeeds = useMemo(
    () => Array.from({ length: 7 }, (_, i) => ({ phase: (i / 7) * 1.0, driftX: ((i % 3) - 1) * 0.14, driftZ: (((i + 1) % 3) - 1) * 0.12 })),
    [],
  );
  const emberSeeds = useMemo(
    () => Array.from({ length: 8 }, (_, i) => ({ phase: i / 8, ang: i * 1.9, rad: 0.08 + (i % 3) * 0.05 })),
    [],
  );

  useFrame((state) => {
    if (still) return;
    const t = state.clock.elapsedTime;
    // Gentle organic flame sway & stretch
    if (outerFlameRef.current) {
      outerFlameRef.current.scale.set(1 + Math.sin(t * 7.2) * 0.08, 1 + Math.sin(t * 9.5) * 0.14, 1 + Math.cos(t * 6.8) * 0.08);
      outerFlameRef.current.rotation.z = Math.sin(t * 5.2) * 0.10;
    }
    if (midFlameRef.current) {
      midFlameRef.current.scale.set(0.76 + Math.cos(t * 8.4) * 0.06, 0.82 + Math.cos(t * 10.2) * 0.12, 0.76);
      midFlameRef.current.rotation.z = Math.cos(t * 6.1) * 0.12;
    }
    if (innerFlameRef.current) {
      innerFlameRef.current.scale.set(0.46, 0.56 + Math.sin(t * 11.4) * 0.10, 0.46);
    }
    if (lightRef.current) {
      lightRef.current.intensity = 0.42 + Math.sin(t * 8.0) * 0.08;
    }
    // Soft translucent rising smoke puffs expanding & fading out naturally
    smokeSeeds.forEach((s, i) => {
      const sp = smokeRefs.current[i];
      if (!sp) return;
      const life = (t * 0.24 + s.phase) % 1;
      sp.position.set(
        s.driftX * life + Math.sin(t * 1.2 + i) * 0.06 * life,
        0.48 + life * 1.45,
        s.driftZ * life + Math.cos(t * 1.0 + i) * 0.05 * life,
      );
      const sc = 0.24 + life * 0.55;
      sp.scale.set(sc, sc, 1);
      (sp.material as THREE.SpriteMaterial).opacity = Math.sin(life * Math.PI) * 0.28 * (1 - life * 0.4);
    });
    // Tiny warm rising embers
    emberSeeds.forEach((em, i) => {
      const m = emberRefs.current[i];
      if (!m) return;
      const life = (t * 0.55 + em.phase) % 1;
      m.position.set(
        Math.cos(em.ang + t * 1.4) * em.rad * (1 + life),
        0.32 + life * 1.05,
        Math.sin(em.ang + t * 1.2) * em.rad * (1 + life),
      );
      const sc = Math.max(0.01, (1 - life) * 0.026);
      m.scale.set(sc, sc, sc);
    });
  });

  const ringStones = useMemo(
    () =>
      Array.from({ length: 9 }, (_, i) => {
        const a = (i / 9) * Math.PI * 2;
        return { x: Math.cos(a) * 0.44, z: Math.sin(a) * 0.44, ry: a + 0.4, sc: 0.11 + (i % 3) * 0.018 };
      }),
    [],
  );

  return (
    <group>
      {/* Campfire center */}
      <group position={position}>
        {/* Ring of irregular gray stones */}
        {ringStones.map((st, i) => (
          <mesh key={i} position={[st.x, st.sc * 0.55, st.z]} rotation={[0, st.ry, 0]} scale={[st.sc * 1.2, st.sc * 0.8, st.sc]} raycast={noRay}>
            <sphereGeometry args={[1, 10, 8]} />
            <meshStandardMaterial color={i % 2 === 0 ? "#8C919B" : "#7D838E"} roughness={0.94} />
          </mesh>
        ))}
        {/* Crossed firewood logs */}
        {[0, 0.9, 1.9, 2.7].map((ry, i) => (
          <mesh key={i} position={[Math.cos(ry) * 0.04, 0.10 + (i % 2) * 0.04, Math.sin(ry) * 0.04]} rotation={[0.42, ry, 0.25]} raycast={noRay}>
            <cylinderGeometry args={[0.042, 0.048, 0.56, 8]} />
            <meshStandardMaterial color={i % 2 === 0 ? "#7B5336" : "#69452C"} roughness={0.92} />
          </mesh>
        ))}
        {/* 3 layered curved flame silhouettes (outer orange, mid gold, inner bright yellow) */}
        <mesh ref={outerFlameRef} geometry={flameGeo} position={[0, 0.10, 0]} raycast={noRay}>
          <meshBasicMaterial color="#F27D35" transparent opacity={0.9} depthWrite={false} />
        </mesh>
        <mesh ref={midFlameRef} geometry={flameGeo} position={[0.02, 0.11, 0.01]} scale={[0.76, 0.82, 0.76]} raycast={noRay}>
          <meshBasicMaterial color="#F8BC4C" transparent opacity={0.92} depthWrite={false} />
        </mesh>
        <mesh ref={innerFlameRef} geometry={flameGeo} position={[-0.01, 0.12, -0.01]} scale={[0.46, 0.56, 0.46]} raycast={noRay}>
          <meshBasicMaterial color="#FFF1AC" transparent opacity={0.95} depthWrite={false} />
        </mesh>
        {/* Soft rising smoke sprites */}
        {smokeSeeds.map((_, i) => (
          <sprite key={i} ref={(r) => { smokeRefs.current[i] = r; }} position={[0, 0.6 + i * 0.18, 0]} scale={[0.32, 0.32, 1]} raycast={noRay}>
            <spriteMaterial map={dotTex} color="#D6DBE2" transparent opacity={0.18} depthWrite={false} />
          </sprite>
        ))}
        {/* Tiny glowing embers */}
        {emberSeeds.map((_, i) => (
          <mesh key={i} ref={(r) => { emberRefs.current[i] = r; }} position={[0, 0.45, 0]} scale={[0.02, 0.02, 0.02]} raycast={noRay}>
            <sphereGeometry args={[1, 6, 6]} />
            <meshBasicMaterial color="#FFD66B" />
          </mesh>
        ))}
        {/* Strictly local warm firelight bounce onto surrounding snow (cannot affect indoor room > 5m away) */}
        <pointLight ref={lightRef} position={[0, 0.45, 0]} color="#FFBE6B" intensity={0.42} distance={4.2} decay={2} />
      </group>

      {/* 2 small rustic wooden benches facing the campfire */}
      {benches.map((b, i) => (
        <group key={i} position={[b.x, groundY, b.z]} rotation={[0, b.rotY, 0]}>
          <mesh position={[0, 0.28, 0]} raycast={noRay} castShadow>
            <boxGeometry args={[0.92, 0.07, 0.30]} />
            <meshStandardMaterial color="#B58962" roughness={0.86} />
          </mesh>
          {[-0.32, 0.32].map((lx) => (
            <mesh key={lx} position={[lx, 0.13, 0]} raycast={noRay}>
              <cylinderGeometry args={[0.055, 0.06, 0.28, 10]} />
              <meshStandardMaterial color="#8A6141" roughness={0.88} />
            </mesh>
          ))}
        </group>
      ))}

      {/* Small stacked firewood log pile */}
      <group position={[firewoodPile.x, groundY, firewoodPile.z]} rotation={[0, firewoodPile.rotY, 0]}>
        {[
          [-0.14, 0.05, 0], [0, 0.05, 0], [0.14, 0.05, 0],
          [-0.07, 0.14, 0], [0.07, 0.14, 0],
          [0, 0.23, 0],
        ].map(([lx, ly, lz], i) => (
          <mesh key={i} position={[lx!, ly!, lz!]} rotation={[Math.PI / 2, 0, 0]} raycast={noRay}>
            <cylinderGeometry args={[0.055, 0.058, 0.44, 8]} />
            <meshStandardMaterial color={i % 2 === 0 ? "#8E6343" : "#A17452"} roughness={0.9} />
          </mesh>
        ))}
      </group>
    </group>
  );
}

/* ---------- 5. Independent Christmas Tree + 4 Gift Boxes Group (easy to relocate) ---------- */
export function ChristmasTreeGroup({
  position,
  rotY = 0,
  still,
}: {
  position: [number, number, number];
  rotY?: number;
  still: boolean;
}) {
  const starGeo = getStarGeo();
  const bulbRefs = useRef<(THREE.MeshStandardMaterial | null)[]>([]);

  const ornaments = useMemo(() => {
    const cols = ["#E6BD5A", "#DCE0E8", "#9ECAE8"];
    const items: [number, number, number, string][] = [];
    const rings: [number, number, number][] = [
      [0.86, 0.72, 6],
      [1.38, 0.56, 5],
      [1.86, 0.39, 4],
    ];
    let idx = 0;
    for (const [y, r, n] of rings) {
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + y;
        items.push([Math.cos(a) * r, y, Math.sin(a) * r, cols[idx++ % cols.length]!]);
      }
    }
    return items;
  }, []);

  const bulbs = useMemo(() => {
    const items: [number, number, number, number][] = [];
    for (let i = 0; i < 12; i++) {
      const frac = i / 12;
      const y = 0.76 + frac * 1.48;
      const r = 0.78 * (1 - frac * 0.68);
      const a = frac * Math.PI * 6;
      items.push([Math.cos(a) * r, y, Math.sin(a) * r, i * 0.8]);
    }
    return items;
  }, []);

  useFrame((state) => {
    if (still) return;
    const t = state.clock.elapsedTime;
    bulbs.forEach((b, i) => {
      const mat = bulbRefs.current[i];
      if (mat) mat.emissiveIntensity = 0.55 + 0.45 * Math.sin(t * 2.6 + b[3]);
    });
  });

  const gifts: { p: [number, number, number]; s: [number, number, number]; ry: number; box: string; rib: string }[] = [
    { p: [0.58, 0.14, 0.46], s: [0.30, 0.28, 0.30], ry: 0.3, box: "#C5DEEF", rib: "#E6BD5A" },
    { p: [-0.52, 0.12, 0.48], s: [0.26, 0.24, 0.26], ry: -0.4, box: "#F7F5EF", rib: "#9CAEC9" },
    { p: [0.16, 0.11, 0.68], s: [0.24, 0.22, 0.24], ry: 0.15, box: "#DCDDE3", rib: "#E6BD5A" },
    { p: [-0.28, 0.10, -0.58], s: [0.24, 0.20, 0.24], ry: 0.7, box: "#9CAEC9", rib: "#F7F5EF" },
  ];

  return (
    <group position={position} rotation={[0, rotY, 0]}>
      {/* Sturdy trunk */}
      <mesh position={[0, 0.34, 0]} raycast={noRay}>
        <cylinderGeometry args={[0.14, 0.18, 0.76, 12]} />
        <meshStandardMaterial color="#7D583D" roughness={0.9} />
      </mesh>
      {/* 4 stacked snow-dusted evergreen tiers */}
      {[
        [0.92, 0.98, 0.96],
        [1.44, 0.78, 0.88],
        [1.92, 0.58, 0.80],
        [2.34, 0.38, 0.66],
      ].map(([y, r, h], i) => (
        <group key={i} position={[0, y!, 0]}>
          <mesh raycast={noRay} castShadow>
            <coneGeometry args={[r!, h!, 14]} />
            <meshStandardMaterial color={i % 2 === 0 ? "#3B6A4D" : "#447657"} roughness={0.9} />
          </mesh>
          <mesh position={[0, h! * 0.22, 0]} raycast={noRay}>
            <coneGeometry args={[r! * 0.72, h! * 0.52, 14]} />
            <meshStandardMaterial color="#F7F5EF" roughness={0.94} />
          </mesh>
        </group>
      ))}
      {/* Golden star topper */}
      <mesh geometry={starGeo} position={[0, 2.74, 0]} raycast={noRay}>
        <meshStandardMaterial color="#F0C65A" emissive="#F5D37A" emissiveIntensity={0.35} roughness={0.55} />
      </mesh>
      {/* Gold, silver & ice-blue matte ornaments */}
      {ornaments.map(([ox, oy, oz, col], i) => (
        <mesh key={i} position={[ox, oy, oz]} raycast={noRay}>
          <sphereGeometry args={[0.068, 10, 8]} />
          <meshStandardMaterial color={col} roughness={0.5} metalness={0.2} />
        </mesh>
      ))}
      {/* Gently twinkling warm fairy bulbs */}
      {bulbs.map(([bx, by, bz], i) => (
        <mesh key={i} position={[bx, by, bz]} raycast={noRay}>
          <sphereGeometry args={[0.036, 8, 8]} />
          <meshStandardMaterial
            ref={(r) => { bulbRefs.current[i] = r; }}
            color="#FFF2BD"
            emissive="#FFE184"
            emissiveIntensity={0.75}
            roughness={0.4}
          />
        </mesh>
      ))}
      {/* 4 small winter-toned gift boxes seated cleanly on snow beneath the tree */}
      {gifts.map((gf, i) => (
        <group key={i} position={gf.p} rotation={[0, gf.ry, 0]}>
          <mesh raycast={noRay} castShadow>
            <boxGeometry args={gf.s} />
            <meshStandardMaterial color={gf.box} roughness={0.86} />
          </mesh>
          <mesh raycast={noRay}><boxGeometry args={[gf.s[0] + 0.012, gf.s[1] + 0.012, 0.045]} /><meshStandardMaterial color={gf.rib} roughness={0.78} /></mesh>
          <mesh raycast={noRay}><boxGeometry args={[0.045, gf.s[1] + 0.012, gf.s[2] + 0.012]} /><meshStandardMaterial color={gf.rib} roughness={0.78} /></mesh>
        </group>
      ))}
    </group>
  );
}

/* ---------- 6. Cute Winter Snowman (outer-left, continuous knit sky-blue cloth scarf with fringe) ---------- */
export function WinterSnowman({ position, rotY = 0 }: { position: [number, number, number]; rotY?: number }) {
  const scarf = getSnowmanScarfGeos();
  const knitTex = getScarfKnitTex();
  return (
    <group position={position} rotation={[0, rotY, 0]}>
      {/* Plump lower snowball */}
      <mesh position={[0, 0.34, 0]} scale={[1, 0.94, 1]} raycast={noRay} castShadow>
        <sphereGeometry args={[0.40, 18, 14]} />
        <meshStandardMaterial color="#F7F5EF" roughness={0.93} />
      </mesh>
      {/* Cute round head snowball */}
      <mesh position={[0, 0.86, 0]} scale={[1, 0.96, 1]} raycast={noRay} castShadow>
        <sphereGeometry args={[0.27, 18, 14]} />
        <meshStandardMaterial color="#F7F5EF" roughness={0.93} />
      </mesh>
      {/* Single continuous flat knit cloth scarf (snug neck wrap -> overlap fold -> contoured draped tail + 5 fringe tassels) */}
      <mesh geometry={scarf.continuous} raycast={noRay} castShadow>
        <meshStandardMaterial color="#ffffff" {...(knitTex ? { map: knitTex } : { color: "#9DC6E6" })} roughness={0.92} />
      </mesh>
      {scarf.fringeRoots.map(([fx, fy, fz], i) => (
        <mesh key={i} position={[fx, fy - 0.022, fz]} rotation={[0.14, 0, (i - 2) * 0.04]} raycast={noRay}>
          <cylinderGeometry args={[0.006, 0.0045, 0.048, 6]} />
          <meshStandardMaterial color="#8FBCE0" roughness={0.92} />
        </mesh>
      ))}
      {/* Cozy winter knit beanie hat + cream pom-pom */}
      <group position={[0, 1.07, -0.02]} rotation={[-0.14, 0, 0.12]}>
        <mesh raycast={noRay}>
          <sphereGeometry args={[0.24, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.58]} />
          <meshStandardMaterial color="#9CAEC9" roughness={0.9} />
        </mesh>
        <mesh position={[0, 0.01, 0]} rotation={[Math.PI / 2, 0, 0]} raycast={noRay}>
          <torusGeometry args={[0.232, 0.044, 10, 24]} />
          <meshStandardMaterial color="#F7F5EF" roughness={0.92} />
        </mesh>
        <mesh position={[0, 0.26, 0]} raycast={noRay}>
          <sphereGeometry args={[0.075, 12, 10]} />
          <meshStandardMaterial color="#F7F5EF" roughness={0.92} />
        </mesh>
      </group>
      {/* Carrot nose */}
      <mesh position={[0, 0.85, 0.30]} rotation={[Math.PI / 2, 0, 0]} raycast={noRay}>
        <coneGeometry args={[0.036, 0.16, 10]} />
        <meshStandardMaterial color="#E68A45" roughness={0.88} />
      </mesh>
      {/* Coal eyes & belly buttons */}
      {[-0.085, 0.085].map((ex) => (
        <mesh key={ex} position={[ex, 0.92, 0.24]} raycast={noRay}>
          <sphereGeometry args={[0.028, 8, 8]} />
          <meshStandardMaterial color="#424954" roughness={0.85} />
        </mesh>
      ))}
      {[0.48, 0.34, 0.21].map((by, i) => (
        <mesh key={i} position={[0, by, 0.375 - i * 0.01]} raycast={noRay}>
          <sphereGeometry args={[0.028, 8, 8]} />
          <meshStandardMaterial color="#4A5260" roughness={0.85} />
        </mesh>
      ))}
      {/* Twig arms */}
      {([-1, 1] as const).map((dir) => (
        <group key={dir} position={[dir * 0.34, 0.50, 0.04]} rotation={[0, 0, dir * -0.95]}>
          <mesh position={[0, 0.18, 0]} raycast={noRay}>
            <cylinderGeometry args={[0.016, 0.022, 0.42, 7]} />
            <meshStandardMaterial color="#7B563A" roughness={0.9} />
          </mesh>
          <mesh position={[dir * 0.06, 0.32, 0]} rotation={[0, 0, dir * -0.55]} raycast={noRay}>
            <cylinderGeometry args={[0.01, 0.013, 0.14, 6]} />
            <meshStandardMaterial color="#7B563A" roughness={0.9} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/** Exported snowfall speed bounds (m/s) after Stage 8-1-3 1.3x tuning (was [0.24, 0.50]). */
export const SNOWFALL_SPEED_RANGE = [0.31, 0.65] as const;

/* ---------- 7. Gentle Snowfall (single InstancedMesh, strictly outside room footprint) ---------- */
export function Snowfall({
  count,
  B,
  groundY,
  still,
}: {
  count: number;
  B: RoomBounds;
  groundY: number;
  still: boolean;
}) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const tmp = useMemo(() => new THREE.Object3D(), []);

  const data = useMemo(() => {
    const pos = new Float32Array(count * 3);
    const speed = new Float32Array(count);
    const phase = new Float32Array(count);
    const scale = new Float32Array(count);
    const placeOut = (i: number, yMin: number, yMax: number) => {
      let x = 0, z = 0;
      for (let k = 0; k < 10; k++) {
        x = B.minX - 7.5 + Math.random() * (B.maxX - B.minX + 15);
        z = B.minZ - 7.5 + Math.random() * (B.maxZ - B.minZ + 15);
        const inside = x > B.minX - 0.5 && x < B.maxX + 0.5 && z > B.minZ - 0.5 && z < B.maxZ + 0.5;
        if (!inside) break;
      }
      pos[i * 3] = x;
      pos[i * 3 + 1] = yMin + Math.random() * (yMax - yMin);
      pos[i * 3 + 2] = z;
    };
    const [minSpd, maxSpd] = SNOWFALL_SPEED_RANGE;
    for (let i = 0; i < count; i++) {
      placeOut(i, 0.4, 7.2);
      speed[i] = minSpd + Math.random() * (maxSpd - minSpd);
      phase[i] = Math.random() * 20;
      scale[i] = 0.045 + Math.random() * 0.045;
    }
    return { pos, speed, phase, scale, placeOut };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count, B.minX, B.maxX, B.minZ, B.maxZ]);

  useEffect(() => {
    const m = ref.current;
    if (!m) return;
    for (let i = 0; i < count; i++) {
      tmp.position.set(data.pos[i * 3]!, data.pos[i * 3 + 1]!, data.pos[i * 3 + 2]!);
      const sc = data.scale[i]!;
      tmp.scale.set(sc, sc, sc);
      tmp.updateMatrix();
      m.setMatrixAt(i, tmp.matrix);
    }
    m.instanceMatrix.needsUpdate = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, count]);

  useFrame((state, raw) => {
    const m = ref.current;
    if (still || !m) return;
    const dt = Math.min(raw, 0.05);
    const t = state.clock.elapsedTime;
    for (let i = 0; i < count; i++) {
      const j = i * 3;
      const ph = data.phase[i]!;
      data.pos[j] = data.pos[j]! + Math.sin(t * 0.55 + ph) * 0.22 * dt;
      data.pos[j + 1] = data.pos[j + 1]! - data.speed[i]! * dt;
      data.pos[j + 2] = data.pos[j + 2]! + Math.cos(t * 0.45 + ph) * 0.16 * dt;
      if (data.pos[j + 1]! < groundY + 0.08) data.placeOut(i, 6.2, 7.4);
      tmp.position.set(data.pos[j]!, data.pos[j + 1]!, data.pos[j + 2]!);
      const sc = data.scale[i]!;
      tmp.scale.set(sc, sc, sc);
      tmp.updateMatrix();
      m.setMatrixAt(i, tmp.matrix);
    }
    m.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh ref={ref} args={[undefined, undefined, count]} raycast={noRay} frustumCulled={false}>
      <sphereGeometry args={[1, 6, 6]} />
      <meshBasicMaterial color="#FFFFFF" transparent opacity={0.86} depthWrite={false} />
    </instancedMesh>
  );
}

/* ---------- 8. Fallen Wooden Branches (4~6 varied branches near conifer groves, Stage 8-1-1) ---------- */
export function FallenBranches({ branches, groundY }: { branches: FallenBranchSpec[]; groundY: number }) {
  return (
    <group>
      {branches.map((b, i) => {
        const halfL = b.length * 0.5;
        const y = groundY + b.radius * 0.72;
        return (
          <group key={i} position={[b.x, y, b.z]} rotation={[0, b.rotY, 0]}>
            {b.curved ? (
              <>
                {/* Two gently angled segments forming a natural slightly bent fallen branch */}
                <mesh position={[-halfL * 0.48, 0, 0]} rotation={[0, 0.14, Math.PI / 2]} raycast={noRay} castShadow>
                  <cylinderGeometry args={[b.radius * 0.88, b.radius * 1.05, halfL * 1.04, 8]} />
                  <meshStandardMaterial color={b.color} roughness={0.92} />
                </mesh>
                <mesh position={[halfL * 0.48, 0, 0.04]} rotation={[0, -0.18, Math.PI / 2]} raycast={noRay} castShadow>
                  <cylinderGeometry args={[b.radius * 0.62, b.radius * 0.88, halfL * 1.04, 8]} />
                  <meshStandardMaterial color={b.color} roughness={0.92} />
                </mesh>
              </>
            ) : (
              <mesh rotation={[0, 0, Math.PI / 2]} raycast={noRay} castShadow>
                <cylinderGeometry args={[b.radius * 0.65, b.radius * 1.05, b.length, 8]} />
                <meshStandardMaterial color={b.color} roughness={0.92} />
              </mesh>
            )}
            {/* Optional Y-forked twig shooting off smoothly */}
            {b.forked && (
              <mesh position={[halfL * 0.16, 0.005, 0.10]} rotation={[0, -0.58, Math.PI / 2]} raycast={noRay}>
                <cylinderGeometry args={[b.radius * 0.42, b.radius * 0.68, b.length * 0.34, 7]} />
                <meshStandardMaterial color={b.color} roughness={0.92} />
              </mesh>
            )}
            {/* Light snow dusting resting cleanly along the upper surface */}
            {b.snowDusted && (
              <mesh position={[-halfL * 0.08, b.radius * 0.78, 0.01]} scale={[b.length * 0.28, b.radius * 0.42, b.radius * 0.85]} raycast={noRay}>
                <sphereGeometry args={[1, 10, 6]} />
                <meshStandardMaterial color="#F7F5EF" roughness={0.95} />
              </mesh>
            )}
          </group>
        );
      })}
    </group>
  );
}

/* ---------- 9. Snowy Wooden Signpost (1 beside frozen pond & sled, 360° finished, Stage 8-1-1) ---------- */
export function SnowySignpost({ position, rotY = 0 }: { position: [number, number, number]; rotY?: number }) {
  const arrowGeo = getSignArrowGeo();
  const wood = "#A67C56";
  const woodDark = "#7F5B3D";
  return (
    <group position={position} rotation={[0, rotY, 0]}>
      {/* Sturdy wooden post planted slightly below snow surface */}
      <mesh position={[0, 0.44, 0]} raycast={noRay} castShadow>
        <cylinderGeometry args={[0.048, 0.056, 0.96, 10]} />
        <meshStandardMaterial color={woodDark} roughness={0.9} />
      </mesh>
      {/* Little snow cap perched on top of post */}
      <mesh position={[0, 0.93, 0]} scale={[0.068, 0.036, 0.068]} raycast={noRay}>
        <sphereGeometry args={[1, 10, 8]} />
        <meshStandardMaterial color="#F7F5EF" roughness={0.95} />
      </mesh>
      {/* Arrow-shaped signboard solidly joined to the post */}
      <group position={[0.06, 0.70, 0.032]}>
        <mesh geometry={arrowGeo} raycast={noRay} castShadow>
          <meshStandardMaterial color={wood} roughness={0.86} />
        </mesh>
        {/* Plump snow blanket along top edge of arrow sign */}
        <mesh position={[-0.03, 0.112, 0]} scale={[0.25, 0.034, 0.036]} raycast={noRay}>
          <sphereGeometry args={[1, 12, 8]} />
          <meshStandardMaterial color="#F7F5EF" roughness={0.95} />
        </mesh>
        {/* Cute tiny snowflake relief on front face of sign */}
        <group position={[-0.08, 0, 0.028]}>
          {[0, 1, 2].map((k) => (
            <mesh key={k} rotation={[0, 0, (k * Math.PI) / 3]} raycast={noRay}>
              <boxGeometry args={[0.012, 0.088, 0.008]} />
              <meshStandardMaterial color="#F7F5EF" roughness={0.88} />
            </mesh>
          ))}
        </group>
      </group>
    </group>
  );
}

/* ---------- 10. Warm Outdoor Wooden Lantern (3 placed near cabin, pond & tree, emissive only, Stage 8-1-1) ---------- */
export function OutdoorLantern({ spec, groundY }: { spec: LanternSpec; groundY: number }) {
  const frame = "#7D583C";
  const wood = "#A07652";
  const y = spec.y ?? groundY;
  return (
    <group position={[spec.x, y, spec.z]} rotation={[0, spec.rotY, 0]}>
      {/* Base plinth seated cleanly on snow */}
      <mesh position={[0, 0.04, 0]} raycast={noRay} castShadow>
        <boxGeometry args={[0.26, 0.08, 0.26]} />
        <meshStandardMaterial color={frame} roughness={0.88} />
      </mesh>
      {/* 4 corner wooden frame posts */}
      {([-0.095, 0.095] as const).map((x) =>
        ([-0.095, 0.095] as const).map((z) => (
          <mesh key={`${x}-${z}`} position={[x, 0.21, z]} raycast={noRay}>
            <boxGeometry args={[0.028, 0.28, 0.028]} />
            <meshStandardMaterial color={wood} roughness={0.86} />
          </mesh>
        )),
      )}
      {/* Translucent frosted glass side panes */}
      <mesh position={[0, 0.21, 0]} raycast={noRay}>
        <boxGeometry args={[0.18, 0.25, 0.18]} />
        <meshStandardMaterial color="#FFF6E0" transparent opacity={0.44} roughness={0.35} depthWrite={false} />
      </mesh>
      {/* Warm glowing inner candle core (emissive only — no PointLight bleed) */}
      <mesh position={[0, 0.16, 0]} raycast={noRay}>
        <cylinderGeometry args={[0.032, 0.036, 0.11, 8]} />
        <meshStandardMaterial color="#FFF4D2" roughness={0.7} />
      </mesh>
      <mesh position={[0, 0.245, 0]} raycast={noRay}>
        <sphereGeometry args={[0.042, 10, 8]} />
        <meshStandardMaterial color="#FFE99B" emissive="#FFD15C" emissiveIntensity={1.15} roughness={0.4} />
      </mesh>
      {/* Pitched wooden roof cap */}
      <mesh position={[0, 0.37, 0]} rotation={[0, Math.PI / 4, 0]} raycast={noRay} castShadow>
        <coneGeometry args={[0.21, 0.12, 4]} />
        <meshStandardMaterial color={frame} roughness={0.88} />
      </mesh>
      {/* Soft snow dusting on top of lantern roof */}
      <mesh position={[0, 0.415, 0]} scale={[0.145, 0.042, 0.145]} raycast={noRay}>
        <sphereGeometry args={[1, 10, 8]} />
        <meshStandardMaterial color="#F7F5EF" roughness={0.95} />
      </mesh>
      {/* Small curved carry handle arch */}
      <mesh position={[0, 0.44, 0]} raycast={noRay}>
        <torusGeometry args={[0.068, 0.011, 8, 16, Math.PI]} />
        <meshStandardMaterial color="#5B4B42" roughness={0.72} metalness={0.25} />
      </mesh>
    </group>
  );
}

/* ---------- 11. Low Snow-Capped Evergreen Shrubs (5~7 organic multi-lobed shrubs, Stage 8-1-1) ---------- */
export function SnowyShrubs({ shrubs, groundY }: { shrubs: SnowyShrubSpec[]; groundY: number }) {
  // Multi-lobed foliage tuft offsets so each shrub has a natural clustered plant silhouette (not a plain sphere)
  const lobes: [number, number, number, number, number, number][] = [
    [0.0, 0.20, 0.0, 0.28, 0.24, 0.26],
    [-0.20, 0.15, 0.11, 0.21, 0.18, 0.20],
    [0.19, 0.16, 0.10, 0.22, 0.19, 0.20],
    [-0.12, 0.15, -0.18, 0.20, 0.18, 0.21],
    [0.15, 0.14, -0.16, 0.19, 0.17, 0.19],
  ];
  const snowPatches: [number, number, number, number, number, number][] = [
    [0.0, 0.37, 0.01, 0.22, 0.085, 0.20],
    [-0.18, 0.28, 0.10, 0.15, 0.062, 0.14],
    [0.17, 0.29, 0.09, 0.155, 0.065, 0.14],
    [0.02, 0.27, -0.15, 0.15, 0.058, 0.14],
  ];
  return (
    <group>
      {shrubs.map((sh, i) => (
        <group
          key={i}
          position={[sh.x, groundY, sh.z]}
          rotation={[0, sh.rotY, 0]}
          scale={[sh.scale, sh.scale * sh.heightScale, sh.scale]}
        >
          {lobes.map(([lx, ly, lz, sx, sy, sz], j) => (
            <mesh key={j} position={[lx, ly, lz]} rotation={[0.2 * j, 0.7 * j, 0.15 * j]} scale={[sx, sy, sz]} raycast={noRay} castShadow>
              <dodecahedronGeometry args={[1, 1]} />
              <meshStandardMaterial color={sh.color} roughness={0.93} />
            </mesh>
          ))}
          {snowPatches.map(([px, py, pz, sx, sy, sz], j) => (
            <mesh key={`s-${j}`} position={[px, py, pz]} scale={[sx, sy, sz]} raycast={noRay}>
              <sphereGeometry args={[1, 10, 8]} />
              <meshStandardMaterial color="#F7F5EF" roughness={0.95} />
            </mesh>
          ))}
        </group>
      ))}
    </group>
  );
}

/* ---------- 12. Organic Snow Drifts Around Snowman (replaces round snowballs, Stage 8-1-2) ---------- */
export function SnowmanSnowDrifts({ drifts, groundY }: { drifts: SnowDriftSpec[]; groundY: number }) {
  return (
    <group>
      {drifts.map((d, i) => (
        <mesh
          key={i}
          geometry={getSnowDriftGeo(d.variant)}
          position={[d.x, groundY, d.z]}
          rotation={[0, d.rotY, 0]}
          scale={[d.sx, d.sy, d.sz]}
          raycast={noRay}
          receiveShadow
        >
          <meshStandardMaterial vertexColors roughness={0.95} />
        </mesh>
      ))}
    </group>
  );
}
