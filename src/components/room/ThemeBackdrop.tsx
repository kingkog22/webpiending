import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { RoomBounds } from "@/lib/placement";

/**
 * Immersive per-theme surroundings drawn OUTSIDE the room shell (sky dome + particles + fog).
 * Purely visual: every mesh ignores raycasts, so clicks/drags/pathing/collision are untouched.
 * Animation mutates buffers in useFrame (no React state). Keyed by theme id in Room3D so a
 * theme switch unmounts the old effect and disposes its GPU resources — never duplicates.
 */
type Mode = "float" | "snow" | "twinkle";
interface Layer { mode: Mode; color: string; count: number; size: number; speed: number; opacity: number }
interface Backdrop { sky: [string, string]; layers: Layer[]; fog?: string; glow?: { color: string; intensity: number; pulse?: string } }

const BACKDROPS: Record<string, Backdrop> = {
  basic: {
    sky: ["#fff6e8", "#efd9b8"],
    layers: [{ mode: "float", color: "#ffd98a", count: 70, size: 0.16, speed: 0.12, opacity: 0.7 }],
    glow: { color: "#ffd59a", intensity: 0.35 },
  },
  witch: {
    sky: ["#2a2148", "#0f1226"],
    layers: [
      { mode: "float", color: "#8ff0c0", count: 90, size: 0.18, speed: 0.18, opacity: 0.85 },
      { mode: "twinkle", color: "#c8b8ff", count: 50, size: 0.12, speed: 1, opacity: 0.8 },
    ],
    fog: "#7fd8b0",
    glow: { color: "#8ff0c0", intensity: 0.5, pulse: "#b48cff" },
  },
  princess: {
    sky: ["#ffe6f0", "#e3d2f5"],
    layers: [
      { mode: "twinkle", color: "#ffffff", count: 80, size: 0.15, speed: 1, opacity: 0.9 },
      { mode: "float", color: "#ffb6d2", count: 60, size: 0.14, speed: 0.1, opacity: 0.7 },
    ],
    glow: { color: "#ffb6d2", intensity: 0.4 },
  },
  christmas: {
    sky: ["#cfe0f0", "#5d7397"],
    layers: [{ mode: "snow", color: "#ffffff", count: 260, size: 0.14, speed: 0.6, opacity: 0.9 }],
    glow: { color: "#ffc98a", intensity: 0.45 },
  },
};

const noRay = () => null;

function useDotTexture() {
  const tex = useMemo(() => {
    if (typeof document === "undefined") return null;
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const g = c.getContext("2d")!;
    const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, "rgba(255,255,255,1)");
    grd.addColorStop(0.4, "rgba(255,255,255,0.6)");
    grd.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  }, []);
  useEffect(() => () => tex?.dispose(), [tex]);
  return tex;
}

function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}
function isSmallScreen() {
  return typeof window !== "undefined" && window.innerWidth < 640;
}

/** Random point around the room but never inside its footprint (effects live outside the walls). */
function samplePos(B: RoomBounds, yMin: number, yMax: number, out: { [k: number]: number }, i: number) {
  let x = 0, z = 0;
  for (let k = 0; k < 8; k++) {
    x = B.minX - 7 + Math.random() * (B.maxX - B.minX + 9);
    z = B.minZ - 7 + Math.random() * (B.maxZ - B.minZ + 9);
    const inside = x > B.minX - 0.4 && x < B.maxX + 0.6 && z > B.minZ - 0.4 && z < B.maxZ + 0.6;
    if (!inside) break;
    x = B.minX - 0.6 - Math.random() * 6;
  }
  out[i * 3] = x; out[i * 3 + 1] = yMin + Math.random() * (yMax - yMin); out[i * 3 + 2] = z;
}

function Particles({ layer, B, tex, still }: { layer: Layer; B: RoomBounds; tex: THREE.Texture | null; still: boolean }) {
  const count = Math.max(10, Math.round(layer.count * (isSmallScreen() ? 0.45 : 1)));
  const { geo, seeds } = useMemo(() => {
    const pos = new Float32Array(count * 3);
    const seeds = new Float32Array(count);
    for (let i = 0; i < count; i++) { samplePos(B, -0.5, 6, pos, i); seeds[i] = Math.random(); }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    return { geo: g, seeds };
  }, [count, B]);
  const mat = useRef<THREE.PointsMaterial>(null);
  useEffect(() => () => geo.dispose(), [geo]);

  useFrame((state, raw) => {
    if (still) return;
    const dt = Math.min(raw, 0.05);
    const t = state.clock.elapsedTime;
    if (layer.mode === "twinkle") {
      if (mat.current) mat.current.opacity = layer.opacity * (0.55 + 0.45 * Math.sin(t * 1.6));
      return;
    }
    const a = geo.attributes["position"] as THREE.BufferAttribute;
    const arr = a.array as unknown as { [k: number]: number };
    for (let i = 0; i < count; i++) {
      const s = seeds[i]!;
      const j = i * 3;
      const x = arr[j]!, y = arr[j + 1]!, z = arr[j + 2]!;
      if (layer.mode === "snow") {
        const ny = y - layer.speed * (0.6 + s * 0.8) * dt; // varied fall speed
        arr[j] = x + Math.sin(t * 0.7 + s * 10) * 0.15 * dt;
        arr[j + 1] = ny;
        if (ny < -0.6) samplePos(B, 6, 6.5, arr, i);
      } else {
        const ny = y + layer.speed * (0.4 + s) * dt;
        arr[j] = x + Math.sin(t * 0.5 + s * 12) * 0.08 * dt;
        arr[j + 1] = ny > 6 ? -0.5 : ny;
        arr[j + 2] = z + Math.cos(t * 0.4 + s * 9) * 0.08 * dt;
      }
    }
    a.needsUpdate = true;
  });

  return (
    <points geometry={geo} raycast={noRay} frustumCulled={false}>
      <pointsMaterial ref={mat} map={tex} color={layer.color} size={layer.size * (layer.mode === "snow" ? 1 : 1)}
        sizeAttenuation transparent opacity={layer.opacity} depthWrite={false} alphaTest={0.01} />
    </points>
  );
}

