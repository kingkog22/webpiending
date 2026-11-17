import { useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { Sparkles } from "@react-three/drei";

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

type M = { color: string; rough?: number | undefined };
const Mat = ({ color, rough = 0.7 }: M) => <meshStandardMaterial color={color} roughness={rough} />;

function Box({ p, s, c, r }: { p: [number, number, number]; s: [number, number, number]; c: string; r?: number | undefined }) {
  return (
    <mesh position={p} castShadow receiveShadow>
      <boxGeometry args={s} />
      <Mat color={c} rough={r} />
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
      {/* single thin cream finishing edge */}
      <mesh geometry={a.fringe} position={[0, 0.004, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <meshStandardMaterial color="#f5f1ea" roughness={1} />
      </mesh>
      <mesh geometry={a.top} position={[0, 0.007, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <meshStandardMaterial map={a.tex} roughness={1} metalness={0} />
      </mesh>
    </group>
  );
}

export function DiaryBook({ onClick }: { onClick?: (() => void) | undefined }) {
  const cover = useRef<THREE.Group>(null);
  const [hover, setHover] = useState(false);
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
      {/* back cover + pages (right half) */}
      <Box p={[0, 0.015, 0]} s={[0.5, 0.03, 0.66]} c="#c8323f" />
      <Box p={[0, 0.06, 0]} s={[0.46, 0.06, 0.62]} c="#fffaf0" />
      {/* lines on the right page */}
      {[-0.18, -0.06, 0.06, 0.18].map((z) => (
        <Box key={z} p={[0, 0.092, z]} s={[0.36, 0.004, 0.012]} c="#f3c9cf" />
      ))}
      {/* spine */}
      <Box p={[-0.25, 0.06, 0]} s={[0.03, 0.12, 0.66]} c="#b02a37" />
      {/* front cover, hinged at the spine mid-height so it rests exactly on the desk when open */}
      <group ref={cover} position={[-0.25, 0.06, 0]}>
        <Box p={[0.25, 0.045, 0]} s={[0.5, 0.03, 0.66]} c="#e0414f" />
        <Box p={[0.25, 0.065, 0]} s={[0.2, 0.01, 0.2]} c="#ffd76b" />
        <Box p={[0.24, 0.024, 0]} s={[0.46, 0.012, 0.62]} c="#fffaf0" />
      </group>
      {hover && (
        <mesh position={[0, 0.5, 0]}>
          <sphereGeometry args={[0.06, 12, 12]} />
          <meshBasicMaterial color="#ffd76b" />
        </mesh>
      )}
    </group>
  );
}

let faceTex: THREE.CanvasTexture | null = null;
function clockFace() {
  if (faceTex) return faceTex;
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  g.fillStyle = "#fffdf7";
  g.beginPath(); g.arc(128, 128, 128, 0, Math.PI * 2); g.fill();
  g.fillStyle = "#7a5f4c";
  g.font = "bold 30px 'Jua', 'Gaegu', sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  for (let n = 1; n <= 12; n++) {
    const a = (n / 12) * Math.PI * 2;
    g.fillText(String(n), 128 + Math.sin(a) * 98, 128 - Math.cos(a) * 98);
  }
  faceTex = new THREE.CanvasTexture(c);
  faceTex.colorSpace = THREE.SRGBColorSpace;
  return faceTex;
}

/** Wall clock showing the user's real local time (browser timezone). */
export function Clock() {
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
        <Mat color="#ffb3c1" />
      </mesh>
      <mesh position={[0, 0, 0.045]}>
        <circleGeometry args={[0.36, 48]} />
        <meshStandardMaterial map={clockFace()} roughness={0.8} />
      </mesh>
      <group ref={hour} position={[0, 0, 0.055]}>
        <mesh position={[0, 0.08, 0]}><boxGeometry args={[0.035, 0.17, 0.01]} /><meshStandardMaterial color="#5b4636" /></mesh>
      </group>
      <group ref={min} position={[0, 0, 0.062]}>
        <mesh position={[0, 0.12, 0]}><boxGeometry args={[0.022, 0.25, 0.01]} /><meshStandardMaterial color="#8a6f5a" /></mesh>
      </group>
      <group ref={sec} position={[0, 0, 0.069]}>
        <mesh position={[0, 0.1, 0]}><boxGeometry args={[0.007, 0.26, 0.004]} /><meshBasicMaterial color="#ff8fa3" transparent opacity={0.7} /></mesh>
      </group>
      <mesh position={[0, 0, 0.075]}><cylinderGeometry args={[0.022, 0.022, 0.01, 12]} /><meshStandardMaterial color="#ff8fa3" /></mesh>
    </group>
  );
}

/** Door on the left wall; the panel swings into the room on its hinge. */
export function Door({ onClick }: { onClick?: (() => void) | undefined }) {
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
      <Box p={[0, 1.05, 0]} s={[0.06, 2.1, 1.1]} c="#d9ad84" />
      <Box p={[0.035, 1.0, 0]} s={[0.02, 1.92, 0.92]} c="#6e5444" />
      {/* hinge on the -z edge, panel swings toward +x (into the room) */}
      <group ref={panel} position={[0.06, 0, -0.45]}>
        <Box p={[0.02, 1.0, 0.45]} s={[0.04, 1.9, 0.9]} c={hover ? "#f0cba5" : "#e8c29b"} />
        <Box p={[0.045, 1.4, 0.45]} s={[0.01, 0.6, 0.6]} c="#f3d3b0" />
        <Box p={[0.045, 0.6, 0.45]} s={[0.01, 0.6, 0.6]} c="#f3d3b0" />
        <mesh position={[0.08, 1.0, 0.77]}>
          <sphereGeometry args={[0.06, 16, 16]} />
          <Mat color="#ffd76b" rough={0.3} />
        </mesh>
      </group>
    </group>
  );
}

export function FurnitureModel({ id, themeId, onDiaryClick }: { id: string; themeId?: string | undefined; onDiaryClick?: (() => void) | undefined }) {
  const P = paletteForTheme(themeId);
  switch (id) {
    case "bed":
      // B bed (wood frame, paper mattress, fabric blanket, pillow) on A's heights: blanket top 0.63 = surface
      return (
        <group>
          <Box p={[0, 0.2, 0]} s={[1.6, 0.4, 2.4]} c={P.wood} />
          <Box p={[0, 0.5, 0.05]} s={[1.5, 0.22, 2.25]} c={P.paper} />
          <Box p={[0, 0.58, 0.4]} s={[1.52, 0.1, 1.5]} c={P.fabric} r={0.95} />
          <Box p={[0, 0.72, -0.8]} s={[1.0, 0.18, 0.42]} c={P.paper} r={0.95} />
          <Box p={[0, 0.6, -1.15]} s={[1.6, 1.2, 0.12]} c={P.wood} />
        </group>
      );
    case "desk":
      return (
        <group>
          <Box p={[0, 0.82, 0]} s={[2, 0.1, 0.95]} c={P.wood} />
          {([[-0.9, -0.38], [0.9, -0.38], [-0.9, 0.38], [0.9, 0.38]] as [number, number][]).map(([x, z], i) => (
            <mesh key={i} position={[x, 0.39, z]} castShadow><cylinderGeometry args={[0.05, 0.05, 0.78, 12]} /><Mat color={P.wood} /></mesh>
          ))}
          <group position={[0.3, 0.87, 0.05]} rotation={[0, 0.25, 0]}>
            <DiaryBook onClick={onDiaryClick} />
          </group>
          <mesh position={[0.82, 0.97, -0.3]} castShadow><cylinderGeometry args={[0.08, 0.08, 0.2, 16]} /><Mat color={P.accent} /></mesh>
        </group>
      );
    case "chair":
      // local +z = the side you sit facing; backrest at -z
      return (
        <group>
          <Box p={[0, 0.42, 0]} s={[0.52, 0.08, 0.5]} c={P.fabric} r={0.9} />
          {([[-0.21, -0.2], [0.21, -0.2], [-0.21, 0.2], [0.21, 0.2]] as [number, number][]).map(([x, z], i) => (
            <mesh key={i} position={[x, 0.19, z]} castShadow><cylinderGeometry args={[0.03, 0.03, 0.38, 10]} /><Mat color={P.wood} /></mesh>
          ))}
          <Box p={[0, 0.74, -0.23]} s={[0.5, 0.42, 0.06]} c={P.fabric} r={0.9} />
        </group>
      );
    case "bookshelf":
      // B bookshelf: solid wood case with 3 rows of 6 varied books in token colors (height 1.8 = surface)
      return (
        <group>
          <Box p={[0, 0.9, 0]} s={[1.4, 1.8, 0.55]} c={P.wood} />
          {[0.3, 0.85, 1.4].map((y, r) => (
            <group key={y}>
              {Array.from({ length: 6 }).map((_, i) => {
                const h = 0.38 - ((i + r) % 3) * 0.05;
                return <Box key={i} p={[-0.5 + i * 0.19, y + h / 2, 0.12]} s={[0.15, h, 0.32]} c={[P.detail, P.accent, P.light, P.leaf, P.fabric, P.paper][(i + r) % 6]!} />;
              })}
            </group>
          ))}
        </group>
      );
    case "wardrobe":
      return (
        <group>
          <Box p={[0, 1.1, 0]} s={[1.4, 2.2, 0.75]} c={P.wood} />
          <Box p={[-0.35, 1.1, 0.38]} s={[0.66, 2.0, 0.02]} c={P.paper} />
          <Box p={[0.35, 1.1, 0.38]} s={[0.66, 2.0, 0.02]} c={P.paper} />
          <Box p={[-0.06, 1.1, 0.4]} s={[0.04, 0.3, 0.04]} c={P.light} r={0.3} />
          <Box p={[0.06, 1.1, 0.4]} s={[0.04, 0.3, 0.04]} c={P.light} r={0.3} />
        </group>
      );
    case "rug":
      return <Rug />;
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
      // B floor-lamp look (metal base + pole + glowing open cone) at A's tabletop scale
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
    case "plant":
      // B plant: tapered wood pot with three round leaf clusters
      return (
        <group>
          <mesh position={[0, 0.2, 0]} castShadow><cylinderGeometry args={[0.22, 0.16, 0.4, 20]} /><Mat color={P.wood} /></mesh>
          {([[0, 0.66, 0], [0.15, 0.57, 0.08], [-0.12, 0.59, -0.08]] as [number, number, number][]).map((p, i) => (
            <mesh key={i} position={p} castShadow><sphereGeometry args={[0.23, 16, 12]} /><Mat color={P.leaf} /></mesh>
          ))}
        </group>
      );
    case "sofa":
      // B sofa: one fabric tone, seat + tall back + two full-height arms (seat height kept for sitting)
      return (
        <group>
          <Box p={[0, 0.25, 0]} s={[1.8, 0.5, 0.9]} c={P.fabric} r={0.95} />
          <Box p={[0, 0.7, -0.34]} s={[2, 0.6, 0.22]} c={P.fabric} r={0.95} />
          <Box p={[-0.89, 0.42, 0]} s={[0.22, 0.6, 0.9]} c={P.fabric} r={0.95} />
          <Box p={[0.89, 0.42, 0]} s={[0.22, 0.6, 0.9]} c={P.fabric} r={0.95} />
        </group>
      );
    case "roundtable":
      // Round wooden cafe table (surface height = 0.68)
      return (
        <group>
          <mesh position={[0, 0.65, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.52, 0.52, 0.06, 28]} />
            <Mat color={P.wood} />
          </mesh>
          <mesh position={[0, 0.681, 0]} receiveShadow>
            <cylinderGeometry args={[0.42, 0.42, 0.008, 28]} />
            <Mat color={P.paper} />
          </mesh>
          <mesh position={[0, 0.34, 0]} castShadow>
            <cylinderGeometry args={[0.06, 0.07, 0.62, 16]} />
            <Mat color={P.wood} />
          </mesh>
          <mesh position={[0, 0.03, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.32, 0.35, 0.06, 24]} />
            <Mat color={P.wood} />
          </mesh>
        </group>
      );
    case "sidetable":
      // Compact 2-tier bedside/sofa side table with a drawer (surface height = 0.58)
      return (
        <group>
          <Box p={[0, 0.46, 0]} s={[0.64, 0.24, 0.64]} c={P.wood} />
          <Box p={[0, 0.46, 0.325]} s={[0.52, 0.16, 0.02]} c={P.paper} />
          <mesh position={[0, 0.46, 0.35]}><sphereGeometry args={[0.025, 12, 12]} /><Mat color={P.light} rough={0.3} /></mesh>
          <Box p={[0, 0.14, 0]} s={[0.58, 0.04, 0.58]} c={P.wood} />
          {([[-0.26, -0.26], [0.26, -0.26], [-0.26, 0.26], [0.26, 0.26]] as [number, number][]).map(([x, z], i) => (
            <mesh key={i} position={[x, 0.17, z]} castShadow><cylinderGeometry args={[0.028, 0.024, 0.34, 10]} /><Mat color={P.wood} /></mesh>
          ))}
        </group>
      );
    case "dresser":
      // 3-drawer chest of drawers (surface height = 0.92)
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
    case "partition":
      // Wooden room divider screen with warm fabric panels and stable feet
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
    case "frame":
      // Framed pastel art canvas with back easel (can sit on floor or table surfaces)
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
    case "fullmirror":
      // Full-length standing mirror with wooden frame
      return (
        <group rotation={[-0.08, 0, 0]}>
          <Box p={[0, 0.85, 0]} s={[0.7, 1.66, 0.06]} c={P.wood} />
          <Box p={[0, 0.85, 0.032]} s={[0.58, 1.54, 0.01]} c={P.accent} r={0.1} />
          <Box p={[-0.3, 0.04, 0.02]} s={[0.08, 0.08, 0.38]} c={P.wood} />
          <Box p={[0.3, 0.04, 0.02]} s={[0.08, 0.08, 0.38]} c={P.wood} />
        </group>
      );
    case "vanity":
      // Dressing table with round mirror and cosmetic bottles (table surface height = 0.78)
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
    case "indoortree": {
      // Large statement indoor tree (basic = natural green tree; theme-ready for blossom/summer/maple/snow)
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
    case "tvstand":
      // Integrated wide TV cabinet (height = 0.52) with flat-screen TV on top
      return (
        <group>
          <Box p={[0, 0.28, 0]} s={[1.76, 0.44, 0.6]} c={P.wood} />
          <Box p={[-0.56, 0.28, 0.305]} s={[0.52, 0.34, 0.02]} c={P.paper} />
          <Box p={[0.56, 0.28, 0.305]} s={[0.52, 0.34, 0.02]} c={P.paper} />
          <Box p={[0, 0.22, 0.05]} s={[0.52, 0.04, 0.5]} c={P.paper} />
          {[-0.78, 0.78].map((x) => (
            <Box key={x} p={[x, 0.03, 0]} s={[0.08, 0.06, 0.52]} c={P.wood} />
          ))}
          {/* Integrated TV */}
          <Box p={[0, 0.55, -0.02]} s={[0.42, 0.04, 0.24]} c={P.metal} />
          <Box p={[0, 0.62, -0.02]} s={[0.08, 0.14, 0.06]} c={P.metal} />
          <Box p={[0, 0.98, -0.02]} s={[1.16, 0.68, 0.06]} c={P.metal} r={0.4} />
          <Box p={[0, 0.98, 0.015]} s={[1.08, 0.6, 0.01]} c="#2b3340" r={0.2} />
          <mesh position={[-0.22, 1.04, 0.022]}><circleGeometry args={[0.08, 20]} /><meshBasicMaterial color={P.accent} transparent opacity={0.35} /></mesh>
        </group>
      );
    case "cushion":
      // Plump decorative cushion that snaps onto bed or sofa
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
    case "beanbag":
      return (
        <mesh position={[0, 0.32, 0]} scale={[1, 0.65, 1]} castShadow>
          <sphereGeometry args={[0.5, 24, 16]} />
          <Mat color={FB.light} rough={0.95} />
        </mesh>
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
