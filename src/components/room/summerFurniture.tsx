import * as THREE from "three";
import { DiaryBook, Mat, RBox, ShellOrnament } from "./Models";

/**
 * Summer (여름) designs for the 3 starter furniture pieces: bed / desk / chair.
 * Registered through themeSystem `furnitureRenderers`, so ONLY the summer theme renders them;
 * basic, spring, other seasons, shared rooms and legacy snapshots keep their existing models.
 *
 * Preserves exact footprints, surface heights (bed 0.63m / desk 0.87m), chair seat height (~0.483m),
 * chair front (+z), bed head (-z), reserved desk areas and interactive DiaryBook behavior.
 */
export const SUMMER_FURNITURE_PALETTE = {
  sky: "#B8DFF5",
  skyDeep: "#9ACCE8",
  mint: "#BCE5DB",
  mintDeep: "#99D1C4",
  cream: "#FFF5E6",
  rattan: "#DEC39C",
  rattanDark: "#C6A87E",
  aqua: "#79CFCF",
  aquaDeep: "#5EB5B5",
} as const;
const C = SUMMER_FURNITURE_PALETTE;

/* ---------- Cached procedural textures (zero per-frame allocations, zero individual rattan meshes) ---------- */

let rattanTexCache: THREE.CanvasTexture | null = null;
/** Soft, broad-cell woven rattan cane texture (tuned to avoid moiré shimmering at room distance). */
function getRattanTex(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  if (rattanTexCache) return rattanTexCache;
  const cv = document.createElement("canvas");
  cv.width = cv.height = 256;
  const g = cv.getContext("2d");
  if (!g) return null;
  g.fillStyle = "#DEC39C";
  g.fillRect(0, 0, 256, 256);

  const cell = 32;
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const x = col * cell;
      const y = row * cell;
      const horiz = (row + col) % 2 === 0;
      g.fillStyle = horiz ? "#E8D2AE" : "#D3B58B";
      if (horiz) {
        g.fillRect(x + 2, y + 6, cell - 4, cell - 12);
        g.fillStyle = "rgba(255,248,236,0.34)";
        g.fillRect(x + 3, y + 7, cell - 6, 4);
      } else {
        g.fillRect(x + 6, y + 2, cell - 12, cell - 4);
        g.fillStyle = "rgba(255,248,236,0.3)";
        g.fillRect(x + 7, y + 3, 4, cell - 6);
      }
      g.strokeStyle = "rgba(158,125,84,0.22)";
      g.lineWidth = 1.5;
      g.strokeRect(x + 1, y + 1, cell - 2, cell - 2);
    }
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  rattanTexCache = tex;
  return tex;
}

let sandWoodTexCache: THREE.CanvasTexture | null = null;
/** Light sandy wood-grain texture for the summer desk tabletop. */
function getSandWoodTex(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  if (sandWoodTexCache) return sandWoodTexCache;
  const cv = document.createElement("canvas");
  cv.width = cv.height = 256;
  const g = cv.getContext("2d");
  if (!g) return null;
  g.fillStyle = "#E4CCA6";
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 14; i++) {
    const y = (i + 0.5) * (256 / 14);
    g.strokeStyle = i % 2 === 0 ? "rgba(255,248,236,0.26)" : "rgba(186,154,112,0.16)";
    g.lineWidth = 3 + (i % 3);
    g.beginPath();
    for (let x = 0; x <= 256; x += 16) {
      const yy = y + Math.sin((x / 256) * Math.PI * 2 + i * 0.9) * 2.5;
      if (x === 0) g.moveTo(x, yy); else g.lineTo(x, yy);
    }
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  sandWoodTexCache = tex;
  return tex;
}

