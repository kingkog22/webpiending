import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { RoomBounds } from "@/lib/placement";
import { getThemeBackdrop, isPersonalThemeId, type ThemeOceanConfig } from "./themeSystem";

/**
 * Immersive per-theme surroundings drawn OUTSIDE the room shell (sky dome + particles + fog).
 * Purely visual: every mesh ignores raycasts, so clicks/drags/pathing/collision are untouched.
 * Animation mutates buffers in useFrame (no React state). Keyed by theme id in Room3D so a
 * theme switch unmounts the old effect and disposes its GPU resources — never duplicates.
 */
type Mode = "float" | "snow" | "twinkle" | "petal";
interface Layer { mode: Mode; color: string; count: number; size: number; speed: number; opacity: number }
interface Backdrop {
  sky: [string, string];
  layers: Layer[];
  fog?: string;
  glow?: { color: string; intensity: number; pulse?: string };
  sun?: { color: string; opacity: number; size: number };
  ocean?: ThemeOceanConfig;
}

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

function Fog({ color, B, tex, still, opacityScale = 1 }: { color: string; B: RoomBounds; tex: THREE.Texture | null; still: boolean; opacityScale?: number }) {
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
      (sp.material as THREE.SpriteMaterial).opacity = (0.16 + 0.08 * Math.sin(t * 0.3 + p.ph)) * opacityScale;
    });
  });
  return (
    <>
      {puffs.map((p, i) => (
        <sprite key={i} ref={(r) => { refs.current[i] = r; }} position={[p.x, p.y, p.z]} scale={[p.s * 1.6, p.s * 0.6, 1]} raycast={noRay}>
          <spriteMaterial map={tex} color={color} transparent opacity={0.18 * opacityScale} depthWrite={false} />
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

/* ---------- Summer seaside exterior: gentle ocean waves, instanced glints, drifting clouds & sand islands ---------- */

let palmFrondGeoCache: THREE.ExtrudeGeometry | null = null;
/** Cached curved miniature palm frond extending from stem (0,0,0) outward along +Z with a soft droop. */
function getPalmFrondGeo(): THREE.ExtrudeGeometry {
  if (palmFrondGeoCache) return palmFrondGeoCache;
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.bezierCurveTo(0.28, 0.25, 0.34, 0.95, 0.05, 1.55);
  s.quadraticCurveTo(0, 1.68, -0.05, 1.55);
  s.bezierCurveTo(-0.34, 0.95, -0.28, 0.25, 0, 0);
  const g = new THREE.ExtrudeGeometry(s, {
    depth: 0.035, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 2, curveSegments: 10,
  });
  // Lay flat along +Z and gently arch downward toward tip
  g.rotateX(Math.PI / 2);
  const pos = g.attributes["position"] as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getZ(i);
    const t = Math.max(0, z / 1.65);
    pos.setY(i, pos.getY(i) + Math.sin(t * Math.PI) * 0.22 - t * t * 0.45);
  }
  pos.needsUpdate = true;
  g.computeVertexNormals();
  palmFrondGeoCache = g;
  return g;
}

/** Miniature 3D palm tree placed on distant exterior sand islands (strictly non-raycastable). */
function PalmTree({ position, scale = 1, lean = 0.16, rotY = 0 }: {
  position: [number, number, number]; scale?: number; lean?: number; rotY?: number;
}) {
  const frondGeo = getPalmFrondGeo();
  const segs: [number, number, number, number][] = [
    [0, 0.35, 0, lean * 0.5],
    [0.08, 1.0, 0, lean],
    [0.24, 1.62, 0, lean * 1.4],
    [0.46, 2.2, 0, lean * 1.8],
  ];
  return (
    <group position={position} rotation={[0, rotY, 0]} scale={scale}>
      {segs.map(([x, y, z, rz], i) => (
        <mesh key={i} position={[x, y, z]} rotation={[0, 0, -rz]} raycast={noRay}>
          <cylinderGeometry args={[0.13 - i * 0.018, 0.16 - i * 0.018, 0.72, 10]} />
          <meshStandardMaterial color={i % 2 === 0 ? "#C9A77D" : "#D6B78E"} roughness={0.88} />
        </mesh>
      ))}
      <group position={[0.58, 2.52, 0]}>
        {/* Coconuts */}
        {([[-0.12, -0.06, 0.08], [0.1, -0.08, -0.08]] as [number, number, number][]).map((p, i) => (
          <mesh key={`c${i}`} position={p} raycast={noRay}>
            <sphereGeometry args={[0.12, 10, 8]} />
            <meshStandardMaterial color="#9C7A58" roughness={0.88} />
          </mesh>
        ))}
        {/* 6 arched palm fronds */}
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <group key={i} rotation={[0.14, (i * Math.PI * 2) / 6, 0]}>
            <mesh geometry={frondGeo} raycast={noRay}>
              <meshStandardMaterial color={i % 2 === 0 ? "#9AD1B3" : "#BCE5DB"} roughness={0.86} />
            </mesh>
          </group>
        ))}
      </group>
    </group>
  );
}

