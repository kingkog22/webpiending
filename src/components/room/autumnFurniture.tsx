import * as THREE from "three";
import { DiaryBook, MapleOrnament, Mat, RBox } from "./Models";
import { MAPLE_VEINS, traceMapleOutline } from "./mapleLeaf";

/**
 * Autumn (가을) designs for the 3 starter furniture pieces: bed / desk / chair (Stage 7-2).
 * Registered through themeSystem `furnitureRenderers`, so ONLY the autumn theme renders them;
 * basic, spring, summer, winter, shared rooms and legacy snapshots keep their existing models.
 *
 * Preserves exact footprints, surface heights (bed 0.63m / desk 0.87m), chair seat height (~0.483m),
 * chair front (+z), bed head (-z), reserved desk areas and interactive DiaryBook behavior.
 */
export const AUTUMN_FURNITURE_PALETTE = {
  maple: "#C77D48",
  mapleDeep: "#A86234",
  mustard: "#E6B65F",
  mustardDeep: "#CCA04B",
  cream: "#FFF0D9",
  creamSoft: "#F4E2C6",
  wood: "#A77B53",
  woodDark: "#8B6240",
  woodLight: "#C0936A",
  olive: "#92965E",
  oliveDeep: "#797E4B",
  brick: "#9D4F3B",
  brickDeep: "#7E3C2B",
} as const;
const C = AUTUMN_FURNITURE_PALETTE;

/* ---------- Cached procedural textures (broad soft patterns, zero moiré, zero per-frame allocations) ---------- */

let knitDuvetTexCache: THREE.CanvasTexture | null = null;
/** Warm maple-orange knit blanket texture with soft broad V-stitch weave rows. */
export function getKnitDuvetTex(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  if (knitDuvetTexCache) return knitDuvetTexCache;
  const cv = document.createElement("canvas");
  cv.width = cv.height = 256;
  const g = cv.getContext("2d");
  if (!g) return null;
  g.fillStyle = C.maple;
  g.fillRect(0, 0, 256, 256);

  // Broad vertical rib columns with soft warm highlight & shadow
  const colW = 32;
  for (let col = 0; col < 8; col++) {
    const x = col * colW;
    g.fillStyle = col % 2 === 0 ? "rgba(255,232,204,0.14)" : "rgba(116,58,24,0.10)";
    g.fillRect(x + 2, 0, colW - 4, 256);
    g.strokeStyle = "rgba(116,58,24,0.18)";
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x, 256);
    g.stroke();

    // Soft rounded knit chevron stitches along each rib
    g.lineCap = "round";
    for (let y = 12; y < 256; y += 24) {
      g.strokeStyle = "rgba(255,240,217,0.28)";
      g.lineWidth = 3.2;
      g.beginPath();
      g.moveTo(x + 7, y - 6);
      g.lineTo(x + colW / 2, y + 4);
      g.lineTo(x + colW - 7, y - 6);
      g.stroke();

      g.strokeStyle = "rgba(116,58,24,0.16)";
      g.lineWidth = 2.2;
      g.beginPath();
      g.moveTo(x + 7, y + 1);
      g.lineTo(x + colW / 2, y + 10);
      g.lineTo(x + colW - 7, y + 1);
      g.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  knitDuvetTexCache = tex;
  return tex;
}

let checkThrowTexCache: THREE.CanvasTexture | null = null;
/** Cozy mustard & cream plaid/check blanket texture with soft maple-orange accent lines. */
export function getCheckThrowTex(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  if (checkThrowTexCache) return checkThrowTexCache;
  const cv = document.createElement("canvas");
  cv.width = cv.height = 256;
  const g = cv.getContext("2d");
  if (!g) return null;
  g.fillStyle = C.cream;
  g.fillRect(0, 0, 256, 256);

  // Broad mustard bands (horizontal & vertical)
  g.fillStyle = "rgba(230,182,95,0.58)";
  for (let i = 0; i < 256; i += 64) {
    g.fillRect(i, 0, 32, 256);
    g.fillRect(0, i, 256, 32);
  }
  // Subtle maple-orange tartan over-stripes
  g.fillStyle = "rgba(199,125,72,0.42)";
  for (let i = 44; i < 256; i += 64) {
    g.fillRect(i, 0, 6, 256);
    g.fillRect(0, i, 256, 6);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 1);
  checkThrowTexCache = tex;
  return tex;
}

let chairCheckTexCache: THREE.CanvasTexture | null = null;
/** Soft maple-orange & cream gingham check texture for the AutumnChair cushion. */
function getChairCheckTex(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  if (chairCheckTexCache) return chairCheckTexCache;
  const cv = document.createElement("canvas");
  cv.width = cv.height = 256;
  const g = cv.getContext("2d");
  if (!g) return null;
  g.fillStyle = C.cream;
  g.fillRect(0, 0, 256, 256);

  g.fillStyle = "rgba(199,125,72,0.52)";
  for (let i = 0; i < 256; i += 64) {
    g.fillRect(i, 0, 32, 256);
    g.fillRect(0, i, 256, 32);
  }
  g.fillStyle = "rgba(230,182,95,0.28)";
  for (let i = 44; i < 256; i += 64) {
    g.fillRect(i, 0, 5, 256);
    g.fillRect(0, i, 256, 5);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  chairCheckTexCache = tex;
  return tex;
}

let autumnWoodTexCache: THREE.CanvasTexture | null = null;
/** Subtle warm brown wood-grain texture for the AutumnDesk tabletop. */
function getAutumnWoodTex(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  if (autumnWoodTexCache) return autumnWoodTexCache;
  const cv = document.createElement("canvas");
  cv.width = cv.height = 256;
  const g = cv.getContext("2d");
  if (!g) return null;
  g.fillStyle = C.wood;
  g.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 16; i++) {
    const y = (i + 0.5) * (256 / 16);
    g.strokeStyle = i % 2 === 0 ? "rgba(255,240,217,0.16)" : "rgba(96,60,32,0.16)";
    g.lineWidth = 3 + (i % 3);
    g.beginPath();
    for (let x = 0; x <= 256; x += 16) {
      const yy = y + Math.sin((x / 256) * Math.PI * 2 + i * 0.85) * 2.4;
      if (x === 0) g.moveTo(x, yy); else g.lineTo(x, yy);
    }
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  autumnWoodTexCache = tex;
  return tex;
}

/* ---------- Cached 3D geometries ---------- */

const autumnArchCache = new Map<string, THREE.ExtrudeGeometry>();
/** Solid beveled elliptical arch headboard (closed front, back & sides; flat bottom at y = 0). */
export function getAutumnArchGeo(w: number, hb: number, archH: number, d: number, b = 0.026): THREE.ExtrudeGeometry {
  const key = [w, hb, archH, d, b].join("|");
  const hit = autumnArchCache.get(key);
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
    curveSegments: 22,
  });
  g.translate(0, b, -depth / 2);
  g.computeVertexNormals();
  autumnArchCache.set(key, g);
  return g;
}

