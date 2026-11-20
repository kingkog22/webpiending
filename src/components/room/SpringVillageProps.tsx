import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import type { ButterflyPathSpec } from "./springLayout";

const noRay = () => null;

/* ---------- Cached Procedural Textures & Geometries (SSR-safe, zero per-frame allocations) ---------- */

let ginghamTexCache: THREE.CanvasTexture | null = null;
/** Soft pink & ivory gingham check texture for the spring picnic mat. */
function getGinghamMatTex(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  if (ginghamTexCache) return ginghamTexCache;
  const S = 256;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d");
  if (!g) return null;
  g.fillStyle = "#FFF8E7";
  g.fillRect(0, 0, S, S);
  const step = 32;
  g.fillStyle = "rgba(245,185,202,0.52)";
  for (let i = 0; i < S; i += step * 2) {
    g.fillRect(i, 0, step, S);
    g.fillRect(0, i, S, step);
  }
  // Slightly deeper pink at check intersections
  g.fillStyle = "rgba(233,154,181,0.34)";
  for (let x = 0; x < S; x += step * 2) {
    for (let y = 0; y < S; y += step * 2) {
      g.fillRect(x, y, step, step);
    }
  }
  // Subtle cream stitched border
  g.strokeStyle = "rgba(255,248,231,0.85)";
  g.lineWidth = 4;
  g.setLineDash([8, 6]);
  g.strokeRect(8, 8, S - 16, S - 16);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  // Scaled proportionally for the enlarged 2.55 x 1.99m picnic mat so gingham checks stay crisp & square
  t.repeat.set(2.8, 2.2);
  ginghamTexCache = t;
  return t;
}

