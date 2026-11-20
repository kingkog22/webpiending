import { useEffect, useMemo, useRef, type ReactNode } from "react";
import * as THREE from "three";
import type { BeachInstance, SandFootprint, SandPlayToolPlacement, SeaweedSpec, SummerBeachLayout } from "./summerLayout";

const noRay = () => null;

/* ---------- Cached Procedural Geometries & Textures (SSR-safe, reused across mounts) ---------- */

let fanShellGeoCache: THREE.BufferGeometry | null = null;
/** Sculpted ridged fan/scallop shell (radial flutes + rounded hinge), bottom resting cleanly at y = 0. */
export function getFanShellGeo(): THREE.BufferGeometry {
  if (fanShellGeoCache) return fanShellGeoCache;
  const uSegs = 22;
  const vSegs = 10;
  const positions: number[] = [];
  const indices: number[] = [];
  for (let iv = 0; iv <= vSegs; iv++) {
    const v = iv / vSegs; // 0 = hinge, 1 = scalloped outer edge
    for (let iu = 0; iu <= uSegs; iu++) {
      const u = iu / uSegs; // 0..1 across fan angle
      const angle = (u - 0.5) * Math.PI * 0.88;
      const r = 0.18 + v * 0.92;
      const flute = Math.sin(u * Math.PI * 9) * 0.045 * v;
      const dome = Math.sin(v * Math.PI) * 0.34 * Math.cos(angle * 0.9);
      const x = Math.sin(angle) * r;
      const z = Math.cos(angle) * r - 0.55;
      const y = Math.max(0, dome + flute + 0.04 * (1 - v));
      positions.push(x, y, z);
    }
  }
  const stride = uSegs + 1;
  for (let iv = 0; iv < vSegs; iv++) {
    for (let iu = 0; iu < uSegs; iu++) {
      const a = iv * stride + iu;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  fanShellGeoCache = g;
  return g;
}

let spiralShellGeoCache: THREE.BufferGeometry | null = null;
/** Sculpted conical spiral conch/turban shell (helical tapering whorls), resting cleanly at y = 0. */
export function getSpiralShellGeo(): THREE.BufferGeometry {
  if (spiralShellGeoCache) return spiralShellGeoCache;
  const tSegs = 36;
  const rSegs = 10;
  const positions: number[] = [];
  const indices: number[] = [];
  for (let it = 0; it <= tSegs; it++) {
    const u = it / tSegs; // 0 = wide opening, 1 = pointed apex
    const theta = u * Math.PI * 6.5;
    const zCenter = -0.65 + u * 1.45;
    const helixR = (1 - u) * 0.16;
    const tubeR = Math.max(0.03, (1 - u * 0.88) * 0.42);
    const cx = Math.cos(theta) * helixR;
    const cy = 0.36 * (1 - u * 0.55) + Math.sin(theta) * helixR * 0.5;
    for (let ir = 0; ir <= rSegs; ir++) {
      const phi = (ir / rSegs) * Math.PI * 2;
      const rib = 1 + 0.08 * Math.sin(phi * 4 + theta * 2);
      const x = cx + Math.cos(phi) * tubeR * rib;
      const y = Math.max(0, cy + Math.sin(phi) * tubeR * 0.86 * rib);
      const z = zCenter + Math.sin(phi) * tubeR * 0.18;
      positions.push(x, y, z);
    }
  }
  const stride = rSegs + 1;
  for (let it = 0; it < tSegs; it++) {
    for (let ir = 0; ir < rSegs; ir++) {
      const a = it * stride + ir;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  spiralShellGeoCache = g;
  return g;
}

let ovalShellGeoCache: THREE.BufferGeometry | null = null;
/** Plump smooth oval clam/cowrie shell dome with gentle center crease, resting cleanly at y = 0. */
export function getOvalShellGeo(): THREE.BufferGeometry {
  if (ovalShellGeoCache) return ovalShellGeoCache;
  const g = new THREE.SphereGeometry(0.68, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.56);
  const pos = g.attributes["position"] as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) * 1.18;
    const y = Math.max(0, pos.getY(i) * 0.58);
    const z = pos.getZ(i) * 0.86;
    const ridge = Math.exp(-z * z * 8) * 0.04;
    pos.setXYZ(i, x, y + ridge, z);
  }
  pos.needsUpdate = true;
  g.computeVertexNormals();
  ovalShellGeoCache = g;
  return g;
}

let elongatedShellGeoCache: THREE.BufferGeometry | null = null;
/** Slender elongated auger/turret shell with gentle spiral ridges, resting cleanly at y = 0. */
export function getElongatedShellGeo(): THREE.BufferGeometry {
  if (elongatedShellGeoCache) return elongatedShellGeoCache;
  const lenSegs = 20;
  const rSegs = 10;
  const positions: number[] = [];
  const indices: number[] = [];
  for (let il = 0; il <= lenSegs; il++) {
    const u = il / lenSegs;
    const z = -0.95 + u * 1.9;
    const baseR = Math.max(0.025, (1 - u * 0.92) * 0.30);
    const ring = 1 + 0.14 * Math.sin(u * Math.PI * 12);
    const r = baseR * ring;
    const cy = Math.max(r * 0.72, 0.04);
    for (let ir = 0; ir <= rSegs; ir++) {
      const phi = (ir / rSegs) * Math.PI * 2;
      positions.push(Math.cos(phi) * r, Math.max(0, cy + Math.sin(phi) * r * 0.82), z);
    }
  }
  const stride = rSegs + 1;
  for (let il = 0; il < lenSegs; il++) {
    for (let ir = 0; ir < rSegs; ir++) {
      const a = il * stride + ir;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  elongatedShellGeoCache = g;
  return g;
}

let starfishGeoCache: THREE.BufferGeometry | null = null;
/** Smooth rounded 5-armed 3D starfish with subtle top-surface bump texture, resting cleanly at y = 0. */
export function getStarfishGeo(): THREE.BufferGeometry {
  if (starfishGeoCache) return starfishGeoCache;
  const s = new THREE.Shape();
  const pts = 60;
  for (let i = 0; i <= pts; i++) {
    const a = (i / pts) * Math.PI * 2;
    // Soft rounded 5-arm star profile (never sharp/spiky)
    const arm = Math.pow(0.5 + 0.5 * Math.cos(5 * a), 1.85);
    const r = 0.38 + 0.62 * arm;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) s.moveTo(x, y); else s.lineTo(x, y);
  }
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, {
    depth: 0.10,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.07,
    bevelSegments: 3,
    curveSegments: 16,
  });
  g.rotateX(-Math.PI / 2);
  // Gently dome the top surface + add subtle organic arm-ridge nodules
  g.computeBoundingBox();
  const minY = g.boundingBox!.min.y;
  const pos = g.attributes["position"] as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i) - minY;
    const z = pos.getZ(i);
    const dist = Math.hypot(x, z);
    const dome = y > 0.06 ? Math.max(0, 1 - dist * 0.78) * 0.14 : 0;
    const nodule = y > 0.08 ? Math.max(0, Math.sin(dist * 18) * 0.018) : 0;
    pos.setY(i, y + dome + nodule);
  }
  pos.needsUpdate = true;
  g.computeVertexNormals();
  starfishGeoCache = g;
  return g;
}