const autumnSlabCache = new Map<string, THREE.ExtrudeGeometry>();
/** Horizontal slab with rounded corners in the X-Z plane, centered at origin. */
export function getAutumnSlabGeo(w: number, d: number, t: number, cr: number, b = 0.012): THREE.ExtrudeGeometry {
  const key = [w, d, t, cr, b].join("|");
  const hit = autumnSlabCache.get(key);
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
  autumnSlabCache.set(key, g);
  return g;
}

let mapleBackrestGeoCache: THREE.ExtrudeGeometry | null = null;
const MAPLE_BACK_UNIT = 0.255;
/** Softly sculpted, beveled 3D maple-leaf backrest geometry (finished front, back & sides). */
function getMapleBackrestGeo(): THREE.ExtrudeGeometry {
  if (mapleBackrestGeoCache) return mapleBackrestGeoCache;
  const s = new THREE.Shape();
  traceMapleOutline(s, MAPLE_BACK_UNIT, false);
  const depth = 0.032;
  const g = new THREE.ExtrudeGeometry(s, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.014,
    bevelSize: 0.014,
    bevelSegments: 3,
    curveSegments: 14,
  });
  g.translate(0, 0, -depth / 2);
  g.computeVertexNormals();
  mapleBackrestGeoCache = g;
  return g;
}

/* =========================================================
 * ① BED (AutumnBed)
 * - Warm brown rounded wood frame (footprint 1.6 x 2.4)
 * - Arched wooden headboard finished front & back with 3D carved maple-leaf woodwork medallion
 * - Maple-orange knit duvet (exact top y = 0.63m) + plump cream pillow
 * - Mustard & cream check throw blanket layered cleanly at the foot
 * ========================================================= */