let rattanTexCache: THREE.CanvasTexture | null = null;
/** Warm light-brown woven rattan texture for the picnic basket. */
function getRattanBasketTex(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  if (rattanTexCache) return rattanTexCache;
  const S = 128;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d");
  if (!g) return null;
  g.fillStyle = "#D4AE82";
  g.fillRect(0, 0, S, S);
  const cell = 16;
  for (let r = 0; r < 8; r++) {
    for (let col = 0; col < 8; col++) {
      const x = col * cell, y = r * cell;
      const horiz = (r + col) % 2 === 0;
      g.fillStyle = horiz ? "#DFBC91" : "#C49B6E";
      if (horiz) g.fillRect(x + 1, y + 3, cell - 2, cell - 6);
      else g.fillRect(x + 3, y + 1, cell - 6, cell - 2);
      g.strokeStyle = "rgba(128,88,52,0.28)";
      g.lineWidth = 1;
      g.strokeRect(x + 0.5, y + 0.5, cell - 1, cell - 1);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(2, 1.5);
  rattanTexCache = t;
  return t;
}

let springPondTexCache: THREE.CanvasTexture | null = null;
/** Clear vibrant emerald-aqua pond water texture with depth gradient & soft light caustics. */
function getSpringPondTex(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  if (springPondTexCache) return springPondTexCache;
  const S = 256;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d");
  if (!g) return null;
  const grd = g.createRadialGradient(S * 0.48, S * 0.48, 12, S * 0.5, S * 0.5, S * 0.52);
  grd.addColorStop(0, "#46A89B");
  grd.addColorStop(0.55, "#67C4B4");
  grd.addColorStop(0.86, "#96DDD0");
  grd.addColorStop(1, "#BEE9DF");
  g.fillStyle = grd;
  g.fillRect(0, 0, S, S);
  // Soft sunlit caustic arcs
  g.strokeStyle = "rgba(255,252,235,0.26)";
  g.lineWidth = 4;
  g.lineCap = "round";
  g.beginPath();
  g.arc(105, 118, 42, 0.3, 1.8);
  g.moveTo(155, 145);
  g.arc(152, 142, 34, 2.2, 3.8);
  g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  springPondTexCache = t;
  return t;
}

/** Exported Stage 8-6-1 picnic dimensions & prop seating specs for regression tests. */
export const SPRING_PICNIC_SPEC = {
  matWidth: 2.55,
  matDepth: 1.99,
  matTopY: 0.024,
  propScale: 1.23,
  basketPos: [-0.66, 0.024, -0.44] as [number, number, number],
  lunchboxPos: [0.04, 0.024, 0.22] as [number, number, number],
  drinksPos: [0.68, 0.024, -0.06] as [number, number, number],
} as const;

let picnicMatGeoCache: THREE.ExtrudeGeometry | null = null;
/** Softly rounded rectangular gingham picnic mat (2.55 x 1.99m, Stage 8-6-1) with normalized planar UVs. */
export function getPicnicMatGeo(): THREE.ExtrudeGeometry {
  if (picnicMatGeoCache) return picnicMatGeoCache;
  const w = SPRING_PICNIC_SPEC.matWidth;
  const d = SPRING_PICNIC_SPEC.matDepth;
  const r = 0.18;
  const x0 = -w / 2, y0 = -d / 2;
  const s = new THREE.Shape();
  s.moveTo(x0 + r, y0);
  s.lineTo(x0 + w - r, y0);
  s.absarc(x0 + w - r, y0 + r, r, -Math.PI / 2, 0, false);
  s.lineTo(x0 + w, y0 + d - r);
  s.absarc(x0 + w - r, y0 + d - r, r, 0, Math.PI / 2, false);
  s.lineTo(x0 + r, y0 + d);
  s.absarc(x0 + r, y0 + d - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(x0, y0 + r);
  s.absarc(x0 + r, y0 + r, r, Math.PI, Math.PI * 1.5, false);
  const g = new THREE.ExtrudeGeometry(s, {
    depth: 0.014,
    bevelEnabled: true,
    bevelThickness: 0.006,
    bevelSize: 0.010,
    bevelSegments: 2,
    curveSegments: 12,
  });
  g.rotateX(-Math.PI / 2);
  g.computeBoundingBox();
  const bb = g.boundingBox!;
  const bw = bb.max.x - bb.min.x || 1;
  const bd = bb.max.z - bb.min.z || 1;
  const pos = g.attributes["position"]!;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    uv[i * 2] = (pos.getX(i) - bb.min.x) / bw;
    uv[i * 2 + 1] = 1 - (pos.getZ(i) - bb.min.z) / bd;
  }
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  g.computeVertexNormals();
  picnicMatGeoCache = g;
  return g;
}

let springPondGeoCache: THREE.ExtrudeGeometry | null = null;
/** Organic irregular spring pond water slab with normalized planar UVs. */
function getSpringPondGeo(): THREE.ExtrudeGeometry {
  if (springPondGeoCache) return springPondGeoCache;
  const s = new THREE.Shape();
  const steps = 40;
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const wob = 1 + 0.12 * Math.sin(2 * a + 0.4) + 0.08 * Math.cos(3 * a - 0.6) + 0.04 * Math.sin(5 * a + 0.9);
    const x = Math.cos(a) * wob;
    const y = Math.sin(a) * wob;
    if (i === 0) s.moveTo(x, y); else s.lineTo(x, y);
  }
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.022, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.028, bevelSegments: 2 });
  g.rotateX(-Math.PI / 2);
  g.computeBoundingBox();
  const bb = g.boundingBox!;
  const bw = bb.max.x - bb.min.x || 1;
  const bd = bb.max.z - bb.min.z || 1;
  const pos = g.attributes["position"]!;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    uv[i * 2] = (pos.getX(i) - bb.min.x) / bw;
    uv[i * 2 + 1] = 1 - (pos.getZ(i) - bb.min.z) / bd;
  }
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  g.computeVertexNormals();
  springPondGeoCache = g;
  return g;
}