let waveDuvetTexCache: THREE.CanvasTexture | null = null;
/** Pastel sky-blue duvet texture with gentle cream wave-motif embroidery (zero Z-fighting). */
function getWaveDuvetTex(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  if (waveDuvetTexCache) return waveDuvetTexCache;
  const cv = document.createElement("canvas");
  cv.width = cv.height = 256;
  const g = cv.getContext("2d");
  if (!g) return null;
  g.fillStyle = C.sky;
  g.fillRect(0, 0, 256, 256);

  // Soft cream wave-motif embroidery rows
  g.strokeStyle = "rgba(255,248,238,0.72)";
  g.lineCap = "round";
  g.lineWidth = 3.2;
  for (let row = 0; row < 5; row++) {
    const baseY = 34 + row * 48;
    g.beginPath();
    for (let x = 0; x <= 256; x += 4) {
      const y = baseY + Math.sin((x / 64) * Math.PI * 2 + row * 0.8) * 6.5;
      if (x === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.stroke();
  }
  // Subtle aqua dotted wave accent between rows
  g.fillStyle = "rgba(121,207,207,0.42)";
  for (let row = 0; row < 4; row++) {
    const y = 58 + row * 48;
    for (let col = 0; col < 6; col++) {
      g.beginPath();
      g.arc(22 + col * 42 + (row % 2) * 16, y, 2.6, 0, Math.PI * 2);
      g.fill();
    }
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  waveDuvetTexCache = tex;
  return tex;
}

/* ---------- Cached 3D geometries ---------- */

const scallopGeoCache = new Map<string, THREE.ExtrudeGeometry>();
/**
 * Closed, beveled 3D scalloped seashell geometry (front, back & sides 100% solid).
 * Flat bottom rests at y = 0, total width = `w`, total height = `h`, thickness = `d`, centered in X/Z.
 */
function getScallopGeo(w: number, h: number, d: number, lobes = 7, b = 0.022): THREE.ExtrudeGeometry {
  const key = [w, h, d, lobes, b].join("|");
  const hit = scallopGeoCache.get(key);
  if (hit) return hit;

  const iw = Math.max(0.06, w - 2 * b);
  const ih = Math.max(0.06, h - 2 * b);
  const baseHalfW = iw * 0.42;
  const rx = iw * 0.5;
  const ry = ih * 0.72;
  const cy = ih * 0.26;

  const s = new THREE.Shape();
  s.moveTo(-baseHalfW, 0);
  s.lineTo(baseHalfW, 0);

  // Scalloped upper arch from right (0 rad) to left (PI rad)
  const startA = -0.14;
  const endA = Math.PI + 0.14;
  const steps = lobes * 10;
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const a = startA + u * (endA - startA);
    const wave = Math.abs(Math.sin(u * lobes * Math.PI));
    const scale = 0.935 + 0.075 * wave;
    const x = Math.cos(a) * rx * scale;
    const y = Math.max(0, cy + Math.sin(a) * ry * scale);
    s.lineTo(x, y);
  }
  s.closePath();

  const depth = Math.max(0.004, d - 2 * b);
  const g = new THREE.ExtrudeGeometry(s, {
    depth,
    bevelEnabled: true,
    bevelThickness: b,
    bevelSize: b,
    bevelSegments: 3,
    curveSegments: 8,
  });
  g.translate(0, b, -depth / 2);
  g.computeVertexNormals();
  scallopGeoCache.set(key, g);
  return g;
}

const summerSlabCache = new Map<string, THREE.ExtrudeGeometry>();
/** Horizontal slab with rounded corners in the X-Z plane, centered at origin. */
function getSummerSlabGeo(w: number, d: number, t: number, cr: number, b = 0.012): THREE.ExtrudeGeometry {
  const key = [w, d, t, cr, b].join("|");
  const hit = summerSlabCache.get(key);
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
  summerSlabCache.set(key, g);
  return g;
}

/* =========================================================
 * ① BED (SummerBed)
 * - Light-wood & woven rattan rounded frame (footprint 1.6 x 2.4)
 * - Large 3D scalloped seashell headboard with radial ribs on BOTH front & back
 * - Pastel sky-blue duvet (top exact 0.63m) with cream wave embroidery + plump ivory pillow
 * ========================================================= */
export function SummerBed() {
  const rattanTex = getRattanTex();
  const duvetTex = getWaveDuvetTex();
  const outerShellGeo = getScallopGeo(1.58, 1.08, 0.11, 7, 0.024);
  const innerShellGeo = getScallopGeo(1.36, 0.9, 0.124, 7, 0.016);
  const ribAngles = [-0.52, -0.26, 0, 0.26, 0.52];

  return (
    <group>
      {/* 4 rounded light-wood legs */}
      {([[-0.7, -1.08], [0.7, -1.08], [-0.7, 1.08], [0.7, 1.08]] as [number, number][]).map(([x, z], i) => (
        <mesh key={i} position={[x, 0.09, z]} castShadow>
          <cylinderGeometry args={[0.056, 0.042, 0.18, 16]} />
          <Mat color={C.rattanDark} rough={0.8} />
        </mesh>
      ))}

      {/* Rounded wood base frame + slightly inset rattan-textured side & foot panels (zero Z-fighting) */}
      <RBox p={[0, 0.23, 0]} s={[1.56, 0.23, 2.36]} c={C.rattan} rad={0.055} r={0.82} />
      {[-0.784, 0.784].map((x) => (
        <mesh key={x} position={[x, 0.23, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.016, 0.15, 2.12]} />
          <meshStandardMaterial color="#ffffff" {...(rattanTex ? { map: rattanTex } : { color: C.rattan })} roughness={0.88} />
        </mesh>
      ))}
      <mesh position={[0, 0.23, 1.184]} castShadow receiveShadow>
        <boxGeometry args={[1.38, 0.15, 0.016]} />
        <meshStandardMaterial color="#ffffff" {...(rattanTex ? { map: rattanTex } : { color: C.rattan })} roughness={0.88} />
      </mesh>

      {/* Low rounded rattan-accented footboard */}
      <RBox p={[0, 0.37, 1.16]} s={[1.52, 0.26, 0.075]} c={C.rattan} rad={0.032} r={0.82} />
      <mesh position={[0, 0.52, 1.16]} rotation={[0, 0, Math.PI / 2]} castShadow>
        <capsuleGeometry args={[0.045, 1.42, 6, 14]} />
        <Mat color={C.rattanDark} rough={0.8} />
      </mesh>

      {/* Large 3D scalloped seashell headboard (fully closed front, back & scalloped sides) */}
      <group position={[0, 0.14, -1.14]}>
        <mesh geometry={outerShellGeo} castShadow receiveShadow>
          <Mat color={C.rattan} rough={0.84} />
        </mesh>
        {/* Cream inner scallop panel proud by 7mm on BOTH front & back so zero coplanar overlap */}
        <mesh geometry={innerShellGeo} position={[0, 0.06, 0]} castShadow receiveShadow>
          <Mat color={C.cream} rough={0.9} />
        </mesh>
        {/* Radial shell ribs fanning from bottom center on BOTH front (+z) and back (-z) */}
        {[-0.062, 0.062].map((rz) =>
          ribAngles.map((ang, idx) => (
            <group key={`${rz}-${idx}`} position={[0, 0.14, rz]} rotation={[0, 0, ang]}>
              <mesh position={[0, 0.36, 0]} castShadow>
                <capsuleGeometry args={[0.015, 0.62, 4, 10]} />
                <Mat color={C.rattan} rough={0.84} />
              </mesh>
            </group>
          )),
        )}
      </group>

      {/* Thick cream mattress */}
      <RBox p={[0, 0.45, 0.02]} s={[1.5, 0.26, 2.24]} c={C.cream} rad={0.065} r={0.88} />

      {/* Plump pastel sky-blue duvet with cream wave-motif embroidery (exact top y = 0.63m) */}
      <mesh position={[0, 0.54, 0.36]} castShadow receiveShadow>
        <primitive object={getSummerSlabGeo(1.54, 1.56, 0.18, 0.18, 0.05)} attach="geometry" />
        <meshStandardMaterial color="#ffffff" {...(duvetTex ? { map: duvetTex } : { color: C.sky })} roughness={0.92} />
      </mesh>
      {/* Cream fold-over duvet collar & soft aqua edge trim */}
      <RBox p={[0, 0.585, -0.35]} s={[1.55, 0.1, 0.24]} c={C.cream} rad={0.045} r={0.9} />
      <RBox p={[0, 0.59, -0.23]} s={[1.53, 0.075, 0.055]} c={C.mint} rad={0.024} r={0.9} />
      <RBox p={[0, 0.545, 0.9]} s={[1.55, 0.174, 0.2]} c={C.skyDeep} rad={0.048} r={0.92} />

      {/* Plump ivory pillow with soft aqua piping */}
      <group position={[0, 0.69, -0.82]} rotation={[0.12, 0, 0]}>
        <RBox p={[0, 0, 0]} s={[0.92, 0.16, 0.42]} c={C.cream} rad={0.075} r={0.9} />
        <mesh position={[0, 0.01, 0]} scale={[1.9, 0.38, 0.85]} castShadow>
          <sphereGeometry args={[0.23, 20, 16]} />
          <Mat color={C.cream} rough={0.9} />
        </mesh>
        <RBox p={[0, -0.01, 0]} s={[0.95, 0.048, 0.44]} c={C.aqua} rad={0.022} r={0.88} />
      </group>
    </group>
  );
}

/* =========================================================
 * ② DESK (SummerDesk)
 * - Rounded sandy light-wood top (exact top y = 0.87m) with subtle wood grain
 * - Pastel-mint drawers with woven rattan inset & cream seashell knobs
 * - Aqua-covered interactive DiaryBook + summer pastel pencil cup in reserved areas
 * ========================================================= */
export function SummerDesk({ onDiaryClick }: { onDiaryClick?: (() => void) | undefined }) {
  const rattanTex = getRattanTex();
  const woodTex = getSandWoodTex();
  const topGeo = getSummerSlabGeo(2.0, 0.96, 0.08, 0.22);
  const trimGeo = getSummerSlabGeo(1.92, 0.88, 0.03, 0.2);

  return (
    <group>
      {/* Rounded sandy light-wood tabletop (exact top y = 0.87m) + lower molding */}
      <mesh geometry={topGeo} position={[0, 0.83, 0]} castShadow receiveShadow>
        <meshStandardMaterial color="#ffffff" {...(woodTex ? { map: woodTex } : { color: C.rattan })} roughness={0.78} />
      </mesh>
      <mesh geometry={trimGeo} position={[0, 0.782, 0]} castShadow receiveShadow>
        <Mat color={C.rattanDark} rough={0.82} />
      </mesh>

      {/* Apron box + 2 pastel-mint drawers with woven rattan front inset & cream seashell knobs */}
      <RBox p={[0, 0.71, 0]} s={[1.84, 0.14, 0.84]} c={C.rattan} rad={0.025} r={0.8} />
      {[-0.45, 0.45].map((x) => (
        <group key={x} position={[x, 0.71, 0.425]}>
          <RBox p={[0, 0, -0.004]} s={[0.8, 0.118, 0.018]} c={C.rattanDark} rad={0.008} r={0.85} />
          <RBox p={[0, 0, 0.004]} s={[0.76, 0.102, 0.026]} c={C.mint} rad={0.012} r={0.86} />
          {/* Rattan woven panel cleanly proud of drawer front by 5mm (zero Z-fighting) */}
          <mesh position={[0, 0, 0.02]} castShadow receiveShadow>
            <boxGeometry args={[0.64, 0.068, 0.008]} />
            <meshStandardMaterial color="#ffffff" {...(rattanTex ? { map: rattanTex } : { color: C.rattan })} roughness={0.88} />
          </mesh>
          <ShellOrnament color={C.cream} accent={C.aqua} position={[0, 0, 0.029]} scale={0.92} />
        </group>
      ))}

      {/* 4 tapered rounded light-wood legs + cream foot caps + stretchers */}
      {([[-0.88, -0.37], [0.88, -0.37], [-0.88, 0.37], [0.88, 0.37]] as [number, number][]).map(([x, z], i) => (
        <group key={i} position={[x, 0, z]}>
          <mesh position={[0, 0.36, 0]} castShadow>
            <cylinderGeometry args={[0.048, 0.034, 0.72, 16]} />
            <Mat color={C.rattan} rough={0.78} />
          </mesh>
          <mesh position={[0, 0.02, 0]}>
            <cylinderGeometry args={[0.036, 0.038, 0.04, 14]} />
            <Mat color={C.cream} rough={0.85} />
          </mesh>
        </group>
      ))}
      {[-0.88, 0.88].map((x) => (
        <RBox key={x} p={[x, 0.18, 0]} s={[0.045, 0.045, 0.7]} c={C.rattanDark} rad={0.018} r={0.8} />
      ))}
      <RBox p={[0, 0.18, -0.37]} s={[1.72, 0.045, 0.045]} c={C.rattanDark} rad={0.018} r={0.8} />

      {/* Interactive DiaryBook with aqua cover & seashell emblem (preserved hover/open/click) */}
      <group position={[0.3, 0.87, 0.05]} rotation={[0, 0.25, 0]}>
        <DiaryBook
          onClick={onDiaryClick}
          look={{
            back: C.aquaDeep,
            spine: C.aquaDeep,
            cover: C.aqua,
            label: C.cream,
            shell: C.aqua,
          }}
        />
      </group>

      {/* Summer pastel pencil cup at reserved [0.82, -0.3] */}
      <group position={[0.82, 0.87, -0.3]}>
        <mesh position={[0, 0.095, 0]} castShadow>
          <cylinderGeometry args={[0.082, 0.068, 0.19, 20]} />
          <Mat color={C.sky} rough={0.74} />
        </mesh>
        <mesh position={[0, 0.012, 0]}>
          <cylinderGeometry args={[0.072, 0.072, 0.024, 18]} />
          <Mat color={C.cream} rough={0.82} />
        </mesh>
        <mesh position={[0, 0.19, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.076, 0.01, 10, 24]} />
          <Mat color={C.aqua} rough={0.78} />
        </mesh>
        {([
          [-0.024, 0.015, 0.14, -0.1, C.aqua],
          [0.022, 0.02, -0.12, -0.08, C.mint],
          [-0.01, -0.024, 0.08, 0.14, C.cream],
        ] as [number, number, number, number, string][]).map(([x, z, rx, rz, col], i) => (
          <group key={i} position={[x, 0.14, z]} rotation={[rx, 0, rz]}>
            <mesh position={[0, 0.04, 0]} castShadow>
              <cylinderGeometry args={[0.011, 0.011, 0.18, 10]} />
              <Mat color={col} rough={0.78} />
            </mesh>
            <mesh position={[0, 0.142, 0]}>
              <coneGeometry args={[0.011, 0.026, 10]} />
              <Mat color={C.rattan} rough={0.8} />
            </mesh>
            <mesh position={[0, 0.153, 0]}>
              <coneGeometry args={[0.005, 0.01, 8]} />
              <Mat color={col} rough={0.75} />
            </mesh>
          </group>
        ))}
        <group position={[0.026, 0.15, -0.015]} rotation={[-0.08, 0, -0.16]}>
          <mesh position={[0, 0.045, 0]} castShadow>
            <cylinderGeometry args={[0.013, 0.011, 0.19, 12]} />
            <Mat color={C.cream} rough={0.72} />
          </mesh>
          <mesh position={[0, 0.145, 0]}>
            <sphereGeometry args={[0.014, 10, 10]} />
            <Mat color={C.aqua} rough={0.72} />
          </mesh>
        </group>
      </group>
    </group>
  );
}

/* =========================================================
 * ③ CHAIR (SummerChair)
 * - local +z = sitting front, -z = backrest (footprint 0.6 x 0.6, seat top ≈ 0.483m)
 * - Scalloped fan-shell backrest: light-wood frame + woven rattan center + radial ribs (finished front & back)
 * - Plump pastel-mint rounded seat cushion with cream piping & button
 * - Light-wood tapered legs + ring stretcher
 * ========================================================= */
export function SummerChair() {
  const rattanTex = getRattanTex();
  const frameGeo = getScallopGeo(0.56, 0.36, 0.052, 5, 0.014);
  const rattanGeo = getScallopGeo(0.45, 0.275, 0.06, 5, 0.01);

  return (
    <group>
      {/* 4 tapered light-wood legs + cream foot caps + ring stretcher */}
      {([[-0.17, -0.17], [0.17, -0.17], [-0.17, 0.17], [0.17, 0.17]] as [number, number][]).map(([x, z], i) => (
        <group key={i} position={[x, 0, z]}>
          <mesh position={[0, 0.19, 0]} castShadow>
            <cylinderGeometry args={[0.032, 0.022, 0.38, 14]} />
            <Mat color={C.rattan} rough={0.78} />
          </mesh>
          <mesh position={[0, 0.012, 0]}>
            <cylinderGeometry args={[0.023, 0.024, 0.024, 12]} />
            <Mat color={C.cream} rough={0.85} />
          </mesh>
        </group>
      ))}
      <mesh position={[0, 0.13, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.24, 0.013, 8, 28]} />
        <Mat color={C.rattanDark} rough={0.8} />
      </mesh>

      {/* Round wooden seat base, cream rim plate, plump pastel-mint cushion (top ≈ 0.483m) & cream piping */}
      <mesh position={[0, 0.385, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.25, 0.25, 0.045, 28]} />
        <Mat color={C.rattan} rough={0.78} />
      </mesh>
      <mesh position={[0, 0.415, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.285, 0.285, 0.03, 28]} />
        <Mat color={C.cream} rough={0.88} />
      </mesh>
      <mesh position={[0, 0.4235, 0]} scale={[0.27, 0.0594, 0.27]} castShadow receiveShadow>
        <sphereGeometry args={[1, 22, 14]} />
        <Mat color={C.mint} rough={0.9} />
      </mesh>
      <mesh position={[0, 0.43, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.264, 0.012, 8, 32]} />
        <Mat color={C.cream} rough={0.88} />
      </mesh>
      <mesh position={[0, 0.481, 0]} scale={[0.022, 0.012, 0.022]}>
        <sphereGeometry args={[1, 14, 10]} />
        <Mat color={C.cream} rough={0.88} />
      </mesh>

      {/* 2 wooden backrest support posts terminating cleanly inside the backrest base (never piercing front) */}
      {[-0.15, 0.15].map((x) => (
        <group key={x} position={[x, 0.51, -0.22]} rotation={[-0.06, 0, 0]}>
          <mesh castShadow>
            <cylinderGeometry args={[0.022, 0.026, 0.24, 14]} />
            <Mat color={C.rattan} rough={0.78} />
          </mesh>
        </group>
      ))}

      {/* Fan-shell scalloped backrest: light-wood outer frame + both-sides finished rattan center + radial ribs */}
      <group position={[0, 0.58, -0.225]} rotation={[-0.06, 0, 0]}>
        <mesh geometry={frameGeo} castShadow receiveShadow>
          <Mat color={C.rattan} rough={0.8} />
        </mesh>
        {/* Woven rattan center panel slightly thicker (0.06 vs 0.052) so BOTH front & back show clean rattan with zero hole or Z-fighting */}
        <mesh geometry={rattanGeo} position={[0, 0.035, 0]} castShadow receiveShadow>
          <meshStandardMaterial color="#ffffff" {...(rattanTex ? { map: rattanTex } : { color: C.rattan })} roughness={0.88} />
        </mesh>
        {/* Radial shell spokes on front & back */}
        {[-0.031, 0.031].map((rz) =>
          [-0.42, 0, 0.42].map((ang, idx) => (
            <group key={`${rz}-${idx}`} position={[0, 0.05, rz]} rotation={[0, 0, ang]}>
              <mesh position={[0, 0.12, 0]}>
                <capsuleGeometry args={[0.0085, 0.2, 4, 8]} />
                <Mat color={C.rattanDark} rough={0.82} />
              </mesh>
            </group>
          )),
        )}
      </group>
    </group>
  );
}

/* =========================================================
 * Stage 6-3: 16 Summer Purchasable Furniture Models
 * ========================================================= */

let summerBeachTexCache: THREE.CanvasTexture | null = null;
/** Cached procedural summer seaside painting (pastel sky, emerald sea, sand beach, mini palm) for Frame & TV screen. */
function getSummerBeachTex(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  if (summerBeachTexCache) return summerBeachTexCache;
  const cv = document.createElement("canvas");
  cv.width = 256; cv.height = 192;
  const g = cv.getContext("2d");
  if (!g) return null;
  // Pastel sky gradient
  const sky = g.createLinearGradient(0, 0, 0, 108);
  sky.addColorStop(0, "#B8DFF5");
  sky.addColorStop(0.75, "#DEF1FA");
  sky.addColorStop(1, "#FFF5E6");
  g.fillStyle = sky;
  g.fillRect(0, 0, 256, 112);
  // Warm sun & fluffy cream clouds
  g.fillStyle = "#FFF4C4";
  g.beginPath(); g.arc(206, 38, 19, 0, Math.PI * 2); g.fill();
  g.fillStyle = "rgba(255,253,248,0.88)";
  for (const [cx, cy, r] of [[52, 34, 13], [67, 30, 16], [83, 35, 12], [142, 48, 10], [156, 46, 12]] as [number, number, number][]) {
    g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill();
  }
  // Emerald-to-aqua ocean
  const sea = g.createLinearGradient(0, 106, 0, 152);
  sea.addColorStop(0, "#59C0BF");
  sea.addColorStop(1, "#8FE0DC");
  g.fillStyle = sea;
  g.fillRect(0, 106, 256, 50);
  // Soft white wave lines
  g.strokeStyle = "rgba(255,255,255,0.68)";
  g.lineWidth = 2.2;
  g.lineCap = "round";
  for (const [wx, wy, wl] of [[42, 122, 34], [148, 118, 42], [186, 136, 32], [86, 138, 38]] as [number, number, number][]) {
    g.beginPath(); g.moveTo(wx, wy); g.quadraticCurveTo(wx + wl / 2, wy - 4, wx + wl, wy); g.stroke();
  }
  // Curved warm sand beach foreground
  g.fillStyle = "#EFE0C4";
  g.beginPath();
  g.moveTo(0, 150);
  g.quadraticCurveTo(118, 138, 256, 162);
  g.lineTo(256, 192);
  g.lineTo(0, 192);
  g.closePath();
  g.fill();
  // Shoreline foam curve
  g.strokeStyle = "rgba(255,255,255,0.8)";
  g.lineWidth = 3;
  g.beginPath(); g.moveTo(0, 150); g.quadraticCurveTo(118, 138, 256, 162); g.stroke();
  // Small cute palm tree on left beach
  g.strokeStyle = "#B8956A";
  g.lineWidth = 6.5;
  g.beginPath(); g.moveTo(58, 164); g.quadraticCurveTo(64, 120, 74, 88); g.stroke();
  g.fillStyle = "#8EC9A8";
  for (const ang of [-2.4, -1.7, -0.9, -0.2, 0.4]) {
    g.save(); g.translate(74, 88); g.rotate(ang);
    g.beginPath(); g.ellipse(16, 0, 18, 5.5, 0, 0, Math.PI * 2); g.fill();
    g.restore();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  summerBeachTexCache = tex;
  return tex;
}

let scallopRugTexCache: THREE.CanvasTexture | null = null;
/**
 * Cached plush fabric texture for SummerRug (normalized 0..1 planar UVs):
 * blends aqua (#79CFCF) near the lower hinge hub into pastel sky-blue (#B8DFF5) toward the 7 scalloped lobes,
 * with soft cream (#FFF5E6) radial ribs & subtle woven plush grain.
 */
function getScallopRugTex(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  if (scallopRugTexCache) return scallopRugTexCache;
  const cv = document.createElement("canvas");
  cv.width = cv.height = 512;
  const g = cv.getContext("2d");
  if (!g) return null;

  // Radial pastel aqua -> sky-blue gradient anchored at the lower scallop hinge (x=256, y=428)
  const grd = g.createRadialGradient(256, 428, 36, 256, 390, 420);
  grd.addColorStop(0, "#79CFCF");
  grd.addColorStop(0.38, "#99D8E4");
  grd.addColorStop(0.75, "#B8DFF5");
  grd.addColorStop(1, "#C8E6F7");
  g.fillStyle = grd;
  g.fillRect(0, 0, 512, 512);

  // Subtle woven plush fabric grain so it reads as soft textile, not hard shell
  let seed = 2026;
  const rand = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  for (let i = 0; i < 1600; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    g.fillStyle = i % 2 === 0 ? "rgba(255,248,238,0.12)" : "rgba(95,165,180,0.08)";
    g.fillRect(x, y, 2, 2);
  }

  // Soft cream radial rib lines fanning from the lower hinge hub out between the 7 lobes
  g.strokeStyle = "rgba(255,245,230,0.88)";
  g.lineCap = "round";
  g.lineWidth = 10;
  const startA = -Math.PI * 0.88;
  const endA = -Math.PI * 0.12;
  for (let k = 1; k < 7; k++) {
    const a = startA + ((endA - startA) * k) / 7;
    g.beginPath();
    g.moveTo(256, 428);
    g.lineTo(256 + Math.cos(a) * 410, 428 + Math.sin(a) * 390);
    g.stroke();
  }

  // Soft cream semicircular hinge hub cushion at the bottom center
  g.fillStyle = "rgba(255,245,230,0.92)";
  g.beginPath();
  g.arc(256, 438, 66, Math.PI, Math.PI * 2);
  g.closePath();
  g.fill();

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  scallopRugTexCache = tex;
  return tex;
}

const scallopRugGeoCache = new Map<string, THREE.ExtrudeGeometry>();
/**
 * Cached flat scallop-shell rug geometry in the X-Z plane (7 rounded upper lobes + tapered lower hinge base)
 * with normalized [0..1] planar UVs and bottom flush at y = 0. Fits inside 2.0 x 1.6 footprint.
 */
function getScallopRugGeo(w: number, d: number, t: number, lobes = 7): THREE.ExtrudeGeometry {
  const key = `${w}|${d}|${t}|${lobes}`;
  const hit = scallopRugGeoCache.get(key);
  if (hit) return hit;

  const b = 0.005;
  const iw = Math.max(0.2, w - 2 * b);
  const id = Math.max(0.2, d - 2 * b);
  const rx = iw * 0.49;
  const ry = id * 0.72;
  const baseHalfW = iw * 0.24;
  const cy = -id * 0.2;

  const s = new THREE.Shape();
  // Smooth rounded hinge base at the bottom (-Y in 2D shape -> +Z after rotateX(-PI/2))
  s.moveTo(-baseHalfW, -id * 0.48);
  s.quadraticCurveTo(0, -id * 0.54, baseHalfW, -id * 0.48);
  // Small scallop hinge ear on right -> flared side up to scalloped upper fan
  s.quadraticCurveTo(baseHalfW * 1.45, -id * 0.42, rx * 0.94, cy - ry * 0.14);

  const startA = -0.14;
  const endA = Math.PI + 0.14;
  const steps = lobes * 12;
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const a = startA + u * (endA - startA);
    const wave = Math.abs(Math.sin(u * lobes * Math.PI));
    const rScale = 0.915 + 0.095 * wave;
    const x = Math.cos(a) * rx * rScale;
    const y = cy + Math.sin(a) * ry * rScale;
    s.lineTo(x, y);
  }
  // Left scallop hinge ear back to bottom base
  s.quadraticCurveTo(-baseHalfW * 1.45, -id * 0.42, -baseHalfW, -id * 0.48);
  s.closePath();

  const g = new THREE.ExtrudeGeometry(s, {
    depth: Math.max(0.002, t - 2 * b),
    bevelEnabled: true,
    bevelThickness: b,
    bevelSize: b,
    bevelSegments: 2,
    curveSegments: 10,
  });
  g.rotateX(-Math.PI / 2);
  g.computeBoundingBox();
  if (g.boundingBox) {
    const { min, max } = g.boundingBox;
    const cx = (min.x + max.x) / 2;
    const cz = (min.z + max.z) / 2;
    g.translate(-cx, -min.y, -cz);
    g.computeBoundingBox();
    // Normalize UVs to [0..1] across the horizontal X-Z footprint so radial ribs align cleanly with lobes
    const b2 = g.boundingBox!;
    const spanX = Math.max(0.001, b2.max.x - b2.min.x);
    const spanZ = Math.max(0.001, b2.max.z - b2.min.z);
    const pos = g.attributes["position"] as THREE.BufferAttribute;
    const uv = g.attributes["uv"] as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const u = (pos.getX(i) - b2.min.x) / spanX;
      // Flip V so Canvas top (y=0) maps to upper scalloped fan (-Z) and bottom (y=512) maps to hinge (+Z)
      const v = 1 - (pos.getZ(i) - b2.min.z) / spanZ;
      uv.setXY(i, u, v);
    }
    uv.needsUpdate = true;
  }
  g.computeVertexNormals();
  scallopRugGeoCache.set(key, g);
  return g;
}

const waveCrownGeoCache = new Map<string, THREE.ExtrudeGeometry>();
/** Cached closed wave-crest crown headboard/bookshelf top (solid front, back & sides). */
function getWaveCrownGeo(w: number, h: number, d: number, waves = 3, b = 0.012): THREE.ExtrudeGeometry {
  const key = `${w}|${h}|${d}|${waves}|${b}`;
  const hit = waveCrownGeoCache.get(key);
  if (hit) return hit;
  const iw = Math.max(0.1, w - 2 * b);
  const ih = Math.max(0.05, h - 2 * b);
  const s = new THREE.Shape();
  s.moveTo(-iw / 2, 0);
  s.lineTo(iw / 2, 0);
  s.lineTo(iw / 2, ih * 0.45);
  const steps = 40;
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const x = iw / 2 - u * iw;
    const y = ih * (0.62 + 0.38 * Math.sin(u * Math.PI * waves * 2 - Math.PI / 2) * Math.sin(u * Math.PI));
    s.lineTo(x, y);
  }
  s.closePath();
  const depth = Math.max(0.004, d - 2 * b);
  const g = new THREE.ExtrudeGeometry(s, {
    depth, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: 2, curveSegments: 8,
  });
  g.translate(0, b, -depth / 2);
  g.computeVertexNormals();
  waveCrownGeoCache.set(key, g);
  return g;
}