export function AutumnBed() {
  const knitTex = getKnitDuvetTex();
  const checkTex = getCheckThrowTex();
  const outerArch = getAutumnArchGeo(1.58, 0.56, 0.54, 0.11, 0.026);
  const innerArch = getAutumnArchGeo(1.34, 0.46, 0.43, 0.124, 0.014);

  return (
    <group>
      {/* 4 sturdy rounded warm-wood legs */}
      {([[-0.7, -1.08], [0.7, -1.08], [-0.7, 1.08], [0.7, 1.08]] as [number, number][]).map(([x, z], i) => (
        <mesh key={i} position={[x, 0.09, z]} castShadow>
          <cylinderGeometry args={[0.058, 0.044, 0.18, 16]} />
          <Mat color={C.woodDark} rough={0.82} />
        </mesh>
      ))}

      {/* Rounded warm-wood bed base + subtle side rails */}
      <RBox p={[0, 0.23, 0]} s={[1.56, 0.23, 2.36]} c={C.wood} rad={0.055} r={0.84} />
      {[-0.785, 0.785].map((x) => (
        <RBox key={x} p={[x, 0.23, 0]} s={[0.016, 0.12, 2.08]} c={C.woodDark} rad={0.006} r={0.85} />
      ))}

      {/* Low rounded wooden footboard with top bolster rail */}
      <RBox p={[0, 0.37, 1.155]} s={[1.52, 0.26, 0.075]} c={C.wood} rad={0.032} r={0.84} />
      <mesh position={[0, 0.52, 1.155]} rotation={[0, 0, Math.PI / 2]} castShadow>
        <capsuleGeometry args={[0.046, 1.42, 6, 14]} />
        <Mat color={C.woodDark} rough={0.82} />
      </mesh>

      {/* Arched wooden headboard (100% solid front, back & rounded sides) with 3D maple-leaf wood relief */}
      <group position={[0, 0.14, -1.14]}>
        <mesh geometry={outerArch} castShadow receiveShadow>
          <Mat color={C.wood} rough={0.84} />
        </mesh>
        {/* Warm light-wood inset arch proud by 7mm on BOTH front (+z) and back (-z) -> zero Z-fighting */}
        <mesh geometry={innerArch} position={[0, 0.06, 0]} castShadow receiveShadow>
          <Mat color={C.woodLight} rough={0.86} />
        </mesh>
        {/* Carved 3D maple-leaf wood medallion centered on front (+z) and matching relief on back (-z) */}
        <group position={[0, 0.72, 0.068]}>
          <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
            <cylinderGeometry args={[0.175, 0.185, 0.022, 22]} />
            <Mat color={C.creamSoft} rough={0.88} />
          </mesh>
          <MapleOrnament color={C.maple} stem={C.woodDark} position={[0, -0.008, 0.018]} scale={2.1} />
        </group>
        <group position={[0, 0.72, -0.068]} rotation={[0, Math.PI, 0]}>
          <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
            <cylinderGeometry args={[0.165, 0.175, 0.02, 22]} />
            <Mat color={C.wood} rough={0.86} />
          </mesh>
          <MapleOrnament color={C.woodDark} stem={C.woodDark} position={[0, -0.008, 0.016]} scale={1.8} />
        </group>
      </group>

      {/* Thick cream mattress */}
      <RBox p={[0, 0.45, 0.02]} s={[1.5, 0.26, 2.24]} c={C.cream} rad={0.065} r={0.9} />

      {/* Warm maple-orange knit duvet (exact top y = 0.63m for character lying) */}
      <mesh position={[0, 0.54, 0.35]} castShadow receiveShadow>
        <primitive object={getAutumnSlabGeo(1.54, 1.56, 0.18, 0.18, 0.05)} attach="geometry" />
        <meshStandardMaterial color="#ffffff" {...(knitTex ? { map: knitTex } : { color: C.maple })} roughness={0.93} />
      </mesh>
      {/* Folded cream duvet cuff & soft olive border stitch */}
      <RBox p={[0, 0.585, -0.35]} s={[1.55, 0.1, 0.24]} c={C.cream} rad={0.045} r={0.92} />
      <RBox p={[0, 0.59, -0.23]} s={[1.53, 0.072, 0.052]} c={C.olive} rad={0.022} r={0.92} />

      {/* Mustard & cream check throw blanket layered cleanly over the foot of the bed */}
      <mesh position={[0, 0.556, 0.80]} castShadow receiveShadow>
        <primitive object={getAutumnSlabGeo(1.58, 0.54, 0.168, 0.14, 0.04)} attach="geometry" />
        <meshStandardMaterial color="#ffffff" {...(checkTex ? { map: checkTex } : { color: C.mustard })} roughness={0.92} />
      </mesh>
      {/* Cute cream fringe tassels along the draped left & right sides of the throw blanket */}
      {[-0.79, 0.79].map((sideX) =>
        [-0.18, -0.06, 0.06, 0.18].map((dz, ti) => (
          <mesh key={`${sideX}-${ti}`} position={[sideX, 0.455, 0.80 + dz]} castShadow>
            <capsuleGeometry args={[0.014, 0.045, 4, 8]} />
            <Mat color={C.cream} rough={0.92} />
          </mesh>
        )),
      )}

      {/* Plump cream pillow with warm mustard piping */}
      <group position={[0, 0.69, -0.82]} rotation={[0.12, 0, 0]}>
        <RBox p={[0, 0, 0]} s={[0.92, 0.16, 0.42]} c={C.cream} rad={0.075} r={0.92} />
        <mesh position={[0, 0.01, 0]} scale={[1.9, 0.38, 0.85]} castShadow>
          <sphereGeometry args={[0.23, 20, 16]} />
          <Mat color={C.cream} rough={0.92} />
        </mesh>
        <RBox p={[0, -0.01, 0]} s={[0.95, 0.048, 0.44]} c={C.mustard} rad={0.022} r={0.9} />
      </group>
    </group>
  );
}