let triPrismGeoCache: THREE.ExtrudeGeometry | null = null;
/** Rounded triangular prism used for sandwiches & onigiri. */
function getTriPrismGeo(): THREE.ExtrudeGeometry {
  if (triPrismGeoCache) return triPrismGeoCache;
  const s = new THREE.Shape();
  s.moveTo(-0.045, -0.032);
  s.lineTo(0.045, -0.032);
  s.lineTo(0, 0.042);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.022, bevelEnabled: true, bevelThickness: 0.005, bevelSize: 0.005, bevelSegments: 2 });
  g.translate(0, 0, -0.011);
  g.computeVertexNormals();
  triPrismGeoCache = g;
  return g;
}

let lilyPadGeoCache: THREE.ExtrudeGeometry | null = null;
/** Notched circular lily pad resting cleanly on the spring pond surface. */
function getLilyPadGeo(): THREE.ExtrudeGeometry {
  if (lilyPadGeoCache) return lilyPadGeoCache;
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.absarc(0, 0, 1, 0.24, Math.PI * 2 - 0.24, false);
  s.lineTo(0, 0);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.010, bevelEnabled: false, curveSegments: 18 });
  g.rotateX(-Math.PI / 2);
  g.computeVertexNormals();
  lilyPadGeoCache = g;
  return g;
}