const wavyMirrorGeoCache = new Map<string, THREE.ExtrudeGeometry>();
/** Cached full-length wavy-edge silhouette geometry (used for both frame & matching closed backing). */
function getWavyMirrorGeo(w: number, h: number, d: number, b = 0.012): THREE.ExtrudeGeometry {
  const key = `${w}|${h}|${d}|${b}`;
  const hit = wavyMirrorGeoCache.get(key);
  if (hit) return hit;
  const hw = w / 2 - b;
  const hh = h / 2 - b;
  const s = new THREE.Shape();
  const segs = 36;
  // Right wavy edge (bottom to top)
  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const y = -hh + u * (hh * 2 - hw);
    const wave = Math.sin(u * Math.PI * 5) * 0.024 * Math.sin(u * Math.PI);
    const x = hw + wave;
    if (i === 0) s.moveTo(x, y); else s.lineTo(x, y);
  }
  // Smooth rounded top arch
  for (let i = 1; i <= 20; i++) {
    const a = (i / 20) * Math.PI;
    s.lineTo(Math.cos(a) * hw, hh - hw + Math.sin(a) * hw);
  }
  // Left wavy edge (top to bottom)
  for (let i = segs; i >= 0; i--) {
    const u = i / segs;
    const y = -hh + u * (hh * 2 - hw);
    const wave = Math.sin(u * Math.PI * 5) * 0.024 * Math.sin(u * Math.PI);
    const x = -(hw + wave);
    s.lineTo(x, y);
  }
  s.closePath();
  const depth = Math.max(0.004, d - 2 * b);
  const g = new THREE.ExtrudeGeometry(s, {
    depth, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: 2, curveSegments: 8,
  });
  g.translate(0, hh + b, -depth / 2);
  g.computeVertexNormals();
  wavyMirrorGeoCache.set(key, g);
  return g;
}