/* =========================================================
 * ② DESK (AutumnDesk)
 * - Rounded warm-wood tabletop (exact top y = 0.87m) with subtle wood grain
 * - Olive & cream drawers with small 3D maple-leaf knobs
 * - Sturdy wood legs & stretchers
 * - Interactive reddish-brown DiaryBook with golden maple leaf + mustard pencil cup
 * ========================================================= */
export function AutumnDesk({ onDiaryClick }: { onDiaryClick?: (() => void) | undefined }) {
  const woodTex = getAutumnWoodTex();
  const topGeo = getAutumnSlabGeo(2.0, 0.96, 0.08, 0.22);
  const trimGeo = getAutumnSlabGeo(1.92, 0.88, 0.03, 0.2);

  return (
    <group>
      {/* Rounded warm-wood tabletop (exact top y = 0.87m) + under-edge molding */}
      <mesh geometry={topGeo} position={[0, 0.83, 0]} castShadow receiveShadow>
        <meshStandardMaterial color="#ffffff" {...(woodTex ? { map: woodTex } : { color: C.wood })} roughness={0.82} />
      </mesh>
      <mesh geometry={trimGeo} position={[0, 0.782, 0]} castShadow receiveShadow>
        <Mat color={C.woodDark} rough={0.84} />
      </mesh>

      {/* Warm wood apron box + 2 olive & cream drawers with small maple-leaf knobs */}
      <RBox p={[0, 0.71, 0]} s={[1.84, 0.14, 0.84]} c={C.wood} rad={0.025} r={0.84} />
      {[-0.45, 0.45].map((x) => (
        <group key={x} position={[x, 0.71, 0.425]}>
          <RBox p={[0, 0, -0.004]} s={[0.8, 0.118, 0.018]} c={C.woodDark} rad={0.008} r={0.86} />
          <RBox p={[0, 0, 0.004]} s={[0.76, 0.102, 0.026]} c={C.olive} rad={0.012} r={0.88} />
          {/* Cream inset panel cleanly proud of olive drawer face by 5mm (zero Z-fighting) */}
          <RBox p={[0, 0, 0.020]} s={[0.62, 0.068, 0.010]} c={C.cream} rad={0.004} r={0.9} />
          {/* Small 3D maple-leaf drawer knob */}
          <MapleOrnament color={C.maple} stem={C.woodDark} position={[0, -0.004, 0.032]} scale={0.78} />
        </group>
      ))}

      {/* 4 sturdy tapered warm-wood legs + dark-wood foot caps + stretchers */}
      {([[-0.88, -0.37], [0.88, -0.37], [-0.88, 0.37], [0.88, 0.37]] as [number, number][]).map(([x, z], i) => (
        <group key={i} position={[x, 0, z]}>
          <mesh position={[0, 0.36, 0]} castShadow>
            <cylinderGeometry args={[0.048, 0.036, 0.72, 16]} />
            <Mat color={C.wood} rough={0.82} />
          </mesh>
          <mesh position={[0, 0.022, 0]}>
            <cylinderGeometry args={[0.038, 0.040, 0.044, 14]} />
            <Mat color={C.woodDark} rough={0.85} />
          </mesh>
        </group>
      ))}
      {[-0.88, 0.88].map((x) => (
        <RBox key={x} p={[x, 0.18, 0]} s={[0.045, 0.045, 0.7]} c={C.woodDark} rad={0.018} r={0.84} />
      ))}
      <RBox p={[0, 0.18, -0.37]} s={[1.72, 0.045, 0.045]} c={C.woodDark} rad={0.018} r={0.84} />

      {/* Interactive DiaryBook with reddish-brown cover & golden maple-leaf emblem (preserved hover/open/click) */}
      <group position={[0.3, 0.87, 0.05]} rotation={[0, 0.25, 0]}>
        <DiaryBook
          onClick={onDiaryClick}
          look={{
            back: C.brickDeep,
            spine: C.brickDeep,
            cover: C.brick,
            label: C.cream,
            maple: C.mustard,
          }}
        />
      </group>

      {/* Mustard pencil cup seated cleanly on tabletop at reserved [0.82, 0.87, -0.3] */}
      <group position={[0.82, 0.87, -0.3]}>
        <mesh position={[0, 0.095, 0]} castShadow>
          <cylinderGeometry args={[0.082, 0.068, 0.19, 20]} />
          <Mat color={C.mustard} rough={0.82} />
        </mesh>
        <mesh position={[0, 0.012, 0]}>
          <cylinderGeometry args={[0.072, 0.072, 0.024, 18]} />
          <Mat color={C.cream} rough={0.86} />
        </mesh>
        <mesh position={[0, 0.19, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.076, 0.01, 10, 24]} />
          <Mat color={C.olive} rough={0.84} />
        </mesh>
        {([
          [-0.024, 0.015, 0.14, -0.1, C.maple],
          [0.022, 0.02, -0.12, -0.08, C.olive],
          [-0.01, -0.024, 0.08, 0.14, C.brick],
        ] as [number, number, number, number, string][]).map(([x, z, rx, rz, col], i) => (
          <group key={i} position={[x, 0.14, z]} rotation={[rx, 0, rz]}>
            <mesh position={[0, 0.04, 0]} castShadow>
              <cylinderGeometry args={[0.011, 0.011, 0.18, 10]} />
              <Mat color={col} rough={0.82} />
            </mesh>
            <mesh position={[0, 0.142, 0]}>
              <coneGeometry args={[0.011, 0.026, 10]} />
              <Mat color={C.creamSoft} rough={0.84} />
            </mesh>
            <mesh position={[0, 0.153, 0]}>
              <coneGeometry args={[0.005, 0.01, 8]} />
              <Mat color={col} rough={0.8} />
            </mesh>
          </group>
        ))}
        <group position={[0.026, 0.15, -0.015]} rotation={[-0.08, 0, -0.16]}>
          <mesh position={[0, 0.045, 0]} castShadow>
            <cylinderGeometry args={[0.013, 0.011, 0.19, 12]} />
            <Mat color={C.cream} rough={0.8} />
          </mesh>
          <mesh position={[0, 0.145, 0]}>
            <sphereGeometry args={[0.014, 10, 10]} />
            <Mat color={C.maple} rough={0.8} />
          </mesh>
        </group>
      </group>
    </group>
  );
}

