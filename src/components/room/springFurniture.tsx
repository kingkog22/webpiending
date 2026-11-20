import * as THREE from "three";
import { Blossom, DiaryBook, Mat, RBox, getFlowerLeafGeo } from "./Models";

/**
 * Spring (봄) designs for the 3 starter furniture pieces: bed / desk / chair.
 * Registered through themeSystem `furnitureRenderers`, so ONLY the spring theme renders them;
 * basic, other seasons, shared rooms and legacy snapshots keep their existing models.
 *
 * Keeps the basic footprint, surface heights (bed 0.63 / desk 0.87), chair seat height (~0.48),
 * chair front (+z) and bed head (-z) so placement, collision, seating, lying, cushion snaps and the
 * diary hover/click behave exactly as before. Every part is a primitive or a cached low-poly geometry.
 */
export const SPRING_FURNITURE_PALETTE = {
  pink: "#F4C5CC",
  pinkDeep: "#E6A9B5",
  cream: "#FFF5E6",
  sprout: "#BDD3B1",
  sproutDeep: "#9DBB91",
  butter: "#FCE8A6",
  wood: "#D8BC96",
  woodTrim: "#C9AC85",
} as const;
const C = SPRING_FURNITURE_PALETTE;

/* ---------- cached geometries ---------- */
const archCache = new Map<string, THREE.ExtrudeGeometry>();
/** Headboard-style arch: flat bottom at y=0, straight sides up to `hb`, elliptical crown of height `archH`, centered in x/z. */
function getArchGeo(w: number, hb: number, archH: number, d: number, b: number) {
  const key = [w, hb, archH, d, b].join("|");
  const hit = archCache.get(key);
  if (hit) return hit;
  const iw = w - 2 * b;
  const s = new THREE.Shape();
  s.moveTo(-iw / 2, 0);
  s.lineTo(iw / 2, 0);
  s.lineTo(iw / 2, hb - b);
  s.absellipse(0, hb - b, iw / 2, archH - b, 0, Math.PI, false);
  s.lineTo(-iw / 2, 0);
  const g = new THREE.ExtrudeGeometry(s, {
    depth: d - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: 2, curveSegments: 20,
  });
  g.translate(0, b, -(d - 2 * b) / 2);
  g.computeVertexNormals();
  archCache.set(key, g);
  return g;
}

const slabCache = new Map<string, THREE.ExtrudeGeometry>();
/** Horizontal slab with rounded plan corners (radius `cr`) and softly beveled edges, centered at origin. */
function getSlabGeo(w: number, d: number, t: number, cr: number, b = 0.012) {
  const key = [w, d, t, cr, b].join("|");
  const hit = slabCache.get(key);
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
    depth: t - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: 2, curveSegments: 10,
  });
  g.rotateX(-Math.PI / 2); // extrusion axis -> +y, plan -> x/z
  g.center();
  g.computeVertexNormals();
  slabCache.set(key, g);
  return g;
}

function Arch({ p, w, hb, archH, d, c, b = 0.03, rough = 0.8 }: {
  p: [number, number, number]; w: number; hb: number; archH: number; d: number; c: string; b?: number; rough?: number;
}) {
  return (
    <mesh geometry={getArchGeo(w, hb, archH, d, b)} position={p} castShadow receiveShadow>
      <Mat color={c} rough={rough} />
    </mesh>
  );
}

function Slab({ p, w, d, t, cr, c, rough = 0.78 }: {
  p: [number, number, number]; w: number; d: number; t: number; cr: number; c: string; rough?: number;
}) {
  return (
    <mesh geometry={getSlabGeo(w, d, t, cr)} position={p} castShadow receiveShadow>
      <Mat color={c} rough={rough} />
    </mesh>
  );
}

/** Squashed sphere "pillow" lobe. */
function Lobe({ p, s, c, rough = 0.9 }: { p: [number, number, number]; s: [number, number, number]; c: string; rough?: number }) {
  return (
    <mesh position={p} scale={s} castShadow receiveShadow>
      <sphereGeometry args={[1, 20, 14]} />
      <Mat color={c} rough={rough} />
    </mesh>
  );
}

/* =========================================================
 * BED — light-wood rounded frame, arched headboard with a 3D blossom, cream mattress,
 * pink duvet with soft cream cherry-blossom embroidery. Top surface = 0.63m (unchanged).
 * ========================================================= */
