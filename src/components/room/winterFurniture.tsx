import * as THREE from "three";
import { DiaryBook, Mat, RBox, SnowflakeOrnament } from "./Models";

/**
 * Winter (겨울) designs for the 3 starter furniture pieces: bed / desk / chair (Stage 8-2).
 * Registered through themeSystem `furnitureRenderers`, so ONLY the winter theme renders them;
 * basic, spring, summer, autumn, shared rooms, 16 shop fallbacks and legacy snapshots stay untouched.
 *
 * Preserves exact footprints, surface heights (bed 0.63m / desk 0.87m), chair seat height (~0.483m),
 * chair front (+z), bed head (-z), reserved desk areas and interactive DiaryBook behavior.
 */
export const WINTER_FURNITURE_PALETTE = {
  snow: "#F7F5EF",
  ivory: "#FBF9F4",
  ice: "#C5DEEF",
  iceSoft: "#DCECF7",
  iceDeep: "#98BBD6",
  dusty: "#9CAEC9",
  dustyDeep: "#7B8EAD",
  silver: "#DCDDE3",
  wood: "#DFCCB5",
  woodLight: "#ECE0D1",
  woodDark: "#C1A98D",
} as const;
const C = WINTER_FURNITURE_PALETTE;

/* ---------- Cached procedural textures (cozy matte knit, wool fleece & light warm wood) ---------- */

let winterKnitTexCache: THREE.CanvasTexture | null = null;
/** Soft ice-blue cable-knit duvet texture with gentle braided twists & rib columns (zero moiré). */
export function getWinterCableKnitTex(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  if (winterKnitTexCache) return winterKnitTexCache;
  const S = 256;
  const cv = document.createElement("canvas");
  cv.width = cv.height = S;
  const g = cv.getContext("2d");
  if (!g) return null;
  g.fillStyle = C.ice;
  g.fillRect(0, 0, S, S);

  // 4 broad braided cable columns alternating with cozy rib channels
  const colW = 64;
  g.lineCap = "round";
  for (let col = 0; col < 4; col++) {
    const cx = col * colW + colW * 0.5;
    // Soft rib border grooves
    g.strokeStyle = "rgba(116,142,174,0.22)";
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(col * colW + 4, 0);
    g.lineTo(col * colW + 4, S);
    g.moveTo((col + 1) * colW - 4, 0);
    g.lineTo((col + 1) * colW - 4, S);
    g.stroke();

    // Soft raised cable S-braid loops repeating smoothly every 64px
    for (let y = -32; y <= S + 32; y += 32) {
      // Shadow under braid twist
      g.strokeStyle = "rgba(116,142,174,0.20)";
      g.lineWidth = 10;
      g.beginPath();
      g.moveTo(cx - 12, y + 3);
      g.bezierCurveTo(cx - 12, y + 14, cx + 12, y + 20, cx + 12, y + 35);
      g.stroke();

      // Highlighted knit yarn strand
      g.strokeStyle = "rgba(247,245,239,0.44)";
      g.lineWidth = 7.5;
      g.beginPath();
      g.moveTo(cx - 12, y);
      g.bezierCurveTo(cx - 12, y + 11, cx + 12, y + 17, cx + 12, y + 32);
      g.stroke();

      // Crossing strand
      g.strokeStyle = "rgba(247,245,239,0.34)";
      g.lineWidth = 6.5;
      g.beginPath();
      g.moveTo(cx + 11, y + 2);
      g.bezierCurveTo(cx + 11, y + 13, cx - 11, y + 19, cx - 11, y + 34);
      g.stroke();
    }

    // Subtle knit chevrons along narrow side ribs
    for (let y = 8; y < S; y += 16) {
      for (const sx of [col * colW + 10, (col + 1) * colW - 10]) {
        g.strokeStyle = "rgba(247,245,239,0.30)";
        g.lineWidth = 2.2;
        g.beginPath();
        g.moveTo(sx - 3, y - 3);
        g.lineTo(sx, y + 2);
        g.lineTo(sx + 3, y - 3);
        g.stroke();
      }
    }
  }

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  winterKnitTexCache = tex;
  return tex;
}

