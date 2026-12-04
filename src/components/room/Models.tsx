import { useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { Sparkles } from "@react-three/drei";
import { MAPLE_STEM, MAPLE_VEINS, traceMapleOutline } from "./mapleLeaf";
import { SculptedBeanbag, renderSharedShopFurniture } from "./sharedShopFurniture";
import { getThemeDesignSpec, getThemeFurnitureTokens, type ThemeClockLook, type ThemeDoorLook } from "./themeSystem";

/** Theme-aware furniture color tokens — basic room look now, extensible for spring/summer/autumn/winter. */
export interface FurniturePalette {
  wood: string;
  fabric: string;
  accent: string;
  leaf: string;
  metal: string;
  paper: string;
  light: string;
  detail: string;
}

const FB: FurniturePalette = {
  wood: "#b98552",
  fabric: "#f2a9a0",
  accent: "#8fc9e8",
  leaf: "#5fae6b",
  metal: "#55555b",
  paper: "#fffaf0",
  light: "#ffd38a",
  detail: "#ef6f86",
};
const FW: FurniturePalette = {
  wood: "#51415e",
  fabric: "#866697",
  accent: "#7cc9a0",
  leaf: "#6ba98f",
  metal: "#353141",
  paper: "#e7dded",
  light: "#b7efc9",
  detail: "#bb94d8",
};

/** Registry of per-theme furniture skins (spring/summer/autumn/winter ready for next stage). */
export const FURNITURE_PALETTES: Record<string, FurniturePalette> = {
  basic: FB,
  spring: FB,
  summer: FB,
  autumn: FB,
  winter: FB,
};

export const paletteForTheme = (themeId?: string): FurniturePalette =>
  (themeId && FURNITURE_PALETTES[themeId]) || FB;

/** B crystal ball: wood stand + slowly spinning glassy orb (A tabletop size). */
function CrystalBall() {
  const orb = useRef<THREE.Mesh>(null);
  useFrame((s) => { if (orb.current) orb.current.rotation.y = s.clock.elapsedTime; });
  return (
    <group>
      <mesh position={[0, 0.3, 0]} castShadow><cylinderGeometry args={[0.12, 0.2, 0.6, 16]} /><Mat color={FW.wood} /></mesh>
      <mesh ref={orb} position={[0, 0.8, 0]}>
        <sphereGeometry args={[0.24, 32, 32]} />
        <meshPhysicalMaterial color={FW.accent} emissive={FW.accent} emissiveIntensity={0.6} transmission={0.5} roughness={0.05} />
      </mesh>
    </group>
  );
}

/** PRD v1.0 Section 4.2 pastel miniature & warm light-wood palette for basic room furniture. */
export const STARTER_PALETTE = {
  ivory: "#FFF5E6",
  wood: "#D6B38A",
  woodTrim: "#C4A077",
  woodEdge: "#C4A077",
  cream: "#EADCCB",
  pink: "#F4C5CC",
  pinkDeep: "#E4ABB5",
  sage: "#BDD3B1",
  sageDeep: "#9AB88C",
  blue: "#C5DCEB",
  lavender: "#DCD0ED",
} as const;

type M = { color: string; rough?: number | undefined };
export const Mat = ({ color, rough = 0.78 }: M) => <meshStandardMaterial color={color} roughness={rough} />;

function Box({ p, s, c, r }: { p: [number, number, number]; s: [number, number, number]; c: string; r?: number | undefined }) {
  return (
    <mesh position={p} castShadow receiveShadow>
      <boxGeometry args={s} />
      <Mat color={c} rough={r} />
    </mesh>
  );
}

const rboxCache = new Map<string, THREE.ExtrudeGeometry>();
/** Cached 3D rounded box geometry with soft beveled edges on all 12 edges and 8 corners, centered at origin with exact outer dimensions [w, h, d]. */
function getRoundedBoxGeo(w: number, h: number, d: number, radius: number): THREE.ExtrudeGeometry {
  const b = Math.min(radius, w * 0.28, h * 0.28, d * 0.28);
  const key = `${w.toFixed(3)}|${h.toFixed(3)}|${d.toFixed(3)}|${b.toFixed(3)}`;
  const cached = rboxCache.get(key);
  if (cached) return cached;

  const iw = Math.max(0.002, w - b * 2);
  const ih = Math.max(0.002, h - b * 2);
  const id = Math.max(0.002, d - b * 2);
  const r2d = Math.min(b * 0.85, iw * 0.45, ih * 0.45);
  const x0 = -iw / 2, y0 = -ih / 2;

  const shape = new THREE.Shape();
  shape.moveTo(x0 + r2d, y0);
  shape.lineTo(x0 + iw - r2d, y0);
  shape.quadraticCurveTo(x0 + iw, y0, x0 + iw, y0 + r2d);
  shape.lineTo(x0 + iw, y0 + ih - r2d);
  shape.quadraticCurveTo(x0 + iw, y0 + ih, x0 + iw - r2d, y0 + ih);
  shape.lineTo(x0 + r2d, y0 + ih);
  shape.quadraticCurveTo(x0, y0 + ih, x0, y0 + ih - r2d);
  shape.lineTo(x0, y0 + r2d);
  shape.quadraticCurveTo(x0, y0, x0 + r2d, y0);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: id,
    bevelEnabled: true,
    bevelThickness: b,
    bevelSize: b,
    bevelSegments: 3,
    curveSegments: 6,
  });
  geo.center();
  geo.computeVertexNormals();
  rboxCache.set(key, geo);
  return geo;
}

let flowerLeafGeoCache: THREE.ExtrudeGeometry | null = null;
/**
 * Cached thin, softly pointed elliptical leaf blade for the miniature flower pot (`plant`).
 * Extends from base (0, 0, 0) at the stem to tip (+0.064, 0, 0) along +X, width ~0.032m along Z, thickness ~0.0055m along Y.
 */
export function getFlowerLeafGeo(): THREE.ExtrudeGeometry {
  if (flowerLeafGeoCache) return flowerLeafGeoCache;
  const L = 0.064;
  const W = 0.0155;
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.bezierCurveTo(L * 0.24, W, L * 0.72, W * 0.82, L, 0);
  s.bezierCurveTo(L * 0.72, -W * 0.82, L * 0.24, -W, 0, 0);

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.0024,
    bevelEnabled: true,
    bevelThickness: 0.0016,
    bevelSize: 0.0016,
    bevelSegments: 2,
    curveSegments: 16,
  });
  // Rotate into the horizontal X-Z plane and center vertically at Y = 0 while keeping base at X = 0
  geo.rotateX(Math.PI / 2);
  geo.translate(0, 0.0012, 0);
  geo.computeVertexNormals();
  flowerLeafGeoCache = geo;
  return geo;
}

/** Reusable rounded-edge 3D box primitive for miniature figurine furniture. */
export function RBox({
  p, s, c, rad, r, rough, rot, cast = true, receive = true,
}: {
  p: [number, number, number];
  s: [number, number, number];
  c: string;
  rad?: number | undefined;
  r?: number | undefined;
  rough?: number | undefined;
  rot?: [number, number, number] | undefined;
  cast?: boolean | undefined;
  receive?: boolean | undefined;
}) {
  const cornerRad = rad ?? (rough !== undefined ? (r ?? 0.035) : 0.035);
  const matRough = rough ?? (r ?? 0.82);
  const geo = getRoundedBoxGeo(s[0], s[1], s[2], cornerRad);
  return (
    <mesh geometry={geo} position={p} {...(rot ? { rotation: rot } : {})} castShadow={cast} receiveShadow={receive}>
      <Mat color={c} rough={matRough} />
    </mesh>
  );
}