/* ---------- 1. Spring Picnic Area (gingham mat, rattan basket, lunchbox with food, orange juice & cups) ---------- */
export function SpringPicnicArea({
  position,
  rotY = 0,
}: {
  position: [number, number, number];
  rotY?: number;
}) {
  const matGeo = getPicnicMatGeo();
  const matTex = getGinghamMatTex();
  const rattanTex = getRattanBasketTex();
  const triGeo = getTriPrismGeo();
  const S = SPRING_PICNIC_SPEC;

  return (
    <group position={position} rotation={[0, rotY, 0]}>
      {/* Pink & ivory gingham picnic mat (2.55 x 1.99m) seated cleanly on meadow grass */}
      <mesh geometry={matGeo} position={[0, 0.008, 0]} raycast={noRay} receiveShadow>
        <meshStandardMaterial color="#ffffff" {...(matTex ? { map: matTex } : { color: "#F5B9CA" })} roughness={0.94} />
      </mesh>

      {/* Woven rattan picnic basket (back-left of mat, scaled 1.23x) with curved arch handle & soft pink/ivory liner */}
      <group position={S.basketPos} rotation={[0, 0.32, 0]} scale={S.propScale}>
        <mesh position={[0, 0.135, 0]} raycast={noRay} castShadow>
          <boxGeometry args={[0.46, 0.27, 0.32]} />
          <meshStandardMaterial color="#ffffff" {...(rattanTex ? { map: rattanTex } : { color: "#D4AE82" })} roughness={0.9} />
        </mesh>
        {/* Top woven rim + folded ivory/pink cloth peeking out */}
        <mesh position={[0, 0.275, 0]} raycast={noRay}>
          <boxGeometry args={[0.49, 0.036, 0.35]} />
          <meshStandardMaterial color="#C89F72" roughness={0.9} />
        </mesh>
        <mesh position={[0, 0.295, 0]} raycast={noRay}>
          <boxGeometry args={[0.40, 0.022, 0.26]} />
          <meshStandardMaterial color="#FFF8E7" roughness={0.94} />
        </mesh>
        <mesh position={[0.14, 0.26, 0.165]} rotation={[0.35, 0, -0.15]} raycast={noRay}>
          <boxGeometry args={[0.14, 0.09, 0.02]} />
          <meshStandardMaterial color="#F5B9CA" roughness={0.94} />
        </mesh>
        {/* Curved rattan carry handle solidly joined into basket rim */}
        <mesh position={[0, 0.275, 0]} raycast={noRay} castShadow>
          <torusGeometry args={[0.20, 0.022, 10, 24, Math.PI]} />
          <meshStandardMaterial color="#BA8F61" roughness={0.88} />
        </mesh>
      </group>

      {/* Open picnic lunchbox (center-front of mat, scaled 1.23x) with layered sandwiches, onigiri, strawberries & greens */}
      <group position={S.lunchboxPos} rotation={[0, -0.15, 0]} scale={S.propScale}>
        {/* Cream container base & 4 rim walls (hollow interior, zero food penetration) */}
        <mesh position={[0, 0.012, 0]} raycast={noRay} receiveShadow>
          <boxGeometry args={[0.40, 0.024, 0.28]} />
          <meshStandardMaterial color="#FFF8E7" roughness={0.86} />
        </mesh>
        {[-0.19, 0.19].map((x) => (
          <mesh key={x} position={[x, 0.042, 0]} raycast={noRay}>
            <boxGeometry args={[0.022, 0.064, 0.28]} />
            <meshStandardMaterial color="#F4C7D4" roughness={0.86} />
          </mesh>
        ))}
        {[-0.13, 0.13].map((z) => (
          <mesh key={z} position={[0, 0.042, z]} raycast={noRay}>
            <boxGeometry args={[0.40, 0.064, 0.022]} />
            <meshStandardMaterial color="#F4C7D4" roughness={0.86} />
          </mesh>
        ))}
        {/* Open lunchbox lid resting cleanly behind container */}
        <mesh position={[0, 0.012, -0.29]} rotation={[0, 0.12, 0]} raycast={noRay}>
          <boxGeometry args={[0.40, 0.022, 0.26]} />
          <meshStandardMaterial color="#F4C7D4" roughness={0.86} />
        </mesh>

        {/* 2 Layered triangular sandwiches (bread + green lettuce + yellow cheese) */}
        {[-0.115, -0.055].map((sx, i) => (
          <group key={`sw-${i}`} position={[sx, 0.056, -0.02 + i * 0.04]} rotation={[0, 0.18, 0]}>
            <mesh geometry={triGeo} position={[0, 0, -0.014]} raycast={noRay}>
              <meshStandardMaterial color="#F7E5C4" roughness={0.9} />
            </mesh>
            <mesh geometry={triGeo} position={[0, 0, 0]} scale={[1.04, 1.02, 0.35]} raycast={noRay}>
              <meshStandardMaterial color="#87C462" roughness={0.9} />
            </mesh>
            <mesh geometry={triGeo} position={[0, 0, 0.005]} scale={[1.01, 0.98, 0.28]} raycast={noRay}>
              <meshStandardMaterial color="#FAD86A" roughness={0.88} />
            </mesh>
            <mesh geometry={triGeo} position={[0, 0, 0.015]} raycast={noRay}>
              <meshStandardMaterial color="#F7E5C4" roughness={0.9} />
            </mesh>
          </group>
        ))}

        {/* 2 Triangular onigiri rice balls with dark nori seaweed wrap */}
        {[[0.045, -0.035], [0.055, 0.045]].map(([ox, oz], i) => (
          <group key={`on-${i}`} position={[ox!, 0.056, oz!]} rotation={[0, -0.25 + i * 0.3, 0]}>
            <mesh geometry={triGeo} scale={[0.92, 0.92, 1.05]} raycast={noRay}>
              <meshStandardMaterial color="#FFFFFF" roughness={0.92} />
            </mesh>
            <mesh position={[0, -0.018, 0]} raycast={noRay}>
              <boxGeometry args={[0.042, 0.028, 0.036]} />
              <meshStandardMaterial color="#2D3631" roughness={0.92} />
            </mesh>
          </group>
        ))}

        {/* 3 Red strawberries with tiny green calyxes */}
        {[[0.135, -0.05], [0.145, 0.01], [0.125, 0.062]].map(([bx, bz], i) => (
          <group key={`sb-${i}`} position={[bx!, 0.042, bz!]} rotation={[0.25, i * 1.1, 0.2]}>
            <mesh raycast={noRay}>
              <coneGeometry args={[0.022, 0.046, 10]} />
              <meshStandardMaterial color="#E5535C" roughness={0.78} />
            </mesh>
            <mesh position={[0, -0.022, 0]} raycast={noRay}>
              <cylinderGeometry args={[0.018, 0.012, 0.010, 8]} />
              <meshStandardMaterial color="#588E49" roughness={0.88} />
            </mesh>
          </group>
        ))}

        {/* 2 Little green broccoli/veggie garnish florets */}
        {[[-0.01, -0.065], [0.105, -0.075]].map(([vx, vz], i) => (
          <mesh key={`vg-${i}`} position={[vx!, 0.042, vz!]} raycast={noRay}>
            <dodecahedronGeometry args={[0.022, 0]} />
            <meshStandardMaterial color="#67A34E" roughness={0.92} />
          </mesh>
        ))}
      </group>

      {/* Orange juice glass bottle + 2 small filled cups + ivory plate & pink napkin (right side of mat, scaled 1.23x) */}
      <group position={S.drinksPos} scale={S.propScale}>
        {/* Translucent glass bottle with orange juice inside & cork stopper */}
        <group position={[0.02, 0, -0.18]}>
          <mesh position={[0, 0.095, 0]} raycast={noRay} castShadow>
            <cylinderGeometry args={[0.056, 0.058, 0.19, 16]} />
            <meshStandardMaterial color="#F7A742" roughness={0.35} />
          </mesh>
          <mesh position={[0, 0.125, 0]} raycast={noRay}>
            <cylinderGeometry args={[0.062, 0.064, 0.24, 16]} />
            <meshStandardMaterial color="#FFFDF8" transparent opacity={0.38} roughness={0.2} depthWrite={false} />
          </mesh>
          <mesh position={[0, 0.27, 0]} raycast={noRay}>
            <cylinderGeometry args={[0.026, 0.036, 0.065, 14]} />
            <meshStandardMaterial color="#FFFDF8" transparent opacity={0.44} roughness={0.2} depthWrite={false} />
          </mesh>
          <mesh position={[0, 0.312, 0]} raycast={noRay}>
            <cylinderGeometry args={[0.022, 0.020, 0.034, 12]} />
            <meshStandardMaterial color="#C89B6C" roughness={0.9} />
          </mesh>
        </group>

        {/* 2 Small orange-juice cups */}
        {[[-0.10, 0.10], [0.08, 0.14]].map(([cx, cz], i) => (
          <group key={`cup-${i}`} position={[cx!, 0, cz!]}>
            <mesh position={[0, 0.042, 0]} raycast={noRay}>
              <cylinderGeometry args={[0.038, 0.030, 0.078, 14]} />
              <meshStandardMaterial color="#F7A742" roughness={0.38} />
            </mesh>
            <mesh position={[0, 0.05, 0]} raycast={noRay} castShadow>
              <cylinderGeometry args={[0.044, 0.034, 0.10, 14]} />
              <meshStandardMaterial color="#FFFDF8" transparent opacity={0.42} roughness={0.2} depthWrite={false} />
            </mesh>
          </group>
        ))}

        {/* Small ivory plate & folded pink napkin */}
        <mesh position={[-0.14, 0.01, -0.14]} raycast={noRay}>
          <cylinderGeometry args={[0.11, 0.095, 0.018, 20]} />
          <meshStandardMaterial color="#FFF8E7" roughness={0.84} />
        </mesh>
        <mesh position={[-0.14, 0.022, -0.14]} rotation={[0, 0.4, 0]} raycast={noRay}>
          <boxGeometry args={[0.10, 0.008, 0.10]} />
          <meshStandardMaterial color="#F5B9CA" roughness={0.94} />
        </mesh>
      </group>
    </group>
  );
}