let winterFleeceTexCache: THREE.CanvasTexture | null = null;
/** Plush white sherpa / wool fleece texture using layered fluffy matte tufts (no geometry bloat). */
export function getWinterFleeceTex(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  if (winterFleeceTexCache) return winterFleeceTexCache;
  const S = 256;
  const cv = document.createElement("canvas");
  cv.width = cv.height = S;
  const g = cv.getContext("2d");
  if (!g) return null;
  g.fillStyle = C.snow;
  g.fillRect(0, 0, S, S);

  // Deterministic pseudo-random fluffy wool curls (tile-safe across [-S, 0, S])
  let seed = 8201;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 240; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const r = 5 + rand() * 8;
    for (const ox of [-S, 0, S]) {
      for (const oy of [-S, 0, S]) {
        const px = x + ox, py = y + oy;
        if (px < -16 || px > S + 16 || py < -16 || py > S + 16) continue;
        // Soft dusty-blue-gray shadow underside of wool curl
        g.fillStyle = "rgba(156,174,201,0.16)";
        g.beginPath();
        g.arc(px + 1.5, py + 1.8, r, 0, Math.PI * 2);
        g.fill();
        // Fluffy ivory-white wool tuft highlight
        g.fillStyle = i % 3 === 0 ? "rgba(255,255,255,0.55)" : "rgba(251,249,244,0.48)";
        g.beginPath();
        g.arc(px, py, r * 0.88, 0, Math.PI * 2);
        g.fill();
      }
    }
  }

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 2);
  winterFleeceTexCache = tex;
  return tex;
}