let seaweedGeoCache: THREE.BufferGeometry | null = null;
/** Thin undulating multi-frond seaweed cluster lying flat on the sand (y in [0.004, 0.024], never floating). */
export function getSeaweedGeo(): THREE.BufferGeometry {
  if (seaweedGeoCache) return seaweedGeoCache;
  const fronds: [number, number, number, number][] = [
    // [baseAngle, length, width, waveAmp]
    [-0.36, 0.92, 0.14, 0.14],
    [0.05, 1.08, 0.16, 0.16],
    [0.44, 0.84, 0.13, 0.13],
    [-0.74, 0.62, 0.11, 0.10],
  ];
  const positions: number[] = [];
  const indices: number[] = [];
  const segs = 14;
  let vertOffset = 0;

  for (let fi = 0; fi < fronds.length; fi++) {
    const [ang, len, wid, amp] = fronds[fi]!;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      const along = u * len;
      const wave = Math.sin(u * Math.PI * 2.4 + fi * 1.1) * amp * u;
      const halfW = wid * 0.5 * Math.sin(Math.pow(u, 0.65) * Math.PI) + 0.014 * (1 - u);
      const yLift = 0.008 + fi * 0.002 + Math.sin(u * Math.PI * 3 + fi) * 0.005;
      for (const side of [-1, 1]) {
        const lx = along;
        const lz = wave + side * halfW;
        const wx = lx * ca - lz * sa;
        const wz = lx * sa + lz * ca;
        positions.push(wx, Math.max(0.004, yLift), wz);
      }
    }
    for (let i = 0; i < segs; i++) {
      const a = vertOffset + i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, c, b, b, c, d);
    }
    vertOffset += (segs + 1) * 2;
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  seaweedGeoCache = g;
  return g;
}