/* ---------- 2. Vibrant Spring Pond (emerald water, lily pads, pink water lilies, animated ripples & sparkles) ---------- */
export function SpringPond({
  position,
  rx,
  rz,
  lilyPads,
  waterLilies,
  still,
}: {
  position: [number, number, number];
  rx: number;
  rz: number;
  lilyPads: { x: number; z: number; r: number; rotY: number }[];
  waterLilies: { x: number; z: number; sc: number; rotY: number }[];
  still: boolean;
}) {
  const pondGeo = getSpringPondGeo();
  const pondTex = getSpringPondTex();
  const padGeo = getLilyPadGeo();
  const rippleRefs = useRef<(THREE.Mesh | null)[]>([]);
  const sparkleRefs = useRef<(THREE.Mesh | null)[]>([]);

  const sparkles = useMemo<[number, number, number][]>(
    () => [[-0.4, -0.1, 0.0], [0.35, -0.32, 1.5], [-0.12, 0.35, 3.1], [0.58, 0.08, 4.4]],
    [],
  );

  useFrame((state) => {
    if (still) return;
    const t = state.clock.elapsedTime;
    // 2 gently expanding & fading concentric water ripples
    rippleRefs.current.forEach((m, i) => {
      if (!m) return;
      const life = (t * 0.28 + i * 0.5) % 1;
      const sc = 0.25 + life * 0.95;
      m.scale.set(sc, sc, 1);
      (m.material as THREE.MeshBasicMaterial).opacity = Math.sin(life * Math.PI) * 0.32;
    });
    // Subtle sunlight glints twinkling across water
    sparkleRefs.current.forEach((m, i) => {
      if (!m) return;
      const ph = sparkles[i]![2];
      const pulse = 0.45 + 0.55 * Math.sin(t * 2.4 + ph);
      m.scale.setScalar(0.03 + pulse * 0.035);
      (m.material as THREE.MeshBasicMaterial).opacity = 0.25 + pulse * 0.55;
    });
  });

  const waterTopY = 0.036;
  return (
    <group>
      <group position={position}>
        {/* Clear emerald water surface cleanly above meadow ground (zero Z-fighting) */}
        <mesh geometry={pondGeo} position={[0, 0.012, 0]} scale={[rx, 1, rz]} raycast={noRay} receiveShadow>
          <meshStandardMaterial
            color="#ffffff"
            {...(pondTex ? { map: pondTex } : { color: "#67C4B4" })}
            roughness={0.22}
            metalness={0.12}
          />
        </mesh>
        {/* Animated concentric water ripples */}
        {[0, 1].map((i) => (
          <mesh
            key={`rip-${i}`}
            ref={(r) => { rippleRefs.current[i] = r; }}
            position={[i === 0 ? -0.15 : 0.28, waterTopY + 0.002, i === 0 ? 0.05 : -0.14]}
            rotation={[-Math.PI / 2, 0, 0]}
            raycast={noRay}
          >
            <ringGeometry args={[0.42, 0.47, 32]} />
            <meshBasicMaterial color="#FFFFFF" transparent opacity={0.22} depthWrite={false} />
          </mesh>
        ))}
        {/* Soft sunlight water sparkles */}
        {sparkles.map(([sx, sz], i) => (
          <mesh
            key={`sp-${i}`}
            ref={(r) => { sparkleRefs.current[i] = r; }}
            position={[sx, waterTopY + 0.004, sz]}
            rotation={[-Math.PI / 2, 0, Math.PI / 4]}
            raycast={noRay}
          >
            <planeGeometry args={[1, 1]} />
            <meshBasicMaterial color="#FFFBE6" transparent opacity={0.55} depthWrite={false} />
          </mesh>
        ))}
      </group>

      {/* 6 Varied green lily pads floating cleanly at exact waterTopY */}
      {lilyPads.map((lp, i) => (
        <mesh
          key={`pad-${i}`}
          geometry={padGeo}
          position={[lp.x, position[1] + waterTopY, lp.z]}
          rotation={[0, lp.rotY, 0]}
          scale={[lp.r, 1, lp.r]}
          raycast={noRay}
          receiveShadow
        >
          <meshStandardMaterial color={i % 2 === 0 ? "#6EA955" : "#7DB961"} roughness={0.86} />
        </mesh>
      ))}

      {/* 3 Pink blooming water lilies perched cleanly on lily pads */}
      {waterLilies.map((wl, i) => (
        <group key={`wl-${i}`} position={[wl.x, position[1] + waterTopY + 0.012, wl.z]} rotation={[0, wl.rotY, 0]} scale={wl.sc}>
          {[0, 1, 2, 3, 4, 5].map((p) => {
            const a = (p * Math.PI * 2) / 6;
            return (
              <group key={p} rotation={[0, a, 0]}>
                <mesh position={[0.042, 0.016, 0]} rotation={[0, 0, 0.42]} scale={[0.042, 0.014, 0.022]} raycast={noRay}>
                  <sphereGeometry args={[1, 8, 6]} />
                  <meshStandardMaterial color={p % 2 === 0 ? "#F5B9CA" : "#F9D0DC"} roughness={0.86} />
                </mesh>
              </group>
            );
          })}
          <mesh position={[0, 0.022, 0]} raycast={noRay}>
            <sphereGeometry args={[0.024, 8, 8]} />
            <meshStandardMaterial color="#F8DE7E" roughness={0.85} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/* ---------- 3. Gentle Spring Butterflies (3~5 pastel butterflies gliding over meadow flowers) ---------- */
export function SpringButterflies({
  paths,
  still,
}: {
  paths: ButterflyPathSpec[];
  still: boolean;
}) {
  const groupRefs = useRef<(THREE.Group | null)[]>([]);
  const leftWingRefs = useRef<(THREE.Mesh | null)[]>([]);
  const rightWingRefs = useRef<(THREE.Mesh | null)[]>([]);

  useFrame((state) => {
    if (still) return;
    const t = state.clock.elapsedTime;
    paths.forEach((p, i) => {
      const grp = groupRefs.current[i];
      if (!grp) return;
      const a = t * p.speed + p.phase;
      const x = p.cx + Math.cos(a) * p.rx;
      const z = p.cz + Math.sin(a * 2) * 0.5 * p.rz;
      const y = p.baseY + Math.sin(t * 2.2 + p.phase) * 0.16;
      const dx = -Math.sin(a) * p.rx;
      const dz = Math.cos(a * 2) * p.rz;
      grp.position.set(x, y, z);
      grp.rotation.y = Math.atan2(dx, dz);
      const flap = 0.25 + Math.sin(t * 11 + p.phase) * 0.55;
      if (leftWingRefs.current[i]) leftWingRefs.current[i]!.rotation.z = flap;
      if (rightWingRefs.current[i]) rightWingRefs.current[i]!.rotation.z = -flap;
    });
  });

  return (
    <group>
      {paths.map((p, i) => (
        <group key={i} ref={(r) => { groupRefs.current[i] = r; }} position={[p.cx, p.baseY, p.cz]}>
          <mesh raycast={noRay}>
            <capsuleGeometry args={[0.008, 0.04, 4, 6]} />
            <meshStandardMaterial color="#6A584C" roughness={0.9} />
          </mesh>
          <mesh
            ref={(r) => { leftWingRefs.current[i] = r; }}
            position={[-0.032, 0.004, 0]}
            rotation={[0, 0, 0.35]}
            scale={[0.045, 0.006, 0.056]}
            raycast={noRay}
          >
            <sphereGeometry args={[1, 8, 6]} />
            <meshStandardMaterial color={p.color} roughness={0.85} />
          </mesh>
          <mesh
            ref={(r) => { rightWingRefs.current[i] = r; }}
            position={[0.032, 0.004, 0]}
            rotation={[0, 0, -0.35]}
            scale={[0.045, 0.006, 0.056]}
            raycast={noRay}
          >
            <sphereGeometry args={[1, 8, 6]} />
            <meshStandardMaterial color={p.color} roughness={0.85} />
          </mesh>
        </group>
      ))}
    </group>
  );
}