function Sky({ top, bottom }: { top: string; bottom: string }) {
  const tex = useMemo(() => {
    if (typeof document === "undefined") return null;
    const c = document.createElement("canvas");
    c.width = 4; c.height = 256;
    const g = c.getContext("2d")!;
    const grd = g.createLinearGradient(0, 0, 0, 256);
    grd.addColorStop(0, top); grd.addColorStop(1, bottom);
    g.fillStyle = grd; g.fillRect(0, 0, 4, 256);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, [top, bottom]);
  useEffect(() => () => tex?.dispose(), [tex]);
  return (
    <mesh raycast={noRay} renderOrder={-10}>
      <sphereGeometry args={[60, 24, 16]} />
      <meshBasicMaterial map={tex} side={THREE.BackSide} depthWrite={false} fog={false} toneMapped={false} />
    </mesh>
  );
}

function Fog({ color, B, tex, still }: { color: string; B: RoomBounds; tex: THREE.Texture | null; still: boolean }) {
  const n = isSmallScreen() ? 4 : 7;
  const puffs = useMemo(() => Array.from({ length: n }, (_, i) => {
    const pos = new Float32Array(3);
    samplePos(B, 0.2, 1.2, pos, 0);
    return { x: pos[0]!, y: pos[1]!, z: pos[2]!, s: 3 + (i % 3), ph: i * 1.3 };
  }), [n, B]);
  const refs = useRef<(THREE.Sprite | null)[]>([]);
  useFrame((state) => {
    if (still) return;
    const t = state.clock.elapsedTime;
    puffs.forEach((p, i) => {
      const sp = refs.current[i];
      if (!sp) return;
      sp.position.x = p.x + Math.sin(t * 0.15 + p.ph) * 0.8;
      (sp.material as THREE.SpriteMaterial).opacity = 0.16 + 0.08 * Math.sin(t * 0.3 + p.ph);
    });
  });
  return (
    <>
      {puffs.map((p, i) => (
        <sprite key={i} ref={(r) => { refs.current[i] = r; }} position={[p.x, p.y, p.z]} scale={[p.s * 1.6, p.s * 0.6, 1]} raycast={noRay}>
          <spriteMaterial map={tex} color={color} transparent opacity={0.18} depthWrite={false} />
        </sprite>
      ))}
    </>
  );
}

function Glow({ color, pulse, intensity, B, still }: { color: string; pulse?: string; intensity: number; B: RoomBounds; still: boolean }) {
  const light = useRef<THREE.PointLight>(null);
  const a = useMemo(() => new THREE.Color(color), [color]);
  const b = useMemo(() => new THREE.Color(pulse ?? color), [pulse, color]);
  useFrame((state) => {
    if (still || !light.current) return;
    const k = 0.5 + 0.5 * Math.sin(state.clock.elapsedTime * 0.5);
    light.current.color.copy(a).lerp(b, k);
    light.current.intensity = intensity * (0.85 + 0.15 * k);
  });
  const cx = (B.minX + B.maxX) / 2, cz = (B.minZ + B.maxZ) / 2;
  return <pointLight ref={light} position={[cx, 2.6, cz]} color={color} intensity={intensity} distance={14} decay={1.2} />;
}

export function ThemeBackdrop({ themeId, bounds }: { themeId?: string | undefined; bounds: RoomBounds }) {
  const bd = BACKDROPS[themeId ?? ""] ?? BACKDROPS["basic"]!;
  const tex = useDotTexture();
  const still = prefersReducedMotion();
  return (
    <group>
      <Sky top={bd.sky[0]} bottom={bd.sky[1]} />
      {bd.layers.map((l, i) => <Particles key={i} layer={l} B={bounds} tex={tex} still={still} />)}
      {bd.fog && <Fog color={bd.fog} B={bounds} tex={tex} still={still} />}
      {bd.glow && <Glow {...bd.glow} B={bounds} still={still} />}
    </group>
  );
}