/* =========================================================
 * ③ CHAIR (AutumnChair)
 * - local +z = sitting front, -z = backrest (footprint 0.6 x 0.6, seat top ≈ 0.483m)
 * - Softly rounded 3D maple-leaf wooden backrest with subtle raised leaf veins on BOTH front & back
 * - Maple-orange & cream check seat cushion with cream border trim
 * - Sturdy warm-wood legs, ring stretcher & cleanly attached rear uprights (never piercing front)
 * ========================================================= */
export function AutumnChair() {
  const checkTex = getChairCheckTex();
  const backGeo = getMapleBackrestGeo();

  const veinSeg = (s: [number, number, number, number]) => {
    const [x1, y1, x2, y2] = s.map((v) => v * MAPLE_BACK_UNIT * 0.86) as [number, number, number, number];
    return { mx: (x1 + x2) / 2, my: (y1 + y2) / 2, len: Math.hypot(x2 - x1, y2 - y1), ang: Math.atan2(y2 - y1, x2 - x1) };
  };

  return (
    <group>
      {/* 4 sturdy tapered warm-wood legs + dark-wood foot caps + ring stretcher */}
      {([[-0.17, -0.17], [0.17, -0.17], [-0.17, 0.17], [0.17, 0.17]] as [number, number][]).map(([x, z], i) => (
        <group key={i} position={[x, 0, z]}>
          <mesh position={[0, 0.19, 0]} castShadow>
            <cylinderGeometry args={[0.032, 0.024, 0.38, 14]} />
            <Mat color={C.wood} rough={0.82} />
          </mesh>
          <mesh position={[0, 0.012, 0]}>
            <cylinderGeometry args={[0.025, 0.026, 0.024, 12]} />
            <Mat color={C.woodDark} rough={0.85} />
          </mesh>
        </group>
      ))}
      <mesh position={[0, 0.135, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.24, 0.014, 8, 28]} />
        <Mat color={C.woodDark} rough={0.84} />
      </mesh>

      {/* Round wooden seat pan + snugly inset cream border & plump check cushion (Stage 7-3-2: stays strictly inside seat & in front of rear uprights, top ≈ 0.483m) */}
      <mesh position={[0, 0.385, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.258, 0.252, 0.045, 28]} />
        <Mat color={C.wood} rough={0.82} />
      </mesh>
      <mesh position={[0, 0.415, 0.015]} castShadow receiveShadow>
        <cylinderGeometry args={[0.236, 0.236, 0.03, 28]} />
        <Mat color={C.cream} rough={0.9} />
      </mesh>
      <mesh position={[0, 0.4235, 0.015]} scale={[0.226, 0.0595, 0.226]} castShadow receiveShadow>
        <sphereGeometry args={[1, 22, 14]} />
        <meshStandardMaterial color="#ffffff" {...(checkTex ? { map: checkTex } : { color: C.maple })} roughness={0.92} />
      </mesh>
      {/* Cream piping ring neatly wrapping cushion perimeter (outer r = 0.236, never protrudes behind rear posts) */}
      <mesh position={[0, 0.43, 0.015]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.224, 0.012, 8, 32]} />
        <Mat color={C.cream} rough={0.9} />
      </mesh>

      {/* Two rear wooden uprights connecting wooden seat pan cleanly into back of maple backrest (zero cushion intersection) */}
      {[-0.135, 0.135].map((x) => (
        <mesh key={x} position={[x, 0.51, -0.225]} rotation={[-0.08, 0, 0]} castShadow>
          <cylinderGeometry args={[0.022, 0.024, 0.26, 12]} />
          <Mat color={C.woodDark} rough={0.84} />
        </mesh>
      ))}
      {/* Horizontal rear support crossbar neatly behind the lower backrest */}
      <mesh position={[0, 0.56, -0.245]} rotation={[0, 0, Math.PI / 2]} castShadow>
        <capsuleGeometry args={[0.018, 0.24, 4, 10]} />
        <Mat color={C.woodDark} rough={0.84} />
      </mesh>

      {/* Softly sculpted 3D maple-leaf backrest (finished front, back & beveled edges) */}
      <group position={[0, 0.70, -0.22]} rotation={[-0.08, 0, 0]}>
        <mesh geometry={backGeo} castShadow receiveShadow>
          <Mat color={C.wood} rough={0.84} />
        </mesh>
        {/* Subtle raised wood leaf veins on BOTH front (+z) and back (-z) for 360° craftsmanship */}
        {([-0.032, 0.032] as const).map((vz) =>
          MAPLE_VEINS.map((v, i) => {
            const s = veinSeg(v);
            return (
              <mesh key={`${vz}-${i}`} position={[s.mx, s.my, vz]} rotation={[0, 0, s.ang]} castShadow>
                <boxGeometry args={[s.len, 0.011, 0.008]} />
                <Mat color={C.woodDark} rough={0.86} />
              </mesh>
            );
          }),
        )}
      </group>
    </group>
  );
}