const archPanelGeoCache = new Map<string, THREE.ExtrudeGeometry>();
/** Cached arched top rail/panel geometry for SummerPartition. */
function getSummerArchGeo(w: number, hb: number, archH: number, d: number, b = 0.012): THREE.ExtrudeGeometry {
  const key = `${w}|${hb}|${archH}|${d}|${b}`;
  const hit = archPanelGeoCache.get(key);
  if (hit) return hit;
  const iw = Math.max(0.04, w - 2 * b);
  const s = new THREE.Shape();
  s.moveTo(-iw / 2, 0);
  s.lineTo(iw / 2, 0);
  s.lineTo(iw / 2, Math.max(0.01, hb - b));
  s.absellipse(0, Math.max(0.01, hb - b), iw / 2, Math.max(0.01, archH - b), 0, Math.PI, false);
  s.closePath();
  const depth = Math.max(0.004, d - 2 * b);
  const g = new THREE.ExtrudeGeometry(s, {
    depth, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: 2, curveSegments: 16,
  });
  g.translate(0, b, -depth / 2);
  g.computeVertexNormals();
  archPanelGeoCache.set(key, g);
  return g;
}

let monsteraLeafGeoCache: THREE.ExtrudeGeometry | null = null;
/** Cached cute split tropical Monstera leaf blade extending from base (0,0,0) along +Z. */
function getMonsteraLeafGeo(): THREE.ExtrudeGeometry {
  if (monsteraLeafGeoCache) return monsteraLeafGeoCache;
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  // Right heart-shaped edge with 2 gentle monstera fenestration notches
  s.bezierCurveTo(0.045, -0.01, 0.078, 0.025, 0.072, 0.055);
  s.lineTo(0.042, 0.062);
  s.lineTo(0.07, 0.074);
  s.bezierCurveTo(0.068, 0.098, 0.056, 0.115, 0.046, 0.122);
  s.lineTo(0.026, 0.12);
  s.lineTo(0.038, 0.136);
  s.quadraticCurveTo(0.02, 0.16, 0, 0.168);
  // Left symmetric edge
  s.quadraticCurveTo(-0.02, 0.16, -0.038, 0.136);
  s.lineTo(-0.026, 0.12);
  s.lineTo(-0.046, 0.122);
  s.bezierCurveTo(-0.056, 0.115, -0.068, 0.098, -0.07, 0.074);
  s.lineTo(-0.042, 0.062);
  s.lineTo(-0.072, 0.055);
  s.bezierCurveTo(-0.078, 0.025, -0.045, -0.01, 0, 0);
  const g = new THREE.ExtrudeGeometry(s, {
    depth: 0.004, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.002, bevelSegments: 2, curveSegments: 10,
  });
  g.rotateX(Math.PI / 2);
  const pos = g.attributes["position"] as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getZ(i);
    const t = Math.max(0, z / 0.17);
    pos.setY(i, pos.getY(i) + Math.sin(t * Math.PI) * 0.018 - t * t * 0.035);
  }
  pos.needsUpdate = true;
  g.computeVertexNormals();
  monsteraLeafGeoCache = g;
  return g;
}

let bananaLeafGeoCache: THREE.ExtrudeGeometry | null = null;
/** Cached long broad arching tropical banana leaf extending from stem (0,0,0) along +Z. */
function getBananaLeafGeo(): THREE.ExtrudeGeometry {
  if (bananaLeafGeoCache) return bananaLeafGeoCache;
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.bezierCurveTo(0.09, 0.08, 0.165, 0.28, 0.14, 0.56);
  s.quadraticCurveTo(0.10, 0.72, 0, 0.78);
  s.quadraticCurveTo(-0.10, 0.72, -0.14, 0.56);
  s.bezierCurveTo(-0.165, 0.28, -0.09, 0.08, 0, 0);
  const g = new THREE.ExtrudeGeometry(s, {
    depth: 0.008, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 2, curveSegments: 14,
  });
  g.rotateX(Math.PI / 2);
  const pos = g.attributes["position"] as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getZ(i);
    const t = Math.max(0, z / 0.78);
    // Arch gracefully upward then droop smoothly toward the tip
    pos.setY(i, pos.getY(i) + Math.sin(t * Math.PI) * 0.14 - t * t * 0.26);
  }
  pos.needsUpdate = true;
  g.computeVertexNormals();
  bananaLeafGeoCache = g;
  return g;
}

let starfishCushionGeoCache: THREE.ExtrudeGeometry | null = null;
/** Cached plump 5-armed rounded starfish pillow geometry (fits 0.42 x 0.42 footprint, bottom at y = 0). */
function getStarfishCushionGeo(): THREE.ExtrudeGeometry {
  if (starfishCushionGeoCache) return starfishCushionGeoCache;
  const s = new THREE.Shape();
  const N = 140;
  const maxR = 0.168; // + bevel 0.028 => ~0.196m radius (< 0.21m half-footprint)
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * Math.PI * 2;
    const star = 0.5 + 0.5 * Math.cos(5 * a);
    // Soft, chubby starfish arms with gently rounded tips
    const r = maxR * (0.54 + 0.46 * Math.pow(star, 1.35));
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) s.moveTo(x, y); else s.lineTo(x, y);
  }
  const g = new THREE.ExtrudeGeometry(s, {
    depth: 0.028,
    bevelEnabled: true,
    bevelThickness: 0.046,
    bevelSize: 0.028,
    bevelSegments: 5,
    curveSegments: 16,
  });
  g.rotateX(-Math.PI / 2);
  g.computeBoundingBox();
  if (g.boundingBox) {
    const cx = (g.boundingBox.min.x + g.boundingBox.max.x) / 2;
    const cz = (g.boundingBox.min.z + g.boundingBox.max.z) / 2;
    g.translate(-cx, -g.boundingBox.min.y, -cz);
  }
  g.computeVertexNormals();
  starfishCushionGeoCache = g;
  return g;
}

/* =========================================================
 * 01. SOFA (SummerSofa) — footprint 2 x 0.9, seat top = 0.50m
 * Rounded rattan frame & curved armrests, pastel sky-blue plump cushions, cream piping.
 * ========================================================= */
