import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { RoomBounds } from "@/lib/placement";
import { getThemeBackdrop, isPersonalThemeId } from "./themeSystem";

/**
 * Immersive per-theme surroundings drawn OUTSIDE the room shell (sky dome + particles + fog).
 * Purely visual: every mesh ignores raycasts, so clicks/drags/pathing/collision are untouched.
 * Animation mutates buffers in useFrame (no React state). Keyed by theme id in Room3D so a
 * theme switch unmounts the old effect and disposes its GPU resources — never duplicates.
 */
type Mode = "float" | "snow" | "twinkle" | "petal";
interface Layer { mode: Mode; color: string; count: number; size: number; speed: number; opacity: number }
interface Backdrop { sky: [string, string]; layers: Layer[]; fog?: string; glow?: { color: string; intensity: number; pulse?: string }; sun?: { color: string; opacity: number; size: number } }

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

function Sun({ color, opacity, size, B, tex }: { color: string; opacity: number; size: number; B: RoomBounds; tex: THREE.Texture | null }) {
  const cx = (B.minX + B.maxX) / 2;
  return (
    <sprite position={[cx + 10, 15, B.minZ - 30]} scale={[size, size, 1]} raycast={noRay} renderOrder={-9}>
      <spriteMaterial map={tex} color={color} transparent opacity={opacity} depthWrite={false} fog={false} />
    </sprite>
  );
}

const PETAL_TINTS = ["#F4C5D2", "#F9D7E0", "#FBE4EA", "#F0B6C7"];

/**
 * Drifting cherry petals as ONE InstancedMesh (single draw call). Each petal has its own size,
 * tumble speed/axes, fall speed and sway phase. They spawn only outside the room footprint, are
 * unlit (MeshBasicMaterial) and non-raycastable, so characters/furniture/clicks are never affected.
 */
function Petals({ layer, B, still }: { layer: Layer; B: RoomBounds; still: boolean }) {
  const count = Math.max(8, Math.round(layer.count * (isSmallScreen() ? 0.5 : 1)));
  const mesh = useRef<THREE.InstancedMesh>(null);
  const geo = useMemo(() => {
    const s = new THREE.Shape();
    s.moveTo(0, -0.5);
    s.bezierCurveTo(0.45, -0.35, 0.5, 0.25, 0.12, 0.5);
    s.lineTo(0, 0.38);
    s.lineTo(-0.12, 0.5);
    s.bezierCurveTo(-0.5, 0.25, -0.45, -0.35, 0, -0.5);
    return new THREE.ShapeGeometry(s);
  }, []);
  const data = useMemo(() => {
    const pos = new Float32Array(count * 3);
    const rot = new Float32Array(count * 3);
    const spin = new Float32Array(count * 3);
    const fall = new Float32Array(count);
    const phase = new Float32Array(count);
    const scale = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      samplePos(B, -0.3, 6, pos, i);
      for (let k = 0; k < 3; k++) { rot[i * 3 + k] = Math.random() * Math.PI * 2; spin[i * 3 + k] = (Math.random() - 0.5) * 2.4; }
      fall[i] = 0.55 + Math.random() * 0.9; // varied fall speed
      phase[i] = Math.random() * 20;
      scale[i] = 0.6 + Math.random() * 0.9; // varied size
    }
    return { pos, rot, spin, fall, phase, scale };
  }, [count, B]);
  const tmp = useMemo(() => new THREE.Object3D(), []);

  const write = (i: number) => {
    tmp.position.set(data.pos[i * 3]!, data.pos[i * 3 + 1]!, data.pos[i * 3 + 2]!);
    tmp.rotation.set(data.rot[i * 3]!, data.rot[i * 3 + 1]!, data.rot[i * 3 + 2]!);
    const sc = layer.size * data.scale[i]!;
    tmp.scale.set(sc, sc, sc);
    tmp.updateMatrix();
    mesh.current!.setMatrixAt(i, tmp.matrix);
  };

  useEffect(() => {
    const m = mesh.current;
    if (!m) return;
    const c = new THREE.Color();
    for (let i = 0; i < count; i++) { write(i); m.setColorAt(i, c.set(PETAL_TINTS[i % PETAL_TINTS.length]!)); }
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, count]);
  useEffect(() => () => geo.dispose(), [geo]);

  useFrame((state, raw) => {
    const m = mesh.current;
    if (still || !m) return;
    const dt = Math.min(raw, 0.05);
    const t = state.clock.elapsedTime;
    for (let i = 0; i < count; i++) {
      const ph = data.phase[i]!;
      const j = i * 3;
      data.pos[j] = data.pos[j]! + (Math.sin(t * 0.6 + ph) * 0.35 + 0.12) * dt; // sway + gentle breeze
      data.pos[j + 1] = data.pos[j + 1]! - layer.speed * data.fall[i]! * dt;
      data.pos[j + 2] = data.pos[j + 2]! + Math.cos(t * 0.45 + ph) * 0.2 * dt;
      data.rot[j] = data.rot[j]! + data.spin[j]! * dt;
      data.rot[j + 1] = data.rot[j + 1]! + data.spin[j + 1]! * dt;
      data.rot[j + 2] = data.rot[j + 2]! + data.spin[j + 2]! * dt;
      if (data.pos[j + 1]! < -0.4) samplePos(B, 6, 6.6, data.pos, i);
      write(i);
    }
    m.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh ref={mesh} args={[geo, undefined, count]} raycast={noRay} frustumCulled={false}>
      <meshBasicMaterial color="#ffffff" side={THREE.DoubleSide} transparent opacity={layer.opacity} depthWrite={false} />
    </instancedMesh>
  );
}

export function ThemeBackdrop({ themeId, bounds }: { themeId?: string | undefined; bounds: RoomBounds }) {
  const bd: Backdrop = isPersonalThemeId(themeId)
    ? (getThemeBackdrop(themeId) as Backdrop)
    : (BACKDROPS[themeId ?? ""] ?? BACKDROPS["basic"]!);
  const tex = useDotTexture();
  const still = prefersReducedMotion();
  return (
    <group>
      <Sky top={bd.sky[0]} bottom={bd.sky[1]} />
      {bd.sun && <Sun {...bd.sun} B={bounds} tex={tex} />}
      {bd.layers.map((l, i) => l.mode === "petal"
        ? <Petals key={i} layer={l} B={bounds} still={still} />
        : <Particles key={i} layer={l} B={bounds} tex={tex} still={still} />)}
      {bd.fog && <Fog color={bd.fog} B={bounds} tex={tex} still={still} />}
      {bd.glow && <Glow {...bd.glow} B={bounds} still={still} />}
    </group>
  );
}