const curvedWaveGeoCache = new Map<string, THREE.ShapeGeometry>();
/** Cached gently arched ocean wave crest ribbon in the X-Z plane (tapered ends, curved crest). */
function getCurvedWaveGeo(length: number, width: number, curve: number): THREE.ShapeGeometry {
  const key = `${length}|${width}|${curve}`;
  const hit = curvedWaveGeoCache.get(key);
  if (hit) return hit;
  const s = new THREE.Shape();
  const half = length / 2;
  const segs = 18;
  // Upper edge of curved ribbon
  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const x = -half + u * length;
    const taper = Math.sin(u * Math.PI);
    const y = Math.sin(u * Math.PI) * curve + width * 0.5 * taper;
    if (i === 0) s.moveTo(x, y); else s.lineTo(x, y);
  }
  // Lower edge of curved ribbon
  for (let i = segs; i >= 0; i--) {
    const u = i / segs;
    const x = -half + u * length;
    const taper = Math.sin(u * Math.PI);
    const y = Math.sin(u * Math.PI) * curve - width * 0.5 * taper;
    s.lineTo(x, y);
  }
  s.closePath();
  const g = new THREE.ShapeGeometry(s);
  g.rotateX(-Math.PI / 2);
  curvedWaveGeoCache.set(key, g);
  return g;
}

/** Smooth curved shoreline coordinate `n_shore(s)` in diagonal room-aligned space (n = (x-z)/√2, s = (x+z)/√2).
 *  n < n_shore(s): wide sand beach under & left of the room; n > n_shore(s): open emerald-aqua ocean to the right. */
function shorelineN(s: number): number {
  return 4.95 + Math.sin(s * 0.13 + 0.35) * 1.15 + Math.cos(s * 0.25 - 0.45) * 0.52;
}

/** Converts diagonal beachfront coordinates (s, n) back to world (x, z) around room center (cx, cz). */
function snToXZ(cx: number, cz: number, s: number, n: number): [number, number] {
  const INV_SQRT2 = Math.SQRT1_2;
  return [cx + (s + n) * INV_SQRT2, cz + (s - n) * INV_SQRT2];
}

let shorelineFoamGeoCache: THREE.BufferGeometry | null = null;
/** Cached ribbon geometry following the exact curved shoreline `n_shore(s)` for animated surf wash. */
function getShorelineFoamGeo(): THREE.BufferGeometry {
  if (shorelineFoamGeoCache) return shorelineFoamGeoCache;
  const segs = 68;
  const sMin = -34;
  const sMax = 34;
  const halfW = 0.42;
  const positions = new Float32Array((segs + 1) * 2 * 3);
  const indices: number[] = [];
  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const s = sMin + u * (sMax - sMin);
    const n0 = shorelineN(s);
    const taper = Math.sin(u * Math.PI);
    const w = halfW * (0.35 + 0.65 * taper);
    const [xIn, zIn] = snToXZ(0, 0, s, n0 - w);
    const [xOut, zOut] = snToXZ(0, 0, s, n0 + w);
    const idx = i * 6;
    positions[idx] = xIn; positions[idx + 1] = 0; positions[idx + 2] = zIn;
    positions[idx + 3] = xOut; positions[idx + 4] = 0; positions[idx + 5] = zOut;
    if (i < segs) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  shorelineFoamGeoCache = g;
  return g;
}