export function SummerSofa() {
  const rattanTex = getRattanTex();
  return (
    <group>
      {([[-0.82, -0.32], [0.82, -0.32], [-0.82, 0.32], [0.82, 0.32]] as [number, number][]).map(([x, z], i) => (
        <mesh key={i} position={[x, 0.06, z]} castShadow>
          <cylinderGeometry args={[0.045, 0.032, 0.12, 14]} />
          <Mat color={C.rattanDark} rough={0.8} />
        </mesh>
      ))}
      {/* Rounded rattan deck & outer shell */}
      <RBox p={[0, 0.19, 0]} s={[1.9, 0.18, 0.86]} c={C.rattan} rad={0.055} r={0.84} />
      <mesh position={[0, 0.2, 0.434]} castShadow receiveShadow>
        <boxGeometry args={[1.66, 0.11, 0.012]} />
        <meshStandardMaterial color="#ffffff" {...(rattanTex ? { map: rattanTex } : { color: C.rattan })} roughness={0.88} />
      </mesh>
      {/* Curved rattan outer backrest shell */}
      <RBox p={[0, 0.58, -0.35]} s={[1.9, 0.68, 0.16]} c={C.rattan} rad={0.072} r={0.86} />
      <mesh position={[0, 0.58, -0.434]} castShadow receiveShadow>
        <boxGeometry args={[1.68, 0.52, 0.012]} />
        <meshStandardMaterial color="#ffffff" {...(rattanTex ? { map: rattanTex } : { color: C.rattan })} roughness={0.88} />
      </mesh>
      {/* Rounded curved rattan armrests */}
      {[-0.88, 0.88].map((x) => (
        <group key={x} position={[x, 0.43, 0.01]}>
          <RBox p={[0, 0, 0]} s={[0.23, 0.42, 0.84]} c={C.rattan} rad={0.08} r={0.85} />
          <mesh position={[0, 0.19, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
            <capsuleGeometry args={[0.115, 0.62, 6, 14]} />
            <Mat color={C.rattan} rough={0.84} />
          </mesh>
          <mesh position={[x < 0 ? -0.118 : 0.118, 0.01, 0]}>
            <boxGeometry args={[0.012, 0.28, 0.62]} />
            <meshStandardMaterial color="#ffffff" {...(rattanTex ? { map: rattanTex } : { color: C.rattan })} roughness={0.88} />
          </mesh>
        </group>
      ))}
      {/* 2 plump pastel sky-blue seat cushions (exact top y = 0.50m) with cream piping */}
      {[-0.425, 0.425].map((x) => (
        <group key={x} position={[x, 0.41, 0.04]}>
          <RBox p={[0, 0, 0]} s={[0.83, 0.18, 0.74]} c={C.sky} rad={0.07} r={0.92} />
          <RBox p={[0, -0.062, 0.01]} s={[0.842, 0.034, 0.752]} c={C.cream} rad={0.016} r={0.88} />
        </group>
      ))}
      {/* 2 plump pastel sky-blue backrest cushions with cream piping */}
      {[-0.425, 0.425].map((x) => (
        <group key={x} position={[x, 0.69, -0.24]} rotation={[-0.08, 0, 0]}>
          <RBox p={[0, 0, 0]} s={[0.82, 0.44, 0.22]} c={C.sky} rad={0.08} r={0.92} />
          <RBox p={[0, 0, 0]} s={[0.832, 0.452, 0.05]} c={C.cream} rad={0.022} r={0.88} />
        </group>
      ))}
    </group>
  );
}

/* =========================================================
 * 02. ROUND TABLE (SummerRoundTable) — footprint 1.1 x 1.1, top = 0.68m
 * Glossy emerald-sea round top, light-wood rim, cylindrical woven rattan pedestal.
 * ========================================================= */
export function SummerRoundTable() {
  const rattanTex = getRattanTex();
  return (
    <group>
      {/* Light-wood rim & base platter (top rim flush at 0.68m) */}
      <mesh position={[0, 0.648, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.52, 0.51, 0.056, 36]} />
        <Mat color={C.rattan} rough={0.78} />
      </mesh>
      <mesh position={[0, 0.652, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
        <torusGeometry args={[0.51, 0.028, 14, 36]} />
        <Mat color={C.rattan} rough={0.78} />
      </mesh>
      {/* Glossy sea-emerald tabletop inlay (exact top y = 0.68m) */}
      <mesh position={[0, 0.674, 0]} receiveShadow>
        <cylinderGeometry args={[0.475, 0.475, 0.012, 36]} />
        <meshStandardMaterial color="#70CECA" roughness={0.22} metalness={0.12} />
      </mesh>
      {/* Cylindrical woven rattan pedestal base */}
      <mesh position={[0, 0.33, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.24, 0.28, 0.58, 28]} />
        <meshStandardMaterial color="#ffffff" {...(rattanTex ? { map: rattanTex } : { color: C.rattan })} roughness={0.86} />
      </mesh>
      <mesh position={[0, 0.605, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.245, 0.018, 10, 28]} />
        <Mat color={C.rattanDark} rough={0.8} />
      </mesh>
      <mesh position={[0, 0.032, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.31, 0.33, 0.064, 28]} />
        <Mat color={C.rattan} rough={0.78} />
      </mesh>
    </group>
  );
}

/* =========================================================
 * 03. SIDE TABLE (SummerSideTable) — footprint 0.7 x 0.7, top = 0.58m
 * Scallop-shaped cream top, pastel-mint drawer with seashell knob, round wood legs.
 * ========================================================= */
export function SummerSideTable() {
  const topShellGeo = getScallopGeo(0.68, 0.68, 0.048, 7, 0.014);
  return (
    <group>
      {/* Scallop-shaped cream tabletop laid horizontally (top exact y = 0.58m) */}
      <mesh geometry={topShellGeo} position={[0, 0.556, 0.34]} rotation={[-Math.PI / 2, 0, 0]} castShadow receiveShadow>
        <Mat color={C.cream} rough={0.86} />
      </mesh>
      {/* Compact rounded light-wood cabinet + pastel-mint drawer + small seashell knob */}
      <RBox p={[0, 0.425, 0]} s={[0.56, 0.21, 0.54]} c={C.rattan} rad={0.035} r={0.82} />
      <RBox p={[0, 0.425, 0.275]} s={[0.46, 0.145, 0.024]} c={C.mint} rad={0.012} r={0.88} />
      <ShellOrnament color={C.cream} accent={C.aqua} position={[0, 0.425, 0.294]} scale={0.9} />
      {/* Lower cream shelf */}
      <mesh position={[0, 0.155, 0]} castShadow receiveShadow>
        <primitive object={getSummerSlabGeo(0.52, 0.5, 0.036, 0.12)} attach="geometry" />
        <Mat color={C.cream} rough={0.86} />
      </mesh>
      {/* 4 rounded wooden legs */}
      {([[-0.21, -0.2], [0.21, -0.2], [-0.21, 0.2], [0.21, 0.2]] as [number, number][]).map(([x, z], i) => (
        <mesh key={i} position={[x, 0.16, z]} castShadow>
          <cylinderGeometry args={[0.034, 0.025, 0.32, 14]} />
          <Mat color={C.rattan} rough={0.78} />
        </mesh>
      ))}
    </group>
  );
}

/* =========================================================
 * 04. BOOKSHELF (SummerBookshelf) — footprint 1.4 x 0.6, top = 1.80m
 * Soft wave top crown, sky-blue outer frame, light-wood shelves, real 3D recessed bays, summer books.
 * ========================================================= */
export function SummerBookshelf() {
  const crownGeo = getWaveCrownGeo(1.38, 0.2, 0.06, 2, 0.014);
  const bookCols = [C.cream, C.mint, C.sky, C.aqua, C.rattan];
  return (
    <group>
      {([[-0.6, -0.22], [0.6, -0.22], [-0.6, 0.22], [0.6, 0.22]] as [number, number][]).map(([x, z], i) => (
        <mesh key={i} position={[x, 0.04, z]} castShadow>
          <cylinderGeometry args={[0.04, 0.032, 0.08, 12]} />
          <Mat color={C.rattanDark} rough={0.8} />
        </mesh>
      ))}
      {/* Complete sky-blue outer shell (closed back panel & side walls) */}
      <RBox p={[0, 0.93, -0.25]} s={[1.38, 1.72, 0.05]} c={C.sky} rad={0.016} r={0.88} />
      <RBox p={[-0.65, 0.93, 0]} s={[0.08, 1.72, 0.54]} c={C.sky} rad={0.024} r={0.86} />
      <RBox p={[0.65, 0.93, 0]} s={[0.08, 1.72, 0.54]} c={C.sky} rad={0.024} r={0.86} />
      {/* Soft wave-shaped crown rising cleanly behind the flat 1.80m top shelf */}
      <mesh geometry={crownGeo} position={[0, 1.78, -0.24]} castShadow receiveShadow>
        <Mat color={C.sky} rough={0.86} />
      </mesh>
      {/* Light-wood shelves (top exact y = 1.80m) */}
      <RBox p={[0, 0.11, 0]} s={[1.38, 0.07, 0.56]} c={C.rattan} rad={0.022} r={0.78} />
      <RBox p={[0, 0.65, 0]} s={[1.28, 0.05, 0.5]} c={C.rattan} rad={0.016} r={0.78} />
      <RBox p={[0, 1.19, 0]} s={[1.28, 0.05, 0.5]} c={C.rattan} rad={0.016} r={0.78} />
      <RBox p={[0, 1.765, 0]} s={[1.4, 0.07, 0.58]} c={C.rattan} rad={0.026} r={0.78} />
      {/* Bay dividers */}
      <RBox p={[0.16, 0.38, -0.01]} s={[0.036, 0.48, 0.46]} c={C.cream} rad={0.01} r={0.88} />
      <RBox p={[-0.18, 0.92, -0.01]} s={[0.036, 0.48, 0.46]} c={C.cream} rad={0.01} r={0.88} />
      <RBox p={[0.2, 1.46, -0.01]} s={[0.036, 0.48, 0.46]} c={C.cream} rad={0.01} r={0.88} />
      {/* Row 1: summer books + woven basket */}
      {[[-0.51, 0.38, 0.09, C.cream], [-0.41, 0.41, 0.095, C.mint], [-0.31, 0.35, 0.085, C.aqua], [-0.21, 0.39, 0.09, C.skyDeep], [-0.11, 0.37, 0.085, C.cream]].map(([x, h, w, col], i) => (
        <RBox key={`b1-${i}`} p={[x as number, 0.145 + (h as number) / 2, 0.01]} s={[w as number, h as number, 0.31]} c={col as string} rad={0.014} r={0.86} />
      ))}
      <RBox p={[0.41, 0.27, 0.02]} s={[0.34, 0.24, 0.33]} c={C.rattan} rad={0.028} r={0.88} />
      <RBox p={[0.41, 0.395, 0.02]} s={[0.36, 0.034, 0.35]} c={C.cream} rad={0.012} r={0.85} />
      {/* Row 2: seashell display + summer books */}
      <group position={[-0.42, 0.675, 0.04]}>
        <RBox p={[0, 0.02, 0]} s={[0.24, 0.036, 0.2]} c={C.cream} rad={0.01} r={0.86} />
        <ShellOrnament color={C.cream} accent={C.aqua} position={[0, 0.1, 0.02]} scale={2.2} />
      </group>
      {[0, 1, 2, 3, 4].map((i) => {
        const h = 0.34 + (i % 3) * 0.04;
        const w = i % 2 === 0 ? 0.095 : 0.08;
        return <RBox key={`b2-${i}`} p={[-0.04 + i * 0.105, 0.675 + h / 2, 0.01]} s={[w, h, 0.3]} c={bookCols[i % bookCols.length]!} rad={0.014} r={0.86} />;
      })}
      <RBox p={[0.5, 0.83, 0.01]} s={[0.08, 0.34, 0.3]} c={C.aqua} rad={0.014} r={0.86} rot={[0, 0, 0.22]} />
      {/* Row 3: summer books + mini aqua glass bottle */}
      {[0, 1, 2, 3, 4].map((i) => {
        const h = 0.36 - (i % 2) * 0.04;
        return <RBox key={`b3-${i}`} p={[-0.51 + i * 0.105, 1.215 + h / 2, 0.01]} s={[0.09, h, 0.3]} c={bookCols[(i + 2) % bookCols.length]!} rad={0.014} r={0.86} />;
      })}
      <group position={[0.42, 1.215, 0.02]}>
        <RBox p={[0, 0.03, 0]} s={[0.26, 0.055, 0.23]} c={C.mint} rad={0.012} r={0.86} />
        <mesh position={[0, 0.14, 0]} castShadow><cylinderGeometry args={[0.055, 0.068, 0.16, 16]} /><meshStandardMaterial color={C.aqua} roughness={0.35} /></mesh>
        <mesh position={[0, 0.24, 0]}><cylinderGeometry args={[0.024, 0.032, 0.05, 12]} /><Mat color={C.cream} rough={0.85} /></mesh>
      </group>
    </group>
  );
}

/* =========================================================
 * 05. WARDROBE (SummerWardrobe) — footprint 1.4 x 0.8
 * Light-wood frame, pastel-mint double doors, woven rattan front panels, cream seashell knobs.
 * ========================================================= */
export function SummerWardrobe() {
  const rattanTex = getRattanTex();
  return (
    <group>
      {([[-0.58, -0.28], [0.58, -0.28], [-0.58, 0.28], [0.58, 0.28]] as [number, number][]).map(([x, z], i) => (
        <mesh key={i} position={[x, 0.045, z]} castShadow>
          <cylinderGeometry args={[0.048, 0.036, 0.09, 14]} />
          <Mat color={C.rattanDark} rough={0.8} />
        </mesh>
      ))}
      <RBox p={[0, 0.12, 0]} s={[1.42, 0.09, 0.78]} c={C.rattan} rad={0.032} r={0.78} />
      <RBox p={[0, 1.12, -0.02]} s={[1.36, 1.94, 0.72]} c={C.rattan} rad={0.048} r={0.8} />
      <RBox p={[0, 2.13, 0]} s={[1.44, 0.09, 0.8]} c={C.rattan} rad={0.038} r={0.78} />
      <RBox p={[0, 2.075, 0]} s={[1.39, 0.035, 0.75]} c={C.rattanDark} rad={0.015} r={0.8} />
      {/* Pastel-mint double doors with proud rattan panels (zero Z-fighting) & cream seashell knobs */}
      {[-0.33, 0.33].map((x, idx) => (
        <group key={x} position={[x, 1.12, 0.35]}>
          <RBox p={[0, 0, 0]} s={[0.62, 1.82, 0.042]} c={C.mint} rad={0.022} r={0.88} />
          <mesh position={[0, 0.36, 0.026]} castShadow receiveShadow>
            <boxGeometry args={[0.44, 0.82, 0.01]} />
            <meshStandardMaterial color="#ffffff" {...(rattanTex ? { map: rattanTex } : { color: C.rattan })} roughness={0.88} />
          </mesh>
          <mesh position={[0, -0.5, 0.026]} castShadow receiveShadow>
            <boxGeometry args={[0.44, 0.56, 0.01]} />
            <meshStandardMaterial color="#ffffff" {...(rattanTex ? { map: rattanTex } : { color: C.rattan })} roughness={0.88} />
          </mesh>
          <ShellOrnament color={C.cream} accent={C.aqua} position={[idx === 0 ? 0.22 : -0.22, -0.04, 0.036]} scale={1.15} />
        </group>
      ))}
    </group>
  );
}

/* =========================================================
 * 06. DRESSER (SummerDresser) — footprint 1.2 x 0.65, top = 0.92m
 * Cream frame, sky-blue & mint 3 drawers, 6 cream scallop-shell knobs, rounded top.
 * ========================================================= */
export function SummerDresser() {
  const topGeo = getSummerSlabGeo(1.18, 0.63, 0.05, 0.1);
  return (
    <group>
      <mesh geometry={topGeo} position={[0, 0.895, 0]} castShadow receiveShadow>
        <Mat color={C.rattan} rough={0.78} />
      </mesh>
      <RBox p={[0, 0.495, -0.01]} s={[1.13, 0.75, 0.59]} c={C.cream} rad={0.032} r={0.88} />
      <RBox p={[0, 0.125, 0]} s={[1.15, 0.036, 0.6]} c={C.rattanDark} rad={0.014} r={0.82} />
      {([
        [0.73, C.sky],
        [0.495, C.mint],
        [0.26, C.sky],
      ] as [number, string][]).map(([y, col]) => (
        <group key={y}>
          <RBox p={[0, y, 0.292]} s={[1.04, 0.2, 0.028]} c={col} rad={0.014} r={0.88} />
          {[-0.27, 0.27].map((kx) => (
            <ShellOrnament key={kx} color={C.cream} accent={C.aqua} position={[kx, y, 0.312]} scale={0.9} />
          ))}
        </group>
      ))}
      {([[-0.49, -0.23], [0.49, -0.23], [-0.49, 0.23], [0.49, 0.23]] as [number, number][]).map(([x, z], i) => (
        <mesh key={i} position={[x, 0.055, z]} castShadow>
          <cylinderGeometry args={[0.034, 0.024, 0.11, 14]} />
          <Mat color={C.rattan} rough={0.78} />
        </mesh>
      ))}
    </group>
  );
}

/* =========================================================
 * 07. FLOOR LAMP (SummerLamp) — footprint 0.45 x 0.45, kind "top"
 * Rounded dome rattan shade, cream lower trim, slender light-wood pole, warm cream glow.
 * ========================================================= */
export function SummerLamp() {
  const rattanTex = getRattanTex();
  return (
    <group>
      {/* Circular base */}
      <mesh position={[0, 0.028, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.18, 0.2, 0.056, 24]} />
        <Mat color={C.rattan} rough={0.8} />
      </mesh>
      <mesh position={[0, 0.068, 0]} castShadow>
        <cylinderGeometry args={[0.11, 0.145, 0.04, 20]} />
        <Mat color={C.cream} rough={0.86} />
      </mesh>
      {/* Slender light-wood pole */}
      <mesh position={[0, 0.65, 0]} castShadow>
        <cylinderGeometry args={[0.022, 0.028, 1.16, 14]} />
        <Mat color={C.rattan} rough={0.78} />
      </mesh>
      {/* Warm glowing inner cream bulb */}
      <mesh position={[0, 1.24, 0]}>
        <sphereGeometry args={[0.068, 16, 16]} />
        <meshStandardMaterial color="#FFF6DA" emissive="#FFE8B0" emissiveIntensity={0.95} roughness={0.3} />
      </mesh>
      {/* Dome-shaped woven rattan lampshade */}
      <mesh position={[0, 1.18, 0]} castShadow>
        <sphereGeometry args={[0.25, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.56]} />
        <meshStandardMaterial
          color="#ffffff"
          {...(rattanTex ? { map: rattanTex } : { color: C.rattan })}
          emissive="#FFE8BC"
          emissiveIntensity={0.28}
          roughness={0.86}
          side={THREE.DoubleSide}
        />
      </mesh>
      {/* Cream lower trim ring & top wood finial */}
      <mesh position={[0, 1.14, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.244, 0.015, 10, 28]} />
        <Mat color={C.cream} rough={0.86} />
      </mesh>
      <mesh position={[0, 1.435, 0]} castShadow>
        <sphereGeometry args={[0.032, 12, 10]} />
        <Mat color={C.rattanDark} rough={0.8} />
      </mesh>
      <pointLight position={[0, 1.22, 0]} intensity={1.05} distance={2.3} color="#FFF3D6" />
    </group>
  );
}

/* =========================================================
 * 08. RUG (SummerRug) — footprint 2.0 x 1.6, kind "flat"
 * Plush 7-lobe scallop-shell fabric rug: cream border, pastel sky-blue & aqua radial fabric,
 * cream radial ribs fanning from lower hinge center. Sits flush on floor without Z-fighting.
 * ========================================================= */
export function SummerRug() {
  const rugTex = getScallopRugTex();
  const outerGeo = getScallopRugGeo(1.88, 1.52, 0.016, 7);
  const innerGeo = getScallopRugGeo(1.74, 1.4, 0.014, 7);
  return (
    <group>
      {/* Cream plush border layer resting cleanly at y = 0.002 (no floor Z-fighting, no floating) */}
      <mesh geometry={outerGeo} position={[0, 0.002, 0]} receiveShadow>
        <Mat color={C.cream} rough={0.96} />
      </mesh>
      {/* Sky-blue & aqua radial-ribbed fabric top elevated by 6mm above border (zero coplanar overlap) */}
      <mesh geometry={innerGeo} position={[0, 0.01, 0]} receiveShadow>
        <meshStandardMaterial color="#ffffff" {...(rugTex ? { map: rugTex } : { color: C.sky })} roughness={0.96} />
      </mesh>
    </group>
  );
}

/* =========================================================
 * 09. PLANT (SummerPlant) — footprint 0.6 x 0.6, kind "top"
 * Cute Monstera (4 split broad leaves), cream scallop-ribbed pot, aqua saucer, clean soil.
 * ========================================================= */
export function SummerPlant() {
  const leafGeo = getMonsteraLeafGeo();
  const leaves: [number, number, number, number, number, number, string][] = [
    // [stemH, tiltX, rotY, tiltZ, leafScale, leafPitch, col]
    [0.145, 0.24, 0.35, 0.14, 1.05, 0.28, "#7BB892"],
    [0.165, 0.18, 2.15, -0.16, 1.12, 0.24, "#8EC8A3"],
    [0.125, 0.32, 3.9, 0.12, 0.94, 0.36, "#6EA985"],
    [0.15, 0.22, 5.2, -0.1, 1.0, 0.3, "#9AD1B0"],
  ];
  return (
    <group>
      {/* Aqua saucer + rim */}
      <mesh position={[0, 0.014, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.136, 0.12, 0.028, 24]} />
        <Mat color={C.aqua} rough={0.86} />
      </mesh>
      <mesh position={[0, 0.027, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.128, 0.01, 10, 24]} />
        <Mat color={C.aqua} rough={0.86} />
      </mesh>
      {/* Cream scallop-ribbed shell pot (top ends at y = 0.192, strictly below soil y = 0.202) */}
      <mesh position={[0, 0.108, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.114, 0.086, 0.168, 24]} />
        <Mat color={C.cream} rough={0.84} />
      </mesh>
      {/* Decorative vertical scallop ribs around outer pot wall (strictly ending at y = 0.19) */}
      {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => {
        const a = (i * Math.PI * 2) / 10;
        return (
          <mesh key={i} position={[Math.cos(a) * 0.1, 0.112, Math.sin(a) * 0.1]} rotation={[0, -a, 0]} castShadow>
            <capsuleGeometry args={[0.015, 0.115, 4, 8]} />
            <Mat color={C.cream} rough={0.84} />
          </mesh>
        );
      })}
      <mesh position={[0, 0.196, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
        <torusGeometry args={[0.112, 0.013, 12, 24]} />
        <Mat color={C.cream} rough={0.84} />
      </mesh>
      {/* Flat matte brown soil (bottom y = 0.197, top y = 0.207 — zero protruding white mesh) */}
      <mesh position={[0, 0.202, 0]} receiveShadow>
        <cylinderGeometry args={[0.104, 0.104, 0.01, 22]} />
        <Mat color="#7E6045" rough={0.98} />
      </mesh>
      {/* 4 Monstera stems + split broad leaves */}
      {leaves.map(([h, tx, ry, tz, sc, pitch, col], i) => (
        <group key={i} position={[0, 0.203, 0]} rotation={[0, ry, 0]}>
          <group rotation={[tx, 0, tz]}>
            <mesh position={[0, h / 2, 0]} castShadow>
              <cylinderGeometry args={[0.0065, 0.009, h, 8]} />
              <Mat color="#6A9F7D" rough={0.88} />
            </mesh>
            <group position={[0, h, 0]} rotation={[pitch, 0, 0]} scale={sc}>
              <mesh geometry={leafGeo} castShadow>
                <Mat color={col} rough={0.84} />
              </mesh>
            </group>
          </group>
        </group>
      ))}
    </group>
  );
}

/* =========================================================
 * 10. PARTITION (SummerPartition) — footprint 1.5 x 0.25
 * 3-panel arched folding screen, light-wood frame, mint inner border, both-sides rattan panels.
 * ========================================================= */
export function SummerPartition() {
  const rattanTex = getRattanTex();
  const topArchGeo = getSummerArchGeo(0.47, 0.03, 0.11, 0.048, 0.012);
  const mintArchGeo = getSummerArchGeo(0.4, 1.54, 0.095, 0.026, 0.005);
  const rattanArchGeo = getSummerArchGeo(0.35, 1.49, 0.082, 0.032, 0.004);
  return (
    <group>
      {([
        [-0.47, 0.02, 0.14],
        [0, -0.02, -0.14],
        [0.47, 0.02, 0.14],
      ] as [number, number, number][]).map(([px, pz, ry], idx) => (
        <group key={idx} position={[px, 0, pz]} rotation={[0, ry, 0]}>
          <RBox p={[-0.215, 0.88, 0]} s={[0.042, 1.66, 0.046]} rad={0.014} r={0.8} c={C.rattan} />
          <RBox p={[0.215, 0.88, 0]} s={[0.042, 1.66, 0.046]} rad={0.014} r={0.8} c={C.rattan} />
          <RBox p={[0, 0.08, 0]} s={[0.47, 0.046, 0.048]} rad={0.014} r={0.8} c={C.rattan} />
          <mesh geometry={topArchGeo} position={[0, 1.67, 0]} castShadow receiveShadow>
            <Mat color={C.rattan} rough={0.8} />
          </mesh>
          {/* Mint inner border & slightly thicker woven rattan inset (both front & back finished identically) */}
          <mesh geometry={mintArchGeo} position={[0, 0.1, 0]} castShadow receiveShadow>
            <Mat color={C.mint} rough={0.88} />
          </mesh>
          <mesh geometry={rattanArchGeo} position={[0, 0.125, 0]} castShadow receiveShadow>
            <meshStandardMaterial color="#ffffff" {...(rattanTex ? { map: rattanTex } : { color: C.rattan })} roughness={0.88} />
          </mesh>
        </group>
      ))}
      {[-0.235, 0.235].map((hx) =>
        [0.36, 0.9, 1.44].map((hy) => (
          <mesh key={`${hx}-${hy}`} position={[hx, hy, 0]}>
            <cylinderGeometry args={[0.012, 0.012, 0.036, 10]} />
            <Mat color={C.rattanDark} rough={0.75} />
          </mesh>
        )),
      )}
      {[-0.64, 0, 0.64].map((fx, i) => (
        <RBox key={i} p={[fx, 0.022, i === 1 ? -0.02 : 0.02]} s={[0.11, 0.044, 0.22]} rad={0.014} r={0.8} c={C.rattan} />
      ))}
    </group>
  );
}

/* =========================================================
 * 11. FRAME (SummerFrame) — footprint 0.5 x 0.35, kind "top"
 * Light-wood frame with procedural summer seaside painting (sky, sea, beach, palm).
 * ========================================================= */
export function SummerFrame() {
  const artTex = getSummerBeachTex();
  return (
    <group>
      <group rotation={[-0.13, 0, 0]}>
        <RBox p={[0, 0.26, 0]} s={[0.46, 0.5, 0.042]} rad={0.018} r={0.78} c={C.rattan} />
        <RBox p={[0, 0.26, 0.018]} s={[0.39, 0.43, 0.014]} rad={0.008} r={0.9} c={C.cream} />
        <mesh position={[0, 0.26, 0.027]}>
          <planeGeometry args={[0.33, 0.36]} />
          <meshStandardMaterial color="#ffffff" {...(artTex ? { map: artTex } : {})} roughness={0.9} />
        </mesh>
      </group>
      <RBox p={[0, 0.17, -0.075]} s={[0.06, 0.34, 0.026]} rad={0.008} rot={[0.24, 0, 0]} c={C.rattanDark} r={0.82} />
      <RBox p={[0, 0.12, -0.045]} s={[0.04, 0.02, 0.07]} rad={0.005} c={C.rattan} r={0.82} />
    </group>
  );
}

/* =========================================================
 * 12. FULL MIRROR (SummerFullMirror) — footprint 0.75 x 0.45
 * Wavy pastel-aqua frame, matching 100% closed cream backing, top cream seashell,
 * non-penetrating rear wood easel stand.
 * ========================================================= */
export function SummerFullMirror() {
  const frameGeo = getWavyMirrorGeo(0.68, 1.64, 0.056, 0.014);
  const backGeo = getWavyMirrorGeo(0.64, 1.6, 0.028, 0.006);
  const glassGeo = getWavyMirrorGeo(0.56, 1.52, 0.008, 0.002);
  return (
    <group>
      <group position={[0, 0.02, 0.04]} rotation={[-0.08, 0, 0]}>
        {/* Wavy pastel-aqua outer frame */}
        <mesh geometry={frameGeo} castShadow receiveShadow>
          <Mat color={C.aqua} rough={0.84} />
        </mesh>
        {/* Matching 100% closed cream backing sitting cleanly at the back (zero top/side gaps) */}
        <mesh geometry={backGeo} position={[0, 0.02, -0.02]} castShadow receiveShadow>
          <Mat color={C.cream} rough={0.9} />
        </mesh>
        {/* Wavy mirror glass cleanly proud on the front (+z) */}
        <mesh geometry={glassGeo} position={[0, 0.06, 0.027]}>
          <meshStandardMaterial color="#D4E4F0" metalness={0.35} roughness={0.14} />
        </mesh>
        <RBox p={[-0.1, 1.05, 0.034]} s={[0.045, 0.42, 0.004]} rad={0.002} rot={[0, 0, -0.35]} c={C.cream} rough={0.3} cast={false} receive={false} />
        <RBox p={[-0.04, 0.96, 0.034]} s={[0.022, 0.28, 0.004]} rad={0.001} rot={[0, 0, -0.35]} c={C.cream} rough={0.3} cast={false} receive={false} />
        {/* Small cream seashell crest at top */}
        <ShellOrnament color={C.cream} accent={C.aqua} position={[0, 1.62, 0.034]} scale={1.4} />
      </group>
      {/* Rear easel support strictly behind backing board (never penetrates mirror front) */}
      <RBox p={[-0.22, 0.54, -0.155]} s={[0.042, 1.02, 0.04]} rad={0.012} rot={[0.12, 0, 0]} c={C.rattanDark} r={0.82} />
      <RBox p={[0.22, 0.54, -0.155]} s={[0.042, 1.02, 0.04]} rad={0.012} rot={[0.12, 0, 0]} c={C.rattanDark} r={0.82} />
      <RBox p={[0, 0.98, -0.1]} s={[0.48, 0.042, 0.036]} rad={0.01} c={C.rattanDark} r={0.82} />
      <RBox p={[0, 0.34, -0.175]} s={[0.44, 0.038, 0.036]} rad={0.01} c={C.rattanDark} r={0.82} />
      <RBox p={[-0.3, 0.025, -0.07]} s={[0.072, 0.05, 0.34]} rad={0.016} c={C.rattan} r={0.8} />
      <RBox p={[0.3, 0.025, -0.07]} s={[0.072, 0.05, 0.34]} rad={0.016} c={C.rattan} r={0.8} />
    </group>
  );
}

/* =========================================================
 * 13. VANITY (SummerVanity) — footprint 1.3 x 0.7, top = 0.78m, reserved [0, -0.18]
 * Scallop-shell mirror (closed back & stand), light-wood top, mint rattan drawers, shell knobs, cosmetics.
 * ========================================================= */
export function SummerVanity() {
  const rattanTex = getRattanTex();
  const topGeo = getSummerSlabGeo(1.26, 0.66, 0.04, 0.12);
  const mirrorFrameGeo = getScallopGeo(0.68, 0.58, 0.046, 7, 0.014);
  const mirrorGlassGeo = getScallopGeo(0.56, 0.48, 0.01, 7, 0.003);
  return (
    <group>
      {/* Cream apron body + light-wood tabletop (exact top y = 0.78m) */}
      <RBox p={[0, 0.68, 0]} s={[1.22, 0.14, 0.64]} c={C.cream} rad={0.032} r={0.86} />
      <mesh geometry={topGeo} position={[0, 0.76, 0]} castShadow receiveShadow>
        <Mat color={C.rattan} rough={0.78} />
      </mesh>
      {/* 2 mint drawers with rattan inset & small seashell knobs */}
      {[-0.31, 0.31].map((dx) => (
        <group key={dx} position={[dx, 0.68, 0.322]}>
          <RBox p={[0, 0, 0]} s={[0.52, 0.095, 0.024]} c={C.mint} rad={0.01} r={0.88} />
          <mesh position={[0, 0, 0.015]}>
            <boxGeometry args={[0.42, 0.06, 0.008]} />
            <meshStandardMaterial color="#ffffff" {...(rattanTex ? { map: rattanTex } : { color: C.rattan })} roughness={0.88} />
          </mesh>
          <ShellOrnament color={C.cream} accent={C.aqua} position={[0, 0, 0.023]} scale={0.82} />
        </group>
      ))}
      {/* 4 tapered wooden legs */}
      {([[-0.55, -0.25], [0.55, -0.25], [-0.55, 0.25], [0.55, 0.25]] as [number, number][]).map(([x, z], i) => (
        <group key={i} position={[x, 0, z]}>
          <mesh position={[0, 0.31, 0]} castShadow><cylinderGeometry args={[0.038, 0.026, 0.62, 14]} /><Mat color={C.rattan} rough={0.78} /></mesh>
          <mesh position={[0, 0.012, 0]}><cylinderGeometry args={[0.027, 0.028, 0.024, 12]} /><Mat color={C.cream} rough={0.85} /></mesh>
        </group>
      ))}
      {/* Scallop-shell vanity mirror inside reserved [0, -0.18] (closed solid back & sturdy wood supports) */}
      <RBox p={[0, 0.82, -0.19]} s={[0.5, 0.08, 0.1]} c={C.cream} rad={0.02} r={0.86} />
      <RBox p={[-0.16, 0.91, -0.19]} s={[0.044, 0.12, 0.048]} c={C.rattan} rad={0.01} r={0.8} />
      <RBox p={[0.16, 0.91, -0.19]} s={[0.044, 0.12, 0.048]} c={C.rattan} rad={0.01} r={0.8} />
      <group position={[0, 0.92, -0.185]}>
        <mesh geometry={mirrorFrameGeo} castShadow receiveShadow>
          <Mat color={C.cream} rough={0.86} />
        </mesh>
        <mesh geometry={mirrorGlassGeo} position={[0, 0.045, 0.022]}>
          <meshStandardMaterial color="#D4E4F0" metalness={0.35} roughness={0.14} />
        </mesh>
        <RBox p={[-0.08, 0.32, 0.029]} s={[0.032, 0.2, 0.003]} rad={0.001} rot={[0, 0, -0.4]} c={C.cream} rough={0.3} cast={false} receive={false} />
      </group>
      {/* Cream & aqua cosmetics on left rear */}
      <RBox p={[-0.41, 0.788, -0.14]} s={[0.26, 0.016, 0.16]} c={C.cream} rad={0.006} r={0.88} />
      <RBox p={[-0.46, 0.84, -0.15]} s={[0.065, 0.088, 0.048]} c={C.aqua} rad={0.014} r={0.78} />
      <mesh position={[-0.46, 0.896, -0.15]} castShadow><cylinderGeometry args={[0.014, 0.016, 0.024, 12]} /><Mat color={C.cream} rough={0.8} /></mesh>
      <mesh position={[-0.36, 0.818, -0.12]} castShadow><cylinderGeometry args={[0.036, 0.034, 0.044, 16]} /><Mat color={C.cream} rough={0.85} /></mesh>
      <mesh position={[-0.36, 0.845, -0.12]}><cylinderGeometry args={[0.038, 0.038, 0.014, 16]} /><Mat color={C.aqua} rough={0.82} /></mesh>
      <mesh position={[-0.38, 0.845, -0.18]} castShadow><cylinderGeometry args={[0.022, 0.025, 0.095, 14]} /><Mat color={C.mint} rough={0.84} /></mesh>
      <mesh position={[-0.38, 0.9, -0.18]}><cylinderGeometry args={[0.012, 0.012, 0.018, 10]} /><Mat color={C.cream} rough={0.85} /></mesh>
    </group>
  );
}

/* =========================================================
 * 14. INDOOR TREE (SummerIndoorTree) — footprint 1.1 x 1.1
 * Lush tropical banana-leaf plant in cream woven rattan basket pot, clean soil (no protrusion).
 * ========================================================= */
export function SummerIndoorTree() {
  const rattanTex = getRattanTex();
  const leafGeo = getBananaLeafGeo();
  const fronds: [number, number, number, number, number, string][] = [
    // [stemH, rotY, tiltOut, leafScale, leafPitch, col]
    [0.62, 0.2, 0.26, 0.92, 0.34, "#74B891"],
    [0.72, 1.05, 0.22, 1.0, 0.28, "#8BCAA4"],
    [0.58, 1.9, 0.32, 0.86, 0.42, "#6AA984"],
    [0.78, 2.75, 0.18, 1.04, 0.24, "#9AD3B2"],
    [0.64, 3.6, 0.28, 0.9, 0.36, "#7BBF97"],
    [0.74, 4.45, 0.22, 0.98, 0.3, "#8ECBA7"],
    [0.56, 5.25, 0.34, 0.82, 0.44, "#6CA884"],
    [0.82, 5.95, 0.14, 0.96, 0.2, "#A2D8B8"],
  ];
  return (
    <group>
      {/* Low wood base & cream woven rattan basket planter (top cap ends at y = 0.525, below soil) */}
      <mesh position={[0, 0.03, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.32, 0.34, 0.06, 24]} />
        <Mat color={C.rattan} rough={0.8} />
      </mesh>
      <mesh position={[0, 0.292, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.335, 0.27, 0.465, 28]} />
        <meshStandardMaterial color="#FFF8EC" {...(rattanTex ? { map: rattanTex } : {})} roughness={0.88} />
      </mesh>
      <mesh position={[0, 0.535, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
        <torusGeometry args={[0.33, 0.026, 12, 30]} />
        <Mat color={C.cream} rough={0.85} />
      </mesh>
      {/* Flat matte brown soil (y = 0.538, cleanly above basket cap y = 0.525) */}
      <mesh position={[0, 0.538, 0]} receiveShadow>
        <cylinderGeometry args={[0.315, 0.315, 0.016, 26]} />
        <Mat color="#7E6045" rough={0.98} />
      </mesh>
      {/* Central tropical stem cluster + 8 arching banana leaves at varied heights & directions */}
      <mesh position={[0, 0.72, 0]} castShadow>
        <cylinderGeometry args={[0.06, 0.088, 0.38, 14]} />
        <Mat color="#6A9F7D" rough={0.88} />
      </mesh>
      {fronds.map(([h, ry, tilt, sc, pitch, col], i) => (
        <group key={i} position={[0, 0.56, 0]} rotation={[0, ry, 0]}>
          <group rotation={[tilt, 0, 0]}>
            <mesh position={[0, h / 2, 0]} castShadow>
              <cylinderGeometry args={[0.016, 0.024, h, 10]} />
              <Mat color="#6A9F7D" rough={0.88} />
            </mesh>
            <group position={[0, h, 0]} rotation={[pitch, 0, 0]} scale={sc}>
              <mesh geometry={leafGeo} castShadow receiveShadow>
                <Mat color={col} rough={0.84} />
              </mesh>
            </group>
          </group>
        </group>
      ))}
    </group>
  );
}

/* =========================================================
 * 15. TV STAND (SummerTvStand) — footprint 1.8 x 0.65, top = 0.52m, reserved [0, 0]
 * Light-wood & rattan 3-bay recessed TV cabinet (zero Z-fighting), sky-blue retro TV with summer sea screen.
 * ========================================================= */
export function SummerTvStand() {
  const rattanTex = getRattanTex();
  const screenTex = getSummerBeachTex();
  const topGeo = getSummerSlabGeo(1.76, 0.62, 0.05, 0.08);
  return (
    <group>
      {/* Light-wood top (exact top y = 0.52m) */}
      <mesh geometry={topGeo} position={[0, 0.495, 0]} castShadow receiveShadow>
        <Mat color={C.rattan} rough={0.78} />
      </mesh>
      {/* True 3-bay recessed cabinet (left + right + rear wall + bottom base -> zero coplanar overlap) */}
      <RBox p={[-0.57, 0.285, -0.01]} s={[0.58, 0.38, 0.58]} c={C.cream} rad={0.024} r={0.86} />
      <RBox p={[0.57, 0.285, -0.01]} s={[0.58, 0.38, 0.58]} c={C.cream} rad={0.024} r={0.86} />
      <RBox p={[0, 0.285, -0.265]} s={[0.62, 0.36, 0.06]} c={C.rattanDark} rad={0.012} r={0.86} />
      <RBox p={[0, 0.125, -0.01]} s={[0.62, 0.055, 0.56]} c={C.cream} rad={0.014} r={0.86} />
      {/* Open center shelf & summer media props */}
      <RBox p={[0, 0.285, 0.01]} s={[0.54, 0.028, 0.5]} c={C.rattan} rad={0.008} r={0.82} />
      <RBox p={[0, 0.322, 0.05]} s={[0.34, 0.044, 0.24]} c={C.cream} rad={0.01} r={0.85} />
      <RBox p={[-0.12, 0.175, 0.07]} s={[0.18, 0.04, 0.22]} c={C.sky} rad={0.008} r={0.88} />
      <RBox p={[0.11, 0.175, 0.07]} s={[0.16, 0.04, 0.22]} c={C.mint} rad={0.008} r={0.88} />
      {/* Left & right woven rattan cabinet doors */}
      {[-0.57, 0.57].map((dx, i) => (
        <group key={dx} position={[dx, 0.285, 0.288]}>
          <RBox p={[0, 0, 0]} s={[0.52, 0.3, 0.022]} c={C.rattan} rad={0.012} r={0.82} />
          <mesh position={[0, 0, 0.014]}>
            <boxGeometry args={[0.43, 0.22, 0.008]} />
            <meshStandardMaterial color="#ffffff" {...(rattanTex ? { map: rattanTex } : { color: C.rattan })} roughness={0.88} />
          </mesh>
          <ShellOrnament color={C.cream} accent={C.aqua} position={[i === 0 ? 0.17 : -0.17, 0, 0.022]} scale={0.78} />
        </group>
      ))}
      {([[-0.76, -0.22], [0.76, -0.22], [-0.76, 0.22], [0.76, 0.22]] as [number, number][]).map(([x, z], i) => (
        <mesh key={i} position={[x, 0.05, z]} castShadow>
          <cylinderGeometry args={[0.034, 0.025, 0.1, 12]} />
          <Mat color={C.rattan} rough={0.78} />
        </mesh>
      ))}
      {/* Integrated pastel sky-blue retro TV */}
      {[-0.34, 0.34].map((tx) => (
        <RBox key={tx} p={[tx, 0.535, -0.01]} s={[0.1, 0.03, 0.22]} c={C.rattanDark} rad={0.008} r={0.8} />
      ))}
      <RBox p={[0, 0.8, -0.01]} s={[0.92, 0.52, 0.28]} c={C.sky} rad={0.048} r={0.85} />
      <RBox p={[0, 0.8, 0.125]} s={[0.84, 0.45, 0.024]} c={C.cream} rad={0.032} r={0.88} />
      <RBox p={[-0.09, 0.8, 0.136]} s={[0.6, 0.39, 0.016]} c={C.mint} rad={0.024} r={0.88} />
      {/* Calm summer seaside scenery on TV screen */}
      <mesh position={[-0.09, 0.8, 0.149]}>
        <planeGeometry args={[0.53, 0.33]} />
        <meshStandardMaterial color="#ffffff" {...(screenTex ? { map: screenTex } : {})} emissive="#E4F6FA" emissiveIntensity={0.18} roughness={0.35} />
      </mesh>
      {/* Cream control panel & dials */}
      <RBox p={[0.3, 0.8, 0.136]} s={[0.16, 0.38, 0.014]} c={C.cream} rad={0.012} r={0.88} />
      {[0.9, 0.8].map((dy, idx) => (
        <group key={dy} position={[0.3, dy, 0.148]}>
          <mesh rotation={[Math.PI / 2, 0, 0]} castShadow><cylinderGeometry args={[0.032, 0.035, 0.022, 18]} /><Mat color={C.cream} rough={0.82} /></mesh>
          <RBox p={[0, 0, 0.012]} s={[0.01, 0.042, 0.008]} rad={0.002} rot={[0, 0, idx === 0 ? 0.4 : -0.5]} c={C.aqua} r={0.82} />
        </group>
      ))}
      {[-0.035, 0, 0.035].map((bx, i) => (
        <RBox key={i} p={[0.3 + bx, 0.72, 0.146]} s={[0.022, 0.018, 0.014]} rad={0.004} c={i === 0 ? C.aqua : i === 1 ? C.cream : C.mint} r={0.85} />
      ))}
      {[0.67, 0.65, 0.63].map((gy) => (
        <RBox key={gy} p={[0.3, gy, 0.145]} s={[0.11, 0.008, 0.008]} rad={0.002} c={C.rattanDark} r={0.85} cast={false} />
      ))}
      {/* Retro rabbit-ear antenna with aqua ball tips */}
      <mesh position={[0, 1.07, -0.02]} castShadow><cylinderGeometry args={[0.045, 0.055, 0.03, 16]} /><Mat color={C.rattan} rough={0.78} /></mesh>
      {([-0.08, 0.08] as number[]).map((ax, i) => (
        <group key={ax} position={[ax, 1.19, -0.02]} rotation={[0, 0, i === 0 ? 0.42 : -0.42]}>
          <mesh castShadow><cylinderGeometry args={[0.006, 0.008, 0.26, 10]} /><Mat color={C.rattanDark} rough={0.6} /></mesh>
          <mesh position={[0, 0.135, 0]}><sphereGeometry args={[0.018, 12, 12]} /><Mat color={C.aqua} rough={0.8} /></mesh>
        </group>
      ))}
    </group>
  );
}

/* =========================================================
 * 16. CUSHION (SummerCushion) — footprint 0.42 x 0.42, kind "cushion", snaps onto bed/sofa
 * Plump 5-armed rounded starfish pillow in pastel aqua-sky with cream stitched border dots.
 * ========================================================= */
export function SummerCushion() {
  const geo = getStarfishCushionGeo();
  return (
    <group>
      <mesh geometry={geo} castShadow receiveShadow>
        <Mat color="#9BDCEF" rough={0.93} />
      </mesh>
      {/* Cream embroidered dot motif radiating along each of the 5 arms */}
      {[0, 1, 2, 3, 4].map((i) => {
        const a = (i * Math.PI * 2) / 5;
        return [0.06, 0.11].map((dist, k) => (
          <mesh key={`${i}-${k}`} position={[Math.cos(a) * dist, 0.122 - k * 0.012, Math.sin(a) * dist]} scale={[1, 0.45, 1]}>
            <sphereGeometry args={[0.013 - k * 0.002, 10, 8]} />
            <Mat color={C.cream} rough={0.9} />
          </mesh>
        ));
      })}
      {/* Soft cream center tuft */}
      <mesh position={[0, 0.126, 0]} scale={[1, 0.5, 1]}>
        <sphereGeometry args={[0.024, 14, 10]} />
        <Mat color={C.cream} rough={0.9} />
      </mesh>
    </group>
  );
}