export function SpringBed() {
  return (
    <group>
      {/* 4 rounded legs */}
      {([[-0.7, -1.08], [0.7, -1.08], [-0.7, 1.08], [0.7, 1.08]] as [number, number][]).map(([x, z], i) => (
        <mesh key={i} position={[x, 0.09, z]} castShadow>
          <cylinderGeometry args={[0.055, 0.042, 0.18, 16]} />
          <Mat color={C.woodTrim} rough={0.8} />
        </mesh>
      ))}
      {/* wooden base + capsule side rails (round, soft frame silhouette) */}
      <RBox p={[0, 0.23, 0]} s={[1.5, 0.22, 2.36]} c={C.wood} rad={0.06} r={0.8} />
      {[-0.74, 0.74].map((x) => (
        <mesh key={x} position={[x, 0.27, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
          <capsuleGeometry args={[0.06, 2.1, 6, 14]} />
          <Mat color={C.wood} rough={0.8} />
        </mesh>
      ))}
      {/* low rounded footboard with a capsule top rail */}
      <RBox p={[0, 0.37, 1.17]} s={[1.5, 0.3, 0.07]} c={C.wood} rad={0.03} r={0.8} />
      <mesh position={[0, 0.55, 1.17]} rotation={[0, 0, Math.PI / 2]} castShadow>
        <capsuleGeometry args={[0.05, 1.4, 6, 14]} />
        <Mat color={C.woodTrim} rough={0.8} />
      </mesh>
      {/* arched headboard: wooden crown + cream upholstered panel */}
      <Arch p={[0, 0.12, -1.13]} w={1.56} hb={0.6} archH={0.42} d={0.11} c={C.wood} />
      <Arch p={[0, 0.2, -1.08]} w={1.34} hb={0.5} archH={0.34} d={0.06} c={C.cream} b={0.015} rough={0.9} />
      {/* small 3D cherry blossoms on the headboard panel (front face at z ≈ -1.05) */}
      <Blossom color={C.pink} center={C.butter} position={[0, 0.96, -1.043]} scale={2.4} />
      <Blossom color={C.pink} center={C.butter} position={[0.3, 0.84, -1.043]} rotation={[0, 0, 0.5]} scale={1.2} />
      <Blossom color={C.pink} center={C.butter} position={[-0.29, 0.86, -1.043]} rotation={[0, 0, 1.1]} scale={1.0} />
      {/* thick cream mattress */}
      <RBox p={[0, 0.45, 0.02]} s={[1.5, 0.26, 2.24]} c={C.cream} rad={0.065} r={0.88} />
      {/* puffy pastel-pink duvet (top at 0.63m) + cream fold-over collar */}
      <RBox p={[0, 0.54, 0.36]} s={[1.54, 0.18, 1.56]} c={C.pink} rad={0.065} r={0.92} />
      <RBox p={[0, 0.585, -0.35]} s={[1.55, 0.1, 0.24]} c={C.cream} rad={0.045} r={0.9} />
      <RBox p={[0, 0.59, -0.23]} s={[1.53, 0.08, 0.06]} c={C.cream} rad={0.025} r={0.9} />
      <RBox p={[0, 0.545, 0.88]} s={[1.55, 0.175, 0.22]} c={C.pinkDeep} rad={0.05} r={0.92} />
      {/* soft cream blossom embroidery lying on the duvet (few, scattered, not repeating) */}
      {([[-0.44, 0.5, 0.3, 1.7], [0.3, 0.22, 1.1, 1.9], [-0.12, 0.02, 2.2, 1.3], [0.52, 0.62, 0.7, 1.2]] as [number, number, number, number][]).map(([x, z, rot, sc], i) => (
        <Blossom key={i} color={C.cream} center={C.butter} position={[x, 0.632, z]} rotation={[-Math.PI / 2, 0, rot]} scale={sc} />
      ))}
      {([[0.56, 0.4], [-0.62, 0.16], [0.6, -0.08], [-0.28, 0.62], [0.05, 0.45]] as [number, number][]).map(([x, z], i) => (
        <mesh key={i} position={[x, 0.631, z]} scale={[1, 0.4, 1]}>
          <sphereGeometry args={[0.014, 10, 8]} />
          <Mat color={C.cream} rough={0.9} />
        </mesh>
      ))}
      {/* plump pillow with soft pink piping */}
      <group position={[0, 0.69, -0.82]} rotation={[0.12, 0, 0]}>
        <RBox p={[0, 0, 0]} s={[0.92, 0.16, 0.42]} c={C.cream} rad={0.075} r={0.9} />
        <mesh position={[0, 0.01, 0]} scale={[1.9, 0.38, 0.85]} castShadow>
          <sphereGeometry args={[0.23, 20, 16]} />
          <Mat color={C.cream} rough={0.9} />
        </mesh>
        <RBox p={[0, -0.01, 0]} s={[0.95, 0.05, 0.44]} c={C.pink} rad={0.022} r={0.88} />
      </group>
    </group>
  );
}

/* =========================================================
 * DESK — round-cornered light-wood top (0.87m), cream + pink drawers with flower knobs,
 * blossom diary, sprout-green pencil cup. Diary hover/click preserved (same DiaryBook).
 * ========================================================= */
export function SpringDesk({ onDiaryClick }: { onDiaryClick?: (() => void) | undefined }) {
  return (
    <group>
      {/* round-cornered tabletop (top surface y = 0.87) + lower molding */}
      <Slab p={[0, 0.83, 0]} w={2.0} d={0.96} t={0.08} cr={0.22} c={C.wood} />
      <Slab p={[0, 0.782, 0]} w={1.92} d={0.88} t={0.03} cr={0.2} c={C.woodTrim} rough={0.8} />
      {/* apron + two drawers (cream / pink) with small flower knobs */}
      <RBox p={[0, 0.71, 0]} s={[1.84, 0.14, 0.84]} c={C.wood} rad={0.025} r={0.8} />
      {([[-0.45, C.cream, C.pink], [0.45, C.pink, C.cream]] as [number, string, string][]).map(([x, face, petal]) => (
        <group key={x} position={[x, 0.71, 0.425]}>
          <RBox p={[0, 0, -0.005]} s={[0.81, 0.12, 0.018]} c={C.woodTrim} rad={0.008} r={0.85} />
          <RBox p={[0, 0, 0]} s={[0.76, 0.1, 0.028]} c={face} rad={0.012} r={0.85} />
          <Blossom color={petal} center={C.butter} position={[0, 0, 0.02]} scale={0.85} />
        </group>
      ))}
      {/* 4 tapered legs + cream foot caps + stretchers */}
      {([[-0.88, -0.37], [0.88, -0.37], [-0.88, 0.37], [0.88, 0.37]] as [number, number][]).map(([x, z], i) => (
        <group key={i} position={[x, 0, z]}>
          <mesh position={[0, 0.36, 0]} castShadow>
            <cylinderGeometry args={[0.048, 0.034, 0.72, 16]} />
            <Mat color={C.wood} rough={0.78} />
          </mesh>
          <mesh position={[0, 0.02, 0]}>
            <cylinderGeometry args={[0.036, 0.038, 0.04, 14]} />
            <Mat color={C.cream} rough={0.85} />
          </mesh>
        </group>
      ))}
      {[-0.88, 0.88].map((x) => (
        <RBox key={x} p={[x, 0.18, 0]} s={[0.045, 0.045, 0.7]} c={C.woodTrim} rad={0.018} r={0.8} />
      ))}
      <RBox p={[0, 0.18, -0.37]} s={[1.72, 0.045, 0.045]} c={C.woodTrim} rad={0.018} r={0.8} />

      {/* pastel blossom diary (same interactive DiaryBook, spring cover) */}
      <group position={[0.3, 0.87, 0.05]} rotation={[0, 0.25, 0]}>
        <DiaryBook
          onClick={onDiaryClick}
          look={{ back: C.pinkDeep, spine: C.pinkDeep, cover: C.pink, label: C.cream, blossom: C.pinkDeep }}
        />
      </group>

      {/* sprout-green pencil cup with pastel pencils & pen at reserved [0.82, -0.3] */}
      <group position={[0.82, 0.87, -0.3]}>
        <mesh position={[0, 0.095, 0]} castShadow>
          <cylinderGeometry args={[0.082, 0.068, 0.19, 20]} />
          <Mat color={C.sprout} rough={0.72} />
        </mesh>
        <mesh position={[0, 0.012, 0]}>
          <cylinderGeometry args={[0.072, 0.072, 0.024, 18]} />
          <Mat color={C.cream} rough={0.82} />
        </mesh>
        <mesh position={[0, 0.19, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.076, 0.01, 10, 24]} />
          <Mat color={C.sproutDeep} rough={0.78} />
        </mesh>
        {([
          [-0.024, 0.015, 0.14, -0.1, C.pink],
          [0.022, 0.02, -0.12, -0.08, C.butter],
          [-0.01, -0.024, 0.08, 0.14, C.cream],
        ] as [number, number, number, number, string][]).map(([x, z, rx, rz, col], i) => (
          <group key={i} position={[x, 0.14, z]} rotation={[rx, 0, rz]}>
            <mesh position={[0, 0.04, 0]} castShadow>
              <cylinderGeometry args={[0.011, 0.011, 0.18, 10]} />
              <Mat color={col} rough={0.78} />
            </mesh>
            <mesh position={[0, 0.142, 0]}>
              <coneGeometry args={[0.011, 0.026, 10]} />
              <Mat color={C.wood} rough={0.8} />
            </mesh>
            <mesh position={[0, 0.153, 0]}>
              <coneGeometry args={[0.005, 0.01, 8]} />
              <Mat color={col} rough={0.75} />
            </mesh>
          </group>
        ))}
        {/* cream pen with pink clicker cap */}
        <group position={[0.026, 0.15, -0.015]} rotation={[-0.08, 0, -0.16]}>
          <mesh position={[0, 0.045, 0]} castShadow>
            <cylinderGeometry args={[0.013, 0.011, 0.19, 12]} />
            <Mat color={C.cream} rough={0.72} />
          </mesh>
          <mesh position={[0, 0.145, 0]}>
            <sphereGeometry args={[0.014, 10, 10]} />
            <Mat color={C.pink} rough={0.72} />
          </mesh>
        </group>
      </group>
    </group>
  );
}

/* =========================================================
 * CHAIR — local +z = sitting front, -z = backrest. Petal-lobed pink backrest with cream blossom,
 * round plush pink seat cushion with cream piping, light-wood legs. Seat top ≈ 0.483m (unchanged).
 * ========================================================= */
const BACK_LOBES: [number, number, number, number][] = [
  // x, y, rx, ry — overlapping rounded lobes read as flower petals from every side
  [0, -0.04, 0.24, 0.12],
  [-0.14, 0.04, 0.12, 0.1],
  [0.14, 0.04, 0.12, 0.1],
  [0, 0.07, 0.1, 0.09],
];

export function SpringChair() {
  return (
    <group>
      {/* 4 tapered light-wood legs inside the round seat + ring stretcher */}
      {([[-0.17, -0.17], [0.17, -0.17], [-0.17, 0.17], [0.17, 0.17]] as [number, number][]).map(([x, z], i) => (
        <group key={i} position={[x, 0, z]}>
          <mesh position={[0, 0.19, 0]} castShadow>
            <cylinderGeometry args={[0.032, 0.022, 0.38, 14]} />
            <Mat color={C.wood} rough={0.78} />
          </mesh>
          <mesh position={[0, 0.012, 0]}>
            <cylinderGeometry args={[0.023, 0.024, 0.024, 12]} />
            <Mat color={C.cream} rough={0.85} />
          </mesh>
        </group>
      ))}
      <mesh position={[0, 0.13, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.24, 0.013, 8, 28]} />
        <Mat color={C.woodTrim} rough={0.8} />
      </mesh>
      {/* round wooden seat base, cream under-plate, puffy pink cushion, cream piping + button */}
      <mesh position={[0, 0.385, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.25, 0.25, 0.045, 28]} />
        <Mat color={C.wood} rough={0.78} />
      </mesh>
      <mesh position={[0, 0.415, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.285, 0.285, 0.03, 28]} />
        <Mat color={C.cream} rough={0.88} />
      </mesh>
      <Lobe p={[0, 0.4235, 0]} s={[0.27, 0.0594, 0.27]} c={C.pink} />
      <mesh position={[0, 0.43, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.262, 0.012, 8, 32]} />
        <Mat color={C.cream} rough={0.88} />
      </mesh>
      <Lobe p={[0, 0.481, 0]} s={[0.022, 0.013, 0.022]} c={C.cream} />
      {/* 2 wooden backrest support posts */}
      {[-0.16, 0.16].map((x) => (
        <group key={x} position={[x, 0.58, -0.22]} rotation={[-0.06, 0, 0]}>
          <mesh castShadow>
            <cylinderGeometry args={[0.024, 0.028, 0.38, 14]} />
            <Mat color={C.wood} rough={0.78} />
          </mesh>
        </group>
      ))}
      {/* petal-lobed backrest: wooden rim/back plate behind, pink lobes in front, cream blossom */}
      <group position={[0, 0.74, -0.22]} rotation={[-0.05, 0, 0]}>
        {BACK_LOBES.map(([x, y, rx, ry], i) => (
          <Lobe key={`w${i}`} p={[x, y, -0.035 - i * 0.002]} s={[rx + 0.014, ry + 0.014, 0.03]} c={C.wood} rough={0.78} />
        ))}
        {BACK_LOBES.map(([x, y, rx, ry], i) => (
          <Lobe key={`p${i}`} p={[x, y, 0.012 + i * 0.003]} s={[rx, ry, 0.048]} c={C.pink} />
        ))}
        <Blossom color={C.cream} center={C.butter} position={[0, -0.01, 0.066]} scale={1.0} />
      </group>
    </group>
  );
}

/* =========================================================
 * Stage 5-3: 16 Spring Purchasable Furniture Models
 * ========================================================= */

const petalSlabCache = new Map<string, THREE.ExtrudeGeometry>();
/** Cached 5-petal sakura slab in the X-Z plane, centered at origin, thickness `t` along Y. */
function getPetalSlabGeo(radius: number, t: number, indent = 0.24, b = 0.012): THREE.ExtrudeGeometry {
  const key = [radius, t, indent, b].join("|");
  const hit = petalSlabCache.get(key);
  if (hit) return hit;
  const s = new THREE.Shape();
  const N = 80;
  const r0 = Math.max(0.05, radius - b);
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * Math.PI * 2;
    // 5 smooth lobes with subtle petal notch at each crest
    const lobe = Math.cos(5 * a);
    const notch = -0.045 * Math.pow(Math.max(0, lobe), 6);
    const r = r0 * (1 - indent * 0.5 + indent * 0.5 * lobe + notch);
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) s.moveTo(x, y); else s.lineTo(x, y);
  }
  const depth = Math.max(0.002, t - 2 * b);
  const g = new THREE.ExtrudeGeometry(s, {
    depth, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: 2, curveSegments: 12,
  });
  g.rotateX(-Math.PI / 2);
  g.center();
  g.computeVertexNormals();
  petalSlabCache.set(key, g);
  return g;
}