let bucketGeoCache: THREE.LatheGeometry | null = null;
/** Hollow miniature sand bucket (outer wall + rounded rim + inner cavity + solid floor), bottom at y = 0. */
export function getHollowBucketGeo(): THREE.LatheGeometry {
  if (bucketGeoCache) return bucketGeoCache;
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.001, 0.0),
    new THREE.Vector2(0.115, 0.0),
    new THREE.Vector2(0.148, 0.24),
    new THREE.Vector2(0.162, 0.252), // rolled rim outer
    new THREE.Vector2(0.158, 0.272), // rolled rim top
    new THREE.Vector2(0.138, 0.270), // rolled rim inner
    new THREE.Vector2(0.130, 0.24),
    new THREE.Vector2(0.100, 0.022), // inner floor edge
    new THREE.Vector2(0.001, 0.022), // inner floor center
  ];
  const g = new THREE.LatheGeometry(pts, 20);
  g.computeVertexNormals();
  bucketGeoCache = g;
  return g;
}

let sandcastleTexCache: THREE.CanvasTexture | null = null;
/** Warm subtle fine-grain sand texture for the miniature sandcastle (clamped, never spills). */
function getSandcastleTex(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  if (sandcastleTexCache) return sandcastleTexCache;
  const S = 128;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d");
  if (!g) return null;
  g.fillStyle = "#E8D2AF";
  g.fillRect(0, 0, S, S);
  let sd = 9182;
  const rand = () => { sd = (sd * 16807) % 2147483647; return (sd - 1) / 2147483646; };
  for (let i = 0; i < 620; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const sz = 0.8 + rand() * 1.4;
    g.fillStyle = i % 2 === 0 ? "rgba(255,248,234,0.38)" : "rgba(182,148,104,0.28)";
    g.fillRect(x, y, sz, sz);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(2, 2);
  sandcastleTexCache = t;
  return t;
}

/* ---------- Helper InstancedMesh renderer ---------- */
function BeachInst({ items, children }: { items: BeachInstance[]; children: ReactNode }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useEffect(() => {
    const m = ref.current;
    if (!m) return;
    const o = new THREE.Object3D();
    const col = new THREE.Color();
    items.forEach((it, i) => {
      o.position.set(it.p[0], it.p[1], it.p[2]);
      o.rotation.set(it.r[0], it.r[1], it.r[2]);
      o.scale.set(it.s[0], it.s[1], it.s[2]);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
      m.setColorAt(i, col.set(it.c));
    });
    m.count = items.length;
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }, [items]);
  if (items.length === 0) return null;
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, items.length]} raycast={noRay} frustumCulled={false}>
      {children}
    </instancedMesh>
  );
}