/** Animated beachfront sand + emerald-to-aqua ocean + curved rolling waves + shoreline surf + glints + clouds + 1 palm tree. */
function OceanScenery({ cfg, B, still }: { cfg: ThemeOceanConfig; B: RoomBounds; still: boolean }) {
  const cx = (B.minX + B.maxX) / 2;
  const cz = (B.minZ + B.maxZ) / 2;

  // Rich layered emerald -> aqua -> sky ocean texture with subtle painterly surface depth & ripple variations
  const waterTex = useMemo(() => {
    if (typeof document === "undefined") return null;
    const c = document.createElement("canvas");
    c.width = c.height = 512;
    const g = c.getContext("2d")!;
    const grd = g.createRadialGradient(256, 256, 22, 256, 256, 256);
    grd.addColorStop(0, cfg.colors[0]);
    grd.addColorStop(0.42, cfg.colors[1]);
    grd.addColorStop(0.82, "#9CE2EE");
    grd.addColorStop(1, cfg.colors[2]);
    g.fillStyle = grd;
    g.fillRect(0, 0, 512, 512);

    // Subtle depth patches so the water never reads as a flat mint plane
    const patches: [number, number, number, string][] = [
      [140, 175, 110, "rgba(62,168,176,0.22)"],
      [365, 150, 120, "rgba(130,214,230,0.24)"],
      [290, 355, 130, "rgba(56,164,168,0.20)"],
      [155, 345, 95, "rgba(168,230,242,0.22)"],
    ];
    for (const [px, py, pr, col] of patches) {
      const pg = g.createRadialGradient(px, py, 8, px, py, pr);
      pg.addColorStop(0, col);
      pg.addColorStop(1, "rgba(120,210,215,0)");
      g.fillStyle = pg;
      g.fillRect(px - pr, py - pr, pr * 2, pr * 2);
    }

    // Soft curved surface ripple strokes across the ocean
    g.lineCap = "round";
    for (let i = 0; i < 48; i++) {
      const rx = ((i * 113 + 37) % 440) + 36;
      const ry = ((i * 79 + 53) % 440) + 36;
      const len = 24 + (i % 5) * 12;
      const bend = 4 + (i % 3) * 3;
      g.strokeStyle = i % 3 === 0 ? "rgba(255,255,255,0.20)" : "rgba(186,238,244,0.22)";
      g.lineWidth = 1.6 + (i % 3) * 0.7;
      g.beginPath();
      g.moveTo(rx - len / 2, ry);
      g.quadraticCurveTo(rx, ry - bend, rx + len / 2, ry);
      g.stroke();
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, [cfg.colors]);
  useEffect(() => () => waterTex?.dispose(), [waterTex]);

  // Procedural fine-grain cream-beige sand texture with gentle wind ripples (zero 3D sand grains)
  const sandTex = useMemo(() => {
    if (typeof document === "undefined") return null;
    const c = document.createElement("canvas");
    c.width = c.height = 256;
    const g = c.getContext("2d")!;
    g.fillStyle = "#F0E1C6";
    g.fillRect(0, 0, 256, 256);
    for (let row = 0; row < 6; row++) {
      const baseY = (row + 0.5) * (256 / 6);
      g.beginPath();
      for (let x = 0; x <= 256; x += 8) {
        const y = baseY + Math.sin((x / 256) * Math.PI * 2 + row * 1.1) * 7;
        if (x === 0) g.moveTo(x, y); else g.lineTo(x, y);
      }
      g.strokeStyle = "rgba(255,250,240,0.42)";
      g.lineWidth = 6.5;
      g.stroke();
      g.beginPath();
      for (let x = 0; x <= 256; x += 8) {
        const y = baseY + 5 + Math.sin((x / 256) * Math.PI * 2 + row * 1.1) * 7;
        if (x === 0) g.moveTo(x, y); else g.lineTo(x, y);
      }
      g.strokeStyle = "rgba(196,166,125,0.16)";
      g.lineWidth = 4;
      g.stroke();
    }
    let s = 4242;
    const rand = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
    for (let i = 0; i < 650; i++) {
      const x = rand() * 256;
      const y = rand() * 256;
      const r = 0.7 + rand() * 0.9;
      g.fillStyle = i % 2 === 0 ? "rgba(255,252,244,0.34)" : "rgba(194,162,120,0.22)";
      g.fillRect(x, y, r, r);
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(16, 16);
    return t;
  }, []);
  useEffect(() => () => sandTex?.dispose(), [sandTex]);

  // Continuous sculpted sand beach geometry: flat at y = -0.22 under & left of the room (2cm below floor bottom),
  // sloping smoothly across the curved shoreline through a darker wet-sand band down to y = -0.82 beneath the sea.
  const beachGeo = useMemo(() => {
    const g = new THREE.PlaneGeometry(116, 116, 68, 68);
    g.rotateX(-Math.PI / 2);
    const pos = g.attributes["position"] as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const dryCol = new THREE.Color("#FFFFFF");
    const wetCol = new THREE.Color("#E2C9A2");
    const seaBedCol = new THREE.Color("#C4DDD6");
    const tmpCol = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const s = (x + z) * Math.SQRT1_2;
      const n = (x - z) * Math.SQRT1_2;
      const d = n - shorelineN(s); // < 0: beach, > 0: ocean

      // Smooth elevation profile: dry flat beach (-0.22) -> shoreline (-0.34) -> seabed (-0.82)
      const tSlope = THREE.MathUtils.clamp((d + 1.4) / 4.2, 0, 1);
      const smooth = tSlope * tSlope * (3 - 2 * tSlope);
      const y = -0.22 - smooth * 0.6;
      pos.setY(i, y);

      // Smooth dry sand -> damp shoreline wet sand -> shallow turquoise seabed tint
      if (d <= -1.1) {
        tmpCol.copy(dryCol);
      } else if (d < 0.25) {
        const w = THREE.MathUtils.clamp((d + 1.1) / 1.35, 0, 1);
        tmpCol.copy(dryCol).lerp(wetCol, w);
      } else {
        const w = THREE.MathUtils.clamp((d - 0.25) / 1.8, 0, 1);
        tmpCol.copy(wetCol).lerp(seaBedCol, w);
      }
      colors[i * 3] = tmpCol.r;
      colors[i * 3 + 1] = tmpCol.g;
      colors[i * 3 + 2] = tmpCol.b;
    }
    g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    g.computeVertexNormals();
    return g;
  }, []);
  useEffect(() => () => beachGeo.dispose(), [beachGeo]);

  // Subdivided ocean plane geometry (low vertex count: 33x33 = 1,089 verts for smooth gentle waves)
  const { waveGeo, baseXY } = useMemo(() => {
    const g = new THREE.PlaneGeometry(116, 116, 32, 32);
    const pos = g.attributes["position"] as THREE.BufferAttribute;
    const xy = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      xy[i * 2] = pos.getX(i);
      xy[i * 2 + 1] = pos.getY(i);
    }
    return { waveGeo: g, baseXY: xy };
  }, []);
  useEffect(() => () => waveGeo.dispose(), [waveGeo]);

  // Existing 14 organic curved rolling wave crests — placed strictly on the ocean side (d = n - n_shore(s) >= 2.2)
  // so waves never intrude into the sand beach, gliding gently toward the curved shoreline.
  const waveDefs = useMemo(() => {
    const specs: [number, number, number, number, number, number, number, number][] = [
      // [s, dOffsetFromShore, len, w, curve, travel, speed, phase]
      [-1.5, 2.8, 3.4, 0.42, 0.45, 1.5, 0.14, 0.05],
      [2.6, 3.2, 3.0, 0.36, 0.38, 1.4, 0.16, 0.32],
      [-5.8, 3.6, 3.8, 0.44, 0.5, 1.6, 0.13, 0.61],
      [6.4, 3.0, 3.5, 0.4, 0.42, 1.5, 0.15, 0.48],
      [0.4, 5.8, 3.2, 0.38, 0.4, 1.6, 0.14, 0.19],
      [-4.2, 6.8, 4.0, 0.44, 0.48, 1.8, 0.12, 0.27],
      [4.8, 6.4, 3.6, 0.38, 0.44, 1.7, 0.15, 0.72],
      [-9.4, 4.4, 3.8, 0.42, 0.46, 1.7, 0.13, 0.41],
      [9.8, 4.6, 4.1, 0.44, 0.5, 1.8, 0.12, 0.91],
      [-11.8, 8.2, 4.2, 0.46, 0.52, 1.9, 0.11, 0.14],
      [-2.2, 9.8, 3.6, 0.4, 0.42, 1.7, 0.14, 0.55],
      [3.5, 10.4, 3.9, 0.42, 0.46, 1.8, 0.13, 0.66],
      [8.6, 9.2, 4.0, 0.44, 0.48, 1.8, 0.12, 0.37],
      [-7.2, 11.4, 4.3, 0.46, 0.5, 1.9, 0.11, 0.84],
    ];
    return specs.map(([s, d, len, w, curve, travel, speed, phase], i) => {
      const [x, z] = snToXZ(cx, cz, s, shorelineN(s) + d);
      const rot = -Math.PI * 0.75 + ((i % 3) - 1) * 0.06;
      return { x, z, rot, len, w, curve, travel, speed, phase };
    });
  }, [cx, cz]);
  const waveGroupRefs = useRef<(THREE.Group | null)[]>([]);
  const waveBodyMatRefs = useRef<(THREE.MeshBasicMaterial | null)[]>([]);
  const waveFoamMatRefs = useRef<(THREE.MeshBasicMaterial | null)[]>([]);

  // 2 staggered shoreline surf foam ribbons gently washing up & retreating along the curved shoreline
  const shoreFoamRefs = useRef<(THREE.Mesh | null)[]>([]);
  const shoreFoamMatRefs = useRef<(THREE.MeshBasicMaterial | null)[]>([]);
  const shoreFoamGeo = useMemo(() => getShorelineFoamGeo(), []);

  // Existing instanced warm cream-gold sunlight glints — distributed strictly on the ocean side (d >= 1.8)
  const glintCount = Math.max(12, Math.round(cfg.glintCount * (isSmallScreen() ? 0.5 : 1)));
  const glintMesh = useRef<THREE.InstancedMesh>(null);
  const glintGeo = useMemo(() => new THREE.CircleGeometry(0.11, 4), []);
  useEffect(() => () => glintGeo.dispose(), [glintGeo]);

  const glintData = useMemo(() => {
    const arr: { x: number; z: number; phase: number; s: number }[] = [];
    for (let i = 0; i < glintCount; i++) {
      const s = -16 + ((i * 7.7) % 32);
      const d = 1.8 + ((i * 3.9) % 14.5);
      const [x, z] = snToXZ(cx, cz, s, shorelineN(s) + d);
      arr.push({
        x,
        z,
        phase: i * 1.27,
        s: 0.7 + (i % 4) * 0.25,
      });
    }
    return arr;
  }, [glintCount, cx, cz]);
  const tmp = useMemo(() => new THREE.Object3D(), []);

  useEffect(() => {
    const m = glintMesh.current;
    if (!m) return;
    for (let i = 0; i < glintData.length; i++) {
      const d = glintData[i]!;
      tmp.position.set(d.x, cfg.levelY + 0.1, d.z);
      tmp.rotation.set(-Math.PI / 2, 0, Math.PI / 4);
      tmp.scale.set(d.s, d.s, 1);
      tmp.updateMatrix();
      m.setMatrixAt(i, tmp.matrix);
    }
    m.instanceMatrix.needsUpdate = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [glintData, cfg.levelY]);

  // Drifting 3D cumulus clouds (far in upper sky, never blocking the room)
  const cloudDefs = useMemo(() => [
    { x: cx - 18, y: 11.5, z: cz - 24, s: 1.35, speed: 0.22 },
    { x: cx + 4, y: 13.0, z: cz - 30, s: 1.55, speed: 0.16 },
    { x: cx + 22, y: 10.8, z: cz - 20, s: 1.2, speed: 0.25 },
    { x: cx - 26, y: 10.2, z: cz - 6, s: 1.1, speed: 0.19 },
    { x: cx + 26, y: 12.2, z: cz + 4, s: 1.15, speed: 0.18 },
  ], [cx, cz]);
  const cloudRefs = useRef<(THREE.Group | null)[]>([]);

  useFrame((state) => {
    if (still) return;
    const t = state.clock.elapsedTime;
    // 1. Gentle ocean wave displacement
    const pos = waveGeo.attributes["position"] as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = baseXY[i * 2]!;
      const y = baseXY[i * 2 + 1]!;
      const h =
        Math.sin(x * 0.17 + t * cfg.waveSpeed) * cfg.waveAmp +
        Math.cos(y * 0.14 + t * (cfg.waveSpeed * 0.8)) * (cfg.waveAmp * 0.75);
      pos.setZ(i, h);
    }
    pos.needsUpdate = true;

    // 2. Curved rolling ocean waves: appear smoothly, glide toward shore, fade out seamlessly
    waveDefs.forEach((wd, i) => {
      const grp = waveGroupRefs.current[i];
      if (!grp) return;
      const u = (t * wd.speed + wd.phase) % 1;
      const fade = Math.sin(u * Math.PI);
      const offset = (u - 0.5) * wd.travel;
      const dirX = Math.sin(wd.rot);
      const dirZ = Math.cos(wd.rot);
      const wx = wd.x + dirX * offset;
      const wz = wd.z + dirZ * offset;
      const surfaceH =
        Math.sin(wx * 0.17 + t * cfg.waveSpeed) * cfg.waveAmp +
        Math.cos(-wz * 0.14 + t * (cfg.waveSpeed * 0.8)) * (cfg.waveAmp * 0.75);
      grp.position.set(wx, cfg.levelY + 0.08 + surfaceH * 0.65, wz);
      const sc = 0.85 + 0.25 * fade;
      grp.scale.set(sc, 1, sc);
      const bm = waveBodyMatRefs.current[i];
      if (bm) bm.opacity = 0.42 * fade;
      const fm = waveFoamMatRefs.current[i];
      if (fm) fm.opacity = 0.76 * fade;
    });

    // 3. Shoreline surf wash: 2 staggered white foam ribbons sliding gently onto the wet sand & retreating
    shoreFoamRefs.current.forEach((mesh, idx) => {
      if (!mesh) return;
      const phase = (t * 0.2 + idx * 0.5) % 1;
      // Moves from ocean edge (d = +0.55) up onto wet sand (d = -0.35) and retreats cleanly
      const wash = Math.sin(phase * Math.PI);
      const nShift = 0.55 - wash * 0.9;
      const [ox, oz] = snToXZ(cx, cz, 0, nShift);
      // Ride cleanly above both water surface (-0.34) and wet sand slope (-0.28..-0.35)
      const yLift = -0.258 - (1 - wash) * 0.032 + idx * 0.006;
      mesh.position.set(ox, yLift, oz);
      const mat = shoreFoamMatRefs.current[idx];
      if (mat) mat.opacity = 0.62 * Math.sin(phase * Math.PI);
    });

    // 4. Subtle warm water glints (visually distinct from white wave foam)
    const m = glintMesh.current;
    if (m) {
      for (let i = 0; i < glintData.length; i++) {
        const d = glintData[i]!;
        const pulse = Math.pow(Math.max(0, Math.sin(t * 1.65 + d.phase)), 2);
        const sc = d.s * (0.25 + 0.95 * pulse);
        tmp.position.set(d.x, cfg.levelY + 0.1 + Math.sin(t * cfg.waveSpeed + d.phase) * cfg.waveAmp * 0.5, d.z);
        tmp.rotation.set(-Math.PI / 2, 0, Math.PI / 4 + t * 0.25);
        tmp.scale.set(sc, sc, 1);
        tmp.updateMatrix();
        m.setMatrixAt(i, tmp.matrix);
      }
      m.instanceMatrix.needsUpdate = true;
    }

    // 5. Slow cloud drift wrapping cleanly across sky horizon
    cloudDefs.forEach((cd, i) => {
      const grp = cloudRefs.current[i];
      if (!grp) return;
      const span = 64;
      const rawX = cd.x + t * cd.speed - (cx - 32);
      grp.position.x = cx - 32 + ((rawX % span) + span) % span;
    });
  });

  return (
    <group>
      {/* Continuous sand beach under & left of the room, sloping smoothly into the sea across the curved shoreline */}
      {cfg.beach && (
        <mesh geometry={beachGeo} position={[cx, 0, cz]} receiveShadow raycast={noRay} renderOrder={-6}>
          <meshStandardMaterial map={sandTex} vertexColors roughness={0.95} />
        </mesh>
      )}

      {/* Ocean surface plane sitting cleanly along the shoreline slope (below the dry beach & room floor) */}
      <mesh
        geometry={waveGeo}
        position={[cx, cfg.levelY, cz]}
        rotation={[-Math.PI / 2, 0, 0]}
        raycast={noRay}
        renderOrder={-5}
      >
        <meshStandardMaterial map={waterTex} roughness={0.52} metalness={0.08} />
      </mesh>

      {/* Curved shoreline surf foam ribbons gently washing onto the wet sand & retreating */}
      {cfg.beach && [0, 1].map((idx) => (
        <mesh
          key={`sf${idx}`}
          ref={(r) => { shoreFoamRefs.current[idx] = r; }}
          geometry={shoreFoamGeo}
          position={[cx, -0.27 + idx * 0.006, cz]}
          raycast={noRay}
        >
          <meshBasicMaterial
            ref={(r) => { shoreFoamMatRefs.current[idx] = r; }}
            color="#FFFFFF"
            transparent
            opacity={0.48}
            depthWrite={false}
          />
        </mesh>
      ))}

      {/* Existing 14 curved rolling ocean waves (strictly on the ocean side of the shoreline) */}
      {waveDefs.map((wd, i) => {
        const bodyGeo = getCurvedWaveGeo(wd.len, wd.w, wd.curve);
        const foamGeo = getCurvedWaveGeo(wd.len * 0.92, wd.w * 0.36, wd.curve * 0.95);
        return (
          <group
            key={`wv${i}`}
            ref={(r) => { waveGroupRefs.current[i] = r; }}
            position={[wd.x, cfg.levelY + 0.08, wd.z]}
            rotation={[0, wd.rot, 0]}
          >
            <mesh geometry={bodyGeo} position={[0, 0, -wd.w * 0.22]} raycast={noRay}>
              <meshBasicMaterial
                ref={(r) => { waveBodyMatRefs.current[i] = r; }}
                color="#B8EEF5"
                transparent
                opacity={0.34}
                depthWrite={false}
              />
            </mesh>
            <mesh geometry={foamGeo} position={[0, 0.014, wd.w * 0.14]} raycast={noRay}>
              <meshBasicMaterial
                ref={(r) => { waveFoamMatRefs.current[i] = r; }}
                color="#FFFFFF"
                transparent
                opacity={0.62}
                depthWrite={false}
              />
            </mesh>
          </group>
        );
      })}

      {/* Existing instanced warm sunlight glints on ocean surface */}
      <instancedMesh ref={glintMesh} args={[glintGeo, undefined, glintData.length]} raycast={noRay} frustumCulled={false}>
        <meshBasicMaterial color="#FFF6CC" transparent opacity={0.62} depthWrite={false} />
      </instancedMesh>

      {/* Soft 3D cumulus clouds */}
      {cfg.clouds && cloudDefs.map((cd, i) => (
        <group
          key={`cl${i}`}
          ref={(r) => { cloudRefs.current[i] = r; }}
          position={[cd.x, cd.y, cd.z]}
          scale={cd.s}
        >
          {([
            [0, 0.25, 0, 1.35],
            [-1.15, -0.05, 0.1, 0.98],
            [1.15, -0.08, -0.05, 1.02],
            [0.45, 0.55, -0.1, 0.92],
          ] as [number, number, number, number][]).map(([px, py, pz, r], k) => (
            <mesh key={k} position={[px, py, pz]} scale={[1.2, 0.78, 0.95]} raycast={noRay}>
              <sphereGeometry args={[r, 14, 12]} />
              <meshStandardMaterial color="#FFFDF9" roughness={0.95} />
            </mesh>
          ))}
        </group>
      ))}

      {/* Single palm tree rooted naturally on the upper-left sand beach (8.4m from room wall, clear of top HUD) */}
      {cfg.beach && cfg.palmCount > 0 && (
        <group position={[cx - 11.4, -0.22, cz + 0.6]}>
          {/* Subtle sand mound where trunk roots into the beach */}
          <mesh position={[0, 0.01, 0]} scale={[0.58, 0.13, 0.54]} receiveShadow raycast={noRay}>
            <sphereGeometry args={[1, 16, 10]} />
            <meshStandardMaterial color="#EAD7B8" roughness={0.95} />
          </mesh>
          <PalmTree position={[0, 0, 0]} scale={0.72} lean={0.18} rotY={0.55} />
        </group>
      )}
    </group>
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
      {bd.ocean && <OceanScenery cfg={bd.ocean} B={bounds} still={still} />}
      {bd.layers.map((l, i) => l.mode === "petal"
        ? <Petals key={i} layer={l} B={bounds} still={still} />
        : <Particles key={i} layer={l} B={bounds} tex={tex} still={still} />)}
      {bd.fog && <Fog color={bd.fog} B={bounds} tex={tex} still={still} opacityScale={bd.ocean ? 0.32 : 1} />}
      {bd.glow && <Glow {...bd.glow} B={bounds} still={still} />}
    </group>
  );
}