let partitionTexCache: THREE.CanvasTexture | null = null;
/** Cached cream fabric texture with delicate sakura branch & drifting petals (used on both faces of SpringPartition). */
function getSpringPartitionTex(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  if (partitionTexCache) return partitionTexCache;
  const cv = document.createElement("canvas");
  cv.width = 256; cv.height = 512;
  const g = cv.getContext("2d");
  if (!g) return null;
  const grad = g.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, "#FFF8EC");
  grad.addColorStop(1, "#FBECE6");
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 512);
  // Subtle curved sakura branch
  g.strokeStyle = "#C9AC85";
  g.lineWidth = 5;
  g.lineCap = "round";
  g.beginPath();
  g.moveTo(16, 170);
  g.quadraticCurveTo(115, 130, 232, 85);
  g.stroke();
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(118, 132);
  g.quadraticCurveTo(160, 165, 210, 178);
  g.stroke();
  // Small blossoms along branch
  const drawFlower = (cx: number, cy: number, r: number) => {
    g.fillStyle = "#F4C5CC";
    for (let i = 0; i < 5; i++) {
      const a = (i * Math.PI * 2) / 5 - Math.PI / 2;
      g.beginPath();
      g.ellipse(cx + Math.cos(a) * r, cy + Math.sin(a) * r, r * 0.78, r * 0.52, a, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = "#FCE8A6";
    g.beginPath();
    g.arc(cx, cy, r * 0.45, 0, Math.PI * 2);
    g.fill();
  };
  drawFlower(78, 148, 10);
  drawFlower(145, 118, 12);
  drawFlower(208, 96, 9);
  drawFlower(188, 172, 10);
  // Gentle drifting petals in lower area
  g.fillStyle = "rgba(244, 197, 204, 0.78)";
  for (const [px, py, rot] of [[60, 260, 0.4], [150, 310, -0.5], [95, 385, 0.8], [190, 420, -0.3], [52, 445, 0.2]] as [number, number, number][]) {
    g.save();
    g.translate(px, py);
    g.rotate(rot);
    g.beginPath();
    g.ellipse(0, 0, 8, 4.5, 0, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  partitionTexCache = tex;
  return tex;
}

let springSceneTexCache: THREE.CanvasTexture | null = null;
/** Cached spring landscape painting (sakura tree, sprout-green hill, warm pastel sky) for Frame & TV screen. */
function getSpringLandscapeTex(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  if (springSceneTexCache) return springSceneTexCache;
  const cv = document.createElement("canvas");
  cv.width = 256; cv.height = 192;
  const g = cv.getContext("2d");
  if (!g) return null;
  // Warm spring sky gradient
  const sky = g.createLinearGradient(0, 0, 0, 140);
  sky.addColorStop(0, "#F9DCE4");
  sky.addColorStop(0.55, "#FFF3E1");
  sky.addColorStop(1, "#FCE8A6");
  g.fillStyle = sky;
  g.fillRect(0, 0, 256, 192);
  // Soft butter-yellow sun
  g.fillStyle = "#FFF7CC";
  g.beginPath(); g.arc(204, 42, 22, 0, Math.PI * 2); g.fill();
  // Fluffy cream clouds
  g.fillStyle = "rgba(255,250,242,0.85)";
  for (const [cx, cy, r] of [[52, 38, 14], [68, 34, 17], [84, 39, 13], [148, 56, 11], [162, 54, 13]] as [number, number, number][]) {
    g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill();
  }
  // Sprout-green rolling hills
  g.fillStyle = "#C8DCBC";
  g.beginPath(); g.ellipse(190, 176, 130, 56, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = "#BDD3B1";
  g.beginPath(); g.ellipse(76, 184, 145, 58, 0, 0, Math.PI * 2); g.fill();
  // Sakura tree trunk + branches
  g.strokeStyle = "#A98766";
  g.lineWidth = 10;
  g.lineCap = "round";
  g.beginPath(); g.moveTo(88, 152); g.quadraticCurveTo(90, 118, 92, 96); g.stroke();
  g.lineWidth = 5;
  g.beginPath(); g.moveTo(90, 118); g.lineTo(66, 98); g.moveTo(91, 112); g.lineTo(116, 95); g.stroke();
  // Sakura canopy clusters
  for (const [cx, cy, r, col] of [
    [92, 74, 28, "#F4C5CC"], [64, 88, 22, "#FADAE0"], [118, 86, 23, "#F4C5CC"],
    [80, 96, 20, "#E9B3BF"], [106, 66, 19, "#FFF0F3"],
  ] as [number, number, number, string][]) {
    g.fillStyle = col;
    g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill();
  }
  // Falling petals in air
  g.fillStyle = "#F4C5CC";
  for (const [px, py] of [[146, 92], [168, 108], [186, 84], [154, 128], [210, 118], [40, 118]] as [number, number][]) {
    g.beginPath(); g.ellipse(px, py, 4, 2.2, 0.5, 0, Math.PI * 2); g.fill();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  springSceneTexCache = tex;
  return tex;
}

/* =========================================================
 * ① SOFA — rounded cream frame, plush pastel-pink seat (top 0.50m) & backrest,
 * small 3D sakura ornament on backrest, light-wood legs. Seating & cushion snap preserved.
 * ========================================================= */
export function SpringSofa() {
  return (
    <group>
      {/* 4 short tapered light-wood legs + wooden base apron */}
      {([[-0.82, -0.32], [0.82, -0.32], [-0.82, 0.32], [0.82, 0.32]] as [number, number][]).map(([x, z], i) => (
        <mesh key={i} position={[x, 0.06, z]} castShadow>
          <cylinderGeometry args={[0.045, 0.032, 0.12, 14]} />
          <Mat color={C.wood} rough={0.78} />
        </mesh>
      ))}
      <RBox p={[0, 0.135, 0]} s={[1.88, 0.07, 0.84]} c={C.wood} rad={0.028} r={0.8} />
      {/* rounded cream frame: lower deck, outer back shell, and rounded cream armrests */}
      <RBox p={[0, 0.24, 0.01]} s={[1.86, 0.16, 0.85]} c={C.cream} rad={0.058} r={0.9} />
      <RBox p={[0, 0.61, -0.34]} s={[1.9, 0.7, 0.19]} c={C.cream} rad={0.075} r={0.9} />
      {[-0.88, 0.88].map((x) => (
        <group key={x} position={[x, 0.44, 0.01]}>
          <RBox p={[0, 0, 0]} s={[0.24, 0.44, 0.86]} c={C.cream} rad={0.085} r={0.9} />
          <mesh position={[0, 0.2, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
            <capsuleGeometry args={[0.115, 0.64, 6, 14]} />
            <Mat color={C.cream} rough={0.9} />
          </mesh>
        </group>
      ))}
      {/* 2 plush pastel-pink seat cushions (top reaches y = 0.50m) */}
      {[-0.425, 0.425].map((x) => (
        <group key={x} position={[x, 0.41, 0.04]}>
          <RBox p={[0, 0, 0]} s={[0.83, 0.18, 0.74]} c={C.pink} rad={0.068} r={0.92} />
          <RBox p={[0, -0.062, 0.01]} s={[0.84, 0.036, 0.75]} c={C.cream} rad={0.016} r={0.88} />
        </group>
      ))}
      {/* 2 plush pastel-pink backrest cushions with small 3D sakura ornament */}
      {[-0.425, 0.425].map((x) => (
        <group key={x} position={[x, 0.7, -0.24]} rotation={[-0.08, 0, 0]}>
          <RBox p={[0, 0, 0]} s={[0.82, 0.44, 0.22]} c={C.pink} rad={0.08} r={0.92} />
          <Blossom color={C.cream} center={C.butter} position={[0, 0.02, 0.114]} scale={1.25} />
        </group>
      ))}
    </group>
  );
}

/* =========================================================
 * ② ROUND TABLE — 5-petal sakura tabletop (top = 0.68m), pastel-pink top + cream rim,
 * light-wood legs. Surface height & prop placement preserved.
 * ========================================================= */
export function SpringRoundTable() {
  const topGeo = getPetalSlabGeo(0.515, 0.042, 0.2, 0.012);
  const rimGeo = getPetalSlabGeo(0.54, 0.034, 0.2, 0.01);
  return (
    <group>
      {/* Cream petal rim underneath + pastel-pink petal top (exact top y = 0.68m) */}
      <mesh geometry={rimGeo} position={[0, 0.642, 0]} castShadow receiveShadow>
        <Mat color={C.cream} rough={0.86} />
      </mesh>
      <mesh geometry={topGeo} position={[0, 0.659, 0]} castShadow receiveShadow>
        <Mat color={C.pink} rough={0.86} />
      </mesh>
      {/* Subtle butter-yellow center inlay flush on top */}
      <mesh position={[0, 0.6805, 0]} receiveShadow>
        <cylinderGeometry args={[0.11, 0.11, 0.002, 24]} />
        <Mat color={C.cream} rough={0.88} />
      </mesh>
      {/* Under-top wooden apron ring */}
      <mesh position={[0, 0.605, 0]} castShadow>
        <cylinderGeometry args={[0.31, 0.28, 0.042, 24]} />
        <Mat color={C.woodTrim} rough={0.8} />
      </mesh>
      {/* 4 slightly splayed tapered light-wood legs + lower ring stretcher */}
      {[0, 1, 2, 3].map((i) => {
        const a = (i * Math.PI) / 2 + Math.PI / 4;
        const x = Math.cos(a) * 0.28;
        const z = Math.sin(a) * 0.28;
        return (
          <group key={i} position={[x, 0, z]}>
            <mesh position={[0, 0.305, 0]} rotation={[Math.sin(a) * 0.07, 0, -Math.cos(a) * 0.07]} castShadow>
              <cylinderGeometry args={[0.036, 0.026, 0.61, 14]} />
              <Mat color={C.wood} rough={0.78} />
            </mesh>
            <mesh position={[Math.cos(a) * 0.02, 0.014, Math.sin(a) * 0.02]}>
              <cylinderGeometry args={[0.027, 0.028, 0.028, 12]} />
              <Mat color={C.cream} rough={0.85} />
            </mesh>
          </group>
        );
      })}
      <mesh position={[0, 0.18, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.28, 0.015, 8, 28]} />
        <Mat color={C.woodTrim} rough={0.8} />
      </mesh>
    </group>
  );
}

/* =========================================================
 * ③ SIDE TABLE — rounded cream body (top = 0.58m), pastel-pink drawer,
 * 3D flower knob, short rounded light-wood legs.
 * ========================================================= */
export function SpringSideTable() {
  return (
    <group>
      {/* Rounded cream top (exact top y = 0.58m) + rounded cream cabinet body */}
      <Slab p={[0, 0.556, 0]} w={0.68} d={0.68} t={0.048} cr={0.14} c={C.wood} rough={0.78} />
      <RBox p={[0, 0.42, 0]} s={[0.62, 0.23, 0.62]} c={C.cream} rad={0.045} r={0.86} />
      {/* Pastel-pink drawer front + 3D flower knob */}
      <RBox p={[0, 0.42, 0.312]} s={[0.5, 0.15, 0.026]} c={C.pink} rad={0.014} r={0.88} />
      <Blossom color={C.cream} center={C.butter} position={[0, 0.42, 0.332]} scale={0.95} />
      {/* Lower light-wood shelf + miniature sprout tray */}
      <Slab p={[0, 0.16, 0]} w={0.58} d={0.58} t={0.04} cr={0.12} c={C.cream} rough={0.86} />
      <RBox p={[-0.04, 0.195, 0]} s={[0.26, 0.032, 0.2]} c={C.sprout} rad={0.01} r={0.88} />
      <RBox p={[0.02, 0.225, 0.01]} s={[0.22, 0.028, 0.18]} c={C.butter} rad={0.01} r={0.88} />
      {/* 4 short rounded light-wood legs */}
      {([[-0.23, -0.23], [0.23, -0.23], [-0.23, 0.23], [0.23, 0.23]] as [number, number][]).map(([x, z], i) => (
        <mesh key={i} position={[x, 0.155, z]} castShadow>
          <cylinderGeometry args={[0.038, 0.028, 0.31, 14]} />
          <Mat color={C.wood} rough={0.78} />
        </mesh>
      ))}
    </group>
  );
}

/* =========================================================
 * ④ BOOKSHELF — arched top frame, cream body + light-wood shelves (top = 1.80m),
 * pink/sprout/butter books + spring decor objects.
 * ========================================================= */
export function SpringBookshelf() {
  const springBooks = [C.pink, C.sprout, C.butter, C.pinkDeep, C.cream];
  return (
    <group>
      {/* 4 short rounded wood feet */}
      {([[-0.6, -0.22], [0.6, -0.22], [-0.6, 0.22], [0.6, 0.22]] as [number, number][]).map(([x, z], i) => (
        <mesh key={i} position={[x, 0.04, z]} castShadow>
          <cylinderGeometry args={[0.04, 0.032, 0.08, 12]} />
          <Mat color={C.woodTrim} rough={0.8} />
        </mesh>
      ))}
      {/* Cream body walls + rear arched crown panel (top flat shelf stays at y = 1.80m) */}
      <RBox p={[0, 0.93, -0.24]} s={[1.36, 1.72, 0.05]} c={C.cream} rad={0.018} r={0.88} />
      <RBox p={[-0.65, 0.93, 0]} s={[0.08, 1.72, 0.54]} c={C.cream} rad={0.028} r={0.86} />
      <RBox p={[0.65, 0.93, 0]} s={[0.08, 1.72, 0.54]} c={C.cream} rad={0.028} r={0.86} />
      {/* Decorative arched crown backplate rising softly behind the top shelf */}
      <Arch p={[0, 1.78, -0.235]} w={1.34} hb={0.04} archH={0.22} d={0.06} c={C.cream} b={0.018} rough={0.86} />
      <Arch p={[0, 1.8, -0.202]} w={1.16} hb={0.03} archH={0.16} d={0.02} c={C.pink} b={0.008} rough={0.88} />
      {/* Light-wood shelves (top surface exact y = 1.80m) */}
      <RBox p={[0, 0.11, 0]} s={[1.38, 0.07, 0.56]} c={C.wood} rad={0.022} r={0.78} />
      <RBox p={[0, 0.65, 0]} s={[1.3, 0.05, 0.52]} c={C.wood} rad={0.018} r={0.78} />
      <RBox p={[0, 1.19, 0]} s={[1.3, 0.05, 0.52]} c={C.wood} rad={0.018} r={0.78} />
      <RBox p={[0, 1.765, 0]} s={[1.4, 0.07, 0.58]} c={C.wood} rad={0.028} r={0.78} />
      {/* Vertical bay dividers */}
      <RBox p={[0.16, 0.38, -0.01]} s={[0.038, 0.48, 0.48]} c={C.cream} rad={0.012} r={0.88} />
      <RBox p={[-0.18, 0.92, -0.01]} s={[0.038, 0.48, 0.48]} c={C.cream} rad={0.012} r={0.88} />
      <RBox p={[0.2, 1.46, -0.01]} s={[0.038, 0.48, 0.48]} c={C.cream} rad={0.012} r={0.88} />
      {/* Row 1: spring books + butter-yellow basket */}
      {[[-0.51, 0.38, 0.09, C.pink], [-0.41, 0.41, 0.095, C.sprout], [-0.31, 0.35, 0.085, C.butter], [-0.21, 0.39, 0.09, C.pinkDeep], [-0.11, 0.37, 0.085, C.cream]].map(([x, h, w, col], i) => (
        <RBox key={`b1-${i}`} p={[x as number, 0.145 + (h as number) / 2, 0.01]} s={[w as number, h as number, 0.32]} c={col as string} rad={0.014} r={0.86} />
      ))}
      <RBox p={[0.41, 0.27, 0.02]} s={[0.34, 0.24, 0.34]} c={C.butter} rad={0.028} r={0.88} />
      <RBox p={[0.41, 0.395, 0.02]} s={[0.36, 0.036, 0.36]} c={C.wood} rad={0.012} r={0.82} />
      {/* Row 2: mini sakura bud vase on left + spring books on right */}
      <group position={[-0.42, 0.675, 0.02]}>
        <mesh position={[0, 0.09, 0]} castShadow>
          <cylinderGeometry args={[0.055, 0.075, 0.18, 16]} />
          <Mat color={C.pink} rough={0.8} />
        </mesh>
        <mesh position={[0, 0.22, 0]} castShadow>
          <sphereGeometry args={[0.075, 14, 12]} />
          <Mat color={C.sprout} rough={0.88} />
        </mesh>
        <Blossom color={C.cream} center={C.butter} position={[0, 0.26, 0.068]} scale={0.9} />
      </group>
      {[0, 1, 2, 3, 4].map((i) => {
        const h = 0.34 + (i % 3) * 0.04;
        const w = i % 2 === 0 ? 0.095 : 0.08;
        return <RBox key={`b2-${i}`} p={[-0.04 + i * 0.105, 0.675 + h / 2, 0.01]} s={[w, h, 0.31]} c={springBooks[i % springBooks.length]!} rad={0.014} r={0.86} />;
      })}
      <RBox p={[0.5, 0.83, 0.01]} s={[0.08, 0.34, 0.31]} c={C.sprout} rad={0.014} r={0.86} rot={[0, 0, 0.22]} />
      {/* Row 3: spring books + mini ceramic bunny/egg orb decor */}
      {[0, 1, 2, 3, 4].map((i) => {
        const h = 0.36 - (i % 2) * 0.04;
        return <RBox key={`b3-${i}`} p={[-0.51 + i * 0.105, 1.215 + h / 2, 0.01]} s={[0.09, h, 0.31]} c={springBooks[(i + 2) % springBooks.length]!} rad={0.014} r={0.86} />;
      })}
      <group position={[0.42, 1.215, 0.02]}>
        <RBox p={[0, 0.032, 0]} s={[0.26, 0.056, 0.24]} c={C.sprout} rad={0.012} r={0.86} />
        <RBox p={[0, 0.086, 0]} s={[0.22, 0.048, 0.21]} c={C.pink} rad={0.012} r={0.86} />
        <mesh position={[0, 0.18, 0]} scale={[0.9, 1.1, 0.9]} castShadow>
          <sphereGeometry args={[0.068, 16, 14]} />
          <Mat color={C.butter} rough={0.82} />
        </mesh>
      </group>
    </group>
  );
}

/* =========================================================
 * ⑤ WARDROBE — cream body, rounded pastel-pink double doors,
 * sakura knobs, subtle drifting petal inlays on door panels.
 * ========================================================= */
export function SpringWardrobe() {
  return (
    <group>
      {([[-0.58, -0.28], [0.58, -0.28], [-0.58, 0.28], [0.58, 0.28]] as [number, number][]).map(([x, z], i) => (
        <mesh key={i} position={[x, 0.045, z]} castShadow>
          <cylinderGeometry args={[0.048, 0.036, 0.09, 14]} />
          <Mat color={C.woodTrim} rough={0.8} />
        </mesh>
      ))}
      <RBox p={[0, 0.12, 0]} s={[1.42, 0.09, 0.78]} c={C.wood} rad={0.032} r={0.78} />
      {/* Cream-ivory main body */}
      <RBox p={[0, 1.12, -0.02]} s={[1.36, 1.94, 0.72]} c={C.cream} rad={0.052} r={0.86} />
      {/* Rounded light-wood crown molding */}
      <RBox p={[0, 2.13, 0]} s={[1.44, 0.09, 0.8]} c={C.wood} rad={0.038} r={0.78} />
      <RBox p={[0, 2.075, 0]} s={[1.39, 0.035, 0.75]} c={C.woodTrim} rad={0.015} r={0.8} />
      {/* Rounded pastel-pink double doors + sakura knobs + delicate petal accents */}
      {[-0.33, 0.33].map((x, idx) => (
        <group key={x} position={[x, 1.12, 0.35]}>
          <RBox p={[0, 0, 0]} s={[0.62, 1.82, 0.042]} c={C.pink} rad={0.024} r={0.88} />
          <RBox p={[0, 0.38, 0.014]} s={[0.48, 0.84, 0.018]} c={C.cream} rad={0.016} r={0.88} />
          <RBox p={[0, 0.38, 0.022]} s={[0.42, 0.76, 0.012]} c={C.pink} rad={0.012} r={0.88} />
          <RBox p={[0, -0.52, 0.014]} s={[0.48, 0.6, 0.018]} c={C.cream} rad={0.016} r={0.88} />
          <RBox p={[0, -0.52, 0.022]} s={[0.42, 0.52, 0.012]} c={C.pink} rad={0.012} r={0.88} />
          {/* Subtle single drifting petals on each door (asymmetric, restrained) */}
          <mesh position={[idx === 0 ? -0.1 : 0.1, 0.52, 0.032]} rotation={[0, 0, idx === 0 ? 0.5 : -0.4]} scale={[1.3, 0.75, 0.25]}>
            <sphereGeometry args={[0.03, 10, 8]} />
            <Mat color={C.cream} rough={0.88} />
          </mesh>
          <mesh position={[idx === 0 ? 0.06 : -0.08, -0.44, 0.032]} rotation={[0, 0, idx === 0 ? -0.6 : 0.45]} scale={[1.15, 0.7, 0.25]}>
            <sphereGeometry args={[0.025, 10, 8]} />
            <Mat color={C.cream} rough={0.88} />
          </mesh>
          {/* Sakura door knob */}
          <Blossom color={C.cream} center={C.butter} position={[idx === 0 ? 0.22 : -0.22, -0.04, 0.034]} scale={1.1} />
        </group>
      ))}
    </group>
  );
}

/* =========================================================
 * ⑥ DRESSER — rounded light-wood frame (top = 0.92m), cream & pink drawers,
 * flower-shaped knobs.
 * ========================================================= */
export function SpringDresser() {
  return (
    <group>
      {/* Rounded light-wood tabletop (exact top y = 0.92m) */}
      <Slab p={[0, 0.895, 0]} w={1.18} d={0.63} t={0.05} cr={0.1} c={C.wood} rough={0.78} />
      <RBox p={[0, 0.495, -0.01]} s={[1.13, 0.75, 0.59]} c={C.wood} rad={0.032} r={0.8} />
      <RBox p={[0, 0.125, 0]} s={[1.15, 0.036, 0.6]} c={C.woodTrim} rad={0.014} r={0.82} />
      {/* 3 drawers alternating cream / sakura pink / cream with flower knobs */}
      {([
        [0.73, C.cream, C.pink],
        [0.495, C.pink, C.cream],
        [0.26, C.cream, C.pink],
      ] as [number, string, string][]).map(([y, col, knobCol]) => (
        <group key={y}>
          <RBox p={[0, y, 0.292]} s={[1.04, 0.2, 0.028]} c={col} rad={0.014} r={0.88} />
          {[-0.27, 0.27].map((kx) => (
            <Blossom key={kx} color={knobCol} center={C.butter} position={[kx, y, 0.312]} scale={0.85} />
          ))}
        </group>
      ))}
      {([[-0.49, -0.23], [0.49, -0.23], [-0.49, 0.23], [0.49, 0.23]] as [number, number][]).map(([x, z], i) => (
        <mesh key={i} position={[x, 0.055, z]} castShadow>
          <cylinderGeometry args={[0.034, 0.024, 0.11, 14]} />
          <Mat color={C.wood} rough={0.78} />
        </mesh>
      ))}
    </group>
  );
}

/* =========================================================
 * ⑦ STAND LAMP — flower-bud pink shade, sprout-green stem with leaves,
 * rounded cream base, warm gentle lighting preserved.
 * ========================================================= */
export function SpringLamp() {
  const leafGeo = getFlowerLeafGeo();
  return (
    <group>
      {/* Rounded 2-tier cream base */}
      <mesh position={[0, 0.028, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.18, 0.2, 0.056, 24]} />
        <Mat color={C.cream} rough={0.84} />
      </mesh>
      <mesh position={[0, 0.068, 0]} castShadow>
        <cylinderGeometry args={[0.11, 0.145, 0.04, 20]} />
        <Mat color={C.pink} rough={0.86} />
      </mesh>
      {/* Sprout-green stem pole + 2 small leaves */}
      <mesh position={[0, 0.64, 0]} castShadow>
        <cylinderGeometry args={[0.022, 0.028, 1.14, 14]} />
        <Mat color={C.sprout} rough={0.84} />
      </mesh>
      <group position={[-0.016, 0.72, 0]} rotation={[0.1, 0.2, -0.5]} scale={2.1}>
        <mesh geometry={leafGeo} scale={[-1, 1, 1]} castShadow><Mat color={C.sproutDeep} rough={0.86} /></mesh>
      </group>
      <group position={[0.016, 0.86, 0]} rotation={[0.1, -0.2, 0.5]} scale={1.9}>
        <mesh geometry={leafGeo} castShadow><Mat color={C.sprout} rough={0.86} /></mesh>
      </group>
      {/* Calyx collar under the flower-bud shade */}
      <mesh position={[0, 1.14, 0]} castShadow>
        <cylinderGeometry args={[0.075, 0.032, 0.06, 14]} />
        <Mat color={C.sproutDeep} rough={0.86} />
      </mesh>
      {/* Softly glowing inner butter-yellow bulb */}
      <mesh position={[0, 1.26, 0]}>
        <sphereGeometry args={[0.07, 16, 16]} />
        <meshStandardMaterial color="#FFF4CC" emissive="#FFE3A0" emissiveIntensity={0.95} roughness={0.3} />
      </mesh>
      {/* Flower-bud pink lampshade: 5 gently flared overlapping petals */}
      {[0, 1, 2, 3, 4].map((i) => {
        const a = (i * Math.PI * 2) / 5;
        return (
          <group key={i} position={[0, 1.31, 0]} rotation={[0, a, 0]}>
            <mesh position={[0, 0, 0.145]} rotation={[0.24, 0, 0]} scale={[0.92, 1.35, 0.34]} castShadow>
              <sphereGeometry args={[0.14, 16, 14]} />
              <meshStandardMaterial color={C.pink} emissive="#FFD5DE" emissiveIntensity={0.28} roughness={0.86} />
            </mesh>
          </group>
        );
      })}
      <pointLight position={[0, 1.24, 0]} intensity={1.1} distance={2.4} color="#FFF0D4" />
    </group>
  );
}

/* =========================================================
 * ⑧ RUG — 5-petal sakura rug, pastel-pink body, cream center & subtle petal detail,
 * soft matte fabric, fits inside 2.0 x 1.6 flat footprint.
 * ========================================================= */
export function SpringRug() {
  const baseGeo = getPetalSlabGeo(0.95, 0.02, 0.28, 0.008);
  const innerGeo = getPetalSlabGeo(0.76, 0.006, 0.25, 0.002);
  return (
    <group scale={[1.0, 1, 0.82]}>
      {/* Main 5-petal pastel-pink plush rug */}
      <mesh geometry={baseGeo} position={[0, 0.011, 0]} receiveShadow>
        <Mat color={C.pink} rough={0.96} />
      </mesh>
      {/* Subtle lighter pink inner petal outline */}
      <mesh geometry={innerGeo} position={[0, 0.0215, 0]} receiveShadow>
        <Mat color="#F8D6DC" rough={0.96} />
      </mesh>
      {/* Cream center circle + butter-yellow dot accents */}
      <mesh position={[0, 0.0245, 0]} receiveShadow>
        <cylinderGeometry args={[0.24, 0.25, 0.004, 28]} />
        <Mat color={C.cream} rough={0.95} />
      </mesh>
      {[0, 1, 2, 3, 4].map((i) => {
        const a = (i * Math.PI * 2) / 5;
        return (
          <mesh key={i} position={[Math.cos(a) * 0.15, 0.027, Math.sin(a) * 0.15]} scale={[1, 0.35, 1]}>
            <sphereGeometry args={[0.024, 10, 8]} />
            <Mat color={C.butter} rough={0.92} />
          </mesh>
        );
      })}
    </group>
  );
}

let tulipLeafGeoCache: THREE.ExtrudeGeometry | null = null;
/** Cached slender curved tulip leaf blade rising upward from base (0, 0, 0). */
function getTulipLeafGeo(): THREE.ExtrudeGeometry {
  if (tulipLeafGeoCache) return tulipLeafGeoCache;
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.bezierCurveTo(0.022, 0.045, 0.026, 0.115, 0.012, 0.175);
  s.quadraticCurveTo(0.004, 0.195, -0.002, 0.185);
  s.bezierCurveTo(-0.016, 0.125, -0.018, 0.05, 0, 0);
  const g = new THREE.ExtrudeGeometry(s, {
    depth: 0.004, bevelEnabled: true, bevelThickness: 0.0018, bevelSize: 0.0018, bevelSegments: 2, curveSegments: 16,
  });
  g.translate(0, 0, -0.002);
  g.computeVertexNormals();
  tulipLeafGeoCache = g;
  return g;
}

let sakuraCushionGeoCache: THREE.ExtrudeGeometry | null = null;
/**
 * Cached 3D 5-petal sakura cushion geometry with a soft V-shaped cleft at the center of each petal tip
 * and plump multi-segment beveled pillow edges. Fits cleanly inside 0.42 x 0.42 footprint, bottom at y = 0.
 */
function getSakuraCushionGeo(): THREE.ExtrudeGeometry {
  if (sakuraCushionGeoCache) return sakuraCushionGeoCache;
  const s = new THREE.Shape();
  const N = 140;
  const baseR = 0.162; // plus bevelSize 0.032 => ~0.194m max radius (0.39m diameter < 0.42m footprint)
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * Math.PI * 2;
    const c5 = Math.cos(5 * a); // +1 at petal tip, -1 between petals
    // Deep inter-petal valley + smooth V-notch right at each petal crest
    const petalBody = 0.72 + 0.28 * Math.pow((c5 + 1) * 0.5, 0.65);
    const tipNotch = -0.175 * Math.pow(Math.max(0, c5), 8);
    const r = baseR * (petalBody + tipNotch);
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) s.moveTo(x, y); else s.lineTo(x, y);
  }
  const g = new THREE.ExtrudeGeometry(s, {
    depth: 0.03,
    bevelEnabled: true,
    bevelThickness: 0.048,
    bevelSize: 0.032,
    bevelSegments: 5,
    curveSegments: 18,
  });
  g.rotateX(-Math.PI / 2);
  g.computeBoundingBox();
  if (g.boundingBox) {
    // Rest bottom flush at y = 0 and center horizontally
    const cx = (g.boundingBox.min.x + g.boundingBox.max.x) / 2;
    const cz = (g.boundingBox.min.z + g.boundingBox.max.z) / 2;
    g.translate(-cx, -g.boundingBox.min.y, -cz);
  }
  g.computeVertexNormals();
  sakuraCushionGeoCache = g;
  return g;
}

/** 3D cupped tulip flower bud: 5 overlapping rounded petals forming a plump concave cup. */
function TulipBud({ color, innerColor }: { color: string; innerColor: string }) {
  return (
    <group>
      {/* Green calyx base */}
      <mesh position={[0, -0.008, 0]} castShadow>
        <cylinderGeometry args={[0.014, 0.008, 0.018, 12]} />
        <Mat color={C.sproutDeep} rough={0.86} />
      </mesh>
      {/* Rounded tulip base cup */}
      <mesh position={[0, 0.012, 0]} scale={[1, 0.85, 1]} castShadow>
        <sphereGeometry args={[0.024, 14, 12]} />
        <Mat color={color} rough={0.86} />
      </mesh>
      {/* 3 outer cupped petals */}
      {[0, 1, 2].map((i) => (
        <group key={`o${i}`} rotation={[0, (i * Math.PI * 2) / 3, 0]}>
          <mesh position={[0, 0.032, 0.015]} rotation={[-0.14, 0, 0]} scale={[0.85, 1.38, 0.42]} castShadow>
            <sphereGeometry args={[0.025, 14, 12]} />
            <Mat color={color} rough={0.86} />
          </mesh>
        </group>
      ))}
      {/* 3 inner tucked petals slightly taller & offset by 60° */}
      {[0, 1, 2].map((i) => (
        <group key={`i${i}`} rotation={[0, (i * Math.PI * 2) / 3 + Math.PI / 3, 0]}>
          <mesh position={[0, 0.036, 0.011]} rotation={[-0.08, 0, 0]} scale={[0.78, 1.42, 0.38]} castShadow>
            <sphereGeometry args={[0.023, 14, 12]} />
            <Mat color={innerColor} rough={0.86} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/* =========================================================
 * ⑨ PLANT — spring tulip pot: 2 pastel-pink tulips & 1 soft yellow tulip
 * at varied heights/tilts, long curved green leaves, cream pot & pink saucer, clean soil.
 * ========================================================= */
export function SpringPlant() {
  const leafGeo = getTulipLeafGeo();
  const tulips: {
    base: [number, number];
    tilt: [number, number, number];
    stemH: number;
    color: string;
    inner: string;
  }[] = [
    // Tall center-left pastel-pink tulip
    { base: [-0.018, 0.008], tilt: [0.09, 0.3, 0.12], stemH: 0.2, color: C.pink, inner: "#FAD8DF" },
    // Medium-right soft butter-yellow tulip
    { base: [0.026, -0.006], tilt: [-0.08, -0.5, -0.15], stemH: 0.175, color: C.butter, inner: "#FFF2C6" },
    // Slightly shorter front-right pastel-pink tulip
    { base: [0.006, 0.026], tilt: [0.16, 0.8, -0.06], stemH: 0.155, color: "#F7CFD7", inner: C.pink },
  ];

  return (
    <group>
      {/* Pink saucer + rim */}
      <mesh position={[0, 0.014, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.132, 0.118, 0.028, 24]} />
        <Mat color={C.pink} rough={0.86} />
      </mesh>
      <mesh position={[0, 0.027, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.126, 0.01, 10, 24]} />
        <Mat color={C.pink} rough={0.86} />
      </mesh>
      {/* Rounded cream pot (top cap ends cleanly at y = 0.194, strictly below soil at y = 0.203) */}
      <mesh position={[0, 0.11, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.114, 0.084, 0.168, 26]} />
        <Mat color={C.cream} rough={0.84} />
      </mesh>
      <mesh position={[0, 0.198, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
        <torusGeometry args={[0.112, 0.014, 12, 26]} />
        <Mat color={C.cream} rough={0.84} />
      </mesh>
      {/* Flat matte brown soil (bottom y = 0.198, top y = 0.208 — zero coplanar overlap or protruding white dome) */}
      <mesh position={[0, 0.203, 0]} receiveShadow>
        <cylinderGeometry args={[0.104, 0.104, 0.01, 24]} />
        <Mat color="#7E6045" rough={0.98} />
      </mesh>

      {/* 3 tulips rising directly out of the soil with varied heights & angles */}
      {tulips.map((t, i) => (
        <group key={i} position={[t.base[0], 0.204, t.base[1]]} rotation={t.tilt}>
          <mesh position={[0, t.stemH / 2, 0]} castShadow>
            <cylinderGeometry args={[0.0075, 0.0095, t.stemH, 10]} />
            <Mat color={C.sproutDeep} rough={0.88} />
          </mesh>
          <group position={[0, t.stemH, 0]}>
            <TulipBud color={t.color} innerColor={t.inner} />
          </group>
        </group>
      ))}

      {/* 4 slender curved tulip leaves arching naturally from the soil base */}
      {([
        [-0.032, 0.014, 0.18, 0.2, 0.36, 0.92, C.sprout],
        [0.034, 0.016, 0.14, -0.4, -0.34, 0.88, C.sproutDeep],
        [-0.012, -0.03, -0.24, 2.7, 0.28, 0.96, C.sprout],
        [0.024, -0.024, -0.18, -2.5, -0.3, 0.82, C.sproutDeep],
      ] as [number, number, number, number, number, number, string][]).map(([x, z, rx, ry, rz, sc, col], i) => (
        <group key={`l${i}`} position={[x, 0.204, z]} rotation={[rx, ry, rz]} scale={[sc, sc, sc]}>
          <mesh geometry={leafGeo} castShadow>
            <Mat color={col} rough={0.86} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/* =========================================================
 * ⑩ PARTITION — rounded light-wood 3-panel folding screen, cream panels
 * with delicate sakura branch & petal texture on BOTH front and back faces.
 * ========================================================= */
export function SpringPartition() {
  const panelTex = getSpringPartitionTex();
  return (
    <group>
      {([
        [-0.47, 0.02, 0.14],
        [0, -0.02, -0.14],
        [0.47, 0.02, 0.14],
      ] as [number, number, number][]).map(([px, pz, ry], idx) => (
        <group key={idx} position={[px, 0, pz]} rotation={[0, ry, 0]}>
          {/* Rounded light-wood posts & rails */}
          <RBox p={[-0.215, 0.88, 0]} s={[0.042, 1.66, 0.046]} rad={0.014} r={0.8} c={C.wood} />
          <RBox p={[0.215, 0.88, 0]} s={[0.042, 1.66, 0.046]} rad={0.014} r={0.8} c={C.wood} />
          <RBox p={[0, 0.08, 0]} s={[0.47, 0.046, 0.048]} rad={0.014} r={0.8} c={C.wood} />
          {/* Soft arched top wooden rail */}
          <Arch p={[0, 1.67, 0]} w={0.47} hb={0.03} archH={0.095} d={0.048} c={C.wood} b={0.014} rough={0.8} />
          {/* Solid cream core panel */}
          <RBox p={[0, 0.88, 0]} s={[0.39, 1.56, 0.022]} rad={0.006} r={0.92} c={C.cream} />
          {/* Front & back sakura-branch textured fabric sheets (clearly offset from core to prevent Z-fighting) */}
          <mesh position={[0, 0.88, 0.014]}>
            <planeGeometry args={[0.37, 1.5]} />
            <meshStandardMaterial color="#ffffff" {...(panelTex ? { map: panelTex } : {})} roughness={0.92} />
          </mesh>
          <mesh position={[0, 0.88, -0.014]} rotation={[0, Math.PI, 0]}>
            <planeGeometry args={[0.37, 1.5]} />
            <meshStandardMaterial color="#ffffff" {...(panelTex ? { map: panelTex } : {})} roughness={0.92} />
          </mesh>
        </group>
      ))}
      {[-0.235, 0.235].map((hx) =>
        [0.36, 0.9, 1.44].map((hy) => (
          <mesh key={`${hx}-${hy}`} position={[hx, hy, 0]}>
            <cylinderGeometry args={[0.012, 0.012, 0.036, 10]} />
            <Mat color={C.woodTrim} rough={0.75} />
          </mesh>
        )),
      )}
      {[-0.64, 0, 0.64].map((fx, i) => (
        <RBox key={i} p={[fx, 0.022, i === 1 ? -0.02 : 0.02]} s={[0.11, 0.044, 0.22]} rad={0.014} r={0.8} c={C.wood} />
      ))}
    </group>
  );
}

/* =========================================================
 * ⑪ FRAME — light-wood rounded frame with procedural spring landscape
 * (sakura tree, sprout-green grass, warm pastel sky), zero external images.
 * ========================================================= */
export function SpringFrame() {
  const artTex = getSpringLandscapeTex();
  return (
    <group>
      <group rotation={[-0.13, 0, 0]}>
        <RBox p={[0, 0.26, 0]} s={[0.46, 0.5, 0.042]} rad={0.018} r={0.78} c={C.wood} />
        <RBox p={[0, 0.26, 0.018]} s={[0.39, 0.43, 0.014]} rad={0.008} r={0.9} c={C.cream} />
        <mesh position={[0, 0.26, 0.027]}>
          <planeGeometry args={[0.33, 0.36]} />
          <meshStandardMaterial color="#ffffff" {...(artTex ? { map: artTex } : {})} roughness={0.9} />
        </mesh>
      </group>
      <RBox p={[0, 0.17, -0.075]} s={[0.06, 0.34, 0.026]} rad={0.008} rot={[0.24, 0, 0]} c={C.woodTrim} r={0.82} />
      <RBox p={[0, 0.12, -0.045]} s={[0.04, 0.02, 0.07]} rad={0.005} c={C.wood} r={0.82} />
    </group>
  );
}

/* =========================================================
 * ⑫ FULL MIRROR — arched pastel-pink frame, seamless unified arched backing board,
 * sakura & leaf crown accent, reflective mirror plane & non-penetrating rear easel stand.
 * ========================================================= */
export function SpringFullMirror() {
  const leafGeo = getFlowerLeafGeo();
  return (
    <group>
      <group position={[0, 0.02, 0.04]} rotation={[-0.08, 0, 0]}>
        {/* Pastel-pink rounded arch frame */}
        <RBox p={[-0.31, 0.695, 0]} s={[0.068, 1.31, 0.06]} rad={0.022} r={0.86} c={C.pink} />
        <RBox p={[0.31, 0.695, 0]} s={[0.068, 1.31, 0.06]} rad={0.022} r={0.86} c={C.pink} />
        <RBox p={[0, 0.05, 0]} s={[0.688, 0.068, 0.06]} rad={0.022} r={0.86} c={C.pink} />
        <mesh position={[0, 1.34, 0]} castShadow receiveShadow>
          <torusGeometry args={[0.31, 0.034, 16, 36, Math.PI]} />
          <Mat color={C.pink} rough={0.86} />
        </mesh>
        {/* Seamless unified arched cream backing board (exact match to frame inner silhouette, zero top gap) */}
        <Arch p={[0, 0.05, -0.012]} w={0.62} hb={1.29} archH={0.31} d={0.028} c={C.cream} b={0.006} rough={0.9} />
        {/* Reflective mirror surface cleanly seated in front of backing board */}
        <mesh position={[0, 0.7, 0.006]}>
          <planeGeometry args={[0.562, 1.29]} />
          <meshStandardMaterial color="#D4E4F0" metalness={0.35} roughness={0.14} />
        </mesh>
        <mesh position={[0, 1.34, 0.006]}>
          <circleGeometry args={[0.281, 36, 0, Math.PI]} />
          <meshStandardMaterial color="#D4E4F0" metalness={0.35} roughness={0.14} />
        </mesh>
        <RBox p={[-0.1, 1.05, 0.01]} s={[0.045, 0.42, 0.004]} rad={0.002} rot={[0, 0, -0.35]} c={C.cream} rough={0.3} cast={false} receive={false} />
        <RBox p={[-0.04, 0.96, 0.01]} s={[0.022, 0.28, 0.004]} rad={0.001} rot={[0, 0, -0.35]} c={C.cream} rough={0.3} cast={false} receive={false} />
        {/* Small natural sakura accent on top-right of arch */}
        <group position={[0.17, 1.6, 0.034]}>
          <group position={[-0.03, -0.01, -0.005]} rotation={[0.4, 0, 2.4]} scale={1.5}>
            <mesh geometry={leafGeo}><Mat color={C.sprout} rough={0.86} /></mesh>
          </group>
          <group position={[0.03, -0.02, -0.005]} rotation={[0.4, 0, -0.6]} scale={1.35}>
            <mesh geometry={leafGeo}><Mat color={C.sprout} rough={0.86} /></mesh>
          </group>
          <Blossom color={C.cream} center={C.butter} position={[0, 0, 0.01]} scale={1.35} />
        </group>
      </group>
      {/* Rear easel support strictly behind backing board (top z ≈ -0.088 < backing rear z ≈ -0.072; never pierces front mirror) */}
      <RBox p={[-0.22, 0.54, -0.15]} s={[0.042, 1.02, 0.04]} rad={0.012} rot={[0.12, 0, 0]} c={C.woodTrim} r={0.82} />
      <RBox p={[0.22, 0.54, -0.15]} s={[0.042, 1.02, 0.04]} rad={0.012} rot={[0.12, 0, 0]} c={C.woodTrim} r={0.82} />
      <RBox p={[0, 0.98, -0.095]} s={[0.48, 0.042, 0.036]} rad={0.01} c={C.woodTrim} r={0.82} />
      <RBox p={[0, 0.34, -0.172]} s={[0.44, 0.038, 0.036]} rad={0.01} c={C.woodTrim} r={0.82} />
      <RBox p={[-0.3, 0.025, -0.07]} s={[0.072, 0.05, 0.34]} rad={0.016} c={C.wood} r={0.8} />
      <RBox p={[0.3, 0.025, -0.07]} s={[0.072, 0.05, 0.34]} rad={0.016} c={C.wood} r={0.8} />
    </group>
  );
}

/* =========================================================
 * ⑬ VANITY — rounded cream body, light-wood top (y = 0.78m),
 * sakura-accented mirror in reserved [0, -0.18], pink drawers + flower knobs, pastel cosmetics.
 * ========================================================= */
export function SpringVanity() {
  return (
    <group>
      {/* Rounded cream apron body + light-wood tabletop (exact top y = 0.78m) */}
      <RBox p={[0, 0.68, 0]} s={[1.22, 0.14, 0.64]} c={C.cream} rad={0.032} r={0.86} />
      <Slab p={[0, 0.76, 0]} w={1.26} d={0.66} t={0.04} cr={0.12} c={C.wood} rough={0.78} />
      {/* 2 pastel-pink drawers + flower knobs */}
      {[-0.31, 0.31].map((dx) => (
        <group key={dx}>
          <RBox p={[dx, 0.68, 0.322]} s={[0.52, 0.095, 0.024]} c={C.pink} rad={0.01} r={0.88} />
          <Blossom color={C.cream} center={C.butter} position={[dx, 0.68, 0.34]} scale={0.78} />
        </group>
      ))}
      {/* 4 tapered wooden legs */}
      {([[-0.55, -0.25], [0.55, -0.25], [-0.55, 0.25], [0.55, 0.25]] as [number, number][]).map(([x, z], i) => (
        <group key={i} position={[x, 0, z]}>
          <mesh position={[0, 0.31, 0]} castShadow>
            <cylinderGeometry args={[0.038, 0.026, 0.62, 14]} />
            <Mat color={C.wood} rough={0.78} />
          </mesh>
          <mesh position={[0, 0.012, 0]}>
            <cylinderGeometry args={[0.027, 0.028, 0.024, 12]} />
            <Mat color={C.cream} rough={0.85} />
          </mesh>
        </group>
      ))}
      {/* Round sakura-accented vanity mirror inside reserved [0, -0.18] */}
      <RBox p={[0, 0.83, -0.19]} s={[0.52, 0.1, 0.1]} c={C.cream} rad={0.022} r={0.86} />
      <RBox p={[-0.18, 0.92, -0.19]} s={[0.045, 0.14, 0.05]} c={C.wood} rad={0.012} r={0.8} />
      <RBox p={[0.18, 0.92, -0.19]} s={[0.045, 0.14, 0.05]} c={C.wood} rad={0.012} r={0.8} />
      <mesh position={[0, 1.22, -0.18]} rotation={[Math.PI / 2, 0, 0]} castShadow>
        <cylinderGeometry args={[0.33, 0.33, 0.048, 32]} />
        <Mat color={C.pink} rough={0.86} />
      </mesh>
      <mesh position={[0, 1.22, -0.165]}>
        <torusGeometry args={[0.295, 0.014, 12, 32]} />
        <Mat color={C.cream} rough={0.86} />
      </mesh>
      <mesh position={[0, 1.22, -0.154]}>
        <circleGeometry args={[0.285, 32]} />
        <meshStandardMaterial color="#D4E4F0" metalness={0.35} roughness={0.14} />
      </mesh>
      <RBox p={[-0.08, 1.26, -0.151]} s={[0.035, 0.22, 0.003]} rad={0.001} rot={[0, 0, -0.4]} c={C.cream} rough={0.3} cast={false} receive={false} />
      <Blossom color={C.cream} center={C.butter} position={[0.23, 1.44, -0.15]} scale={1.15} />
      {/* Pastel cosmetic organizer tray & bottles */}
      <RBox p={[-0.41, 0.788, -0.14]} s={[0.26, 0.016, 0.16]} c={C.cream} rad={0.006} r={0.88} />
      <RBox p={[-0.46, 0.84, -0.15]} s={[0.065, 0.088, 0.048]} c={C.pink} rad={0.014} r={0.8} />
      <mesh position={[-0.46, 0.896, -0.15]} castShadow><cylinderGeometry args={[0.014, 0.016, 0.024, 12]} /><Mat color={C.butter} rough={0.75} /></mesh>
      <mesh position={[-0.36, 0.818, -0.12]} castShadow><cylinderGeometry args={[0.036, 0.034, 0.044, 16]} /><Mat color={C.butter} rough={0.84} /></mesh>
      <mesh position={[-0.36, 0.845, -0.12]}><cylinderGeometry args={[0.038, 0.038, 0.014, 16]} /><Mat color={C.cream} rough={0.85} /></mesh>
      <mesh position={[-0.38, 0.845, -0.18]} castShadow><cylinderGeometry args={[0.022, 0.025, 0.095, 14]} /><Mat color={C.sprout} rough={0.84} /></mesh>
      <mesh position={[-0.38, 0.9, -0.18]}><cylinderGeometry args={[0.012, 0.012, 0.018, 10]} /><Mat color={C.cream} rough={0.85} /></mesh>
    </group>
  );
}

/* =========================================================
 * ⑭ INDOOR TREE — sakura tree: natural wood trunk & branches cleanly entering
 * lush pink sakura blossom canopy, rounded cream pot, Z-fighting-free soil.
 * ========================================================= */
export function SpringIndoorTree() {
  return (
    <group>
      {/* Light-wood saucer stand */}
      <mesh position={[0, 0.035, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.34, 0.36, 0.07, 24]} />
        <Mat color={C.wood} rough={0.8} />
      </mesh>
      {/* Rounded cream ceramic pot */}
      <mesh position={[0, 0.3, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.345, 0.27, 0.46, 28]} />
        <Mat color={C.cream} rough={0.84} />
      </mesh>
      <mesh position={[0, 0.31, 0]}>
        <cylinderGeometry args={[0.326, 0.306, 0.1, 28, 1, true]} />
        <meshStandardMaterial color={C.pink} roughness={0.88} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0, 0.548, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
        <torusGeometry args={[0.335, 0.026, 14, 32]} />
        <Mat color={C.cream} rough={0.82} />
      </mesh>
      {/* Flat matte brown soil (cleanly above pot top cap y = 0.530) */}
      <mesh position={[0, 0.54, 0]} receiveShadow>
        <cylinderGeometry args={[0.322, 0.322, 0.018, 28]} />
        <Mat color="#7E6045" rough={0.98} />
      </mesh>
      {/* Warm wood trunk & branches cleanly terminating inside canopy clusters */}
      <mesh position={[0, 1.07, 0]} castShadow>
        <cylinderGeometry args={[0.056, 0.092, 1.08, 16]} />
        <Mat color="#A98766" rough={0.86} />
      </mesh>
      <group position={[0, 1.25, 0]} rotation={[0.32, 0, 0.62]}>
        <mesh position={[0, 0.19, 0]} castShadow><cylinderGeometry args={[0.028, 0.044, 0.38, 12]} /><Mat color="#A98766" rough={0.86} /></mesh>
      </group>
      <group position={[0, 1.28, 0]} rotation={[-0.24, 0, -0.62]}>
        <mesh position={[0, 0.19, 0]} castShadow><cylinderGeometry args={[0.028, 0.044, 0.38, 12]} /><Mat color="#A98766" rough={0.86} /></mesh>
      </group>
      <group position={[0, 1.26, 0]} rotation={[0.58, 0, -0.34]}>
        <mesh position={[0, 0.15, 0]} castShadow><cylinderGeometry args={[0.025, 0.038, 0.3, 12]} /><Mat color="#A98766" rough={0.86} /></mesh>
      </group>
      {/* Lush multi-tone pastel-pink sakura blossom canopy */}
      {([
        [0, 1.82, 0, 0.39, C.pink],
        [-0.27, 1.56, 0.14, 0.32, "#FADAE0"],
        [0.28, 1.6, -0.1, 0.33, C.pink],
        [0.15, 1.5, 0.25, 0.29, C.pinkDeep],
        [-0.18, 1.62, -0.22, 0.3, C.pinkDeep],
        [-0.08, 1.44, 0.24, 0.25, "#FADAE0"],
        [0.2, 1.72, 0.12, 0.26, "#FFF0F3"],
      ] as [number, number, number, number, string][]).map(([x, y, z, r, col], i) => (
        <mesh key={i} position={[x, y, z]} scale={[1.08, 0.88, 1.08]} castShadow receiveShadow>
          <sphereGeometry args={[r, 20, 16]} />
          <Mat color={col} rough={0.88} />
        </mesh>
      ))}
    </group>
  );
}

/* =========================================================
 * ⑮ TV STAND — integrated retro TV + cabinet (top = 0.52m, reserved [0, 0]),
 * light-wood & cream cabinet, pastel-pink accents, small sakura ornament,
 * TV screen displaying spring cherry-blossom landscape.
 * ========================================================= */
export function SpringTvStand() {
  const screenTex = getSpringLandscapeTex();
  return (
    <group>
      {/* Light-wood top (exact y = 0.52m) */}
      <Slab p={[0, 0.495, 0]} w={1.76} d={0.62} t={0.05} cr={0.08} c={C.wood} rough={0.78} />
      {/* True recessed 3-bay cabinet body: left box + right box + rear wall + bottom base (zero coplanar Z-fighting) */}
      <RBox p={[-0.57, 0.285, -0.01]} s={[0.58, 0.38, 0.58]} c={C.cream} rad={0.024} r={0.86} />
      <RBox p={[0.57, 0.285, -0.01]} s={[0.58, 0.38, 0.58]} c={C.cream} rad={0.024} r={0.86} />
      <RBox p={[0, 0.285, -0.265]} s={[0.62, 0.36, 0.06]} c={C.woodTrim} rad={0.012} r={0.86} />
      <RBox p={[0, 0.125, -0.01]} s={[0.62, 0.055, 0.56]} c={C.cream} rad={0.014} r={0.86} />
      {/* Open center wooden shelf & media items sitting cleanly inside the recessed niche */}
      <RBox p={[0, 0.285, 0.01]} s={[0.54, 0.028, 0.5]} c={C.wood} rad={0.008} r={0.82} />
      <RBox p={[0, 0.322, 0.05]} s={[0.34, 0.044, 0.24]} c={C.cream} rad={0.01} r={0.85} />
      <RBox p={[-0.12, 0.175, 0.07]} s={[0.18, 0.04, 0.22]} c={C.pink} rad={0.008} r={0.88} />
      <RBox p={[0.11, 0.175, 0.07]} s={[0.16, 0.04, 0.22]} c={C.sprout} rad={0.008} r={0.88} />
      {/* Pastel-pink cabinet doors + wooden knobs */}
      {[-0.57, 0.57].map((dx, i) => (
        <group key={dx}>
          <RBox p={[dx, 0.285, 0.285]} s={[0.52, 0.3, 0.024]} c={C.pink} rad={0.014} r={0.88} />
          <RBox p={[dx, 0.285, 0.298]} s={[0.45, 0.23, 0.008]} c={C.cream} rad={0.008} r={0.9} cast={false} receive={false} />
          <mesh position={[i === 0 ? dx + 0.18 : dx - 0.18, 0.285, 0.312]} castShadow>
            <sphereGeometry args={[0.022, 12, 12]} />
            <Mat color={C.wood} rough={0.75} />
          </mesh>
        </group>
      ))}
      {([[-0.76, -0.22], [0.76, -0.22], [-0.76, 0.22], [0.76, 0.22]] as [number, number][]).map(([x, z], i) => (
        <mesh key={i} position={[x, 0.05, z]} castShadow>
          <cylinderGeometry args={[0.034, 0.025, 0.1, 12]} />
          <Mat color={C.wood} rough={0.78} />
        </mesh>
      ))}
      {/* Integrated retro TV inside reserved area */}
      {[-0.34, 0.34].map((tx) => (
        <RBox key={tx} p={[tx, 0.535, -0.01]} s={[0.1, 0.03, 0.22]} c={C.woodTrim} rad={0.008} r={0.8} />
      ))}
      <RBox p={[0, 0.8, -0.01]} s={[0.92, 0.52, 0.28]} c={C.cream} rad={0.048} r={0.85} />
      <RBox p={[0, 0.8, 0.125]} s={[0.84, 0.45, 0.024]} c={C.pink} rad={0.032} r={0.86} />
      <RBox p={[-0.09, 0.8, 0.136]} s={[0.6, 0.39, 0.016]} c={C.cream} rad={0.024} r={0.88} />
      {/* Spring sakura scenery on TV screen */}
      <mesh position={[-0.09, 0.8, 0.149]}>
        <planeGeometry args={[0.53, 0.33]} />
        <meshStandardMaterial color="#ffffff" {...(screenTex ? { map: screenTex } : {})} emissive="#FFF3E1" emissiveIntensity={0.18} roughness={0.35} />
      </mesh>
      {/* Right control panel + small sakura accent */}
      <RBox p={[0.3, 0.8, 0.136]} s={[0.16, 0.38, 0.014]} c={C.cream} rad={0.012} r={0.88} />
      {[0.9, 0.8].map((dy, idx) => (
        <group key={dy} position={[0.3, dy, 0.148]}>
          <mesh rotation={[Math.PI / 2, 0, 0]} castShadow><cylinderGeometry args={[0.032, 0.035, 0.022, 18]} /><Mat color={C.wood} rough={0.75} /></mesh>
          <RBox p={[0, 0, 0.012]} s={[0.01, 0.042, 0.008]} rad={0.002} rot={[0, 0, idx === 0 ? 0.4 : -0.5]} c={C.cream} r={0.85} />
        </group>
      ))}
      {[-0.035, 0, 0.035].map((bx, i) => (
        <RBox key={i} p={[0.3 + bx, 0.72, 0.146]} s={[0.022, 0.018, 0.014]} rad={0.004} c={i === 0 ? C.sprout : i === 1 ? C.pink : C.butter} r={0.85} />
      ))}
      {[0.67, 0.65, 0.63].map((gy) => (
        <RBox key={gy} p={[0.3, gy, 0.145]} s={[0.11, 0.008, 0.008]} rad={0.002} c={C.woodTrim} r={0.85} cast={false} />
      ))}
      <Blossom color={C.cream} center={C.butter} position={[-0.36, 1.01, 0.145]} scale={0.95} />
      {/* Retro rabbit-ear antenna with pink ball tips */}
      <mesh position={[0, 1.07, -0.02]} castShadow><cylinderGeometry args={[0.045, 0.055, 0.03, 16]} /><Mat color={C.wood} rough={0.78} /></mesh>
      {([-0.08, 0.08] as number[]).map((ax, i) => (
        <group key={ax} position={[ax, 1.19, -0.02]} rotation={[0, 0, i === 0 ? 0.42 : -0.42]}>
          <mesh castShadow><cylinderGeometry args={[0.006, 0.008, 0.26, 10]} /><Mat color={C.woodTrim} rough={0.6} /></mesh>
          <mesh position={[0, 0.135, 0]}><sphereGeometry args={[0.018, 12, 12]} /><Mat color={C.pink} rough={0.8} /></mesh>
        </group>
      ))}
    </group>
  );
}

/* =========================================================
 * ⑯ CUSHION — 5-petal 3D sakura plush cushion with soft V-notched petal tips
 * and smooth cream center (bottom flush at y = 0, fits 0.42 x 0.42 footprint),
 * preserves bed/sofa snap & linked move/rotate/store.
 * ========================================================= */
export function SpringCushion() {
  const geo = getSakuraCushionGeo();
  return (
    <group>
      {/* Plump 5-petal sakura cushion body with signature V-notched petal tips */}
      <mesh geometry={geo} castShadow receiveShadow>
        <Mat color={C.pink} rough={0.94} />
      </mesh>
      {/* Softly domed cream center pillow seamlessly blended into the petal hub */}
      <mesh position={[0, 0.072, 0]} scale={[1, 0.62, 1]} castShadow receiveShadow>
        <sphereGeometry args={[0.082, 24, 18]} />
        <Mat color={C.cream} rough={0.92} />
      </mesh>
      {/* Subtle rounded butter-yellow center tuft */}
      <mesh position={[0, 0.122, 0]} scale={[1, 0.48, 1]}>
        <sphereGeometry args={[0.022, 16, 12]} />
        <Mat color={C.butter} rough={0.88} />
      </mesh>
    </group>
  );
}