/* ---------- plush rug (visual only; footprint 2.0 x 1.6 matches the 1.25:1 shape) ---------- */
const RUG_RX = 0.975, RUG_RZ = 0.78;
/** wavy ellipse outline; `grow` offsets the radius (for the fringe band) */
function rugShape(grow: number) {
  const s = new THREE.Shape();
  const N = 96;
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * Math.PI * 2;
    const w = 1 + 0.006 * Math.sin(a * 5) + 0.004 * Math.sin(a * 3 + 1);
    const x = Math.cos(a) * (RUG_RX * w + grow), y = Math.sin(a) * (RUG_RZ * w + grow);
    if (i === 0) s.moveTo(x, y); else s.lineTo(x, y);
  }
  return s;
}
let rugCache: { top: THREE.ExtrudeGeometry; fringe: THREE.ExtrudeGeometry; tex: THREE.CanvasTexture; shadow: THREE.CanvasTexture } | null = null;
function rugAssets() {
  if (rugCache) return rugCache;
  const top = new THREE.ExtrudeGeometry(rugShape(-0.03), { depth: 0.004, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.02, bevelSegments: 2, curveSegments: 4 });
  const fringe = new THREE.ExtrudeGeometry(rugShape(0.0), { depth: 0.002, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.01, bevelSegments: 1 });
  // UVs: map the shape's x/y extents to 0..1 so the pattern stays centered
  const uv = top.attributes["uv"] as THREE.BufferAttribute, pos = top.attributes["position"] as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i) / (RUG_RX * 2.2) + 0.5, pos.getY(i) / (RUG_RZ * 2.2) + 0.5);
  // tone-on-tone fabric: soft rings + tiny flower dots + short-pile speckle (256px, light)
  const c = document.createElement("canvas"); c.width = c.height = 256;
  const g = c.getContext("2d")!;
  g.fillStyle = "#e8e1d6"; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = Math.random() < 0.5 ? "rgba(255,252,246,0.2)" : "rgba(150,135,115,0.1)";
    g.fillRect(Math.random() * 256, Math.random() * 256, 1.5, 1.5);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  // soft contact shadow under the rug edge
  const sc = document.createElement("canvas"); sc.width = sc.height = 128;
  const sg = sc.getContext("2d")!;
  const grad = sg.createRadialGradient(64, 64, 52, 64, 64, 64);
  grad.addColorStop(0, "rgba(70,55,40,0.36)"); grad.addColorStop(1, "rgba(70,55,40,0)");
  sg.fillStyle = grad; sg.fillRect(0, 0, 128, 128);
  const shadow = new THREE.CanvasTexture(sc);
  rugCache = { top, fringe, tex, shadow };
  return rugCache;
}
function Rug() {
  const a = rugAssets();
  return (
    <group>
      <mesh position={[0, 0.002, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
        <planeGeometry args={[RUG_RX * 2.15, RUG_RZ * 2.15]} />
        <meshBasicMaterial map={a.shadow} transparent depthWrite={false} />
      </mesh>
      <mesh geometry={a.fringe} position={[0, 0.004, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <meshStandardMaterial color="#f5f1ea" roughness={1} />
      </mesh>
      <mesh geometry={a.top} position={[0, 0.007, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <meshStandardMaterial map={a.tex} roughness={1} metalness={0} />
      </mesh>
    </group>
  );
}
let pastelRugCache: {
  top: THREE.ExtrudeGeometry;
  border: THREE.ExtrudeGeometry;
  fringe: THREE.ExtrudeGeometry;
  tex: THREE.CanvasTexture;
  shadow: THREE.CanvasTexture;
} | null = null;

function pastelRugAssets() {
  if (pastelRugCache) return pastelRugCache;
  const S = STARTER_PALETTE;
  const fringe = new THREE.ExtrudeGeometry(rugShape(0.01), {
    depth: 0.002,
    bevelEnabled: true,
    bevelThickness: 0.002,
    bevelSize: 0.012,
    bevelSegments: 2,
    curveSegments: 6,
  });
  const border = new THREE.ExtrudeGeometry(rugShape(-0.025), {
    depth: 0.003,
    bevelEnabled: true,
    bevelThickness: 0.0025,
    bevelSize: 0.015,
    bevelSegments: 2,
    curveSegments: 6,
  });
  const top = new THREE.ExtrudeGeometry(rugShape(-0.095), {
    depth: 0.004,
    bevelEnabled: true,
    bevelThickness: 0.003,
    bevelSize: 0.018,
    bevelSegments: 2,
    curveSegments: 6,
  });
  const uv = top.attributes["uv"] as THREE.BufferAttribute;
  const pos = top.attributes["position"] as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, pos.getX(i) / (RUG_RX * 2.1) + 0.5, pos.getY(i) / (RUG_RZ * 2.1) + 0.5);
  }
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  g.fillStyle = S.cream;
  g.fillRect(0, 0, 256, 256);
  // subtle woven pastel inner ring & cozy fabric texture
  g.strokeStyle = "rgba(255, 245, 230, 0.55)";
  g.lineWidth = 6;
  g.beginPath();
  g.ellipse(128, 128, 92, 74, 0, 0, Math.PI * 2);
  g.stroke();
  for (let i = 0; i < 2800; i++) {
    g.fillStyle = i % 3 === 0 ? "rgba(255, 245, 230, 0.28)" : i % 3 === 1 ? "rgba(244, 197, 204, 0.14)" : "rgba(196, 160, 119, 0.1)";
    g.fillRect(Math.random() * 256, Math.random() * 256, 1.6, 1.6);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sc = document.createElement("canvas");
  sc.width = sc.height = 128;
  const sg = sc.getContext("2d")!;
  const grad = sg.createRadialGradient(64, 64, 50, 64, 64, 64);
  grad.addColorStop(0, "rgba(90, 70, 50, 0.28)");
  grad.addColorStop(1, "rgba(90, 70, 50, 0)");
  sg.fillStyle = grad;
  sg.fillRect(0, 0, 128, 128);
  const shadow = new THREE.CanvasTexture(sc);
  pastelRugCache = { top, border, fringe, tex, shadow };
  return pastelRugCache;
}

function PastelRug() {
  const a = pastelRugAssets();
  const S = STARTER_PALETTE;
  return (
    <group>
      <mesh position={[0, 0.002, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
        <planeGeometry args={[RUG_RX * 2.15, RUG_RZ * 2.15]} />
        <meshBasicMaterial map={a.shadow} transparent depthWrite={false} />
      </mesh>
      {/* outer ivory piping border */}
      <mesh geometry={a.fringe} position={[0, 0.0035, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <meshStandardMaterial color={S.ivory} roughness={0.95} />
      </mesh>
      {/* pastel pink inner border band */}
      <mesh geometry={a.border} position={[0, 0.0055, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <meshStandardMaterial color={S.pink} roughness={0.92} />
      </mesh>
      {/* plush cream-beige center weave */}
      <mesh geometry={a.top} position={[0, 0.0075, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <meshStandardMaterial map={a.tex} roughness={0.95} metalness={0} />
      </mesh>
    </group>
  );
}

export interface DiaryLook { back?: string; spine?: string; cover?: string; label?: string; emblem?: string; blossom?: string; shell?: string; maple?: string; snowflake?: string }

export function DiaryBook({ onClick, look }: { onClick?: (() => void) | undefined; look?: DiaryLook | undefined }) {
  const cover = useRef<THREE.Group>(null);
  const [hover, setHover] = useState(false);
  const S = STARTER_PALETTE;
  const K = { back: S.pinkDeep as string, spine: S.pinkDeep as string, cover: S.pink as string, label: S.ivory as string, emblem: S.lavender as string, ...look };
  useFrame((_, dt) => {
    if (!cover.current) return;
    // Cover swings UP over the spine hinge and lies flat on the desk: fully open book.
    const target = hover ? Math.PI : 0;
    const r = cover.current.rotation;
    r.z += (target - r.z) * (1 - Math.exp(-8 * Math.min(dt, 0.05)));
    r.z = THREE.MathUtils.clamp(r.z, 0, Math.PI);
  });
  return (
    <group
      onPointerOver={(e) => { if (!onClick) return; e.stopPropagation(); setHover(true); document.body.style.cursor = "pointer"; }}
      onPointerOut={() => { setHover(false); document.body.style.cursor = ""; }}
      onClick={(e) => { if (!onClick) return; e.stopPropagation(); onClick(); }}
    >
      {/* rounded pastel-pink back cover + ivory pages block */}
      <RBox p={[0, 0.015, 0]} s={[0.5, 0.03, 0.66]} c={K.back} rad={0.012} r={0.85} />
      <RBox p={[0.01, 0.058, 0]} s={[0.45, 0.058, 0.61]} c={S.ivory} rad={0.01} r={0.9} />
      {/* sage-green bookmark ribbon tail peeking out the bottom edge */}
      <RBox p={[0.06, 0.028, 0.335]} s={[0.045, 0.01, 0.09]} c={S.sage} rad={0.004} r={0.85} />
      {/* ruled lines on the right page */}
      {[-0.2, -0.1, 0, 0.1, 0.2].map((z) => (
        <Box key={z} p={[0.01, 0.09, z]} s={[0.34, 0.004, 0.01]} c={S.cream} />
      ))}
      {/* rounded spine */}
      <RBox p={[-0.245, 0.06, 0]} s={[0.04, 0.115, 0.66]} c={K.spine} rad={0.015} r={0.85} />
      {/* front cover, hinged at the spine mid-height so it rests flat on the desk when open */}
      <group ref={cover} position={[-0.245, 0.06, 0]}>
        <RBox p={[0.245, 0.044, 0]} s={[0.5, 0.032, 0.66]} c={K.cover} rad={0.012} r={0.84} />
        {/* inner front flyleaf page */}
        <RBox p={[0.24, 0.024, 0]} s={[0.45, 0.012, 0.61]} c={S.ivory} rad={0.005} r={0.9} />
        {/* pastel cover label frame + lavender/blue emblem */}
        <RBox p={[0.25, 0.062, -0.04]} s={[0.24, 0.012, 0.28]} c={K.label} rad={0.005} r={0.85} />
        {K.blossom
          ? <Blossom color={K.blossom} center="#FCE8A6" position={[0.25, 0.071, -0.04]} rotation={[-Math.PI / 2, 0, 0.4]} scale={2.6} />
          : K.shell
            ? <ShellOrnament color={K.shell} accent="#FFF5E6" position={[0.25, 0.071, -0.04]} rotation={[-Math.PI / 2, 0, 0]} scale={2.4} />
            : K.maple
              ? <MapleOrnament color={K.maple} stem="#8B6240" position={[0.25, 0.071, -0.04]} rotation={[-Math.PI / 2, 0, 0]} scale={1.35} />
              : K.snowflake
                ? <SnowflakeOrnament color={K.snowflake} position={[0.25, 0.072, -0.04]} rotation={[-Math.PI / 2, 0, 0]} scale={1.25} />
                : <RBox p={[0.25, 0.068, -0.04]} s={[0.16, 0.008, 0.16]} c={K.emblem} rad={0.004} r={0.82} />}
        {/* decorative clasp strap on the right edge */}
        <RBox p={[0.48, 0.044, 0]} s={[0.045, 0.036, 0.1]} c={S.cream} rad={0.008} r={0.85} />
      </group>
      {hover && (
        <mesh position={[0, 0.45, 0]}>
          <sphereGeometry args={[0.055, 14, 14]} />
          <meshBasicMaterial color={S.pink} />
        </mesh>
      )}
    </group>
  );
}

const faceTexCache = new Map<string, THREE.CanvasTexture>();
function clockFace(bgColor = "#fffdf7") {
  const cached = faceTexCache.get(bgColor);
  if (cached) return cached;
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  g.fillStyle = bgColor;
  g.beginPath(); g.arc(128, 128, 128, 0, Math.PI * 2); g.fill();
  g.fillStyle = bgColor === "#fffdf7" ? "#7a5f4c" : "#46586F";
  g.font = "bold 30px 'Jua', 'Gaegu', sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  for (let n = 1; n <= 12; n++) {
    const a = (n / 12) * Math.PI * 2;
    g.fillText(String(n), 128 + Math.sin(a) * 98, 128 - Math.cos(a) * 98);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  faceTexCache.set(bgColor, tex);
  return tex;
}

/** Wall clock showing the user's real local time (browser timezone). */
/** Tiny five-petal flower ornament (faces +z). Used for spring door/clock accents. */
export function Blossom({ color, center = "#FFF0B8", position, rotation, scale = 1 }: {
  color: string; center?: string; position: [number, number, number]; rotation?: [number, number, number]; scale?: number;
}) {
  return (
    <group position={position} rotation={rotation ?? [0, 0, 0]} scale={scale}>
      {[0, 1, 2, 3, 4].map((i) => (
        <group key={i} rotation={[0, 0, (i * Math.PI * 2) / 5]}>
          <mesh position={[0, 0.04, 0]} scale={[0.85, 1.25, 0.32]}>
            <sphereGeometry args={[0.032, 12, 10]} />
            <meshStandardMaterial color={color} roughness={0.85} />
          </mesh>
        </group>
      ))}
      <mesh position={[0, 0, 0.008]}>
        <sphereGeometry args={[0.02, 12, 10]} />
        <meshStandardMaterial color={center} roughness={0.85} />
      </mesh>
    </group>
  );
}

/** Tiny 3D seashell ornament (faces +z). Used for summer door/desk/diary accents. */
export function ShellOrnament({ color, accent = "#79CFCF", position, rotation, scale = 1 }: {
  color: string; accent?: string; position: [number, number, number]; rotation?: [number, number, number]; scale?: number;
}) {
  return (
    <group position={position} rotation={rotation ?? [0, 0, 0]} scale={scale}>
      {[-0.55, -0.27, 0, 0.27, 0.55].map((ang, i) => (
        <group key={i} position={[0, -0.025, 0]} rotation={[0, 0, ang]}>
          <mesh position={[0, 0.045, 0]} scale={[0.42, 1.3, 0.3]}>
            <sphereGeometry args={[0.032, 10, 8]} />
            <meshStandardMaterial color={color} roughness={0.84} />
          </mesh>
        </group>
      ))}
      <mesh position={[0, -0.028, 0.005]} scale={[1.15, 0.55, 0.45]}>
        <sphereGeometry args={[0.026, 10, 8]} />
        <meshStandardMaterial color={accent} roughness={0.82} />
      </mesh>
    </group>
  );
}

/** Tiny 3D five-armed starfish ornament (faces +z). Used for summer clock & dresser accents. */
export function StarfishOrnament({ color, center = "#FFF5E6", position, rotation, scale = 1 }: {
  color: string; center?: string; position: [number, number, number]; rotation?: [number, number, number]; scale?: number;
}) {
  return (
    <group position={position} rotation={rotation ?? [0, 0, 0]} scale={scale}>
      {[0, 1, 2, 3, 4].map((i) => (
        <group key={i} rotation={[0, 0, (i * Math.PI * 2) / 5]}>
          <mesh position={[0, 0.036, 0]} scale={[0.48, 1.45, 0.34]}>
            <sphereGeometry args={[0.028, 10, 8]} />
            <meshStandardMaterial color={color} roughness={0.84} />
          </mesh>
        </group>
      ))}
      <mesh position={[0, 0, 0.008]}>
        <sphereGeometry args={[0.016, 10, 8]} />
        <meshStandardMaterial color={center} roughness={0.85} />
      </mesh>
    </group>
  );
}

const MAPLE_U = 0.062;
let mapleOrnamentGeo: THREE.ExtrudeGeometry | null = null;
/** Cached extruded 7-lobe maple leaf (same outline as the wallpaper & 3D leaf texture). */
function getMapleOrnamentGeo(): THREE.ExtrudeGeometry {
  if (!mapleOrnamentGeo) {
    const sh = new THREE.Shape();
    traceMapleOutline(sh, MAPLE_U, false);
    mapleOrnamentGeo = new THREE.ExtrudeGeometry(sh, { depth: 0.012, bevelEnabled: false });
    mapleOrnamentGeo.translate(0, 0, -0.006);
  }
  return mapleOrnamentGeo;
}

/** Tiny 3D seven-lobed maple leaf ornament with stem and veins (faces +z). Used for autumn door & clock accents. */
export function MapleOrnament({ color = "#D98B50", stem = "#AC7955", position, rotation, scale = 1 }: {
  color?: string; stem?: string; position: [number, number, number]; rotation?: [number, number, number]; scale?: number;
}) {
  const veinColor = new THREE.Color(color).multiplyScalar(0.72);
  const seg = (s: [number, number, number, number]) => {
    const [x1, y1, x2, y2] = s.map((v) => v * MAPLE_U) as [number, number, number, number];
    return { mx: (x1 + x2) / 2, my: (y1 + y2) / 2, len: Math.hypot(x2 - x1, y2 - y1), ang: Math.atan2(y2 - y1, x2 - x1) };
  };
  const st = seg(MAPLE_STEM);
  return (
    <group position={position} rotation={rotation ?? [0, 0, 0]} scale={scale}>
      <mesh geometry={getMapleOrnamentGeo()}>
        <meshStandardMaterial color={color} roughness={0.86} />
      </mesh>
      {MAPLE_VEINS.map((v, i) => {
        const s = seg(v);
        return (
          <mesh key={i} position={[s.mx, s.my, 0.0076]} rotation={[0, 0, s.ang]}>
            <boxGeometry args={[s.len, 0.0035, 0.0026]} />
            <meshStandardMaterial color={veinColor} roughness={0.88} />
          </mesh>
        );
      })}
      <mesh position={[st.mx, st.my, 0]} rotation={[0, 0, st.ang]}>
        <boxGeometry args={[st.len, 0.006, 0.006]} />
        <meshStandardMaterial color={stem} roughness={0.86} />
      </mesh>
    </group>
  );
}

/** Delicate 6-branch 3D white snowflake ornament (faces +z). Used for winter door & clock accents. */
export function SnowflakeOrnament({ color = "#F7F5EF", position, rotation, scale = 1 }: {
  color?: string; position: [number, number, number]; rotation?: [number, number, number]; scale?: number;
}) {
  return (
    <group position={position} rotation={rotation ?? [0, 0, 0]} scale={scale}>
      {[0, 1, 2].map((i) => (
        <mesh key={i} rotation={[0, 0, (i * Math.PI) / 3]}>
          <boxGeometry args={[0.014, 0.13, 0.012]} />
          <meshStandardMaterial color={color} roughness={0.82} />
        </mesh>
      ))}
      {[0, 1, 2, 3, 4, 5].map((i) => {
        const a = (i * Math.PI) / 3;
        const r = 0.046;
        return (
          <group key={`t-${i}`} position={[Math.sin(a) * r, Math.cos(a) * r, 0]} rotation={[0, 0, -a]}>
            <mesh position={[-0.012, 0.008, 0]} rotation={[0, 0, 0.65]}>
              <boxGeometry args={[0.009, 0.026, 0.01]} />
              <meshStandardMaterial color={color} roughness={0.82} />
            </mesh>
            <mesh position={[0.012, 0.008, 0]} rotation={[0, 0, -0.65]}>
              <boxGeometry args={[0.009, 0.026, 0.01]} />
              <meshStandardMaterial color={color} roughness={0.82} />
            </mesh>
          </group>
        );
      })}
      <mesh position={[0, 0, 0.004]}>
        <sphereGeometry args={[0.014, 10, 8]} />
        <meshStandardMaterial color={color} roughness={0.8} />
      </mesh>
    </group>
  );
}

export function Clock({ look }: { look?: ThemeClockLook | undefined } = {}) {
  const L = {
    body: "#ffb3c1", hourHand: "#5b4636", minuteHand: "#8a6f5a", secondHand: "#ff8fa3", center: "#ff8fa3",
    ...look,
  };
  const hour = useRef<THREE.Group>(null);
  const min = useRef<THREE.Group>(null);
  const sec = useRef<THREE.Group>(null);
  useFrame(() => {
    const k = new Date();
    const s = k.getSeconds() + k.getMilliseconds() / 1000; // continuous sweep
    const m = k.getMinutes() + s / 60;
    const h = (k.getHours() % 12) + m / 60;
    if (hour.current) hour.current.rotation.z = -h * (Math.PI / 6);
    if (min.current) min.current.rotation.z = -m * (Math.PI / 30);
    if (sec.current) sec.current.rotation.z = -s * (Math.PI / 30);
  });
  return (
    <group>
      <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
        <cylinderGeometry args={[0.42, 0.42, 0.08, 32]} />
        <Mat color={L.body} />
      </mesh>
      <mesh position={[0, 0, 0.045]}>
        <circleGeometry args={[0.36, 48]} />
        <meshStandardMaterial map={clockFace(L.faceColor)} roughness={0.8} />
      </mesh>
      <group ref={hour} position={[0, 0, 0.055]}>
        <mesh position={[0, 0.08, 0]}><boxGeometry args={[0.035, 0.17, 0.01]} /><meshStandardMaterial color={L.hourHand} /></mesh>
      </group>
      <group ref={min} position={[0, 0, 0.062]}>
        <mesh position={[0, 0.12, 0]}><boxGeometry args={[0.022, 0.25, 0.01]} /><meshStandardMaterial color={L.minuteHand} /></mesh>
      </group>
      <group ref={sec} position={[0, 0, 0.069]}>
        <mesh position={[0, 0.1, 0]}><boxGeometry args={[0.007, 0.26, 0.004]} /><meshBasicMaterial color={L.secondHand} transparent opacity={0.7} /></mesh>
      </group>
      <mesh position={[0, 0, 0.075]}><cylinderGeometry args={[0.022, 0.022, 0.01, 12]} /><meshStandardMaterial color={L.center} /></mesh>
      {L.blossom && <Blossom color={L.blossom} position={[0.31, 0.31, 0.05]} scale={1.1} />}
      {L.starfish && (
        <>
          <mesh position={[0, 0, 0.044]}>
            <torusGeometry args={[0.375, 0.014, 10, 36]} />
            <meshStandardMaterial color={L.starfish} roughness={0.82} />
          </mesh>
          <StarfishOrnament color={L.starfish} position={[0.31, 0.31, 0.056]} rotation={[0, 0, -0.3]} scale={1.25} />
        </>
      )}
      {L.maple && <MapleOrnament color={L.maple} position={[0.31, 0.31, 0.056]} rotation={[0, 0, -0.35]} scale={1.3} />}
      {L.snowflake && (
        <>
          {/* White 6-point snowflake outer rim medallions around the clock frame */}
          {[0, 1, 2, 3, 4, 5].map((i) => {
            const a = (i * Math.PI) / 3;
            const col = L.snowflake!;
            return (
              <group key={i} position={[Math.sin(a) * 0.44, Math.cos(a) * 0.44, 0.01]} rotation={[0, 0, -a]}>
                <mesh castShadow>
                  <boxGeometry args={[0.042, 0.13, 0.058]} />
                  <meshStandardMaterial color={col} roughness={0.84} />
                </mesh>
                <mesh position={[0, 0.07, 0]} castShadow>
                  <sphereGeometry args={[0.036, 10, 8]} />
                  <meshStandardMaterial color={col} roughness={0.84} />
                </mesh>
              </group>
            );
          })}
          <mesh position={[0, 0, 0.044]}>
            <torusGeometry args={[0.375, 0.016, 10, 36]} />
            <meshStandardMaterial color={L.snowflake} roughness={0.84} />
          </mesh>
        </>
      )}
    </group>
  );
}

/** Door on the left wall; the panel swings into the room on its hinge. */
export function Door({ onClick, look }: { onClick?: (() => void) | undefined; look?: ThemeDoorLook | undefined }) {
  const L = {
    frame: "#d9ad84", doorway: "#6e5444", panel: "#e8c29b", panelHover: "#f0cba5", inset: "#f3d3b0", knob: "#ffd76b",
    ...look,
  };
  const [hover, setHover] = useState(false);
  const [opening, setOpening] = useState(false);
  const panel = useRef<THREE.Group>(null);
  useFrame(() => {
    if (!panel.current) return;
    const target = opening ? 1.45 : hover ? 0.75 : 0;
    panel.current.rotation.y += (target - panel.current.rotation.y) * 0.12;
  });
  return (
    <group
      onPointerOver={(e) => { e.stopPropagation(); setHover(true); document.body.style.cursor = "pointer"; }}
      onPointerOut={() => { setHover(false); document.body.style.cursor = ""; }}
      onClick={(e) => {
        e.stopPropagation();
        if (opening) return;
        setOpening(true);
        setTimeout(() => { onClick?.(); setOpening(false); }, 450);
      }}
    >
      {/* frame + dark doorway behind the panel */}
      <Box p={[0, 1.05, 0]} s={[0.06, 2.1, 1.1]} c={L.frame} />
      {L.arch && (
        <mesh position={[0.005, 2.06, 0]} rotation={[0, 0, Math.PI / 2]} scale={[0.45, 1, 1]} castShadow>
          <cylinderGeometry args={[0.55, 0.55, 0.065, 24, 1, false, 0, Math.PI]} />
          <Mat color={L.frame} rough={0.84} />
        </mesh>
      )}
      <Box p={[0.035, 1.0, 0]} s={[0.02, 1.92, 0.92]} c={L.doorway} />
      {/* hinge on the -z edge, panel swings toward +x (into the room) */}
      <group ref={panel} position={[0.06, 0, -0.45]}>
        <Box p={[0.02, 1.0, 0.45]} s={[0.04, 1.9, 0.9]} c={hover ? L.panelHover : L.panel} />
        {L.arch && (
          <mesh position={[0.02, 1.95, 0.45]} rotation={[0, 0, Math.PI / 2]} scale={[0.42, 1, 1]}>
            <cylinderGeometry args={[0.45, 0.45, 0.042, 24, 1, false, 0, Math.PI]} />
            <Mat color={hover ? L.panelHover : L.panel} rough={0.84} />
          </mesh>
        )}
        <Box p={[0.045, 1.4, 0.45]} s={[0.01, 0.6, 0.6]} c={L.inset} />
        <Box p={[0.045, 0.6, 0.45]} s={[0.01, 0.6, 0.6]} c={L.inset} />
        {L.blossom && <Blossom color={L.blossom} position={[0.056, 1.4, 0.45]} rotation={[0, Math.PI / 2, 0]} scale={2} />}
        {L.shell && <ShellOrnament color={L.shell} position={[0.056, 1.4, 0.45]} rotation={[0, Math.PI / 2, 0]} scale={2.1} />}
        {L.maple && <MapleOrnament color={L.maple} position={[0.056, 1.4, 0.45]} rotation={[0, Math.PI / 2, 0]} scale={2.2} />}
        {L.snowflake && <SnowflakeOrnament color={L.snowflake} position={[0.058, 1.4, 0.45]} rotation={[0, Math.PI / 2, 0]} scale={2.1} />}
        <mesh position={[0.08, 1.0, 0.77]}>
          <sphereGeometry args={[0.06, 16, 16]} />
          <Mat color={L.knob} rough={0.3} />
        </mesh>
      </group>
    </group>
  );
}

const isLegacyLook = (themeId?: string | undefined, shared?: boolean | undefined) =>
  !!shared || themeId === "witch" || themeId === "princess" || themeId === "christmas";

type BookshelfTokens = ReturnType<typeof getThemeFurnitureTokens>;

/** 3D hardcover standing book with distinct covers, front spine, recessed cream page block, and spine bands. */
function BookshelfBook({
  p,
  w,
  h,
  d,
  color,
  bandColor,
  rotZ,
  hasLabel = false,
}: {
  p: [number, number, number];
  w: number;
  h: number;
  d: number;
  color: string;
  bandColor: string;
  rotZ?: number | undefined;
  hasLabel?: boolean | undefined;
}) {
  const coverT = 0.011;
  const spineD = 0.018;
  const sideD = Math.max(0.06, d - spineD);
  const pageW = Math.max(0.016, w - coverT * 2 - 0.002);
  const pageH = Math.max(0.06, h - 0.018);
  const pageD = Math.max(0.05, sideD - 0.012);
  const spineZ = (d - spineD) / 2;
  const sideZ = -spineD / 2;

  return (
    <group position={p} {...(rotZ ? { rotation: [0, 0, rotZ] } : {})}>
      {/* Front spine */}
      <RBox p={[0, 0, spineZ]} s={[w, h, spineD]} c={color} rad={0.006} r={0.82} />
      {/* Left & right hardcover boards */}
      <RBox p={[-(w - coverT) / 2, 0, sideZ]} s={[coverT, h, sideD]} c={color} rad={0.004} r={0.84} />
      <RBox p={[(w - coverT) / 2, 0, sideZ]} s={[coverT, h, sideD]} c={color} rad={0.004} r={0.84} />
      {/* Cream paper page block visible from top & rear quarter views */}
      <mesh position={[0, 0, sideZ - 0.002]} castShadow receiveShadow>
        <boxGeometry args={[pageW, pageH, pageD]} />
        <Mat color="#FFF8EC" rough={0.92} />
      </mesh>
      {/* Decorative spine bands */}
      <mesh position={[0, h * 0.28, d / 2 + 0.002]}>
        <boxGeometry args={[w * 0.84, 0.016, 0.004]} />
        <Mat color={bandColor} rough={0.76} />
      </mesh>
      <mesh position={[0, -h * 0.28, d / 2 + 0.002]}>
        <boxGeometry args={[w * 0.84, 0.016, 0.004]} />
        <Mat color={bandColor} rough={0.76} />
      </mesh>
      {hasLabel && (
        <mesh position={[0, 0.02, d / 2 + 0.0025]}>
          <boxGeometry args={[w * 0.62, 0.048, 0.004]} />
          <Mat color="#FFF8EC" rough={0.88} />
        </mesh>
      )}
    </group>
  );
}

/** 3D hardcover book lying flat with recessed cream pages and spine band detail. */
function HorizontalBookshelfBook({
  p,
  w,
  h,
  d,
  color,
  bandColor,
  rotY = 0,
}: {
  p: [number, number, number];
  w: number;
  h: number;
  d: number;
  color: string;
  bandColor: string;
  rotY?: number | undefined;
}) {
  const coverT = 0.009;
  const spineD = 0.016;
  const bodyD = Math.max(0.05, d - spineD);
  return (
    <group position={p} rotation={[0, rotY, 0]}>
      <RBox p={[0, 0, (d - spineD) / 2]} s={[w, h, spineD]} c={color} rad={0.005} r={0.82} />
      <RBox p={[0, (h - coverT) / 2, -spineD / 2]} s={[w, coverT, bodyD]} c={color} rad={0.004} r={0.84} />
      <RBox p={[0, -(h - coverT) / 2, -spineD / 2]} s={[w, coverT, bodyD]} c={color} rad={0.004} r={0.84} />
      <mesh position={[0, 0, -spineD / 2 - 0.002]} castShadow receiveShadow>
        <boxGeometry args={[w - 0.014, Math.max(0.014, h - coverT * 2 - 0.002), bodyD - 0.01]} />
        <Mat color="#FFF8EC" rough={0.92} />
      </mesh>
      <mesh position={[-w * 0.28, 0, d / 2 + 0.002]}>
        <boxGeometry args={[0.015, h * 0.82, 0.004]} />
        <Mat color={bandColor} rough={0.76} />
      </mesh>
      <mesh position={[w * 0.28, 0, d / 2 + 0.002]}>
        <boxGeometry args={[0.015, h * 0.82, 0.004]} />
        <Mat color={bandColor} rough={0.76} />
      </mesh>
    </group>
  );
}

/** Miniature potted plant accent for the middle bookshelf bay using sculpted leaf blades. */
function BookshelfMiniPlant({ p, S }: { p: [number, number, number]; S: BookshelfTokens }) {
  const leafGeo = getFlowerLeafGeo();
  const leafSpecs: Array<[number, number, number, number, string]> = [
    [0.2, 0.62, 0.165, 1.45, "#8EB87C"],
    [1.35, 0.7, 0.172, 1.5, "#A5C892"],
    [2.45, 0.58, 0.162, 1.38, "#8EB87C"],
    [3.55, 0.68, 0.17, 1.48, "#B8D69B"],
    [4.65, 0.6, 0.165, 1.42, "#9CC089"],
    [5.65, 0.72, 0.175, 1.35, "#A5C892"],
    [0.85, 1.05, 0.188, 1.15, "#C2DF9F"],
    [3.0, 1.08, 0.19, 1.15, "#B3D196"],
    [5.1, 1.02, 0.185, 1.1, "#C2DF9F"],
  ];

  return (
    <group position={p}>
      {/* Rounded ceramic pot + rim + soil */}
      <mesh position={[0, 0.078, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.084, 0.064, 0.156, 20]} />
        <Mat color="#E9B9A2" rough={0.78} />
      </mesh>
      <mesh position={[0, 0.152, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
        <torusGeometry args={[0.082, 0.012, 10, 22]} />
        <Mat color={S.ivory} rough={0.76} />
      </mesh>
      <mesh position={[0, 0.076, 0]}>
        <cylinderGeometry args={[0.078, 0.074, 0.022, 18]} />
        <Mat color={S.ivory} rough={0.82} />
      </mesh>
      <mesh position={[0, 0.148, 0]}>
        <cylinderGeometry args={[0.072, 0.072, 0.014, 16]} />
        <Mat color="#7B5E47" rough={0.95} />
      </mesh>
      {/* Sculpted foliage rosette */}
      {leafSpecs.map(([yaw, tilt, y, sc, col], idx) => (
        <group key={idx} position={[0, y, 0]} rotation={[0, yaw, 0]}>
          <mesh geometry={leafGeo} position={[0.008, 0, 0]} rotation={[0, 0, tilt]} scale={[sc, sc, sc]} castShadow>
            <Mat color={col} rough={0.82} />
          </mesh>
        </group>
      ))}
      {/* Two dainty pastel flower buds */}
      {([
        [0.026, 0.255, 0.018, -0.14, 0.12, S.pink],
        [-0.024, 0.242, -0.016, 0.12, -0.16, "#F6E2B3"],
      ] as [number, number, number, number, number, string][]).map(([x, y, z, rx, rz, col], idx) => (
        <group key={idx} position={[x, y, z]} rotation={[rx, 0, rz]}>
          <mesh position={[0, -0.045, 0]}>
            <cylinderGeometry args={[0.005, 0.006, 0.09, 8]} />
            <Mat color="#7EA66E" rough={0.84} />
          </mesh>
          <mesh position={[0, 0.004, 0]} castShadow>
            <sphereGeometry args={[0.022, 12, 10]} />
            <Mat color={col} rough={0.8} />
          </mesh>
          <mesh position={[0, 0.014, 0.014]}>
            <sphereGeometry args={[0.009, 10, 8]} />
            <Mat color="#FFF5D6" rough={0.78} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/**
 * Dimensional 3-tier wooden bookshelf with recessed beadboard back panel,
 * distinct outer & front-edge frame moldings, varied 3D hardcover books,
 * leaning books, a woven cream storage basket, potted plant, and shelf ornaments.
 * Exact footprint [1.4, 0.6] and flat top surface at y = 1.80m.
 */
function BookshelfModel({ S }: { S: BookshelfTokens }) {
  const frameEdge = "#BA9369";
  const backPanel = "#EFE2D1";
  const backGroove = "#E2D1BC";
  const woodBook = "#E4C7A6";
  const butterBook = "#F5E1B3";
  const peachBook = "#EAB7A5";

  return (
    <group>
      {/* 4 tapered rounded wooden feet (floor contact at y = 0) */}
      {([[-0.58, -0.21], [0.58, -0.21], [-0.58, 0.21], [0.58, 0.21]] as [number, number][]).map(([x, z], i) => (
        <group key={i} position={[x, 0, z]}>
          <mesh position={[0, 0.042, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.042, 0.032, 0.084, 14]} />
            <Mat color={S.woodTrim} rough={0.8} />
          </mesh>
          <mesh position={[0, 0.01, 0]}>
            <cylinderGeometry args={[0.034, 0.035, 0.02, 12]} />
            <Mat color={frameEdge} rough={0.84} />
          </mesh>
        </group>
      ))}
      {/* Front & side under-base apron rails */}
      <RBox p={[0, 0.064, 0.215]} s={[1.14, 0.036, 0.03]} c={S.woodTrim} rad={0.01} r={0.82} />
      <RBox p={[0, 0.064, -0.215]} s={[1.14, 0.036, 0.03]} c={S.woodTrim} rad={0.01} r={0.82} />

      {/* Recessed cream back panel + subtle vertical beadboard paneling */}
      <RBox p={[0, 0.935, -0.248]} s={[1.3, 1.66, 0.038]} c={backPanel} rad={0.012} r={0.9} />
      {[-0.44, -0.22, 0, 0.22, 0.44].map((x) => (
        <mesh key={x} position={[x, 0.935, -0.227]} receiveShadow>
          <boxGeometry args={[0.012, 1.62, 0.006]} />
          <Mat color={backGroove} rough={0.92} />
        </mesh>
      ))}

      {/* Left & right thick side walls + crisp front edge moldings */}
      <RBox p={[-0.655, 0.935, -0.005]} s={[0.076, 1.66, 0.54]} c={S.wood} rad={0.02} r={0.78} />
      <RBox p={[0.655, 0.935, -0.005]} s={[0.076, 1.66, 0.54]} c={S.wood} rad={0.02} r={0.78} />
      <RBox p={[-0.655, 0.935, 0.258]} s={[0.08, 1.64, 0.026]} c={frameEdge} rad={0.009} r={0.8} />
      <RBox p={[0.655, 0.935, 0.258]} s={[0.08, 1.64, 0.026]} c={frameEdge} rad={0.009} r={0.8} />

      {/* Bottom base shelf (top surface at y = 0.14m) + front molding */}
      <RBox p={[0, 0.11, 0]} s={[1.38, 0.06, 0.56]} c={S.wood} rad={0.02} r={0.78} />
      <RBox p={[0, 0.11, 0.272]} s={[1.38, 0.044, 0.024]} c={frameEdge} rad={0.01} r={0.8} />

      {/* Middle shelf 1 (top at y = 0.684m) & shelf 2 (top at y = 1.229m) with distinct front trims */}
      <RBox p={[0, 0.66, -0.005]} s={[1.26, 0.048, 0.52]} c={S.wood} rad={0.014} r={0.78} />
      <RBox p={[0, 0.66, 0.252]} s={[1.24, 0.05, 0.024]} c={frameEdge} rad={0.009} r={0.8} />
      <RBox p={[0, 1.205, -0.005]} s={[1.26, 0.048, 0.52]} c={S.wood} rad={0.014} r={0.78} />
      <RBox p={[0, 1.205, 0.252]} s={[1.24, 0.05, 0.024]} c={frameEdge} rad={0.009} r={0.8} />

      {/* Top crown shelf (exact top surface at y = 1.80m for placing top props) + under-crown molding */}
      <RBox p={[0, 1.765, 0]} s={[1.4, 0.07, 0.58]} c={S.wood} rad={0.024} r={0.76} />
      <RBox p={[0, 1.72, 0]} s={[1.33, 0.028, 0.54]} c={frameEdge} rad={0.01} r={0.8} />

      {/* Staggered vertical bay dividers with crisp front trim strips */}
      {([
        [0.16, 0.388, 0.496],
        [-0.18, 0.932, 0.496],
        [0.18, 1.479, 0.5],
      ] as [number, number, number][]).map(([x, y, h], idx) => (
        <group key={idx} position={[x, y, 0]}>
          <RBox p={[0, 0, -0.01]} s={[0.042, h, 0.48]} c={S.woodTrim} rad={0.01} r={0.8} />
          <RBox p={[0, 0, 0.232]} s={[0.044, h - 0.006, 0.018]} c={frameEdge} rad={0.006} r={0.8} />
        </group>
      ))}

      {/* ================= ROW 1 (Bottom bay, floor y = 0.14) ================= */}
      {/* 6 varied standing books + 1 leaning book on left */}
      <BookshelfBook p={[-0.555, 0.14 + 0.195, 0.032]} w={0.082} h={0.39} d={0.31} color={S.pink} bandColor={S.ivory} hasLabel />
      <BookshelfBook p={[-0.47, 0.14 + 0.175, 0.022]} w={0.072} h={0.35} d={0.29} color={S.ivory} bandColor={S.woodTrim} />
      <BookshelfBook p={[-0.382, 0.14 + 0.21, 0.04]} w={0.088} h={0.42} d={0.32} color={S.blue} bandColor={S.ivory} hasLabel />
      <BookshelfBook p={[-0.295, 0.14 + 0.165, 0.018]} w={0.07} h={0.33} d={0.28} color={woodBook} bandColor={S.ivory} />
      <BookshelfBook p={[-0.214, 0.14 + 0.19, 0.032]} w={0.078} h={0.38} d={0.31} color={S.sage} bandColor={S.ivory} hasLabel />
      <BookshelfBook p={[-0.132, 0.14 + 0.18, 0.026]} w={0.072} h={0.36} d={0.3} color={S.lavender} bandColor={S.ivory} />
      {/* Leaning book resting casually against the standing row */}
      <BookshelfBook p={[-0.018, 0.313, 0.028]} w={0.068} h={0.34} d={0.295} color={butterBook} bandColor={S.woodTrim} rotZ={0.24} />

      {/* Right compartment: cozy cream woven storage basket with wood lid & front tab handle */}
      <group position={[0.4, 0.14, 0.035]}>
        <RBox p={[0, 0.125, 0]} s={[0.35, 0.25, 0.35]} c={S.ivory} rad={0.026} r={0.9} />
        <RBox p={[0, 0.06, 0]} s={[0.356, 0.018, 0.356]} c={S.cream} rad={0.006} r={0.9} />
        <RBox p={[0, 0.165, 0]} s={[0.356, 0.018, 0.356]} c={S.cream} rad={0.006} r={0.9} />
        <RBox p={[0, 0.264, 0]} s={[0.37, 0.036, 0.37]} c={S.wood} rad={0.014} r={0.8} />
        {/* Front wooden label & pull handle */}
        <RBox p={[0, 0.165, 0.178]} s={[0.11, 0.044, 0.014]} c={S.woodTrim} rad={0.008} r={0.8} />
        <RBox p={[0, 0.165, 0.186]} s={[0.074, 0.016, 0.01]} c={S.ivory} rad={0.005} r={0.85} />
      </group>

      {/* ================= ROW 2 (Middle bay, floor y = 0.684) ================= */}
      {/* Left compartment: miniature potted plant + small framed desk postcard */}
      <BookshelfMiniPlant p={[-0.45, 0.684, 0.04]} S={S} />
      <group position={[-0.285, 0.684, -0.025]} rotation={[0, -0.24, 0]}>
        <group position={[0, 0.078, 0]} rotation={[-0.14, 0, 0]}>
          <RBox p={[0, 0, 0]} s={[0.115, 0.145, 0.02]} c={S.wood} rad={0.007} r={0.8} />
          <mesh position={[0, 0, 0.011]}>
            <boxGeometry args={[0.088, 0.118, 0.004]} />
            <Mat color={S.ivory} rough={0.9} />
          </mesh>
          {/* Miniature pastel hill & sun artwork inside frame */}
          <mesh position={[0, -0.032, 0.014]}>
            <boxGeometry args={[0.08, 0.042, 0.003]} />
            <Mat color={S.sage} rough={0.88} />
          </mesh>
          <mesh position={[0.018, 0.024, 0.014]}>
            <sphereGeometry args={[0.015, 10, 10]} />
            <Mat color={butterBook} rough={0.84} />
          </mesh>
        </group>
        <RBox p={[0, 0.055, -0.028]} s={[0.026, 0.11, 0.012]} c={S.woodTrim} rad={0.004} r={0.82} rot={[0.32, 0, 0]} />
      </group>

      {/* Right compartment: 6 varied pastel/wood books + leaning peach book + wooden arch bookend */}
      <BookshelfBook p={[-0.1, 0.684 + 0.185, 0.03]} w={0.076} h={0.37} d={0.31} color={butterBook} bandColor={S.woodTrim} />
      <BookshelfBook p={[-0.018, 0.684 + 0.205, 0.04]} w={0.074} h={0.41} d={0.32} color={S.sage} bandColor={S.ivory} hasLabel />
      <BookshelfBook p={[0.064, 0.684 + 0.17, 0.02]} w={0.08} h={0.34} d={0.29} color={S.pink} bandColor={S.ivory} />
      <BookshelfBook p={[0.15, 0.684 + 0.2, 0.036]} w={0.082} h={0.4} d={0.32} color={S.blue} bandColor={S.ivory} hasLabel />
      <BookshelfBook p={[0.232, 0.684 + 0.175, 0.024]} w={0.068} h={0.35} d={0.3} color={S.ivory} bandColor={S.woodTrim} />
      <BookshelfBook p={[0.312, 0.684 + 0.19, 0.032]} w={0.078} h={0.38} d={0.31} color={S.lavender} bandColor={S.ivory} hasLabel />
      {/* Leaning book + tiny wooden bookend stop */}
      <BookshelfBook p={[0.435, 0.859, 0.03]} w={0.07} h={0.345} d={0.3} color={peachBook} bandColor={S.ivory} rotZ={0.25} />
      <group position={[0.552, 0.684, 0.03]}>
        <RBox p={[0, 0.014, 0]} s={[0.076, 0.028, 0.14]} c={S.woodTrim} rad={0.008} r={0.8} />
        <RBox p={[0.012, 0.095, 0]} s={[0.044, 0.14, 0.11]} c={S.wood} rad={0.016} r={0.8} />
      </group>

      {/* ================= ROW 3 (Top bay, floor y = 1.229) ================= */}
      {/* Left compartment: 5 standing books + horizontal book stack topped by a cute mini tabletop clock */}
      <BookshelfBook p={[-0.555, 1.229 + 0.2, 0.035]} w={0.08} h={0.4} d={0.32} color={S.lavender} bandColor={S.ivory} hasLabel />
      <BookshelfBook p={[-0.472, 1.229 + 0.175, 0.024]} w={0.074} h={0.35} d={0.3} color={S.pink} bandColor={S.ivory} />
      <BookshelfBook p={[-0.39, 1.229 + 0.19, 0.032]} w={0.076} h={0.38} d={0.31} color={S.ivory} bandColor={S.woodTrim} hasLabel />
      <BookshelfBook p={[-0.308, 1.229 + 0.165, 0.018]} w={0.074} h={0.33} d={0.29} color={S.sage} bandColor={S.ivory} />
      <BookshelfBook p={[-0.226, 1.229 + 0.185, 0.03]} w={0.078} h={0.37} d={0.31} color={woodBook} bandColor={S.ivory} />

      {/* Horizontal book stack + mini pastel alarm clock */}
      <group position={[-0.015, 1.229, 0.03]}>
        <HorizontalBookshelfBook p={[0, 0.028, 0]} w={0.25} h={0.056} d={0.22} color={S.blue} bandColor={S.ivory} rotY={-0.06} />
        <HorizontalBookshelfBook p={[0.006, 0.08, 0.004]} w={0.215} h={0.048} d={0.195} color={butterBook} bandColor={S.woodTrim} rotY={0.08} />
        {/* Cute mini round cream-pink clock */}
        <group position={[0.005, 0.168, 0.008]} rotation={[0, -0.14, 0]}>
          <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
            <cylinderGeometry args={[0.056, 0.056, 0.038, 18]} />
            <Mat color={S.pink} rough={0.76} />
          </mesh>
          <mesh position={[0, 0, 0.018]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.044, 0.044, 0.008, 18]} />
            <Mat color="#FFFDF7" rough={0.88} />
          </mesh>
          {/* Clock hands */}
          <mesh position={[0, 0.012, 0.023]}>
            <boxGeometry args={[0.005, 0.026, 0.003]} />
            <Mat color="#6B5344" rough={0.7} />
          </mesh>
          <mesh position={[0.01, 0, 0.023]}>
            <boxGeometry args={[0.02, 0.005, 0.003]} />
            <Mat color="#6B5344" rough={0.7} />
          </mesh>
          {/* Twin bells & tiny feet */}
          {[-0.042, 0.042].map((bx) => (
            <mesh key={bx} position={[bx, 0.048, 0]} castShadow>
              <sphereGeometry args={[0.018, 12, 10]} />
              <Mat color={butterBook} rough={0.68} />
            </mesh>
          ))}
          {[-0.03, 0.03].map((fx) => (
            <mesh key={fx} position={[fx, -0.056, 0]}>
              <sphereGeometry args={[0.011, 10, 8]} />
              <Mat color={S.woodTrim} rough={0.75} />
            </mesh>
          ))}
        </group>
      </group>

      {/* Right compartment: decorative wood stand with pastel ceramic orb + mini bud vase */}
      <group position={[0.34, 1.229, 0.03]}>
        <RBox p={[0, 0.024, 0]} s={[0.17, 0.048, 0.17]} c={S.cream} rad={0.012} r={0.86} />
        <mesh position={[0, 0.068, 0]} castShadow>
          <cylinderGeometry args={[0.036, 0.048, 0.04, 14]} />
          <Mat color={S.woodTrim} rough={0.78} />
        </mesh>
        <mesh position={[0, 0.145, 0]} castShadow>
          <sphereGeometry args={[0.068, 18, 16]} />
          <Mat color={S.lavender} rough={0.72} />
        </mesh>
        <mesh position={[0, 0.145, 0]} rotation={[0.35, 0, 0.42]}>
          <torusGeometry args={[0.076, 0.007, 8, 22]} />
          <Mat color={butterBook} rough={0.65} />
        </mesh>
      </group>
      <group position={[0.525, 1.229, 0.04]}>
        <mesh position={[0, 0.062, 0]} castShadow>
          <cylinderGeometry args={[0.034, 0.052, 0.124, 16]} />
          <Mat color={S.ivory} rough={0.76} />
        </mesh>
        <mesh position={[0, 0.132, 0]} castShadow>
          <cylinderGeometry args={[0.022, 0.034, 0.032, 14]} />
          <Mat color={S.blue} rough={0.76} />
        </mesh>
        <mesh position={[0.008, 0.19, 0]} rotation={[0.08, 0, -0.14]}>
          <cylinderGeometry args={[0.0045, 0.0055, 0.11, 8]} />
          <Mat color="#8EB87C" rough={0.85} />
        </mesh>
        <mesh position={[0.016, 0.244, 0.005]} castShadow>
          <sphereGeometry args={[0.022, 12, 10]} />
          <Mat color={S.pink} rough={0.82} />
        </mesh>
        <mesh position={[-0.012, 0.214, -0.004]} castShadow>
          <sphereGeometry args={[0.016, 10, 8]} />
          <Mat color={butterBook} rough={0.82} />
        </mesh>
      </group>
    </group>
  );
}

/**
 * Theme-aware wrapper: a season may fully replace a furniture model (furnitureRenderers) or add
 * decorations on top of the unchanged base model (furnitureOrnaments). Basic registers neither,
 * so the 19 basic designs render exactly as before.
 */
export function FurnitureModel(props: {
  id: string;
  themeId?: string | undefined;
  shared?: boolean | undefined;
  onDiaryClick?: (() => void) | undefined;
}) {
  const { id, themeId, shared, onDiaryClick } = props;
  if (isLegacyLook(themeId, shared)) return <BaseFurnitureModel {...props} />;
  const spec = getThemeDesignSpec(themeId);
  const ctx = { furnitureId: id, themeId: spec.id, tokens: spec.furniture, onDiaryClick };
  const custom = spec.furnitureRenderers?.[id];
  if (custom) return <>{custom(ctx)}</>;
  const ornament = spec.furnitureOrnaments?.[id];
  if (!ornament) return <BaseFurnitureModel {...props} />;
  return (
    <group>
      <BaseFurnitureModel {...props} />
      {ornament(ctx)}
    </group>
  );
}

function BaseFurnitureModel({
  id,
  themeId,
  shared,
  onDiaryClick,
}: {
  id: string;
  themeId?: string | undefined;
  shared?: boolean | undefined;
  onDiaryClick?: (() => void) | undefined;
}) {
  const P = paletteForTheme(themeId);
  const useLegacyLook = isLegacyLook(themeId, shared);
  const S = getThemeFurnitureTokens(useLegacyLook ? "basic" : themeId);
  switch (id) {
    case "bed":
      if (useLegacyLook) {
        return (
          <group>
            <Box p={[0, 0.2, 0]} s={[1.6, 0.4, 2.4]} c={P.wood} />
            <Box p={[0, 0.5, 0.05]} s={[1.5, 0.22, 2.25]} c={P.paper} />
            <Box p={[0, 0.58, 0.4]} s={[1.52, 0.1, 1.5]} c={P.fabric} r={0.95} />
            <Box p={[0, 0.72, -0.8]} s={[1.0, 0.18, 0.42]} c={P.paper} r={0.95} />
            <Box p={[0, 0.6, -1.15]} s={[1.6, 1.2, 0.12]} c={P.wood} />
          </group>
        );
      }
      // PRD 2-4 Bed: warm light-wood rounded frame + molding, plush ivory mattress, pastel-pink quilt with cream fold-over collar, and rounded plump pillow (surface top = 0.63m)
      return (
        <group>
          {/* 4 rounded wooden legs */}
          {([[-0.7, -1.08], [0.7, -1.08], [-0.7, 1.08], [0.7, 1.08]] as [number, number][]).map(([x, z], i) => (
            <mesh key={i} position={[x, 0.09, z]} castShadow>
              <cylinderGeometry args={[0.055, 0.042, 0.18, 16]} />
              <Mat color={S.woodTrim} rough={0.8} />
            </mesh>
          ))}
          {/* lower wood base frame + natural perimeter molding */}
          <RBox p={[0, 0.23, 0]} s={[1.6, 0.24, 2.4]} c={S.wood} rad={0.055} r={0.8} />
          <RBox p={[0, 0.14, 0]} s={[1.63, 0.055, 2.43]} c={S.woodTrim} rad={0.025} r={0.82} />
          {/* low rounded footboard */}
          <RBox p={[0, 0.37, 1.15]} s={[1.58, 0.28, 0.09]} c={S.wood} rad={0.042} r={0.8} />
          <RBox p={[0, 0.51, 1.15]} s={[1.52, 0.05, 0.1]} c={S.woodTrim} rad={0.022} r={0.8} />
          {/* rounded headboard with side posts, arch crown molding, and cream upholstered panels */}
          <RBox p={[0, 0.64, -1.13]} s={[1.56, 1.04, 0.11]} c={S.wood} rad={0.055} r={0.8} />
          <RBox p={[0, 1.16, -1.13]} s={[1.46, 0.09, 0.125]} c={S.woodTrim} rad={0.042} r={0.8} />
          {[-0.75, 0.75].map((x) => (
            <group key={x} position={[x, 0.64, -1.13]}>
              <mesh castShadow><cylinderGeometry args={[0.052, 0.052, 1.08, 16]} /><Mat color={S.woodTrim} rough={0.8} /></mesh>
              <mesh position={[0, 0.58, 0]} castShadow><sphereGeometry args={[0.062, 16, 14]} /><Mat color={S.wood} rough={0.78} /></mesh>
            </group>
          ))}
          {[-0.36, 0.36].map((x) => (
            <RBox key={x} p={[x, 0.84, -1.07]} s={[0.6, 0.44, 0.035]} c={S.cream} rad={0.016} r={0.9} />
          ))}
          {/* thick ivory mattress */}
          <RBox p={[0, 0.45, 0.02]} s={[1.5, 0.26, 2.24]} c={S.ivory} rad={0.065} r={0.88} />
          {/* puffy pastel-pink duvet blanket (top surface reaches 0.63m) */}
          <RBox p={[0, 0.54, 0.36]} s={[1.54, 0.18, 1.56]} c={S.pink} rad={0.065} r={0.92} />
          {/* cream-ivory fold-over blanket collar & soft trim */}
          <RBox p={[0, 0.585, -0.35]} s={[1.55, 0.1, 0.24]} c={S.ivory} rad={0.045} r={0.9} />
          <RBox p={[0, 0.59, -0.23]} s={[1.53, 0.08, 0.06]} c={S.cream} rad={0.025} r={0.9} />
          {/* subtle blanket quilt accent band */}
          <RBox p={[0, 0.545, 0.88]} s={[1.55, 0.175, 0.22]} c={S.pinkDeep} rad={0.05} r={0.92} />
          {/* plump rounded pillow with pastel piping */}
          <group position={[0, 0.69, -0.82]} rotation={[0.12, 0, 0]}>
            <RBox p={[0, 0, 0]} s={[0.92, 0.16, 0.42]} c={S.ivory} rad={0.075} r={0.9} />
            <mesh position={[0, 0.01, 0]} scale={[1.9, 0.38, 0.85]} castShadow>
              <sphereGeometry args={[0.23, 20, 16]} />
              <Mat color={S.ivory} rough={0.9} />
            </mesh>
            <RBox p={[0, -0.01, 0]} s={[0.95, 0.05, 0.44]} c={S.lavender} rad={0.022} r={0.88} />
          </group>
        </group>
      );
    case "desk":
      // PRD 2-4 Desk: warm light-wood rounded tabletop (top = 0.87m), 2 drawers with round knobs, tapered legs, pastel-pink diary book, and pastel-blue pencil holder with colored pencils & pen
      return (
        <group>
          {/* rounded light-wood tabletop (top surface at y = 0.87m) + lower molding edge */}
          <RBox p={[0, 0.83, 0]} s={[2.0, 0.08, 0.96]} c={S.wood} rad={0.036} r={0.78} />
          <RBox p={[0, 0.785, 0]} s={[1.94, 0.03, 0.91]} c={S.woodTrim} rad={0.014} r={0.8} />
          {/* under-desk apron box & 2 rounded drawers with knobs */}
          <RBox p={[0, 0.71, 0]} s={[1.84, 0.14, 0.84]} c={S.wood} rad={0.025} r={0.8} />
          {[-0.45, 0.45].map((x) => (
            <group key={x} position={[x, 0.71, 0.425]}>
              <RBox p={[0, 0, 0]} s={[0.78, 0.105, 0.028]} c={S.ivory} rad={0.012} r={0.85} />
              <RBox p={[0, 0, -0.005]} s={[0.81, 0.12, 0.018]} c={S.cream} rad={0.008} r={0.85} />
              <mesh position={[0, 0, 0.026]} castShadow>
                <sphereGeometry args={[0.024, 14, 14]} />
                <Mat color={S.woodTrim} rough={0.72} />
              </mesh>
            </group>
          ))}
          {/* 4 tapered rounded wooden legs + foot caps + side stretchers */}
          {([[-0.88, -0.37], [0.88, -0.37], [-0.88, 0.37], [0.88, 0.37]] as [number, number][]).map(([x, z], i) => (
            <group key={i} position={[x, 0, z]}>
              <mesh position={[0, 0.36, 0]} castShadow>
                <cylinderGeometry args={[0.048, 0.034, 0.72, 16]} />
                <Mat color={S.wood} rough={0.78} />
              </mesh>
              <mesh position={[0, 0.02, 0]}>
                <cylinderGeometry args={[0.036, 0.038, 0.04, 14]} />
                <Mat color={S.ivory} rough={0.85} />
              </mesh>
            </group>
          ))}
          {[-0.88, 0.88].map((x) => (
            <RBox key={x} p={[x, 0.18, 0]} s={[0.045, 0.045, 0.7]} c={S.woodTrim} rad={0.018} r={0.8} />
          ))}
          <RBox p={[0, 0.18, -0.37]} s={[1.72, 0.045, 0.045]} c={S.woodTrim} rad={0.018} r={0.8} />
          {/* pastel-pink diary book on desk */}
          <group position={[0.3, 0.87, 0.05]} rotation={[0, 0.25, 0]}>
            <DiaryBook onClick={onDiaryClick} />
          </group>
          {/* pastel-blue ceramic pencil holder with colored pencils & pen at reserved [0.82, -0.3] */}
          <group position={[0.82, 0.87, -0.3]}>
            {/* cup body + base + rim */}
            <mesh position={[0, 0.095, 0]} castShadow>
              <cylinderGeometry args={[0.082, 0.068, 0.19, 20]} />
              <Mat color={S.blue} rough={0.72} />
            </mesh>
            <mesh position={[0, 0.012, 0]}>
              <cylinderGeometry args={[0.072, 0.072, 0.024, 18]} />
              <Mat color={S.ivory} rough={0.82} />
            </mesh>
            <mesh position={[0, 0.19, 0]} rotation={[Math.PI / 2, 0, 0]}>
              <torusGeometry args={[0.076, 0.01, 10, 24]} />
              <Mat color={S.ivory} rough={0.78} />
            </mesh>
            {/* colored pencils (pastel pink, sage green, lavender) */}
            {([
              [-0.024, 0.015, 0.14, -0.1, S.pink],
              [0.022, 0.02, -0.12, -0.08, S.sage],
              [-0.01, -0.024, 0.08, 0.14, S.lavender],
            ] as [number, number, number, number, string][]).map(([x, z, rx, rz, col], i) => (
              <group key={i} position={[x, 0.14, z]} rotation={[rx, 0, rz]}>
                <mesh position={[0, 0.04, 0]} castShadow>
                  <cylinderGeometry args={[0.011, 0.011, 0.18, 10]} />
                  <Mat color={col} rough={0.78} />
                </mesh>
                <mesh position={[0, 0.142, 0]}>
                  <coneGeometry args={[0.011, 0.026, 10]} />
                  <Mat color={S.wood} rough={0.8} />
                </mesh>
                <mesh position={[0, 0.153, 0]}>
                  <coneGeometry args={[0.005, 0.01, 8]} />
                  <Mat color={col} rough={0.75} />
                </mesh>
              </group>
            ))}
            {/* ivory ballpoint pen with pastel-blue clicker cap */}
            <group position={[0.026, 0.15, -0.015]} rotation={[-0.08, 0, -0.16]}>
              <mesh position={[0, 0.045, 0]} castShadow>
                <cylinderGeometry args={[0.013, 0.011, 0.19, 12]} />
                <Mat color={S.ivory} rough={0.72} />
              </mesh>
              <mesh position={[0, 0.145, 0]}>
                <sphereGeometry args={[0.014, 10, 10]} />
                <Mat color={S.blue} rough={0.72} />
              </mesh>
            </group>
          </group>
        </group>
      );
    case "chair":
      // PRD 2-4 Chair: local +z = sitting front, -z = backrest. Warm light-wood legs/frame/back posts, rounded plush pastel-pink seat cushion & curved backrest
      return (
        <group>
          {/* 4 tapered light-wood legs + stretcher bars */}
          {([[-0.21, -0.2], [0.21, -0.2], [-0.21, 0.2], [0.21, 0.2]] as [number, number][]).map(([x, z], i) => (
            <group key={i} position={[x, 0, z]}>
              <mesh position={[0, 0.19, 0]} castShadow>
                <cylinderGeometry args={[0.032, 0.022, 0.38, 14]} />
                <Mat color={S.wood} rough={0.78} />
              </mesh>
              <mesh position={[0, 0.012, 0]}>
                <cylinderGeometry args={[0.023, 0.024, 0.024, 12]} />
                <Mat color={S.ivory} rough={0.85} />
              </mesh>
            </group>
          ))}
          {[-0.21, 0.21].map((x) => (
            <RBox key={x} p={[x, 0.12, 0]} s={[0.028, 0.028, 0.38]} c={S.woodTrim} rad={0.01} r={0.8} />
          ))}
          <RBox p={[0, 0.12, -0.2]} s={[0.4, 0.028, 0.028]} c={S.woodTrim} rad={0.01} r={0.8} />
          {/* rounded wooden seat base frame */}
          <RBox p={[0, 0.385, 0]} s={[0.5, 0.045, 0.49]} c={S.wood} rad={0.02} r={0.78} />
          {/* plump rounded pastel-pink seat cushion with cream piping */}
          <RBox p={[0, 0.415, 0.01]} s={[0.535, 0.035, 0.515]} c={S.cream} rad={0.016} r={0.88} />
          <RBox p={[0, 0.445, 0.01]} s={[0.525, 0.075, 0.505]} c={S.pink} rad={0.035} r={0.9} />
          {/* 2 wooden backrest support posts */}
          {[-0.16, 0.16].map((x) => (
            <group key={x} position={[x, 0.58, -0.22]} rotation={[-0.06, 0, 0]}>
              <mesh castShadow>
                <cylinderGeometry args={[0.024, 0.028, 0.38, 14]} />
                <Mat color={S.wood} rough={0.78} />
              </mesh>
              <mesh position={[0, 0.2, 0]}>
                <sphereGeometry args={[0.026, 12, 12]} />
                <Mat color={S.woodTrim} rough={0.78} />
              </mesh>
            </group>
          ))}
          {/* softly curved pastel-pink backrest cushion with wooden backplate and cream buttons */}
          <group position={[0, 0.74, -0.22]} rotation={[-0.05, 0, 0]}>
            <RBox p={[0, 0, -0.025]} s={[0.46, 0.23, 0.04]} c={S.wood} rad={0.018} r={0.78} />
            <RBox p={[0, 0, 0.015]} s={[0.51, 0.28, 0.085]} c={S.pink} rad={0.04} r={0.9} />
            {[-0.11, 0.11].map((x) => (
              <mesh key={x} position={[x, 0, 0.058]}>
                <sphereGeometry args={[0.018, 12, 12]} />
                <Mat color={S.ivory} rough={0.85} />
              </mesh>
            ))}
          </group>
        </group>
      );
    case "bookshelf": {
      return <BookshelfModel S={S} />;
    }
    case "wardrobe":
      if (useLegacyLook) {
        return (
          <group>
            <Box p={[0, 1.1, 0]} s={[1.4, 2.2, 0.75]} c={P.wood} />
            <Box p={[-0.35, 1.1, 0.38]} s={[0.66, 2.0, 0.02]} c={P.paper} />
            <Box p={[0.35, 1.1, 0.38]} s={[0.66, 2.0, 0.02]} c={P.paper} />
            <Box p={[-0.06, 1.1, 0.4]} s={[0.04, 0.3, 0.04]} c={P.light} r={0.3} />
            <Box p={[0.06, 1.1, 0.4]} s={[0.04, 0.3, 0.04]} c={P.light} r={0.3} />
          </group>
        );
      }
      // PRD 2-5 #05 Wardrobe: ivory cabinet body, light-wood top/bottom moldings, rounded double doors with inset panels, and round wooden knobs
      return (
        <group>
          {/* 4 short rounded wooden feet + bottom light-wood base molding */}
          {([[-0.58, -0.28], [0.58, -0.28], [-0.58, 0.28], [0.58, 0.28]] as [number, number][]).map(([x, z], i) => (
            <mesh key={i} position={[x, 0.045, z]} castShadow>
              <cylinderGeometry args={[0.048, 0.036, 0.09, 14]} />
              <Mat color={S.woodTrim} rough={0.8} />
            </mesh>
          ))}
          <RBox p={[0, 0.12, 0]} s={[1.42, 0.09, 0.78]} c={S.wood} rad={0.03} r={0.78} />
          {/* warm ivory main cabinet body */}
          <RBox p={[0, 1.12, -0.02]} s={[1.36, 1.94, 0.72]} c={S.ivory} rad={0.045} r={0.86} />
          {/* top light-wood crown molding */}
          <RBox p={[0, 2.13, 0]} s={[1.44, 0.09, 0.8]} c={S.wood} rad={0.035} r={0.78} />
          <RBox p={[0, 2.075, 0]} s={[1.39, 0.035, 0.75]} c={S.woodTrim} rad={0.015} r={0.8} />
          {/* double doors with soft edges, cream panel frames, and round wooden knobs */}
          {[-0.33, 0.33].map((x, idx) => (
            <group key={x} position={[x, 1.12, 0.35]}>
              <RBox p={[0, 0, 0]} s={[0.62, 1.82, 0.04]} c={S.ivory} rad={0.02} r={0.84} />
              <RBox p={[0, 0.38, 0.012]} s={[0.5, 0.88, 0.022]} c={S.cream} rad={0.012} r={0.88} />
              <RBox p={[0, 0.38, 0.02]} s={[0.42, 0.78, 0.014]} c={S.ivory} rad={0.008} r={0.85} />
              <RBox p={[0, -0.52, 0.012]} s={[0.5, 0.62, 0.022]} c={S.cream} rad={0.012} r={0.88} />
              <RBox p={[0, -0.52, 0.02]} s={[0.42, 0.52, 0.014]} c={S.ivory} rad={0.008} r={0.85} />
              <mesh position={[idx === 0 ? 0.23 : -0.23, -0.04, 0.042]} castShadow>
                <sphereGeometry args={[0.034, 14, 14]} />
                <Mat color={S.wood} rough={0.74} />
              </mesh>
            </group>
          ))}
        </group>
      );
    case "rug":
      return useLegacyLook ? <Rug /> : <PastelRug />;
    case "vase":
      return (
        <group>
          <mesh position={[0, 0.25, 0]} castShadow>
            <cylinderGeometry args={[0.12, 0.18, 0.5, 20]} />
            <Mat color={P.accent} rough={0.3} />
          </mesh>
          {([[-0.08, 0], [0.08, 0.05], [0, -0.08]] as [number, number][]).map(([x, z], i) => (
            <group key={i}>
              <Box p={[x, 0.65, z]} s={[0.02, 0.35, 0.02]} c={P.leaf} />
              <mesh position={[x, 0.85, z]}>
                <sphereGeometry args={[0.08, 12, 12]} />
                <Mat color={[P.detail, P.light, P.fabric][i]!} />
              </mesh>
            </group>
          ))}
        </group>
      );
    case "lamp":
      if (useLegacyLook) {
        return (
          <group>
            <mesh position={[0, 0.03, 0]} castShadow><cylinderGeometry args={[0.18, 0.18, 0.06, 24]} /><Mat color={P.metal} rough={0.5} /></mesh>
            <mesh position={[0, 0.65, 0]}><cylinderGeometry args={[0.025, 0.025, 1.2, 10]} /><Mat color={P.metal} rough={0.5} /></mesh>
            <mesh position={[0, 1.38, 0]}>
              <coneGeometry args={[0.28, 0.34, 24, 1, true]} />
              <meshStandardMaterial color={P.light} emissive={P.light} emissiveIntensity={0.8} side={THREE.DoubleSide} />
            </mesh>
            <pointLight position={[0, 1.2, 0]} intensity={2} distance={3} color={P.light} />
          </group>
        );
      }
      // PRD 2-5 #07 Stand Lamp: light-wood & cream base, soft cream pleated fabric shade with pastel trim, and warm gentle bulb glow
      return (
        <group>
          {/* 2-tier rounded wood & ivory base */}
          <mesh position={[0, 0.028, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.18, 0.2, 0.056, 24]} />
            <Mat color={S.wood} rough={0.78} />
          </mesh>
          <mesh position={[0, 0.068, 0]} castShadow>
            <cylinderGeometry args={[0.11, 0.14, 0.04, 20]} />
            <Mat color={S.ivory} rough={0.82} />
          </mesh>
          {/* light-wood pole + decorative middle ring + pull chain */}
          <mesh position={[0, 0.64, 0]} castShadow>
            <cylinderGeometry args={[0.024, 0.03, 1.14, 14]} />
            <Mat color={S.wood} rough={0.78} />
          </mesh>
          <mesh position={[0, 1.05, 0]}>
            <sphereGeometry args={[0.042, 14, 12]} />
            <Mat color={S.ivory} rough={0.82} />
          </mesh>
          <mesh position={[0.055, 1.08, 0]}>
            <cylinderGeometry args={[0.004, 0.004, 0.16, 8]} />
            <Mat color={S.woodTrim} rough={0.7} />
          </mesh>
          <mesh position={[0.055, 0.99, 0]}>
            <sphereGeometry args={[0.016, 10, 10]} />
            <Mat color={S.pink} rough={0.8} />
          </mesh>
          {/* softly glowing inner bulb */}
          <mesh position={[0, 1.24, 0]}>
            <sphereGeometry args={[0.065, 16, 16]} />
            <meshStandardMaterial color="#FFF3D6" emissive="#FFE2A8" emissiveIntensity={0.9} roughness={0.3} />
          </mesh>
          {/* cream fabric lampshade with top/bottom pastel piping and subtle pleat ribs */}
          <mesh position={[0, 1.32, 0]} castShadow>
            <cylinderGeometry args={[0.16, 0.26, 0.34, 24, 1, true]} />
            <meshStandardMaterial color={S.ivory} emissive="#FFE8BE" emissiveIntensity={0.35} roughness={0.88} side={THREE.DoubleSide} />
          </mesh>
          <mesh position={[0, 1.49, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[0.16, 0.012, 10, 24]} />
            <Mat color={S.pink} rough={0.85} />
          </mesh>
          <mesh position={[0, 1.15, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[0.26, 0.014, 10, 28]} />
            <Mat color={S.pink} rough={0.85} />
          </mesh>
          <pointLight position={[0, 1.22, 0]} intensity={1.1} distance={2.4} color="#FFF0D4" />
        </group>
      );
    case "plant": {
      if (useLegacyLook) {
        return (
          <group>
            <mesh position={[0, 0.2, 0]} castShadow><cylinderGeometry args={[0.22, 0.16, 0.4, 20]} /><Mat color={P.wood} /></mesh>
            {([[0, 0.66, 0], [0.15, 0.57, 0.08], [-0.12, 0.59, -0.08]] as [number, number, number][]).map((p, i) => (
              <mesh key={i} position={p} castShadow><sphereGeometry args={[0.23, 16, 12]} /><Mat color={P.leaf} /></mesh>
            ))}
          </group>
        );
      }
      // PRD 2-5 #09 Miniature Flower Pot: compact ivory ceramic pot, pastel-pink saucer, flat matte brown soil, slender green stem, 2 curved sage-green leaves, and 6-petal pastel-pink flower with cream-yellow center
      const petalColor =
        themeId === "autumn" ? "#E89B7C" :
          themeId === "winter" ? "#DCE8F2" :
            S.pink;
      const stemColor = "#8EB480";
      return (
        <group>
          {/* Pastel-pink ceramic saucer plate + rim */}
          <mesh position={[0, 0.014, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.128, 0.114, 0.028, 24]} />
            <Mat color={S.pink} rough={0.86} />
          </mesh>
          <mesh position={[0, 0.027, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[0.122, 0.01, 10, 24]} />
            <Mat color={S.pink} rough={0.86} />
          </mesh>

          {/* Compact ivory ceramic pot + rolled upper rim */}
          <mesh position={[0, 0.113, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.116, 0.086, 0.17, 26]} />
            <Mat color={S.ivory} rough={0.84} />
          </mesh>
          <mesh position={[0, 0.203, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
            <torusGeometry args={[0.113, 0.014, 12, 26]} />
            <Mat color={S.ivory} rough={0.84} />
          </mesh>

          {/* Flat matte brown soil (placed cleanly above pot top cap at y=0.198 to avoid Z-fighting) */}
          <mesh position={[0, 0.203, 0]} receiveShadow>
            <cylinderGeometry args={[0.105, 0.105, 0.01, 24]} />
            <Mat color="#7E6045" rough={0.98} />
          </mesh>

          {/* Slender green stem with gentle forward arch */}
          <mesh position={[0, 0.265, 0]} castShadow>
            <cylinderGeometry args={[0.0105, 0.0125, 0.125, 12]} />
            <Mat color={stemColor} rough={0.88} />
          </mesh>
          <mesh position={[0, 0.355, 0.008]} rotation={[0.18, 0, 0]} castShadow>
            <cylinderGeometry args={[0.009, 0.0105, 0.072, 12]} />
            <Mat color={stemColor} rough={0.88} />
          </mesh>

          {/* 2 thin, softly pointed elliptical sage-green leaves extending diagonally upward at staggered heights */}
          <group position={[-0.006, 0.264, 0.002]} rotation={[0.06, 0.1, -0.46]}>
            <mesh geometry={getFlowerLeafGeo()} scale={[-1, 1, 1]} castShadow>
              <Mat color={S.sage} rough={0.88} />
            </mesh>
          </group>

          <group position={[0.006, 0.288, 0.004]} rotation={[0.08, -0.1, 0.5]}>
            <mesh geometry={getFlowerLeafGeo()} castShadow>
              <Mat color={S.sage} rough={0.88} />
            </mesh>
          </group>

          {/* Blossom head: green calyx cup, 6 pastel-pink petals, and rounded cream-yellow center */}
          <group position={[0, 0.392, 0.018]} rotation={[0.42, 0, 0]}>
            {/* Calyx / sepal base */}
            <mesh position={[0, -0.012, 0]} castShadow>
              <cylinderGeometry args={[0.024, 0.01, 0.022, 12]} />
              <Mat color={stemColor} rough={0.88} />
            </mesh>
            {/* 6 pastel-pink rounded petals */}
            {[0, 1, 2, 3, 4, 5].map((i) => {
              const angle = (i * Math.PI) / 3;
              return (
                <group key={i} rotation={[0, angle, 0]}>
                  <mesh
                    position={[0, 0.002, 0.048]}
                    rotation={[-0.14, 0, 0]}
                    scale={[0.72, 0.34, 1.18]}
                    castShadow
                  >
                    <sphereGeometry args={[0.033, 16, 14]} />
                    <Mat color={petalColor} rough={0.88} />
                  </mesh>
                </group>
              );
            })}
            {/* Plump cream-yellow flower center */}
            <mesh position={[0, 0.008, 0]} scale={[1, 0.68, 1]} castShadow>
              <sphereGeometry args={[0.034, 18, 16]} />
              <Mat color="#FCE8A6" rough={0.85} />
            </mesh>
          </group>
        </group>
      );
    }
    case "sofa":
      if (useLegacyLook) {
        return (
          <group>
            <Box p={[0, 0.25, 0]} s={[1.8, 0.5, 0.9]} c={P.fabric} r={0.95} />
            <Box p={[0, 0.7, -0.34]} s={[2, 0.6, 0.22]} c={P.fabric} r={0.95} />
            <Box p={[-0.89, 0.42, 0]} s={[0.22, 0.6, 0.9]} c={P.fabric} r={0.95} />
            <Box p={[0.89, 0.42, 0]} s={[0.22, 0.6, 0.9]} c={P.fabric} r={0.95} />
          </group>
        );
      }
      // PRD 2-5 #01 Sofa: pastel-pink 2-seater sofa with rounded puffy armrests, 2 split seat cushions (top = 0.50m), soft backrest cushions, cream piping, and short wooden legs
      return (
        <group>
          {/* 4 short tapered light-wood legs + wooden base apron */}
          {([[-0.82, -0.32], [0.82, -0.32], [-0.82, 0.32], [0.82, 0.32]] as [number, number][]).map(([x, z], i) => (
            <mesh key={i} position={[x, 0.06, z]} castShadow>
              <cylinderGeometry args={[0.045, 0.032, 0.12, 14]} />
              <Mat color={S.wood} rough={0.78} />
            </mesh>
          ))}
          <RBox p={[0, 0.135, 0]} s={[1.88, 0.07, 0.84]} c={S.wood} rad={0.028} r={0.8} />
          {/* upholstered lower sofa deck with cream piping */}
          <RBox p={[0, 0.24, 0.01]} s={[1.84, 0.16, 0.84]} c={S.cream} rad={0.055} r={0.9} />
          {/* 2 divided plump seat cushions (top surface reaches y = 0.50m for sitting & cushion snap) */}
          {[-0.425, 0.425].map((x) => (
            <group key={x} position={[x, 0.41, 0.04]}>
              <RBox p={[0, 0, 0]} s={[0.83, 0.18, 0.74]} c={S.pink} rad={0.065} r={0.92} />
              <RBox p={[0, -0.06, 0.01]} s={[0.84, 0.04, 0.75]} c={S.ivory} rad={0.018} r={0.88} />
            </group>
          ))}
          {/* rounded outer back frame + 2 plush divided backrest pillows (with anchor slot at [0, 0.02, 0.11] reserved for future seasonal theme ornaments) */}
          <RBox p={[0, 0.6, -0.34]} s={[1.88, 0.68, 0.18]} c={S.pinkDeep} rad={0.065} r={0.92} />
          {[-0.425, 0.425].map((x) => (
            <group key={x} position={[x, 0.7, -0.25]} rotation={[-0.08, 0, 0]}>
              <RBox p={[0, 0, 0]} s={[0.82, 0.44, 0.22]} c={S.pink} rad={0.075} r={0.92} />
              <RBox p={[0, 0, 0]} s={[0.83, 0.45, 0.06]} c={S.ivory} rad={0.025} r={0.88} />
              {/* Reserved anchor slot for future seasonal theme backrest motif (spring/summer/autumn/winter); empty on basic theme */}
              <group position={[0, 0.02, 0.11]} />
            </group>
          ))}
          {/* 2 rounded puffy armrests with bolster roll top and cream piping */}
          {[-0.88, 0.88].map((x) => (
            <group key={x} position={[x, 0.44, 0.01]}>
              <RBox p={[0, 0, 0]} s={[0.24, 0.44, 0.86]} c={S.pink} rad={0.08} r={0.92} />
              <RBox p={[0, 0.14, 0]} s={[0.26, 0.16, 0.87]} c={S.pink} rad={0.07} r={0.92} />
              <RBox p={[0, 0.04, 0.415]} s={[0.18, 0.26, 0.04]} c={S.cream} rad={0.018} r={0.88} />
            </group>
          ))}
        </group>
      );
    case "roundtable":
      // PRD 2-5 #02 Round Table: light-wood circular top with smoothly rounded edge rim (surface height = 0.68m), central pedestal column, and rounded base
      return (
        <group>
          {/* rounded tabletop (top surface at y = 0.68m) + smooth torus edge rim + ivory inlay */}
          <mesh position={[0, 0.648, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.52, 0.51, 0.064, 32]} />
            <Mat color={S.wood} rough={0.78} />
          </mesh>
          <mesh position={[0, 0.648, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
            <torusGeometry args={[0.505, 0.032, 14, 36]} />
            <Mat color={S.wood} rough={0.78} />
          </mesh>
          <mesh position={[0, 0.678, 0]} receiveShadow>
            <cylinderGeometry args={[0.38, 0.38, 0.006, 28]} />
            <Mat color={S.ivory} rough={0.85} />
          </mesh>
          {/* under-top collar molding */}
          <mesh position={[0, 0.595, 0]} castShadow>
            <cylinderGeometry args={[0.22, 0.14, 0.05, 24]} />
            <Mat color={S.woodTrim} rough={0.8} />
          </mesh>
          {/* central turned pedestal column with decorative accent ring */}
          <mesh position={[0, 0.34, 0]} castShadow>
            <cylinderGeometry args={[0.072, 0.09, 0.52, 20]} />
            <Mat color={S.wood} rough={0.78} />
          </mesh>
          <mesh position={[0, 0.28, 0]} castShadow>
            <sphereGeometry args={[0.105, 18, 14]} />
            <Mat color={S.cream} rough={0.85} />
          </mesh>
          {/* rounded 2-tier base */}
          <mesh position={[0, 0.065, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.24, 0.32, 0.06, 24]} />
            <Mat color={S.woodTrim} rough={0.8} />
          </mesh>
          <mesh position={[0, 0.025, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.35, 0.37, 0.05, 28]} />
            <Mat color={S.wood} rough={0.78} />
          </mesh>
        </group>
      );
    case "sidetable":
      // PRD 2-5 #03 Side Table: compact light-wood frame (top = 0.58m), ivory drawer front with round wooden knob, lower storage shelf, and short rounded legs
      return (
        <group>
          {/* rounded top surface (top at y = 0.58m) + drawer cabinet body */}
          <RBox p={[0, 0.555, 0]} s={[0.68, 0.05, 0.68]} c={S.wood} rad={0.022} r={0.78} />
          <RBox p={[0, 0.43, 0]} s={[0.63, 0.22, 0.63]} c={S.wood} rad={0.032} r={0.8} />
          {/* ivory drawer front + cream trim + round wooden knob */}
          <RBox p={[0, 0.43, 0.312]} s={[0.53, 0.16, 0.022]} c={S.cream} rad={0.01} r={0.86} />
          <RBox p={[0, 0.43, 0.322]} s={[0.49, 0.135, 0.022]} c={S.ivory} rad={0.01} r={0.84} />
          <mesh position={[0, 0.43, 0.35]} castShadow>
            <sphereGeometry args={[0.026, 14, 14]} />
            <Mat color={S.woodTrim} rough={0.74} />
          </mesh>
          {/* lower open storage shelf + miniature pastel book stack on shelf */}
          <RBox p={[0, 0.15, 0]} s={[0.59, 0.045, 0.59]} c={S.wood} rad={0.018} r={0.78} />
          <RBox p={[0, 0.19, 0]} s={[0.3, 0.04, 0.24]} c={S.blue} rad={0.012} r={0.86} />
          <RBox p={[0.01, 0.225, 0]} s={[0.26, 0.035, 0.21]} c={S.pink} rad={0.01} r={0.86} />
          {/* 4 rounded wooden legs */}
          {([[-0.25, -0.25], [0.25, -0.25], [-0.25, 0.25], [0.25, 0.25]] as [number, number][]).map(([x, z], i) => (
            <group key={i} position={[x, 0, z]}>
              <mesh position={[0, 0.17, 0]} castShadow>
                <cylinderGeometry args={[0.034, 0.024, 0.34, 14]} />
                <Mat color={S.wood} rough={0.78} />
              </mesh>
              <mesh position={[0, 0.012, 0]}>
                <cylinderGeometry args={[0.025, 0.026, 0.024, 12]} />
                <Mat color={S.ivory} rough={0.85} />
              </mesh>
            </group>
          ))}
        </group>
      );
    case "dresser":
      // #06 서랍장 (100클로버) — footprint 1.2 x 0.65, surface height = 0.92
      if (useLegacyLook) {
        return (
          <group>
            <Box p={[0, 0.49, 0]} s={[1.18, 0.86, 0.62]} c={P.wood} />
            {[0.24, 0.5, 0.76].map((y) => (
              <group key={y}>
                <Box p={[0, y, 0.315]} s={[1.06, 0.21, 0.02]} c={P.paper} />
                <mesh position={[-0.26, y, 0.34]}><sphereGeometry args={[0.025, 12, 12]} /><Mat color={P.light} rough={0.3} /></mesh>
                <mesh position={[0.26, y, 0.34]}><sphereGeometry args={[0.025, 12, 12]} /><Mat color={P.light} rough={0.3} /></mesh>
              </group>
            ))}
          </group>
        );
      }
      return (
        <group>
          {/* Rounded top surface: y = 0.87..0.92 (exact 0.92m tabletop) */}
          <RBox p={[0, 0.895, 0]} s={[1.18, 0.05, 0.63]} r={0.018} c={S.wood} rough={0.8} />
          {/* Main warm-wood cabinet body */}
          <RBox p={[0, 0.495, -0.01]} s={[1.13, 0.75, 0.59]} r={0.024} c={S.wood} rough={0.82} />
          {/* Base trim */}
          <RBox p={[0, 0.125, 0]} s={[1.15, 0.036, 0.60]} r={0.012} c={S.woodEdge} rough={0.82} />
          {/* 3 drawers with ivory, pastel pink, and cream beige fronts + 6 round wooden knobs */}
          {([
            [0.73, S.ivory],
            [0.495, S.pink],
            [0.26, S.cream],
          ] as [number, string][]).map(([y, col]) => (
            <group key={y}>
              <RBox p={[0, y, 0.292]} s={[1.04, 0.20, 0.028]} r={0.01} c={col} rough={0.88} />
              <RBox p={[0, y, 0.307]} s={[0.97, 0.145, 0.01]} r={0.005} c={S.ivory} rough={0.9} cast={false} receive={false} />
              {[-0.27, 0.27].map((kx) => (
                <group key={kx} position={[kx, y, 0.318]}>
                  <mesh position={[0, 0, -0.004]} rotation={[Math.PI / 2, 0, 0]}>
                    <cylinderGeometry args={[0.01, 0.012, 0.014, 10]} />
                    <Mat color={S.woodEdge} rough={0.78} />
                  </mesh>
                  <mesh position={[0, 0, 0.012]} castShadow>
                    <sphereGeometry args={[0.024, 14, 14]} />
                    <Mat color={S.wood} rough={0.74} />
                  </mesh>
                </group>
              ))}
            </group>
          ))}
          {/* 4 short wooden legs */}
          {([[-0.49, -0.23], [0.49, -0.23], [-0.49, 0.23], [0.49, 0.23]] as [number, number][]).map(([x, z], i) => (
            <mesh key={i} position={[x, 0.055, z]} castShadow>
              <cylinderGeometry args={[0.032, 0.024, 0.11, 12]} />
              <Mat color={S.wood} rough={0.78} />
            </mesh>
          ))}
        </group>
      );
    case "partition":
      // #10 파티션 (100클로버) — footprint 1.5 x 0.25, 3-panel folding screen
      if (useLegacyLook) {
        return (
          <group>
            <Box p={[0, 0.88, 0]} s={[1.46, 1.72, 0.06]} c={P.wood} />
            {[-0.45, 0, 0.45].map((x) => (
              <Box key={x} p={[x, 0.9, 0]} s={[0.4, 1.52, 0.075]} c={P.paper} />
            ))}
            <Box p={[0, 1.35, 0]} s={[1.42, 0.04, 0.08]} c={P.wood} />
            <Box p={[0, 0.45, 0]} s={[1.42, 0.04, 0.08]} c={P.wood} />
            <Box p={[-0.6, 0.03, 0]} s={[0.12, 0.06, 0.24]} c={P.wood} />
            <Box p={[0.6, 0.03, 0]} s={[0.12, 0.06, 0.24]} c={P.wood} />
          </group>
        );
      }
      return (
        <group>
          {/* 3 articulated folding panels with light-wood frames and cream-beige fabric */}
          {([
            [-0.47, 0.02, 0.14],
            [0, -0.02, -0.14],
            [0.47, 0.02, 0.14],
          ] as [number, number, number][]).map(([px, pz, ry], idx) => (
            <group key={idx} position={[px, 0, pz]} rotation={[0, ry, 0]}>
              {/* Outer wooden posts & top/bottom rails */}
              <RBox p={[-0.215, 0.90, 0]} s={[0.042, 1.70, 0.046]} r={0.012} c={S.wood} rough={0.8} />
              <RBox p={[0.215, 0.90, 0]} s={[0.042, 1.70, 0.046]} r={0.012} c={S.wood} rough={0.8} />
              <RBox p={[0, 1.73, 0]} s={[0.47, 0.045, 0.048]} r={0.012} c={S.wood} rough={0.8} />
              <RBox p={[0, 0.08, 0]} s={[0.47, 0.045, 0.048]} r={0.012} c={S.wood} rough={0.8} />
              {/* Inner horizontal wooden muntin bars */}
              <RBox p={[0, 1.32, 0]} s={[0.41, 0.028, 0.042]} r={0.008} c={S.woodEdge} rough={0.82} />
              <RBox p={[0, 0.48, 0]} s={[0.41, 0.028, 0.042]} r={0.008} c={S.woodEdge} rough={0.82} />
              {/* Cream-beige woven fabric inset panel + ivory center band */}
              <RBox p={[0, 0.90, 0]} s={[0.39, 1.60, 0.022]} r={0.006} c={S.cream} rough={0.94} />
              <RBox p={[0, 0.90, 0]} s={[0.37, 0.80, 0.026]} r={0.006} c={S.ivory} rough={0.92} cast={false} />
            </group>
          ))}
          {/* Hinges between the 3 folding leaves */}
          {[-0.235, 0.235].map((hx) =>
            [0.36, 0.90, 1.44].map((hy) => (
              <mesh key={`${hx}-${hy}`} position={[hx, hy, 0]}>
                <cylinderGeometry args={[0.012, 0.012, 0.036, 10]} />
                <Mat color={S.woodEdge} rough={0.75} />
              </mesh>
            )),
          )}
          {/* Stable wooden stabilizer feet */}
          {[-0.64, 0, 0.64].map((fx, i) => (
            <RBox key={i} p={[fx, 0.022, i === 1 ? -0.02 : 0.02]} s={[0.11, 0.044, 0.22]} r={0.014} c={S.wood} rough={0.8} />
          ))}
        </group>
      );
    case "frame":
      // #11 액자 (50클로버) — footprint 0.5 x 0.35, pastel floral & nature illustration with rear easel stand
      if (useLegacyLook) {
        return (
          <group rotation={[-0.12, 0, 0]}>
            <Box p={[0, 0.26, 0]} s={[0.46, 0.5, 0.04]} c={P.wood} />
            <Box p={[0, 0.26, 0.022]} s={[0.38, 0.42, 0.01]} c={P.paper} />
            <mesh position={[0, 0.28, 0.03]}><circleGeometry args={[0.09, 20]} /><meshBasicMaterial color={P.fabric} /></mesh>
            <mesh position={[0.06, 0.34, 0.031]}><circleGeometry args={[0.04, 16]} /><meshBasicMaterial color={P.light} /></mesh>
            <Box p={[0, 0.16, 0.03]} s={[0.28, 0.08, 0.008]} c={P.leaf} />
            <Box p={[0, 0.16, -0.07]} s={[0.05, 0.32, 0.03]} c={P.wood} />
          </group>
        );
      }
      return (
        <group>
          <group rotation={[-0.13, 0, 0]}>
            {/* Rounded light-wood outer picture frame */}
            <RBox p={[0, 0.26, 0]} s={[0.46, 0.50, 0.042]} r={0.016} c={S.wood} rough={0.78} />
            {/* Inner cream-ivory mat board */}
            <RBox p={[0, 0.26, 0.018]} s={[0.39, 0.43, 0.014]} r={0.008} c={S.ivory} rough={0.9} />
            {/* Pastel blue sky background */}
            <RBox p={[0, 0.27, 0.024]} s={[0.32, 0.35, 0.008]} r={0.004} c={S.blue} rough={0.92} cast={false} />
            {/* Soft cream sun / cloud */}
            <mesh position={[0.08, 0.36, 0.029]}>
              <circleGeometry args={[0.042, 20]} />
              <Mat color={S.ivory} rough={0.85} />
            </mesh>
            {/* Rolling sage-green hills at the bottom */}
            <RBox p={[0, 0.15, 0.027]} s={[0.31, 0.11, 0.008]} r={0.004} c={S.sage} rough={0.9} cast={false} />
            {/* Flower stems */}
            <RBox p={[-0.04, 0.22, 0.028]} s={[0.012, 0.11, 0.006]} r={0.002} c={S.sageDeep} rough={0.88} cast={false} />
            <RBox p={[0.05, 0.20, 0.028]} s={[0.012, 0.09, 0.006]} r={0.002} c={S.sageDeep} rough={0.88} cast={false} />
            {/* Pastel pink & lavender flower blossoms */}
            {([
              [-0.04, 0.285, 0.036, S.pink],
              [-0.072, 0.268, 0.024, S.pink],
              [-0.008, 0.268, 0.024, S.pink],
              [0.05, 0.255, 0.03, S.lavender],
            ] as [number, number, number, string][]).map(([fx, fy, fr, col], i) => (
              <mesh key={i} position={[fx, fy, 0.031]}>
                <circleGeometry args={[fr, 18]} />
                <Mat color={col} rough={0.86} />
              </mesh>
            ))}
            {/* Flower center dots */}
            <mesh position={[-0.04, 0.275, 0.033]}>
              <circleGeometry args={[0.014, 14]} />
              <Mat color={S.cream} rough={0.85} />
            </mesh>
            <mesh position={[0.05, 0.255, 0.033]}>
              <circleGeometry args={[0.011, 14]} />
              <Mat color={S.ivory} rough={0.85} />
            </mesh>
          </group>
          {/* Rear wooden easel stand + hinge strut */}
          <RBox p={[0, 0.17, -0.075]} s={[0.06, 0.34, 0.026]} r={0.008} rot={[0.24, 0, 0]} c={S.woodEdge} rough={0.82} />
          <RBox p={[0, 0.12, -0.045]} s={[0.04, 0.02, 0.07]} r={0.005} c={S.wood} rough={0.82} />
        </group>
      );
    case "fullmirror":
      // #12 전신거울 (100클로버) — footprint 0.75 x 0.45, arched wooden frame + pastel-blue/silver mirror + rear stand
      if (useLegacyLook) {
        return (
          <group rotation={[-0.08, 0, 0]}>
            <Box p={[0, 0.85, 0]} s={[0.7, 1.66, 0.06]} c={P.wood} />
            <Box p={[0, 0.85, 0.032]} s={[0.58, 1.54, 0.01]} c={P.accent} r={0.1} />
            <Box p={[-0.3, 0.04, 0.02]} s={[0.08, 0.08, 0.38]} c={P.wood} />
            <Box p={[0.3, 0.04, 0.02]} s={[0.08, 0.08, 0.38]} c={P.wood} />
          </group>
        );
      }
      return (
        <group>
          {/* Slightly tilted arch-topped mirror body */}
          <group position={[0, 0.02, 0.03]} rotation={[-0.08, 0, 0]}>
            {/* Left, right, and bottom rounded wooden frame rails */}
            <RBox p={[-0.31, 0.69, 0]} s={[0.065, 1.32, 0.056]} r={0.02} c={S.wood} rough={0.78} />
            <RBox p={[0.31, 0.69, 0]} s={[0.065, 1.32, 0.056]} r={0.02} c={S.wood} rough={0.78} />
            <RBox p={[0, 0.05, 0]} s={[0.685, 0.065, 0.058]} r={0.02} c={S.wood} rough={0.78} />
            {/* Rounded semicircular wooden arch top (center at y=1.34, radius=0.31) */}
            <mesh position={[0, 1.34, 0]} castShadow receiveShadow>
              <torusGeometry args={[0.31, 0.033, 14, 32, Math.PI]} />
              <Mat color={S.wood} rough={0.78} />
            </mesh>
            {/* Cream backing board */}
            <RBox p={[0, 0.70, -0.012]} s={[0.57, 1.28, 0.02]} r={0.008} c={S.cream} rough={0.9} />
            <mesh position={[0, 1.34, -0.012]} rotation={[Math.PI / 2, 0, 0]} castShadow>
              <cylinderGeometry args={[0.285, 0.285, 0.02, 28, 1, false, 0, Math.PI]} />
              <Mat color={S.cream} rough={0.9} />
            </mesh>
            {/* Reflective pastel-blue & silver-gray mirror surface (rectangle + arch top) */}
            <mesh position={[0, 0.71, 0.016]}>
              <planeGeometry args={[0.555, 1.27]} />
              <meshStandardMaterial color="#D4E4F0" metalness={0.35} roughness={0.14} />
            </mesh>
            <mesh position={[0, 1.34, 0.016]}>
              <circleGeometry args={[0.278, 32, 0, Math.PI]} />
              <meshStandardMaterial color="#D4E4F0" metalness={0.35} roughness={0.14} />
            </mesh>
            {/* Subtle soft reflection highlight streaks */}
            <RBox p={[-0.10, 1.05, 0.018]} s={[0.045, 0.42, 0.004]} r={0.002} rot={[0, 0, -0.35]} c={S.ivory} rough={0.3} cast={false} receive={false} />
            <RBox p={[-0.04, 0.96, 0.018]} s={[0.022, 0.28, 0.004]} r={0.001} rot={[0, 0, -0.35]} c={S.ivory} rough={0.3} cast={false} receive={false} />
          </group>
          {/* Rear easel support frame & base skid feet */}
          <RBox p={[-0.25, 0.56, -0.10]} s={[0.045, 1.10, 0.042]} r={0.012} rot={[0.15, 0, 0]} c={S.woodEdge} rough={0.82} />
          <RBox p={[0.25, 0.56, -0.10]} s={[0.045, 1.10, 0.042]} r={0.012} rot={[0.15, 0, 0]} c={S.woodEdge} rough={0.82} />
          <RBox p={[0, 0.34, -0.13]} s={[0.50, 0.04, 0.04]} r={0.01} c={S.woodEdge} rough={0.82} />
          <RBox p={[-0.31, 0.025, -0.02]} s={[0.075, 0.05, 0.38]} r={0.016} c={S.wood} rough={0.8} />
          <RBox p={[0.31, 0.025, -0.02]} s={[0.075, 0.05, 0.38]} r={0.016} c={S.wood} rough={0.8} />
        </group>
      );
    case "vanity":
      // #13 화장대 (180클로버) — footprint 1.3 x 0.7, surface height = 0.78, reserved mirror at [0, -0.18]
      if (useLegacyLook) {
        return (
          <group>
            <Box p={[0, 0.72, 0]} s={[1.26, 0.12, 0.66]} c={P.wood} />
            <Box p={[0, 0.72, 0.335]} s={[0.56, 0.08, 0.02]} c={P.paper} />
            {([[-0.56, -0.26], [0.56, -0.26], [-0.56, 0.26], [0.56, 0.26]] as [number, number][]).map(([x, z], i) => (
              <mesh key={i} position={[x, 0.33, z]} castShadow><cylinderGeometry args={[0.038, 0.03, 0.66, 12]} /><Mat color={P.wood} /></mesh>
            ))}
            <Box p={[0, 0.88, -0.2]} s={[0.5, 0.2, 0.08]} c={P.wood} />
            <mesh position={[0, 1.24, -0.18]} rotation={[Math.PI / 2, 0, 0]} castShadow>
              <cylinderGeometry args={[0.34, 0.34, 0.05, 28]} />
              <Mat color={P.wood} />
            </mesh>
            <mesh position={[0, 1.24, -0.15]}>
              <circleGeometry args={[0.29, 28]} />
              <meshStandardMaterial color={P.accent} metalness={0.85} roughness={0.1} />
            </mesh>
            <mesh position={[-0.38, 0.84, -0.12]} castShadow><cylinderGeometry args={[0.04, 0.045, 0.12, 12]} /><Mat color={P.fabric} /></mesh>
            <mesh position={[-0.27, 0.82, -0.15]} castShadow><cylinderGeometry args={[0.03, 0.03, 0.08, 12]} /><Mat color={P.light} /></mesh>
          </group>
        );
      }
      return (
        <group>
          {/* Warm light-wood apron body + ivory tabletop (top surface at y = 0.78m) */}
          <RBox p={[0, 0.68, 0]} s={[1.22, 0.14, 0.64]} r={0.022} c={S.wood} rough={0.82} />
          <RBox p={[0, 0.76, 0]} s={[1.26, 0.04, 0.66]} r={0.016} c={S.ivory} rough={0.86} />
          {/* Two pastel-pink front drawers with round wooden knobs */}
          {[-0.31, 0.31].map((dx) => (
            <group key={dx}>
              <RBox p={[dx, 0.68, 0.322]} s={[0.52, 0.095, 0.022]} r={0.008} c={S.pink} rough={0.88} />
              <mesh position={[dx, 0.68, 0.344]} castShadow>
                <sphereGeometry args={[0.02, 12, 12]} />
                <Mat color={S.wood} rough={0.75} />
              </mesh>
            </group>
          ))}
          {/* 4 tapered wooden legs with ivory floor glides */}
          {([[-0.55, -0.25], [0.55, -0.25], [-0.55, 0.25], [0.55, 0.25]] as [number, number][]).map(([x, z], i) => (
            <group key={i} position={[x, 0, z]}>
              <mesh position={[0, 0.31, 0]} castShadow>
                <cylinderGeometry args={[0.038, 0.026, 0.62, 14]} />
                <Mat color={S.wood} rough={0.78} />
              </mesh>
              <mesh position={[0, 0.012, 0]}>
                <cylinderGeometry args={[0.027, 0.028, 0.024, 12]} />
                <Mat color={S.ivory} rough={0.85} />
              </mesh>
            </group>
          ))}
          {/* Round mirror stand & wooden-framed vanity mirror in reserved area [0, -0.18] */}
          <RBox p={[0, 0.83, -0.19]} s={[0.52, 0.10, 0.10]} r={0.02} c={S.wood} rough={0.8} />
          <RBox p={[-0.18, 0.92, -0.19]} s={[0.045, 0.14, 0.05]} r={0.012} c={S.wood} rough={0.8} />
          <RBox p={[0.18, 0.92, -0.19]} s={[0.045, 0.14, 0.05]} r={0.012} c={S.wood} rough={0.8} />
          <mesh position={[0, 1.22, -0.18]} rotation={[Math.PI / 2, 0, 0]} castShadow>
            <cylinderGeometry args={[0.33, 0.33, 0.048, 32]} />
            <Mat color={S.wood} rough={0.78} />
          </mesh>
          <mesh position={[0, 1.22, -0.165]}>
            <torusGeometry args={[0.295, 0.014, 12, 32]} />
            <Mat color={S.cream} rough={0.85} />
          </mesh>
          <mesh position={[0, 1.22, -0.154]}>
            <circleGeometry args={[0.285, 32]} />
            <meshStandardMaterial color="#D4E4F0" metalness={0.35} roughness={0.14} />
          </mesh>
          <RBox p={[-0.08, 1.26, -0.151]} s={[0.035, 0.22, 0.003]} r={0.001} rot={[0, 0, -0.4]} c={S.ivory} rough={0.3} cast={false} receive={false} />
          {/* Small cosmetic organizer tray + perfume & cream jars on left rear */}
          <RBox p={[-0.41, 0.788, -0.14]} s={[0.26, 0.016, 0.16]} r={0.006} c={S.cream} rough={0.88} />
          {/* Lavender perfume bottle with gold/wood atomizer */}
          <RBox p={[-0.46, 0.84, -0.15]} s={[0.065, 0.088, 0.048]} r={0.014} c={S.lavender} rough={0.75} />
          <mesh position={[-0.46, 0.896, -0.15]} castShadow>
            <cylinderGeometry args={[0.014, 0.016, 0.024, 12]} />
            <Mat color={S.wood} rough={0.7} />
          </mesh>
          <mesh position={[-0.44, 0.898, -0.15]}>
            <sphereGeometry args={[0.014, 10, 10]} />
            <Mat color={S.pink} rough={0.85} />
          </mesh>
          {/* Pastel-pink round cream jar with ivory lid */}
          <mesh position={[-0.36, 0.818, -0.12]} castShadow>
            <cylinderGeometry args={[0.036, 0.034, 0.044, 16]} />
            <Mat color={S.pink} rough={0.82} />
          </mesh>
          <mesh position={[-0.36, 0.845, -0.12]}>
            <cylinderGeometry args={[0.038, 0.038, 0.014, 16]} />
            <Mat color={S.ivory} rough={0.85} />
          </mesh>
          {/* Tall sage-green lotion bottle */}
          <mesh position={[-0.38, 0.845, -0.18]} castShadow>
            <cylinderGeometry args={[0.022, 0.025, 0.095, 14]} />
            <Mat color={S.sage} rough={0.82} />
          </mesh>
          <mesh position={[-0.38, 0.90, -0.18]}>
            <cylinderGeometry args={[0.012, 0.012, 0.018, 10]} />
            <Mat color={S.ivory} rough={0.85} />
          </mesh>
        </group>
      );
    case "indoortree": {
      // #14 실내 장식 나무 (180클로버) — footprint 1.1 x 1.1, tall statement tree with seasonal theme readiness
      if (useLegacyLook) {
        const foliageMain =
          themeId === "spring" ? "#ffb7c5" :
            themeId === "autumn" ? "#e06d44" :
              themeId === "winter" ? "#7aa38f" :
                P.leaf;
        const foliageSub =
          themeId === "spring" ? "#ffd6e0" :
            themeId === "autumn" ? "#f2a65a" :
              themeId === "winter" ? "#ffffff" :
                "#76c482";
        return (
          <group>
            <mesh position={[0, 0.28, 0]} castShadow receiveShadow>
              <cylinderGeometry args={[0.36, 0.28, 0.56, 24]} />
              <Mat color={P.wood} />
            </mesh>
            <mesh position={[0, 0.55, 0]}>
              <cylinderGeometry args={[0.33, 0.33, 0.03, 20]} />
              <Mat color="#6e5039" rough={0.95} />
            </mesh>
            <mesh position={[0, 1.05, 0]} castShadow>
              <cylinderGeometry args={[0.065, 0.1, 1.1, 14]} />
              <Mat color="#8b5e3c" rough={0.9} />
            </mesh>
            <mesh position={[-0.14, 1.32, 0.06]} rotation={[0.2, 0, 0.5]} castShadow>
              <cylinderGeometry args={[0.035, 0.05, 0.45, 10]} />
              <Mat color="#8b5e3c" rough={0.9} />
            </mesh>
            <mesh position={[0.16, 1.38, -0.05]} rotation={[-0.2, 0, -0.45]} castShadow>
              <cylinderGeometry args={[0.035, 0.05, 0.45, 10]} />
              <Mat color="#8b5e3c" rough={0.9} />
            </mesh>
            {([
              [0, 1.72, 0, 0.42, foliageMain],
              [-0.28, 1.52, 0.14, 0.33, foliageSub],
              [0.28, 1.56, -0.1, 0.34, foliageMain],
              [0.14, 1.48, 0.24, 0.29, foliageSub],
              [-0.16, 1.58, -0.22, 0.3, foliageMain],
            ] as [number, number, number, number, string][]).map(([x, y, z, r, col], i) => (
              <mesh key={i} position={[x, y, z]} castShadow>
                <sphereGeometry args={[r, 18, 14]} />
                <Mat color={col} rough={0.85} />
              </mesh>
            ))}
          </group>
        );
      }
      const canopyPrimary =
        themeId === "spring" ? "#F4C5CC" :
          themeId === "autumn" ? "#E28B6B" :
            themeId === "winter" ? "#9BB8A8" :
              S.sage;
      const canopySecondary =
        themeId === "spring" ? "#FBE0E4" :
          themeId === "autumn" ? "#EAB676" :
            themeId === "winter" ? "#FFF5E6" :
              "#CEE0C4";
      const canopyDeep =
        themeId === "spring" ? "#E5AEBB" :
          themeId === "autumn" ? "#C97254" :
            themeId === "winter" ? "#7F9E8E" :
              S.sageDeep;
      return (
        <group>
          {/* Warm wooden planter saucer stand */}
          <mesh position={[0, 0.035, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.34, 0.36, 0.07, 24]} />
            <Mat color={S.wood} rough={0.8} />
          </mesh>
          {/* Large rounded cream-ivory ceramic planter pot (top cap ends at y = 0.530 to avoid Z-fighting with soil) */}
          <mesh position={[0, 0.30, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.345, 0.27, 0.46, 28]} />
            <Mat color={S.ivory} rough={0.84} />
          </mesh>
          {/* Soft cream planter band (open-ended sleeve outside pot wall) + rolled upper rim */}
          <mesh position={[0, 0.31, 0]}>
            <cylinderGeometry args={[0.326, 0.306, 0.12, 28, 1, true]} />
            <meshStandardMaterial color={S.cream} roughness={0.86} side={THREE.DoubleSide} />
          </mesh>
          <mesh position={[0, 0.548, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
            <torusGeometry args={[0.335, 0.026, 14, 32]} />
            <Mat color={S.ivory} rough={0.82} />
          </mesh>
          {/* Flat, natural matte brown soil bed (bottom at y = 0.531, top at y = 0.549 — zero coplanar Z-fighting) */}
          <mesh position={[0, 0.54, 0]} receiveShadow>
            <cylinderGeometry args={[0.322, 0.322, 0.018, 28]} />
            <Mat color="#7E6045" rough={0.98} />
          </mesh>
          {/* Main warm-wood tree trunk (from soil center up into central canopy) */}
          <mesh position={[0, 1.07, 0]} castShadow>
            <cylinderGeometry args={[0.056, 0.092, 1.08, 16]} />
            <Mat color={S.woodEdge} rough={0.86} />
          </mesh>
          {/* Branches pivoted at trunk centerline [0, y_fork, 0] and terminating inside foliage clusters */}
          <group position={[0, 1.25, 0]} rotation={[0.32, 0, 0.62]}>
            <mesh position={[0, 0.19, 0]} castShadow>
              <cylinderGeometry args={[0.028, 0.044, 0.38, 12]} />
              <Mat color={S.woodEdge} rough={0.86} />
            </mesh>
          </group>
          <group position={[0, 1.28, 0]} rotation={[-0.24, 0, -0.62]}>
            <mesh position={[0, 0.19, 0]} castShadow>
              <cylinderGeometry args={[0.028, 0.044, 0.38, 12]} />
              <Mat color={S.woodEdge} rough={0.86} />
            </mesh>
          </group>
          <group position={[0, 1.26, 0]} rotation={[0.58, 0, -0.34]}>
            <mesh position={[0, 0.15, 0]} castShadow>
              <cylinderGeometry args={[0.025, 0.038, 0.30, 12]} />
              <Mat color={S.woodEdge} rough={0.86} />
            </mesh>
          </group>
          {/* Multi-layered sage-green foliage canopy (soft rounded cloud domes) */}
          {([
            [0, 1.82, 0, 0.38, canopyPrimary],
            [-0.27, 1.56, 0.14, 0.31, canopySecondary],
            [0.28, 1.60, -0.10, 0.32, canopyPrimary],
            [0.15, 1.50, 0.25, 0.28, canopyDeep],
            [-0.18, 1.62, -0.22, 0.29, canopyDeep],
            [-0.08, 1.44, 0.24, 0.24, canopyPrimary],
            [0.20, 1.72, 0.12, 0.25, canopySecondary],
          ] as [number, number, number, number, string][]).map(([x, y, z, r, col], i) => (
            <mesh key={i} position={[x, y, z]} scale={[1.06, 0.88, 1.06]} castShadow receiveShadow>
              <sphereGeometry args={[r, 20, 16]} />
              <Mat color={col} rough={0.88} />
            </mesh>
          ))}
        </group>
      );
    }
    case "tvstand":
      // #15 TV장 일체형 TV (180클로버) — footprint 1.8 x 0.65, surface height = 0.52, retro TV in center [0,0]
      if (useLegacyLook) {
        return (
          <group>
            <Box p={[0, 0.28, 0]} s={[1.76, 0.44, 0.6]} c={P.wood} />
            <Box p={[-0.56, 0.28, 0.305]} s={[0.52, 0.34, 0.02]} c={P.paper} />
            <Box p={[0.56, 0.28, 0.305]} s={[0.52, 0.34, 0.02]} c={P.paper} />
            <Box p={[0, 0.22, 0.05]} s={[0.52, 0.04, 0.5]} c={P.paper} />
            {[-0.78, 0.78].map((x) => (
              <Box key={x} p={[x, 0.03, 0]} s={[0.08, 0.06, 0.52]} c={P.wood} />
            ))}
            <Box p={[0, 0.55, -0.02]} s={[0.42, 0.04, 0.24]} c={P.metal} />
            <Box p={[0, 0.62, -0.02]} s={[0.08, 0.14, 0.06]} c={P.metal} />
            <Box p={[0, 0.98, -0.02]} s={[1.16, 0.68, 0.06]} c={P.metal} r={0.4} />
            <Box p={[0, 0.98, 0.015]} s={[1.08, 0.6, 0.01]} c="#2b3340" r={0.2} />
            <mesh position={[-0.22, 1.04, 0.022]}><circleGeometry args={[0.08, 20]} /><meshBasicMaterial color={P.accent} transparent opacity={0.35} /></mesh>
          </group>
        );
      }
      return (
        <group>
          {/* Wide light-wood cabinet top surface at y = 0.52m */}
          <RBox p={[0, 0.495, 0]} s={[1.76, 0.05, 0.62]} r={0.018} c={S.wood} rough={0.8} />
          {/* Main cabinet body */}
          <RBox p={[0, 0.285, -0.01]} s={[1.72, 0.38, 0.58]} r={0.022} c={S.wood} rough={0.82} />
          {/* Center open media shelf */}
          <RBox p={[0, 0.285, 0.02]} s={[0.54, 0.29, 0.52]} r={0.012} c={S.cream} rough={0.9} />
          <RBox p={[0, 0.285, 0.03]} s={[0.50, 0.026, 0.48]} r={0.008} c={S.wood} rough={0.82} />
          {/* Small pastel media player & mini books inside center shelf */}
          <RBox p={[0, 0.32, 0.06]} s={[0.34, 0.045, 0.24]} r={0.01} c={S.ivory} rough={0.85} />
          <RBox p={[-0.12, 0.18, 0.08]} s={[0.18, 0.04, 0.22]} r={0.008} c={S.pink} rough={0.88} />
          <RBox p={[0.11, 0.18, 0.08]} s={[0.16, 0.04, 0.22]} r={0.008} c={S.blue} rough={0.88} />
          {/* Left and right cabinet doors with ivory panels & round wooden knobs */}
          {[-0.57, 0.57].map((dx, i) => (
            <group key={dx}>
              <RBox p={[dx, 0.285, 0.285]} s={[0.52, 0.30, 0.024]} r={0.01} c={S.ivory} rough={0.88} />
              <RBox p={[dx, 0.285, 0.298]} s={[0.45, 0.23, 0.008]} r={0.005} c={S.cream} rough={0.9} cast={false} receive={false} />
              <mesh position={[i === 0 ? dx + 0.18 : dx - 0.18, 0.285, 0.312]} castShadow>
                <sphereGeometry args={[0.022, 12, 12]} />
                <Mat color={S.wood} rough={0.75} />
              </mesh>
            </group>
          ))}
          {/* 4 short rounded wooden legs */}
          {([[-0.76, -0.22], [0.76, -0.22], [-0.76, 0.22], [0.76, 0.22]] as [number, number][]).map(([x, z], i) => (
            <mesh key={i} position={[x, 0.05, z]} castShadow>
              <cylinderGeometry args={[0.034, 0.025, 0.10, 12]} />
              <Mat color={S.wood} rough={0.78} />
            </mesh>
          ))}
          {/* Integrated Retro TV in center reserved area (width <= 0.92, depth <= 0.30) */}
          {/* Short wooden TV feet */}
          {[-0.34, 0.34].map((tx) => (
            <RBox key={tx} p={[tx, 0.535, -0.01]} s={[0.10, 0.03, 0.22]} r={0.008} c={S.woodEdge} rough={0.8} />
          ))}
          {/* Rounded ivory retro TV outer housing */}
          <RBox p={[0, 0.80, -0.01]} s={[0.92, 0.52, 0.28]} r={0.045} c={S.ivory} rough={0.85} />
          {/* Warm pastel-pink front bezel frame */}
          <RBox p={[0, 0.80, 0.125]} s={[0.84, 0.45, 0.024]} r={0.03} c={S.pink} rough={0.86} />
          {/* Cream inner screen surround (shifted left to leave right control panel) */}
          <RBox p={[-0.09, 0.80, 0.136]} s={[0.60, 0.39, 0.016]} r={0.024} c={S.cream} rough={0.88} />
          {/* Dark slate-blue rounded retro CRT screen + soft reflection highlight */}
          <RBox p={[-0.09, 0.80, 0.144]} s={[0.54, 0.34, 0.014]} r={0.022} c="#3E4C5E" rough={0.28} />
          <mesh position={[-0.24, 0.88, 0.153]}>
            <circleGeometry args={[0.045, 18]} />
            <Mat color={S.blue} rough={0.3} />
          </mesh>
          <mesh position={[-0.17, 0.92, 0.153]}>
            <circleGeometry args={[0.02, 14]} />
            <Mat color={S.ivory} rough={0.3} />
          </mesh>
          {/* Right-side control panel: 2 rotary channel/volume dials, power button & speaker grille slots */}
          <RBox p={[0.30, 0.80, 0.136]} s={[0.16, 0.38, 0.014]} r={0.012} c={S.ivory} rough={0.88} />
          {[0.90, 0.80].map((dy, idx) => (
            <group key={dy} position={[0.30, dy, 0.148]}>
              <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
                <cylinderGeometry args={[0.032, 0.035, 0.022, 18]} />
                <Mat color={S.wood} rough={0.75} />
              </mesh>
              <RBox p={[0, 0, 0.012]} s={[0.01, 0.042, 0.008]} r={0.002} rot={[0, 0, idx === 0 ? 0.4 : -0.5]} c={S.ivory} rough={0.85} />
            </group>
          ))}
          {/* Small pastel push buttons */}
          {[-0.035, 0, 0.035].map((bx, i) => (
            <RBox
              key={i}
              p={[0.30 + bx, 0.72, 0.146]}
              s={[0.022, 0.018, 0.014]}
              r={0.004}
              c={i === 0 ? S.sage : i === 1 ? S.pink : S.blue}
              rough={0.85}
            />
          ))}
          {/* Speaker grille slots */}
          {[0.67, 0.65, 0.63].map((gy) => (
            <RBox key={gy} p={[0.30, gy, 0.145]} s={[0.11, 0.008, 0.008]} r={0.002} c={S.woodEdge} rough={0.85} cast={false} />
          ))}
          {/* Retro rabbit-ear antenna base & V-shaped antennas with pastel ball tips */}
          <mesh position={[0, 1.07, -0.02]} castShadow>
            <cylinderGeometry args={[0.045, 0.055, 0.03, 16]} />
            <Mat color={S.wood} rough={0.78} />
          </mesh>
          <group position={[-0.08, 1.19, -0.02]} rotation={[0, 0, 0.42]}>
            <mesh castShadow>
              <cylinderGeometry args={[0.006, 0.008, 0.26, 10]} />
              <Mat color={S.woodEdge} rough={0.6} />
            </mesh>
            <mesh position={[0, 0.135, 0]}>
              <sphereGeometry args={[0.018, 12, 12]} />
              <Mat color={S.pink} rough={0.8} />
            </mesh>
          </group>
          <group position={[0.08, 1.19, -0.02]} rotation={[0, 0, -0.42]}>
            <mesh castShadow>
              <cylinderGeometry args={[0.006, 0.008, 0.26, 10]} />
              <Mat color={S.woodEdge} rough={0.6} />
            </mesh>
            <mesh position={[0, 0.135, 0]}>
              <sphereGeometry args={[0.018, 12, 12]} />
              <Mat color={S.pink} rough={0.8} />
            </mesh>
          </group>
        </group>
      );
    case "cushion":
      // #16 침대·소파용 쿠션 (50클로버) — footprint 0.42 x 0.42, snaps onto bed (y=0.63) or sofa (y=0.50)
      if (useLegacyLook) {
        return (
          <group>
            <mesh position={[0, 0.11, 0]} scale={[1.05, 0.55, 0.95]} castShadow>
              <sphereGeometry args={[0.21, 20, 16]} />
              <Mat color={P.light} rough={0.92} />
            </mesh>
            <mesh position={[0, 0.18, 0]}>
              <sphereGeometry args={[0.032, 12, 12]} />
              <Mat color={P.detail} rough={0.85} />
            </mesh>
            {([[-0.16, -0.14], [0.16, -0.14], [-0.16, 0.14], [0.16, 0.14]] as [number, number][]).map(([x, z], i) => (
              <mesh key={i} position={[x, 0.1, z]}>
                <sphereGeometry args={[0.028, 10, 10]} />
                <Mat color={P.detail} rough={0.9} />
              </mesh>
            ))}
          </group>
        );
      }
      return (
        <group>
          {/* Rounded square pastel-pink cushion body (bottom flush at y = 0) */}
          <RBox p={[0, 0.075, 0]} s={[0.37, 0.15, 0.35]} r={0.055} c={S.pink} rough={0.91} />
          {/* Soft plump upper dome for extra volume */}
          <RBox p={[0, 0.115, 0]} s={[0.29, 0.09, 0.27]} r={0.04} c={S.pink} rough={0.9} />
          {/* Cream-ivory perimeter piping trim */}
          <RBox p={[0, 0.075, 0.172]} s={[0.33, 0.022, 0.022]} r={0.008} c={S.ivory} rough={0.88} cast={false} />
          <RBox p={[0, 0.075, -0.172]} s={[0.33, 0.022, 0.022]} r={0.008} c={S.ivory} rough={0.88} cast={false} />
          <RBox p={[-0.182, 0.075, 0]} s={[0.022, 0.022, 0.31]} r={0.008} c={S.ivory} rough={0.88} cast={false} />
          <RBox p={[0.182, 0.075, 0]} s={[0.022, 0.022, 0.31]} r={0.008} c={S.ivory} rough={0.88} cast={false} />
          {/* Center tuft button & corner pom-pom accents */}
          <mesh position={[0, 0.162, 0]}>
            <sphereGeometry args={[0.024, 12, 12]} />
            <Mat color={S.ivory} rough={0.86} />
          </mesh>
          {([[-0.17, -0.16], [0.17, -0.16], [-0.17, 0.16], [0.17, 0.16]] as [number, number][]).map(([x, z], i) => (
            <mesh key={i} position={[x, 0.075, z]}>
              <sphereGeometry args={[0.022, 10, 10]} />
              <Mat color={S.ivory} rough={0.88} />
            </mesh>
          ))}
        </group>
      );
    case "beanbag":
      return (
        <SculptedBeanbag
          color={FB.light}
          seamColor="#e0b266"
          tagColor={STARTER_PALETTE.ivory}
          scale={[1.02, 1.05, 1.02]}
        />
      );
    case "cauldron":
      // B cauldron: open metal bowl, glowing brew, rising sparkles + green glow
      return (
        <group>
          <mesh position={[0, 0.4, 0]} castShadow>
            <sphereGeometry args={[0.45, 24, 24, 0, Math.PI * 2, Math.PI * 0.25, Math.PI * 0.75]} />
            <meshStandardMaterial color={FW.metal} metalness={0.5} roughness={0.4} side={THREE.DoubleSide} />
          </mesh>
          <mesh position={[0, 0.72, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <circleGeometry args={[0.32, 24]} />
            <meshStandardMaterial color={FW.leaf} emissive={FW.leaf} emissiveIntensity={1.2} />
          </mesh>
          <Sparkles count={15} scale={[0.6, 1, 0.6]} position={[0, 1.1, 0]} size={4} color={FW.leaf} />
          <pointLight position={[0, 1, 0]} intensity={2} distance={3} color={FW.leaf} />
        </group>
      );
    case "broom":
      return (
        <group rotation={[0, 0, 0.2]}>
          <mesh position={[0, 0.85, 0]}><cylinderGeometry args={[0.03, 0.03, 1.5, 10]} /><Mat color={FW.wood} /></mesh>
          <mesh position={[0, 0.2, 0]}>
            <coneGeometry args={[0.18, 0.4, 12]} />
            <Mat color={FW.light} rough={0.95} />
          </mesh>
        </group>
      );
    case "crystal":
      return <CrystalBall />;
    case "pumpkin":
      return (
        <mesh position={[0, 0.25, 0]} scale={[1, 0.8, 1]} castShadow>
          <sphereGeometry args={[0.3, 16, 12]} />
          <meshStandardMaterial color="#ffb26b" emissive="#ff9a3c" emissiveIntensity={0.15} />
        </mesh>
      );
    case "canopy":
      return (
        <group>
          <FurnitureModel id="bed" />
          {([[-0.75, -1.1], [0.75, -1.1], [-0.75, 1.1], [0.75, 1.1]] as [number, number][]).map(([x, z], i) => (
            <Box key={i} p={[x, 1.2, z]} s={[0.07, 2.4, 0.07]} c={FB.paper} />
          ))}
          <mesh position={[0, 2.45, 0]}>
            <boxGeometry args={[1.7, 0.08, 2.4]} />
            <meshStandardMaterial color={FB.fabric} transparent opacity={0.85} />
          </mesh>
        </group>
      );
    case "mirror":
      return (
        <group>
          <Box p={[0, 0.4, 0]} s={[0.7, 0.8, 0.35]} c={FB.paper} />
          <mesh position={[0, 1.25, -0.1]} scale={[1, 1.3, 1]}>
            <torusGeometry args={[0.3, 0.05, 12, 32]} />
            <Mat color={FB.light} rough={0.3} />
          </mesh>
          <mesh position={[0, 1.25, -0.11]} scale={[1, 1.3, 1]}>
            <circleGeometry args={[0.3, 32]} />
            <meshStandardMaterial color={FB.accent} metalness={0.9} roughness={0.08} />
          </mesh>
        </group>
      );
    case "heartchair":
      return (
        <group>
          <Box p={[0, 0.35, 0]} s={[0.7, 0.15, 0.7]} c={FB.fabric} r={0.9} />
          {([[-0.28, -0.28], [0.28, -0.28], [-0.28, 0.28], [0.28, 0.28]] as [number, number][]).map(([x, z], i) => (
            <Box key={i} p={[x, 0.15, z]} s={[0.06, 0.3, 0.06]} c={FB.wood} />
          ))}
          <mesh position={[-0.13, 0.85, -0.3]}><sphereGeometry args={[0.2, 16, 16]} /><Mat color={FB.detail} /></mesh>
          <mesh position={[0.13, 0.85, -0.3]}><sphereGeometry args={[0.2, 16, 16]} /><Mat color={FB.detail} /></mesh>
          <mesh position={[0, 0.65, -0.3]} rotation={[0, 0, Math.PI / 4]}><boxGeometry args={[0.3, 0.3, 0.2]} /><Mat color={FB.detail} /></mesh>
        </group>
      );
    case "cake":
      return (
        <group>
          <Box p={[0, 0.3, 0]} s={[0.06, 0.6, 0.06]} c={FB.paper} />
          <mesh position={[0, 0.65, 0]}><cylinderGeometry args={[0.22, 0.22, 0.2, 24]} /><Mat color={FB.fabric} /></mesh>
          <mesh position={[0, 0.8, 0]}><sphereGeometry args={[0.06, 12, 12]} /><Mat color={FB.detail} /></mesh>
        </group>
      );
    case "tree":
      return (
        <group>
          <Box p={[0, 0.15, 0]} s={[0.2, 0.3, 0.2]} c={FB.wood} />
          {[0.6, 1.1, 1.55].map((y, i) => (
            <mesh key={i} position={[0, y, 0]} castShadow>
              <coneGeometry args={[0.6 - i * 0.15, 0.7, 20]} />
              <Mat color={FB.leaf} />
            </mesh>
          ))}
          <mesh position={[0, 2.0, 0]}><octahedronGeometry args={[0.14]} /><meshStandardMaterial color={FB.light} emissive={FB.light} emissiveIntensity={0.6} /></mesh>
          {[[0.3, 0.6, 0.3], [-0.25, 1.0, 0.25], [0.15, 1.4, -0.2], [-0.3, 0.55, -0.2]].map((p, i) => (
            <mesh key={i} position={p as [number, number, number]}><sphereGeometry args={[0.06, 10, 10]} /><Mat color={[FB.detail, FB.accent, FB.light, FB.fabric][i]!} /></mesh>
          ))}
        </group>
      );
    case "gift":
      return (
        <group>
          <Box p={[0, 0.22, 0]} s={[0.45, 0.45, 0.45]} c={FB.detail} />
          <Box p={[0, 0.22, 0]} s={[0.47, 0.47, 0.1]} c={FB.paper} />
          <Box p={[0, 0.22, 0]} s={[0.1, 0.47, 0.47]} c={FB.paper} />
        </group>
      );
    case "snowman":
      return (
        <group>
          <mesh position={[0, 0.3, 0]} castShadow><sphereGeometry args={[0.32, 20, 20]} /><Mat color={FB.paper} /></mesh>
          <mesh position={[0, 0.78, 0]} castShadow><sphereGeometry args={[0.22, 20, 20]} /><Mat color={FB.paper} /></mesh>
          <mesh position={[0, 0.78, 0.22]} rotation={[Math.PI / 2, 0, 0]}><coneGeometry args={[0.04, 0.15, 8]} /><Mat color="#ffa36b" /></mesh>
          <mesh position={[0, 0.6, 0]}><torusGeometry args={[0.2, 0.05, 8, 20]} /><Mat color={FB.detail} rough={0.95} /></mesh>
        </group>
      );
    case "acornsquirrel": {
      // round baby squirrel hugging an acorn; faces +z, ~0.36 tall, no base
      const fur = "#c98f5f", belly = "#fbe8cc", dark = "#5a3d2b";
      const Ball = ({ p, r, c, sc = [1, 1, 1] }: { p: [number, number, number]; r: number; c: string; sc?: [number, number, number] }) => (
        <mesh position={p} scale={sc} castShadow><sphereGeometry args={[r, 14, 12]} /><Mat color={c} rough={0.95} /></mesh>
      );
      const tail = squirrelTail();
      return (
        <group>
          {/* tail: one continuous C-curve rising behind the body, curling inward */}
          <mesh geometry={tail.geo} castShadow><Mat color="#d49c6a" rough={0.95} /></mesh>
          <Ball p={tail.end} r={0.034} c="#d49c6a" />
          {/* body */}
          <Ball p={[0, 0.085, 0]} r={0.08} c={fur} sc={[1, 1.05, 0.95]} />
          <Ball p={[0, 0.08, 0.04]} r={0.056} c={belly} sc={[1, 1.1, 0.7]} />
          {/* feet */}
          <Ball p={[-0.045, 0.015, 0.06]} r={0.025} c={fur} sc={[1, 0.6, 1.4]} />
          <Ball p={[0.045, 0.015, 0.06]} r={0.025} c={fur} sc={[1, 0.6, 1.4]} />
          {/* big round head */}
          <Ball p={[0, 0.235, 0.01]} r={0.095} c={fur} sc={[1.12, 1, 1]} />
          {/* cream cheeks + muzzle, slightly puffed */}
          {[-1, 1].map((sd) => <Ball key={`k${sd}`} p={[sd * 0.042, 0.212, 0.068]} r={0.042} c={belly} sc={[1.1, 0.9, 0.75]} />)}
          <Ball p={[0, 0.205, 0.08]} r={0.03} c={belly} sc={[1.2, 0.8, 0.7]} />
          {/* eyes: big black ovals */}
          {[-1, 1].map((sd) => <Ball key={`e${sd}`} p={[sd * 0.04, 0.252, 0.088]} r={0.016} c="#2a1e18" sc={[0.8, 1.2, 0.5]} />)}
          {/* nose + ω mouth */}
          <Ball p={[0, 0.222, 0.103]} r={0.009} c={dark} sc={[1.2, 0.8, 0.8]} />
          {[-1, 1].map((sd) => (
            <mesh key={`m${sd}`} position={[sd * 0.008, 0.212, 0.1]} rotation={[0, 0, Math.PI]}>
              <torusGeometry args={[0.008, 0.0022, 6, 12, Math.PI]} /><Mat color={dark} />
            </mesh>
          ))}
          {/* blush */}
          {[-1, 1].map((sd) => <Ball key={`c${sd}`} p={[sd * 0.068, 0.214, 0.075]} r={0.014} c="#ffbcc6" sc={[1, 0.7, 0.5]} />)}
          {/* three short forehead stripes */}
          {[-0.022, 0, 0.022].map((x) => (
            <mesh key={`s${x}`} position={[x, 0.305, 0.06]} rotation={[-0.75, 0, 0]}>
              <boxGeometry args={[0.011, 0.034, 0.008]} /><Mat color="#9a6440" rough={0.95} />
            </mesh>
          ))}
          {/* small round ears */}
          {[-1, 1].map((sd) => (
            <group key={`r${sd}`} position={[sd * 0.062, 0.315, 0]}>
              <Ball p={[0, 0, 0]} r={0.028} c={fur} sc={[1, 1, 0.55]} />
              <Ball p={[0, 0, 0.011]} r={0.017} c="#f7cfb2" sc={[1, 1, 0.4]} />
            </group>
          ))}
          {/* acorn hugged with both paws */}
          <group position={[0, 0.1, 0.1]}>
            <Ball p={[0, -0.01, 0]} r={0.034} c="#c48a52" sc={[1, 1.15, 1]} />
            <Ball p={[0, 0.022, 0]} r={0.036} c="#7d5a3c" sc={[1, 0.55, 1]} />
            <mesh position={[0, 0.046, 0]}><cylinderGeometry args={[0.004, 0.005, 0.018, 5]} /><Mat color="#6b4a32" /></mesh>
          </group>
          <Ball p={[-0.04, 0.105, 0.105]} r={0.02} c={fur} sc={[1, 1.4, 1]} />
          <Ball p={[0.04, 0.105, 0.105]} r={0.02} c={fur} sc={[1, 1.4, 1]} />
        </group>
      );
    }
    case "fireplace":
      return (
        <group>
          <Box p={[0, 0.65, 0]} s={[1.8, 1.3, 0.6]} c={FB.paper} />
          <Box p={[0, 1.35, 0.05]} s={[2, 0.12, 0.7]} c={FB.wood} />
          <Box p={[0, 0.45, 0.21]} s={[0.9, 0.7, 0.2]} c={FB.metal} />
          <mesh position={[0, 0.4, 0.3]}><coneGeometry args={[0.2, 0.4, 10]} /><meshStandardMaterial color="#ffb26b" emissive="#ff8a3c" emissiveIntensity={0.9} /></mesh>
          <pointLight position={[0, 0.5, 0.6]} intensity={1.5} distance={3} color="#ffb26b" />
        </group>
      );
    case "trampoline":
      return (
        <group>
          {[0, 1, 2, 3, 4, 5].map((i) => {
            const a = (i * Math.PI) / 3;
            return (
              <mesh key={i} position={[Math.cos(a) * 0.62, 0.14, Math.sin(a) * 0.62]} castShadow>
                <cylinderGeometry args={[0.03, 0.03, 0.28, 10]} />
                <Mat color={FB.metal} />
              </mesh>
            );
          })}
          <mesh position={[0, 0.28, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
            <torusGeometry args={[0.64, 0.075, 14, 36]} />
            <Mat color={STARTER_PALETTE.blue} />
          </mesh>
          <mesh position={[0, 0.27, 0]} receiveShadow>
            <cylinderGeometry args={[0.58, 0.58, 0.04, 32]} />
            <Mat color="#3f4756" rough={0.9} />
          </mesh>
        </group>
      );
    case "rockinghorse":
    case "clawmachine":
    case "arcademachine":
    case "ballpit":
    case "photobooth":
    case "campingtent":
    case "boardgametable":
    case "popcorn":
    case "campfire":
    case "karaokebooth":
    case "guestboard":
    case "kotatsu":
    case "minipiano":
    case "turntable":
    case "sharedfireplace":
    case "bunnybeanbag":
    case "bearbeanbag":
    case "leafchair":
      return renderSharedShopFurniture(id);
    case "swing":
      return (
        <group>
          <Box p={[-0.62, 0.75, 0]} s={[0.1, 1.5, 0.85]} c={STARTER_PALETTE.wood} />
          <Box p={[0.62, 0.75, 0]} s={[0.1, 1.5, 0.85]} c={STARTER_PALETTE.wood} />
          <Box p={[0, 1.46, 0]} s={[1.38, 0.1, 0.12]} c={STARTER_PALETTE.woodTrim} />
          <Box p={[-0.28, 0.92, 0]} s={[0.025, 1.0, 0.025]} c={STARTER_PALETTE.ivory} />
          <Box p={[0.28, 0.92, 0]} s={[0.025, 1.0, 0.025]} c={STARTER_PALETTE.ivory} />
          <Box p={[0, 0.42, 0]} s={[0.66, 0.07, 0.34]} c={STARTER_PALETTE.pink} />
        </group>
      );
    case "sharedtv":
      return (
        <group>
          <Box p={[0, 0.26, 0]} s={[1.68, 0.48, 0.56]} c={STARTER_PALETTE.wood} />
          <Box p={[0, 0.54, 0]} s={[0.36, 0.1, 0.26]} c={FB.metal} />
          <Box p={[0, 0.96, 0]} s={[1.36, 0.76, 0.08]} c="#262936" r={0.3} />
          <Box p={[0, 0.96, 0.045]} s={[1.26, 0.66, 0.01]} c="#445270" r={0.2} />
        </group>
      );
    case "cottoncandy":
      return (
        <group>
          <Box p={[0, 0.38, 0]} s={[0.92, 0.76, 0.66]} c={STARTER_PALETTE.pink} />
          <mesh position={[0, 0.84, 0]} castShadow>
            <cylinderGeometry args={[0.32, 0.26, 0.16, 24]} />
            <Mat color={STARTER_PALETTE.ivory} />
          </mesh>
          <mesh position={[0, 1.04, 0]} castShadow>
            <sphereGeometry args={[0.2, 16, 16]} />
            <Mat color="#ffd6e6" />
          </mesh>
        </group>
      );
    case "minifountain":
      return (
        <group>
          <mesh position={[0, 0.18, 0]} castShadow>
            <cylinderGeometry args={[0.5, 0.44, 0.36, 24]} />
            <Mat color={STARTER_PALETTE.ivory} />
          </mesh>
          <mesh position={[0, 0.35, 0]}>
            <cylinderGeometry args={[0.42, 0.42, 0.04, 24]} />
            <Mat color={STARTER_PALETTE.blue} rough={0.2} />
          </mesh>
          <mesh position={[0, 0.52, 0]} castShadow>
            <cylinderGeometry args={[0.12, 0.16, 0.34, 16]} />
            <Mat color={STARTER_PALETTE.ivory} />
          </mesh>
          <mesh position={[0, 0.74, 0]}>
            <sphereGeometry args={[0.1, 14, 14]} />
            <Mat color="#9ad6f5" rough={0.15} />
          </mesh>
        </group>
      );
    case "balloonarch":
      return (
        <group>
          {[-0.6, -0.45, -0.25, 0, 0.25, 0.45, 0.6].map((x, i) => {
            const y = 0.35 + Math.cos((x / 0.65) * (Math.PI / 2)) * 0.95;
            return (
              <mesh key={i} position={[x, y, 0]} castShadow>
                <sphereGeometry args={[0.18, 16, 16]} />
                <Mat color={["#ffb7c5", "#ffe39a", "#bfe8f5", "#d9cdf3", "#b9e4d0"][i % 5]!} />
              </mesh>
            );
          })}
        </group>
      );
    default:
      return <Box p={[0, 0.25, 0]} s={[0.5, 0.5, 0.5]} c="#ddd" />;
  }
}

let tailCache: { geo: THREE.TubeGeometry; end: [number, number, number] } | null = null;
/** One continuous spiral tail in the y-z plane behind the squirrel (cached). */
function squirrelTail() {
  if (tailCache) return tailCache;
  const cy = 0.2, cz = -0.175;
  const pts: THREE.Vector3[] = [new THREE.Vector3(0, 0.05, -0.05), new THREE.Vector3(0, 0.06, -0.12)];
  const N = 28;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const a = -Math.PI / 2 - t * Math.PI * 1.75; // bottom -> back -> top -> front -> curl in
    const r = 0.13 - t * 0.085;
    pts.push(new THREE.Vector3(0, cy + r * Math.sin(a), cz + r * Math.cos(a)));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  const geo = new THREE.TubeGeometry(curve, 60, 0.036, 10, false);
  const e = pts[pts.length - 1]!;
  tailCache = { geo, end: [e.x, e.y, e.z] };
  return tailCache;
}

export { Character } from "./Character";