let winterWoodTexCache: THREE.CanvasTexture | null = null;
/** Bright warm winter wood-grain texture for bed frame, desk tabletop & chair. */
function getWinterWoodTex(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  if (winterWoodTexCache) return winterWoodTexCache;
  const S = 256;
  const cv = document.createElement("canvas");
  cv.width = cv.height = S;
  const g = cv.getContext("2d");
  if (!g) return null;
  g.fillStyle = C.wood;
  g.fillRect(0, 0, S, S);
  for (let i = 0; i < 16; i++) {
    const y = (i + 0.5) * (S / 16);
    g.strokeStyle = i % 2 === 0 ? "rgba(255,252,245,0.22)" : "rgba(158,130,102,0.16)";
    g.lineWidth = 2.5 + (i % 3);
    g.beginPath();
    for (let x = 0; x <= S; x += 16) {
      const yy = y + Math.sin((x / S) * Math.PI * 2 + i * 0.8) * 2.2;
      if (x === 0) g.moveTo(x, yy); else g.lineTo(x, yy);
    }
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  winterWoodTexCache = tex;
  return tex;
}

/* ---------- Cached 3D geometries (exported for regression tests) ---------- */

const winterArchCache = new Map<string, THREE.ExtrudeGeometry>();
/** Solid beveled elliptical arch headboard (360° closed front, back & rounded sides; flat bottom at y=0). */
export function getWinterArchGeo(w: number, hb: number, archH: number, d: number, b = 0.026): THREE.ExtrudeGeometry {
  const key = [w, hb, archH, d, b].join("|");
  const hit = winterArchCache.get(key);
  if (hit) return hit;
  const iw = Math.max(0.08, w - 2 * b);
  const s = new THREE.Shape();
  s.moveTo(-iw / 2, 0);
  s.lineTo(iw / 2, 0);
  s.lineTo(iw / 2, Math.max(0.04, hb - b));
  s.absellipse(0, Math.max(0.04, hb - b), iw / 2, Math.max(0.04, archH - b), 0, Math.PI, false);
  s.lineTo(-iw / 2, 0);
  const depth = Math.max(0.004, d - 2 * b);
  const g = new THREE.ExtrudeGeometry(s, {
    depth,
    bevelEnabled: true,
    bevelThickness: b,
    bevelSize: b,
    bevelSegments: 3,
    curveSegments: 24,
  });
  g.translate(0, b, -depth / 2);
  g.computeVertexNormals();
  winterArchCache.set(key, g);
  return g;
}

const winterSlabCache = new Map<string, THREE.ExtrudeGeometry>();
/** Rounded horizontal slab centered at origin in X-Z plane. */
function getWinterSlabGeo(w: number, d: number, t: number, cr: number, b = 0.012): THREE.ExtrudeGeometry {
  const key = [w, d, t, cr, b].join("|");
  const hit = winterSlabCache.get(key);
  if (hit) return hit;
  const iw = w - 2 * b, id = d - 2 * b, r = Math.max(0.01, cr - b);
  const x0 = -iw / 2, y0 = -id / 2;
  const s = new THREE.Shape();
  s.moveTo(x0 + r, y0);
  s.lineTo(x0 + iw - r, y0);
  s.absarc(x0 + iw - r, y0 + r, r, -Math.PI / 2, 0, false);
  s.lineTo(x0 + iw, y0 + id - r);
  s.absarc(x0 + iw - r, y0 + id - r, r, 0, Math.PI / 2, false);
  s.lineTo(x0 + r, y0 + id);
  s.absarc(x0 + r, y0 + id - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(x0, y0 + r);
  s.absarc(x0 + r, y0 + r, r, Math.PI, Math.PI * 1.5, false);
  const g = new THREE.ExtrudeGeometry(s, {
    depth: Math.max(0.002, t - 2 * b),
    bevelEnabled: true,
    bevelThickness: b,
    bevelSize: b,
    bevelSegments: 2,
    curveSegments: 10,
  });
  g.rotateX(-Math.PI / 2);
  g.center();
  g.computeVertexNormals();
  winterSlabCache.set(key, g);
  return g;
}

/**
 * Builds a single continuous draped cloth shell over a bed width (X-Y cross-section extruded along Z
 * with smooth rounded corner transitions and closed front/back/side faces).
 * Guarantees zero mattress/frame penetration and continuous UVs across top and draped sides.
 */
function buildDrapedBedClothGeo(opts: {
  halfTopW: number;
  sideX: number;
  topY: number;
  dropY: number;
  thickness: number;
  zStart: number;
  zEnd: number;
  zSegs: number;
  rippleAmp: number;
}): THREE.BufferGeometry {
  const { halfTopW, sideX, topY, dropY, thickness, zStart, zEnd, zSegs, rippleAmp } = opts;
  // Build outer profile curve across X (left draped hem -> left corner curve -> flat plush top -> right corner curve -> right hem)
  const curvePts: [number, number][] = [];
  // Left drop (bottom to corner start)
  const cornerR = sideX - halfTopW;
  const cornerCy = topY - cornerR;
  const dropSteps = 5;
  for (let i = 0; i <= dropSteps; i++) {
    const t = i / dropSteps;
    const y = dropY + t * (cornerCy - dropY);
    // Slight natural outward flare near bottom hem
    const x = -sideX - (1 - t) * 0.012;
    curvePts.push([x, y]);
  }
  // Left top corner arc (PI -> PI/2)
  const arcSteps = 7;
  for (let i = 1; i <= arcSteps; i++) {
    const a = Math.PI - (i / arcSteps) * (Math.PI / 2);
    curvePts.push([-halfTopW + Math.cos(a) * cornerR, cornerCy + Math.sin(a) * cornerR]);
  }
  // Top span (-halfTopW -> +halfTopW)
  const topSteps = 12;
  for (let i = 1; i < topSteps; i++) {
    const t = i / topSteps;
    const x = -halfTopW + t * (halfTopW * 2);
    // Subtle plush crown across center of duvet/blanket (<= 4mm)
    const crown = Math.sin(t * Math.PI) * 0.004;
    curvePts.push([x, topY + crown]);
  }
  // Right top corner arc (PI/2 -> 0)
  for (let i = 0; i <= arcSteps; i++) {
    const a = Math.PI / 2 - (i / arcSteps) * (Math.PI / 2);
    curvePts.push([halfTopW + Math.cos(a) * cornerR, cornerCy + Math.sin(a) * cornerR]);
  }
  // Right drop (corner end to bottom)
  for (let i = 1; i <= dropSteps; i++) {
    const t = i / dropSteps;
    const y = cornerCy - t * (cornerCy - dropY);
    const x = sideX + t * 0.012;
    curvePts.push([x, y]);
  }

  // Compute closed 2D cross-section loop: outer points forward, inner points backward (offset inward by `thickness`)
  const nProf = curvePts.length;
  const innerPts: [number, number][] = [];
  for (let i = 0; i < nProf; i++) {
    const p = curvePts[i]!;
    const prev = curvePts[Math.max(0, i - 1)]!;
    const next = curvePts[Math.min(nProf - 1, i + 1)]!;
    const tx = next[0] - prev[0], ty = next[1] - prev[1];
    const len = Math.hypot(tx, ty) || 1;
    // Outward normal is (-ty/len, tx/len) for left->top->right traversal
    const nx = -ty / len, ny = tx / len;
    innerPts.push([p[0] - nx * thickness, p[1] - ny * thickness]);
  }

  const loop: [number, number][] = [...curvePts, ...innerPts.reverse()];
  const ringLen = loop.length;
  // Arc-length parameter along loop for smooth UVs
  const arcU: number[] = [0];
  let totalArc = 0;
  for (let i = 1; i < ringLen; i++) {
    totalArc += Math.hypot(loop[i]![0] - loop[i - 1]![0], loop[i]![1] - loop[i - 1]![1]);
    arcU.push(totalArc);
  }
  const uNorm = arcU.map((v) => v / (totalArc || 1));

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iz = 0; iz <= zSegs; iz++) {
    const vz = iz / zSegs;
    const z = zStart + vz * (zEnd - zStart);
    // Gentle soft cloth ripple along Z (strictly 0 at ends so edges stay neat)
    const endTaper = Math.sin(vz * Math.PI);
    const zRipple = Math.sin(vz * Math.PI * 3) * rippleAmp * endTaper;
    for (let ip = 0; ip < ringLen; ip++) {
      const [px, py] = loop[ip]!;
      // Slightly soften outer hem corners at front/back Z ends
      const isOuter = ip < nProf;
      const rippleY = isOuter && py > cornerCy ? zRipple : 0;
      const rippleX = isOuter && py <= cornerCy ? Math.sign(px) * zRipple * 0.6 : 0;
      positions.push(px + rippleX, py + rippleY, z);
      uvs.push(uNorm[ip]! * 2, vz);
    }
  }

  // Side quads along Z
  for (let iz = 0; iz < zSegs; iz++) {
    const r0 = iz * ringLen;
    const r1 = (iz + 1) * ringLen;
    for (let ip = 0; ip < ringLen; ip++) {
      const ipn = (ip + 1) % ringLen;
      indices.push(r0 + ip, r1 + ip, r1 + ipn);
      indices.push(r0 + ip, r1 + ipn, r0 + ipn);
    }
  }

  // Front & back thickness endcaps (pair outer[k] with inner[k] = loop[ringLen - 1 - k])
  for (let k = 0; k < nProf - 1; k++) {
    const o0 = k, o1 = k + 1;
    const i0 = ringLen - 1 - k, i1 = ringLen - 2 - k;
    // Start cap (iz = 0, faces -z)
    indices.push(o0, o1, i1);
    indices.push(o0, i1, i0);
    // End cap (iz = zSegs, faces +z)
    const off = zSegs * ringLen;
    indices.push(off + o0, off + i1, off + o1);
    indices.push(off + o0, off + i0, off + i1);
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

let winterDuvetGeoCache: THREE.BufferGeometry | null = null;
/**
 * Continuous draped ice-blue cable-knit duvet (top surface exact y = 0.63m for character lying,
 * sides drape cleanly outside mattress |x|=0.75 without penetrating mattress or bed base).
 */
export function getWinterDuvetGeo(): THREE.BufferGeometry {
  if (winterDuvetGeoCache) return winterDuvetGeoCache;
  winterDuvetGeoCache = buildDrapedBedClothGeo({
    halfTopW: 0.72,
    sideX: 0.79,
    topY: 0.628,
    dropY: 0.365,
    thickness: 0.032,
    zStart: -0.34,
    zEnd: 1.10,
    zSegs: 16,
    rippleAmp: 0.003,
  });
  return winterDuvetGeoCache;
}

let winterFleeceThrowGeoCache: THREE.BufferGeometry | null = null;
/**
 * Continuous folded-volume white sherpa fleece blanket draped cleanly OVER the cable-knit duvet
 * at the foot of the bed (strictly proud of duvet top & sides — zero Z-fighting, zero penetration).
 */
export function getWinterFleeceThrowGeo(): THREE.BufferGeometry {
  if (winterFleeceThrowGeoCache) return winterFleeceThrowGeoCache;
  winterFleeceThrowGeoCache = buildDrapedBedClothGeo({
    halfTopW: 0.725,
    sideX: 0.818,
    topY: 0.652,
    dropY: 0.385,
    thickness: 0.022,
    zStart: 0.62,
    zEnd: 1.07,
    zSegs: 12,
    rippleAmp: 0.006,
  });
  return winterFleeceThrowGeoCache;
}

/** Exported dimensional constants for WinterChair regression tests (non-protruding cushion & zero upright overlap). */
export const WINTER_CHAIR_SPEC = {
  seatRadius: 0.258,
  cushionCenterZ: 0.015,
  cushionOuterRadius: 0.234, // piping outer radius (0.222 + 0.012)
  cushionTopY: 0.483,
  rearPostX: 0.135,
  rearPostZ: -0.225,
  rearPostRadius: 0.022,
} as const;

/* =========================================================
 * ① WINTER BED (WinterBed)
 * - Bright warm-wood frame (footprint 1.6 x 2.4)
 * - Ivory arched headboard (360° finished front & back) with 3D ice-blue snowflake medallion
 * - Continuous draped ice-blue cable-knit duvet (exact lying height y = 0.63m)
 * - Continuous white sherpa fleece blanket at the foot
 * - Plump ivory pillow with ice-blue piping
 * ========================================================= */
export function WinterBed() {
  const knitTex = getWinterCableKnitTex();
  const fleeceTex = getWinterFleeceTex();
  const woodTex = getWinterWoodTex();
  const outerArch = getWinterArchGeo(1.58, 0.56, 0.54, 0.11, 0.026);
  const innerArch = getWinterArchGeo(1.34, 0.46, 0.43, 0.124, 0.014);
  const duvetGeo = getWinterDuvetGeo();
  const fleeceGeo = getWinterFleeceThrowGeo();

  return (
    <group>
      {/* 4 sturdy rounded warm-wood legs seated cleanly on floor y = 0 */}
      {([[-0.7, -1.08], [0.7, -1.08], [-0.7, 1.08], [0.7, 1.08]] as [number, number][]).map(([x, z], i) => (
        <mesh key={i} position={[x, 0.09, z]} castShadow>
          <cylinderGeometry args={[0.056, 0.044, 0.18, 16]} />
          <Mat color={C.woodDark} rough={0.84} />
        </mesh>
      ))}

      {/* Bright warm-wood rounded bed frame + side molding */}
      <RBox p={[0, 0.23, 0]} s={[1.56, 0.23, 2.36]} c={C.wood} rad={0.055} r={0.84} />
      {[-0.785, 0.785].map((x) => (
        <RBox key={x} p={[x, 0.23, 0]} s={[0.016, 0.10, 2.08]} c={C.woodDark} rad={0.006} r={0.86} />
      ))}

      {/* Low rounded warm-wood footboard with smooth bolster top */}
      <RBox p={[0, 0.37, 1.155]} s={[1.52, 0.26, 0.075]} c={C.wood} rad={0.032} r={0.84} />
      <mesh position={[0, 0.515, 1.155]} rotation={[0, 0, Math.PI / 2]} castShadow>
        <capsuleGeometry args={[0.044, 1.42, 6, 14]} />
        <meshStandardMaterial color="#ffffff" {...(woodTex ? { map: woodTex } : { color: C.wood })} roughness={0.84} />
      </mesh>

      {/* Ivory arched headboard (360° solid front, back & sides) with centered 3D ice-blue snowflake */}
      <group position={[0, 0.14, -1.14]}>
        <mesh geometry={outerArch} castShadow receiveShadow>
          <Mat color={C.ivory} rough={0.86} />
        </mesh>
        {/* Soft ice-blue inset arch proud by 7mm on BOTH front (+z) and back (-z) -> zero Z-fighting */}
        <mesh geometry={innerArch} position={[0, 0.06, 0]} castShadow receiveShadow>
          <Mat color={C.iceSoft} rough={0.88} />
        </mesh>
        {/* Front (+z) 3D ice-blue snowflake medallion */}
        <group position={[0, 0.72, 0.068]}>
          <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
            <cylinderGeometry args={[0.175, 0.185, 0.022, 24]} />
            <Mat color={C.snow} rough={0.88} />
          </mesh>
          <SnowflakeOrnament color={C.iceDeep} position={[0, 0, 0.018]} scale={2.15} />
        </group>
        {/* Back (-z) matching decorative medallion for 360° completion */}
        <group position={[0, 0.72, -0.068]} rotation={[0, Math.PI, 0]}>
          <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
            <cylinderGeometry args={[0.165, 0.175, 0.02, 24]} />
            <Mat color={C.snow} rough={0.88} />
          </mesh>
          <SnowflakeOrnament color={C.dusty} position={[0, 0, 0.016]} scale={1.75} />
        </group>
      </group>

      {/* Thick snow-white mattress (top y = 0.58m, width 1.50m) */}
      <RBox p={[0, 0.45, 0.02]} s={[1.50, 0.26, 2.24]} c={C.snow} rad={0.065} r={0.92} />

      {/* Continuous draped ice-blue cable-knit duvet (top y = 0.63m, clears mattress & frame) */}
      <mesh geometry={duvetGeo} castShadow receiveShadow>
        <meshStandardMaterial color="#ffffff" {...(knitTex ? { map: knitTex } : { color: C.ice })} roughness={0.94} />
      </mesh>
      {/* Plush folded ivory duvet cuff & soft dusty-blue knit trim */}
      <RBox p={[0, 0.60, -0.34]} s={[1.57, 0.088, 0.20]} c={C.ivory} rad={0.042} r={0.92} />
      <RBox p={[0, 0.605, -0.23]} s={[1.55, 0.056, 0.042]} c={C.dusty} rad={0.018} r={0.92} />

      {/* Continuous white sherpa fleece blanket folded over the foot of the bed */}
      <mesh geometry={fleeceGeo} castShadow receiveShadow>
        <meshStandardMaterial color="#ffffff" {...(fleeceTex ? { map: fleeceTex } : { color: C.snow })} roughness={0.96} />
      </mesh>

      {/* Plump ivory pillow with soft ice-blue piping */}
      <group position={[0, 0.69, -0.82]} rotation={[0.12, 0, 0]}>
        <RBox p={[0, 0, 0]} s={[0.92, 0.16, 0.42]} c={C.ivory} rad={0.075} r={0.92} />
        <mesh position={[0, 0.01, 0]} scale={[1.9, 0.38, 0.85]} castShadow>
          <sphereGeometry args={[0.23, 20, 16]} />
          <Mat color={C.ivory} rough={0.92} />
        </mesh>
        <RBox p={[0, -0.01, 0]} s={[0.95, 0.046, 0.44]} c={C.ice} rad={0.021} r={0.9} />
      </group>
    </group>
  );
}

/* =========================================================
 * ② WINTER DESK (WinterDesk)
 * - Rounded warm-wood tabletop (exact top y = 0.87m) with subtle wood grain
 * - Ivory & ice-blue drawers with delicate white 3D snowflake knobs (solidly stemmed)
 * - Sturdy warm-wood legs & stretchers seated cleanly at y = 0
 * - Interactive dusty-blue DiaryBook with white snowflake + ivory pencil cup with pastel stationery
 * ========================================================= */
export function WinterDesk({ onDiaryClick }: { onDiaryClick?: (() => void) | undefined }) {
  const woodTex = getWinterWoodTex();
  const topGeo = getWinterSlabGeo(2.0, 0.96, 0.08, 0.22);
  const trimGeo = getWinterSlabGeo(1.92, 0.88, 0.03, 0.2);

  return (
    <group>
      {/* Rounded warm-wood tabletop (exact top y = 0.87m) + under-edge molding */}
      <mesh geometry={topGeo} position={[0, 0.83, 0]} castShadow receiveShadow>
        <meshStandardMaterial color="#ffffff" {...(woodTex ? { map: woodTex } : { color: C.wood })} roughness={0.82} />
      </mesh>
      <mesh geometry={trimGeo} position={[0, 0.782, 0]} castShadow receiveShadow>
        <Mat color={C.woodDark} rough={0.84} />
      </mesh>

      {/* Ivory apron box + 2 ivory & ice-blue drawers with white snowflake knobs */}
      <RBox p={[0, 0.71, 0]} s={[1.84, 0.14, 0.84]} c={C.wood} rad={0.025} r={0.84} />
      {[-0.45, 0.45].map((x) => (
        <group key={x} position={[x, 0.71, 0.425]}>
          <RBox p={[0, 0, -0.004]} s={[0.80, 0.118, 0.018]} c={C.woodDark} rad={0.008} r={0.86} />
          <RBox p={[0, 0, 0.004]} s={[0.76, 0.102, 0.026]} c={C.ivory} rad={0.012} r={0.88} />
          {/* Ice-blue inset panel cleanly proud of ivory drawer front by 5mm (zero Z-fighting) */}
          <RBox p={[0, 0, 0.020]} s={[0.62, 0.068, 0.010]} c={C.ice} rad={0.004} r={0.9} />
          {/* Short solid stem connecting drawer front cleanly to white 3D snowflake knob (zero floating) */}
          <mesh position={[0, 0, 0.028]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.012, 0.014, 0.016, 10]} />
            <Mat color={C.silver} rough={0.84} />
          </mesh>
          <SnowflakeOrnament color={C.snow} position={[0, 0, 0.036]} scale={0.58} />
        </group>
      ))}

      {/* 4 sturdy tapered warm-wood legs + silver-ivory foot caps + stretchers */}
      {([[-0.88, -0.37], [0.88, -0.37], [-0.88, 0.37], [0.88, 0.37]] as [number, number][]).map(([x, z], i) => (
        <group key={i} position={[x, 0, z]}>
          <mesh position={[0, 0.36, 0]} castShadow>
            <cylinderGeometry args={[0.048, 0.036, 0.72, 16]} />
            <Mat color={C.wood} rough={0.82} />
          </mesh>
          <mesh position={[0, 0.022, 0]}>
            <cylinderGeometry args={[0.038, 0.040, 0.044, 14]} />
            <Mat color={C.ivory} rough={0.86} />
          </mesh>
        </group>
      ))}
      {[-0.88, 0.88].map((x) => (
        <RBox key={x} p={[x, 0.18, 0]} s={[0.045, 0.045, 0.7]} c={C.woodDark} rad={0.018} r={0.84} />
      ))}
      <RBox p={[0, 0.18, -0.37]} s={[1.72, 0.045, 0.045]} c={C.woodDark} rad={0.018} r={0.84} />

      {/* Interactive dusty-blue winter DiaryBook with white snowflake emblem (exact hover/click preserved) */}
      <group position={[0.3, 0.87, 0.05]} rotation={[0, 0.25, 0]}>
        <DiaryBook
          onClick={onDiaryClick}
          look={{
            back: C.dustyDeep,
            spine: C.dustyDeep,
            cover: C.dusty,
            label: C.iceSoft,
            snowflake: C.snow,
          }}
        />
      </group>

      {/* Ivory cylindrical pencil cup seated cleanly at reserved [0.82, 0.87, -0.3] with recessed interior */}
      <group position={[0.82, 0.87, -0.3]}>
        {/* Outer ivory cylinder wall + solid bottom */}
        <mesh position={[0, 0.095, 0]} castShadow>
          <cylinderGeometry args={[0.080, 0.068, 0.19, 20]} />
          <Mat color={C.ivory} rough={0.84} />
        </mesh>
        {/* Subtle dark interior top cavity disc recessed 4mm below rim so pencils visibly sit inside */}
        <mesh position={[0, 0.186, 0]}>
          <cylinderGeometry args={[0.068, 0.068, 0.008, 18]} />
          <Mat color={C.dustyDeep} rough={0.92} />
        </mesh>
        {/* Ice-blue top rim & subtle base band */}
        <mesh position={[0, 0.19, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.075, 0.010, 10, 24]} />
          <Mat color={C.ice} rough={0.84} />
        </mesh>
        <mesh position={[0, 0.012, 0]}>
          <cylinderGeometry args={[0.071, 0.071, 0.024, 18]} />
          <Mat color={C.iceSoft} rough={0.86} />
        </mesh>
        {/* Tiny ice-blue snowflake accent on front of pencil cup */}
        <SnowflakeOrnament color={C.iceDeep} position={[0, 0.095, 0.077]} scale={0.42} />
        {/* Pastel blue, cream & warm-wood pencils nestled inside the cup */}
        {([
          [-0.022, 0.015, 0.13, -0.10, C.ice],
          [0.020, 0.018, -0.11, -0.08, C.dusty],
          [-0.010, -0.022, 0.08, 0.12, C.wood],
        ] as [number, number, number, number, string][]).map(([x, z, rx, rz, col], i) => (
          <group key={i} position={[x, 0.14, z]} rotation={[rx, 0, rz]}>
            <mesh position={[0, 0.04, 0]} castShadow>
              <cylinderGeometry args={[0.011, 0.011, 0.17, 10]} />
              <Mat color={col} rough={0.82} />
            </mesh>
            <mesh position={[0, 0.137, 0]}>
              <coneGeometry args={[0.011, 0.026, 10]} />
              <Mat color={C.woodLight} rough={0.84} />
            </mesh>
            <mesh position={[0, 0.148, 0]}>
              <coneGeometry args={[0.005, 0.01, 8]} />
              <Mat color={C.dustyDeep} rough={0.8} />
            </mesh>
          </group>
        ))}
        {/* Cream rounded pen */}
        <group position={[0.024, 0.15, -0.014]} rotation={[-0.08, 0, -0.14]}>
          <mesh position={[0, 0.045, 0]} castShadow>
            <cylinderGeometry args={[0.012, 0.010, 0.18, 12]} />
            <Mat color={C.snow} rough={0.82} />
          </mesh>
          <mesh position={[0, 0.14, 0]}>
            <sphereGeometry args={[0.013, 10, 10]} />
            <Mat color={C.iceDeep} rough={0.8} />
          </mesh>
        </group>
      </group>
    </group>
  );
}

/* =========================================================
 * ③ WINTER CHAIR (WinterChair)
 * - local +z = sitting front, -z = backrest (footprint 0.6 x 0.6, seat top ≈ 0.483m)
 * - Round snowflake-motif backrest (ivory outer ring + ice-blue inner frame + soft 6-branch snowflake)
 * - Bright warm-wood round seat pan + plump white sherpa fleece cushion with ice-blue piping
 *   (strictly inside seat radius & strictly in front of rear uprights)
 * - Sturdy warm-wood legs & ring stretcher seated cleanly on y = 0
 * ========================================================= */
export function WinterChair() {
  const fleeceTex = getWinterFleeceTex();
  const S = WINTER_CHAIR_SPEC;

  return (
    <group>
      {/* 4 sturdy rounded warm-wood legs + ivory foot caps + ring stretcher */}
      {([[-0.17, -0.17], [0.17, -0.17], [-0.17, 0.17], [0.17, 0.17]] as [number, number][]).map(([x, z], i) => (
        <group key={i} position={[x, 0, z]}>
          <mesh position={[0, 0.19, 0]} castShadow>
            <cylinderGeometry args={[0.032, 0.024, 0.38, 14]} />
            <Mat color={C.wood} rough={0.82} />
          </mesh>
          <mesh position={[0, 0.012, 0]}>
            <cylinderGeometry args={[0.025, 0.026, 0.024, 12]} />
            <Mat color={C.ivory} rough={0.86} />
          </mesh>
        </group>
      ))}
      <mesh position={[0, 0.135, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.24, 0.014, 8, 28]} />
        <Mat color={C.woodDark} rough={0.84} />
      </mesh>

      {/* Round warm-wood seat pan (r = 0.258) */}
      <mesh position={[0, 0.385, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[S.seatRadius, 0.252, 0.045, 28]} />
        <Mat color={C.wood} rough={0.82} />
      </mesh>
      {/* Plump white sherpa fleece cushion snugly inside seat pan & strictly in front of rear uprights (top = 0.483m) */}
      <mesh position={[0, 0.415, S.cushionCenterZ]} castShadow receiveShadow>
        <cylinderGeometry args={[0.232, 0.232, 0.03, 28]} />
        <Mat color={C.snow} rough={0.94} />
      </mesh>
      <mesh position={[0, 0.4235, S.cushionCenterZ]} scale={[0.224, 0.0595, 0.224]} castShadow receiveShadow>
        <sphereGeometry args={[1, 22, 14]} />
        <meshStandardMaterial color="#ffffff" {...(fleeceTex ? { map: fleeceTex } : { color: C.snow })} roughness={0.96} />
      </mesh>
      {/* Subtle ice-blue piping ring neatly wrapping cushion perimeter (outer r = 0.234) */}
      <mesh position={[0, 0.43, S.cushionCenterZ]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.222, 0.012, 8, 32]} />
        <Mat color={C.ice} rough={0.9} />
      </mesh>

      {/* Two rear warm-wood uprights cleanly joining seat pan to round snowflake backrest (zero cushion intersection) */}
      {[-S.rearPostX, S.rearPostX].map((x) => (
        <mesh key={x} position={[x, 0.51, S.rearPostZ]} rotation={[-0.08, 0, 0]} castShadow>
          <cylinderGeometry args={[S.rearPostRadius, 0.024, 0.26, 12]} />
          <Mat color={C.woodDark} rough={0.84} />
        </mesh>
      ))}
      {/* Horizontal rear support crossbar */}
      <mesh position={[0, 0.555, -0.242]} rotation={[0, 0, Math.PI / 2]} castShadow>
        <capsuleGeometry args={[0.017, 0.24, 4, 10]} />
        <Mat color={C.woodDark} rough={0.84} />
      </mesh>

      {/* Round snowflake-motif backrest (ivory outer frame + ice-blue inner ring + chunky rounded 6-branch snowflake, 360° finished) */}
      <group position={[0, 0.72, -0.232]} rotation={[-0.08, 0, 0]}>
        {/* Outer ivory ring */}
        <mesh castShadow receiveShadow>
          <torusGeometry args={[0.228, 0.032, 14, 36]} />
          <Mat color={C.ivory} rough={0.86} />
        </mesh>
        {/* Inner ice-blue accent ring */}
        <mesh castShadow>
          <torusGeometry args={[0.194, 0.015, 10, 32]} />
          <Mat color={C.ice} rough={0.88} />
        </mesh>
        {/* Softly rounded 6-branch snowflake spokes solidly joining outer ring to center hub */}
        {[0, 1, 2].map((i) => (
          <mesh key={i} rotation={[0, 0, (i * Math.PI) / 3]} castShadow>
            <capsuleGeometry args={[0.016, 0.36, 6, 10]} />
            <Mat color={C.ice} rough={0.88} />
          </mesh>
        ))}
        {/* Cute rounded chevron branches along each of the 6 snowflake arms */}
        {[0, 1, 2, 3, 4, 5].map((i) => {
          const a = (i * Math.PI) / 3;
          const r = 0.115;
          return (
            <group key={`b-${i}`} position={[Math.sin(a) * r, Math.cos(a) * r, 0]} rotation={[0, 0, -a]}>
              <mesh position={[-0.028, 0.022, 0]} rotation={[0, 0, 0.72]} castShadow>
                <capsuleGeometry args={[0.011, 0.056, 4, 8]} />
                <Mat color={C.snow} rough={0.88} />
              </mesh>
              <mesh position={[0.028, 0.022, 0]} rotation={[0, 0, -0.72]} castShadow>
                <capsuleGeometry args={[0.011, 0.056, 4, 8]} />
                <Mat color={C.snow} rough={0.88} />
              </mesh>
            </group>
          );
        })}
        {/* Soft central snow-white hub */}
        <mesh scale={[1, 1, 0.65]} castShadow>
          <sphereGeometry args={[0.044, 14, 12]} />
          <Mat color={C.snow} rough={0.86} />
        </mesh>
      </group>
    </group>
  );
}