/* ---------- 1. Miniature Sandcastle (central keep + 4 varied towers + battlements + arch + pastel flag) ---------- */
function Sandcastle({ position, rotY }: { position: [number, number, number]; rotY: number }) {
  const sandTex = getSandcastleTex();
  const towers: { x: number; z: number; r: number; h: number; merlons: number; hasFlag?: boolean }[] = [
    { x: -0.34, z: 0.26, r: 0.16, h: 0.46, merlons: 5 },
    { x: 0.34, z: 0.26, r: 0.17, h: 0.52, merlons: 5 },
    { x: -0.32, z: -0.26, r: 0.19, h: 0.62, merlons: 6 },
    { x: 0.30, z: -0.24, r: 0.21, h: 0.72, merlons: 6, hasFlag: true }, // tallest tower with pastel flag
  ];
  const wallMerlonsX = [-0.22, -0.075, 0.075, 0.22];

  return (
    <group position={position} rotation={[0, rotY, 0]}>
      {/* Soft rounded sand base skirt blending castle cleanly into the beach (zero gap) */}
      <mesh position={[0, 0.02, 0]} scale={[0.72, 0.09, 0.62]} raycast={noRay} receiveShadow>
        <sphereGeometry args={[1, 20, 12]} />
        <meshStandardMaterial map={sandTex} color="#EAD6B4" roughness={0.96} />
      </mesh>

      {/* Central keep body (fused cleanly with all 4 corner towers) */}
      <mesh position={[0, 0.19, 0]} raycast={noRay} castShadow receiveShadow>
        <boxGeometry args={[0.72, 0.38, 0.56]} />
        <meshStandardMaterial map={sandTex} color="#E6CEAA" roughness={0.95} />
      </mesh>

      {/* Small square battlements (crenelations) along front & back keep walls */}
      {wallMerlonsX.map((mx, i) => (
        <group key={`wm${i}`}>
          <mesh position={[mx, 0.41, 0.24]} raycast={noRay}>
            <boxGeometry args={[0.08, 0.065, 0.075]} />
            <meshStandardMaterial map={sandTex} color="#EBD5B3" roughness={0.95} />
          </mesh>
          <mesh position={[mx, 0.41, -0.24]} raycast={noRay}>
            <boxGeometry args={[0.08, 0.065, 0.075]} />
            <meshStandardMaterial map={sandTex} color="#EBD5B3" roughness={0.95} />
          </mesh>
        </group>
      ))}

      {/* Front recessed arched entrance (dark warm sand recess + smooth arched surround) */}
      <group position={[0, 0.01, 0.282]}>
        {/* Lower rectangular doorway */}
        <mesh position={[0, 0.095, 0]} raycast={noRay}>
          <boxGeometry args={[0.17, 0.19, 0.028]} />
          <meshStandardMaterial color="#8F6E4A" roughness={0.98} />
        </mesh>
        {/* Rounded arch top */}
        <mesh position={[0, 0.19, 0]} rotation={[Math.PI / 2, 0, 0]} raycast={noRay}>
          <cylinderGeometry args={[0.085, 0.085, 0.028, 14]} />
          <meshStandardMaterial color="#8F6E4A" roughness={0.98} />
        </mesh>
        {/* Subtle raised sand arch frame */}
        <mesh position={[0, 0.19, 0.008]} raycast={noRay}>
          <torusGeometry args={[0.095, 0.022, 8, 16, Math.PI]} />
          <meshStandardMaterial map={sandTex} color="#EEDAC0" roughness={0.95} />
        </mesh>
      </group>

      {/* 4 varied-size circular corner towers with top crenelations */}
      {towers.map((t, idx) => (
        <group key={`tw${idx}`} position={[t.x, 0, t.z]}>
          {/* Slightly tapered cylindrical tower body embedded cleanly into the base */}
          <mesh position={[0, t.h * 0.5, 0]} raycast={noRay} castShadow receiveShadow>
            <cylinderGeometry args={[t.r * 0.90, t.r * 1.06, t.h, 16]} />
            <meshStandardMaterial map={sandTex} color={idx % 2 === 0 ? "#E7CFA9" : "#EBD5B3"} roughness={0.95} />
          </mesh>
          {/* Soft rounded tower cap ring */}
          <mesh position={[0, t.h, 0]} raycast={noRay}>
            <cylinderGeometry args={[t.r * 0.96, t.r * 0.92, 0.036, 16]} />
            <meshStandardMaterial map={sandTex} color="#EEDAC0" roughness={0.95} />
          </mesh>
          {/* Tower battlements */}
          {Array.from({ length: t.merlons }, (_, mi) => {
            const a = (mi / t.merlons) * Math.PI * 2;
            const mr = t.r * 0.78;
            return (
              <mesh key={mi} position={[Math.cos(a) * mr, t.h + 0.044, Math.sin(a) * mr]} rotation={[0, -a, 0]} raycast={noRay}>
                <boxGeometry args={[0.052, 0.056, 0.052]} />
                <meshStandardMaterial map={sandTex} color="#EEDAC0" roughness={0.95} />
              </mesh>
            );
          })}
          {/* Small pastel coral flag on the tallest tower */}
          {t.hasFlag && (
            <group position={[0, t.h + 0.015, 0]}>
              <mesh position={[0, 0.13, 0]} raycast={noRay}>
                <cylinderGeometry args={[0.009, 0.011, 0.26, 8]} />
                <meshStandardMaterial color="#DFC39D" roughness={0.88} />
              </mesh>
              <mesh position={[0, 0.265, 0]} raycast={noRay}>
                <sphereGeometry args={[0.016, 8, 8]} />
                <meshStandardMaterial color="#FFF3D6" roughness={0.75} />
              </mesh>
              <mesh position={[0.085, 0.21, 0]} rotation={[0, 0, -0.05]} raycast={noRay}>
                <boxGeometry args={[0.16, 0.088, 0.012]} />
                <meshStandardMaterial color="#F49A9A" roughness={0.82} />
              </mesh>
            </group>
          )}
        </group>
      ))}
    </group>
  );
}

/* ---------- 2. Sand Play Tools (hollow mint bucket, pink shovel, yellow rake, shell mold) ---------- */
function SandPlayTools({ tools }: { tools: SandPlayToolPlacement }) {
  const bucketGeo = getHollowBucketGeo();
  const fanGeo = getFanShellGeo();
  const { bucket, shovel, rake, mold } = tools;

  return (
    <group>
      {/* 2-5a. Pastel mint hollow bucket with curved handle connected accurately to both side lugs */}
      <group position={[bucket.x, bucket.y, bucket.z]} rotation={[0, bucket.rotY, 0]}>
        <mesh geometry={bucketGeo} raycast={noRay} castShadow receiveShadow>
          <meshStandardMaterial color="#9FDCC9" roughness={0.62} />
        </mesh>
        {/* Subtle cream decorative stripe around middle of bucket */}
        <mesh position={[0, 0.135, 0]} raycast={noRay}>
          <cylinderGeometry args={[0.136, 0.132, 0.028, 20, 1, true]} />
          <meshStandardMaterial color="#FFF6E2" roughness={0.72} side={THREE.DoubleSide} />
        </mesh>
        {/* Left & right handle attachment lugs */}
        {([-1, 1] as const).map((side) => (
          <mesh key={side} position={[side * 0.155, 0.245, 0]} rotation={[0, 0, Math.PI / 2]} raycast={noRay}>
            <cylinderGeometry args={[0.016, 0.016, 0.022, 10]} />
            <meshStandardMaterial color="#FFF6E2" roughness={0.65} />
          </mesh>
        ))}
        {/* Curved semicircular handle terminating exactly at (-0.155, 0.245, 0) and (+0.155, 0.245, 0) */}
        <mesh position={[0, 0.245, 0]} rotation={[0.42, 0, 0]} raycast={noRay}>
          <torusGeometry args={[0.155, 0.011, 8, 22, Math.PI]} />
          <meshStandardMaterial color="#FFF6E2" roughness={0.65} />
        </mesh>
      </group>

      {/* 2-5b. Soft pink sand shovel (connected handle -> neck -> scoop blade, resting naturally on sand) */}
      <group position={[shovel.x, shovel.y + 0.024, shovel.z]} rotation={[0, shovel.rotY, 0]}>
        {/* D-grip handle */}
        <mesh position={[-0.18, 0.008, 0]} rotation={[Math.PI / 2, 0, 0]} raycast={noRay}>
          <torusGeometry args={[0.036, 0.011, 8, 14]} />
          <meshStandardMaterial color="#F5B2C4" roughness={0.62} />
        </mesh>
        {/* Cylindrical shaft connected directly into grip & scoop */}
        <mesh position={[-0.045, 0.008, 0]} rotation={[0, 0, Math.PI / 2]} raycast={noRay}>
          <cylinderGeometry args={[0.012, 0.013, 0.21, 10]} />
          <meshStandardMaterial color="#F5B2C4" roughness={0.62} />
        </mesh>
        {/* Rounded scoop blade */}
        <mesh position={[0.115, 0.004, 0]} scale={[1.15, 0.28, 0.85]} raycast={noRay}>
          <sphereGeometry args={[0.072, 14, 10]} />
          <meshStandardMaterial color="#F7C2D0" roughness={0.58} />
        </mesh>
      </group>

      {/* 2-5c. Pastel yellow rake (connected handle -> crossbar -> 4 rounded tines) */}
      <group position={[rake.x, rake.y + 0.022, rake.z]} rotation={[0, rake.rotY, 0]}>
        {/* Rounded end grip */}
        <mesh position={[-0.19, 0.008, 0]} raycast={noRay}>
          <sphereGeometry args={[0.019, 10, 8]} />
          <meshStandardMaterial color="#F8DF83" roughness={0.62} />
        </mesh>
        {/* Handle shaft */}
        <mesh position={[-0.04, 0.008, 0]} rotation={[0, 0, Math.PI / 2]} raycast={noRay}>
          <cylinderGeometry args={[0.012, 0.012, 0.28, 10]} />
          <meshStandardMaterial color="#F8DF83" roughness={0.62} />
        </mesh>
        {/* Crossbar joined cleanly to shaft end at x = 0.10 */}
        <mesh position={[0.10, 0.008, 0]} rotation={[Math.PI / 2, 0, 0]} raycast={noRay}>
          <cylinderGeometry args={[0.014, 0.014, 0.17, 10]} />
          <meshStandardMaterial color="#F4D36A" roughness={0.62} />
        </mesh>
        {/* 4 rounded tines extending cleanly from the crossbar */}
        {[-0.068, -0.023, 0.023, 0.068].map((tz, i) => (
          <mesh key={i} position={[0.132, 0.002, tz]} rotation={[0, 0, Math.PI / 2 - 0.18]} raycast={noRay}>
            <capsuleGeometry args={[0.009, 0.048, 4, 8]} />
            <meshStandardMaterial color="#F4D36A" roughness={0.62} />
          </mesh>
        ))}
      </group>

      {/* 2-5d. Shell-shaped sand mold resting cleanly on the sand */}
      <mesh
        geometry={fanGeo}
        position={[mold.x, mold.y + 0.006, mold.z]}
        rotation={[0, mold.rotY, 0]}
        scale={[0.16, 0.22, 0.16]}
        raycast={noRay}
        castShadow
      >
        <meshStandardMaterial color="#DEC7EE" roughness={0.58} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}

/* ---------- 3. Barefoot Sand Footprints Overlay (gently pressed-in sand, zero protrusion, zero Z-fighting) ---------- */
function SandFootprintsOverlay({
  footprints,
  cx,
  cz,
  small,
}: {
  footprints: SandFootprint[];
  cx: number;
  cz: number;
  small: boolean;
}) {
  const span = 24;
  const tex = useMemo(() => {
    if (typeof document === "undefined") return null;
    const S = small ? 512 : 1024;
    const c = document.createElement("canvas");
    c.width = c.height = S;
    const g = c.getContext("2d");
    if (!g) return null;
    g.clearRect(0, 0, S, S);
    const toPx = (wx: number, wz: number): [number, number] => [
      ((wx - cx + span / 2) / span) * S,
      ((wz - cz + span / 2) / span) * S,
    ];
    const pxR = (r: number) => (r / span) * S;

    for (const fp of footprints) {
      const [px, py] = toPx(fp.x, fp.z);
      const len = pxR(0.24);
      const wid = pxR(0.105);
      const sign = fp.side === "left" ? -1 : 1;
      g.save();
      g.translate(px, py);
      g.rotate(fp.rotY);

      // Subtle sunlit sand rim pushed slightly outward
      g.fillStyle = "rgba(255,248,234,0.40)";
      g.beginPath();
      g.ellipse(len * 0.14, wid * 0.08 * sign, len * 0.30, wid * 0.48, 0, 0, Math.PI * 2);
      g.ellipse(-len * 0.24, wid * 0.06 * sign, len * 0.20, wid * 0.38, 0, 0, Math.PI * 2);
      g.fill();

      // Gentle warm-brown indented sole (forefoot + heel)
      g.fillStyle = "rgba(180,146,104,0.44)";
      g.beginPath();
      g.ellipse(len * 0.12, 0, len * 0.26, wid * 0.42, 0, 0, Math.PI * 2);
      g.ellipse(-len * 0.24, 0, len * 0.17, wid * 0.32, 0, 0, Math.PI * 2);
      g.fill();

      // 5 small indented toes curving naturally by left/right foot
      const toeSpecs: [number, number, number][] = [
        [0.45, -0.25 * sign, 0.135], // big toe
        [0.47, -0.06 * sign, 0.105],
        [0.44, 0.10 * sign, 0.095],
        [0.39, 0.23 * sign, 0.085],
        [0.32, 0.33 * sign, 0.075],
      ];
      for (const [tx, ty, tr] of toeSpecs) {
        g.beginPath();
        g.arc(len * tx, wid * ty * 1.45, wid * tr * 1.5, 0, Math.PI * 2);
        g.fill();
      }
      g.restore();
    }

    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, [footprints, cx, cz, small]);

  useEffect(() => () => tex?.dispose(), [tex]);
  if (!tex) return null;

  return (
    <mesh position={[cx, -0.214, cz]} rotation={[-Math.PI / 2, 0, 0]} raycast={noRay} renderOrder={-4}>
      <planeGeometry args={[span, span]} />
      <meshStandardMaterial
        map={tex}
        transparent
        depthWrite={false}
        roughness={0.96}
        metalness={0}
        polygonOffset
        polygonOffsetFactor={-2}
        polygonOffsetUnits={-2}
      />
    </mesh>
  );
}

/* ---------- 4. Shoreline Seaweed Clusters ---------- */
function ShorelineSeaweed({ items }: { items: SeaweedSpec[] }) {
  const geo = getSeaweedGeo();
  return (
    <group>
      {items.map((sw, i) => (
        <mesh
          key={i}
          geometry={geo}
          position={[sw.x, sw.y, sw.z]}
          rotation={[sw.slopeTilt * 0.6, sw.rotY, 0]}
          scale={sw.scale}
          raycast={noRay}
        >
          <meshStandardMaterial color={sw.color} roughness={0.78} side={THREE.DoubleSide} />
        </mesh>
      ))}
    </group>
  );
}

/* ---------- Combined Summer Beach Props Scenery ---------- */
export function SummerBeachScenery({
  layout,
  cx,
  cz,
  small,
}: {
  layout: SummerBeachLayout;
  cx: number;
  cz: number;
  small: boolean;
}) {
  const fanGeo = getFanShellGeo();
  const spiralGeo = getSpiralShellGeo();
  const ovalGeo = getOvalShellGeo();
  const elongatedGeo = getElongatedShellGeo();
  const starfishGeo = getStarfishGeo();

  return (
    <group>
      {/* Barefoot sand footprints pressed gently into the dry beach */}
      <SandFootprintsOverlay footprints={layout.footprints} cx={cx} cz={cz} small={small} />

      {/* 4 InstancedMesh batches for the 4 seashell types (22 shells total) */}
      <BeachInst items={layout.shellsByKind.fan}>
        <primitive object={fanGeo} attach="geometry" />
        <meshStandardMaterial color="#ffffff" roughness={0.68} side={THREE.DoubleSide} />
      </BeachInst>
      <BeachInst items={layout.shellsByKind.spiral}>
        <primitive object={spiralGeo} attach="geometry" />
        <meshStandardMaterial color="#ffffff" roughness={0.66} />
      </BeachInst>
      <BeachInst items={layout.shellsByKind.oval}>
        <primitive object={ovalGeo} attach="geometry" />
        <meshStandardMaterial color="#ffffff" roughness={0.62} />
      </BeachInst>
      <BeachInst items={layout.shellsByKind.elongated}>
        <primitive object={elongatedGeo} attach="geometry" />
        <meshStandardMaterial color="#ffffff" roughness={0.66} />
      </BeachInst>

      {/* Instanced 5-armed pastel starfish (6 total) */}
      <BeachInst items={layout.starfish}>
        <primitive object={starfishGeo} attach="geometry" />
        <meshStandardMaterial color="#ffffff" roughness={0.78} />
      </BeachInst>

      {/* Shoreline washed-up seaweed clusters (4 total) */}
      <ShorelineSeaweed items={layout.seaweed} />

      {/* Miniature sandcastle + sand play tools focal scene */}
      <Sandcastle
        position={[layout.sandcastle.x, layout.sandcastle.y, layout.sandcastle.z]}
        rotY={layout.sandcastle.rotY}
      />
      <SandPlayTools tools={layout.tools} />
    </group>
  );
}
