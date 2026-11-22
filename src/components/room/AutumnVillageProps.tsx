import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { ForestInstance, PatchPumpkin, WheatStalk } from "./forestLayout";

const noRay = () => null;

/**
 * Golden wheat field (Stage 7-1-5): slender straw stems + golden ears rendered with 2 InstancedMeshes
 * and a gentle traveling wind-sway animation (respects prefers-reduced-motion).
 */
export function WheatField({
  stalks,
  groundY,
  still,
}: {
  stalks: WheatStalk[];
  groundY: number;
  still: boolean;
}) {
  const stemRef = useRef<THREE.InstancedMesh>(null);
  const headRef = useRef<THREE.InstancedMesh>(null);
  const tmp = useMemo(() => new THREE.Object3D(), []);
  const count = stalks.length;

  const applyPose = (t: number) => {
    const sm = stemRef.current;
    const hm = headRef.current;
    if (!sm || !hm) return;
    for (let i = 0; i < count; i++) {
      const w = stalks[i]!;
      const sway = still ? 0 : Math.sin(t * 1.45 + w.x * 0.65 + w.z * 0.55 + w.phase) * 0.085;
      const swayZ = still ? 0 : Math.cos(t * 1.15 + w.x * 0.4 + w.phase) * 0.04;
      const rx = w.leanX + sway;
      const rz = w.leanZ + swayZ;

      // Stem anchored slightly below groundY so it never floats
      const stemH = w.h * 0.78;
      tmp.position.set(w.x + Math.sin(rz) * stemH * 0.3, groundY + stemH * 0.5 - 0.02, w.z + Math.sin(rx) * stemH * 0.3);
      tmp.rotation.set(rx, w.rotY, -rz);
      tmp.scale.set(1, stemH, 1);
      tmp.updateMatrix();
      sm.setMatrixAt(i, tmp.matrix);

      // Plump golden wheat ear at top of stalk
      const headH = w.h * 0.34;
      const topX = w.x + Math.sin(rz) * stemH * 0.85;
      const topZ = w.z + Math.sin(rx) * stemH * 0.85;
      tmp.position.set(topX, groundY + stemH - 0.02 + headH * 0.35, topZ);
      tmp.rotation.set(rx * 1.35, w.rotY, -rz * 1.35);
      tmp.scale.set(0.055, headH * 0.52, 0.055);
      tmp.updateMatrix();
      hm.setMatrixAt(i, tmp.matrix);
    }
    sm.instanceMatrix.needsUpdate = true;
    hm.instanceMatrix.needsUpdate = true;
  };

  useEffect(() => {
    const sm = stemRef.current;
    const hm = headRef.current;
    if (!sm || !hm) return;
    const col = new THREE.Color();
    for (let i = 0; i < count; i++) {
      sm.setColorAt(i, col.set(i % 2 === 0 ? "#C9AA5E" : "#BD9F56"));
      hm.setColorAt(i, col.set(stalks[i]!.headColor));
    }
    if (sm.instanceColor) sm.instanceColor.needsUpdate = true;
    if (hm.instanceColor) hm.instanceColor.needsUpdate = true;
    applyPose(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stalks, groundY, still]);

  useFrame((state) => {
    if (still || count === 0) return;
    applyPose(state.clock.elapsedTime);
  });

  if (count === 0) return null;
  return (
    <group>
      <instancedMesh ref={stemRef} args={[undefined, undefined, count]} raycast={noRay} frustumCulled={false}>
        <cylinderGeometry args={[0.012, 0.02, 1, 5]} />
        <meshStandardMaterial color="#ffffff" roughness={0.92} />
      </instancedMesh>
      <instancedMesh ref={headRef} args={[undefined, undefined, count]} raycast={noRay} frustumCulled={false}>
        <sphereGeometry args={[1, 8, 8]} />
        <meshStandardMaterial color="#ffffff" roughness={0.9} />
      </instancedMesh>
    </group>
  );
}

/**
 * Small pumpkin patch (Stage 7-1-5): 6 plump ribbed miniature pumpkins with green stems,
 * plus meandering olive vines & rounded leaves on dark tilled soil.
 */
export function PumpkinPatch({
  pumpkins,
  vines,
  leaves,
  groundY,
}: {
  pumpkins: PatchPumpkin[];
  vines: ForestInstance[];
  leaves: ForestInstance[];
  groundY: number;
}) {
  const vineRef = useRef<THREE.InstancedMesh>(null);
  const leafRef = useRef<THREE.InstancedMesh>(null);

  useEffect(() => {
    const apply = (m: THREE.InstancedMesh | null, items: ForestInstance[]) => {
      if (!m) return;
      const o = new THREE.Object3D();
      const c = new THREE.Color();
      items.forEach((it, i) => {
        o.position.set(it.p[0], it.p[1], it.p[2]);
        o.rotation.set(it.r[0], it.r[1], it.r[2]);
        o.scale.set(it.s[0], it.s[1], it.s[2]);
        o.updateMatrix();
        m.setMatrixAt(i, o.matrix);
        if (it.c) m.setColorAt(i, c.set(it.c));
      });
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    };
    apply(vineRef.current, vines);
    apply(leafRef.current, leaves);
  }, [vines, leaves]);

  return (
    <group>
      {/* Plump ribbed miniature pumpkins */}
      {pumpkins.map((pk, idx) => (
        <group key={idx} position={[pk.x, groundY + pk.r * pk.hScale * 0.82, pk.z]} rotation={[0, pk.rotY, 0]}>
          {/* 6 overlapping radial ribs create natural soft pumpkin grooves */}
          {[0, 1, 2, 3, 4, 5].map((rib) => {
            const a = (rib * Math.PI) / 3;
            const off = pk.r * 0.26;
            return (
              <mesh
                key={rib}
                position={[Math.cos(a) * off, 0, Math.sin(a) * off]}
                scale={[pk.r * 0.78, pk.r * pk.hScale, pk.r * 0.78]}
                raycast={noRay}
              >
                <sphereGeometry args={[1, 12, 10]} />
                <meshStandardMaterial color={pk.color} roughness={0.88} />
              </mesh>
            );
          })}
          {/* Cute curved olive-green stem */}
          <mesh position={[0, pk.r * pk.hScale * 0.96, 0]} rotation={[0.18, 0, -0.14]} raycast={noRay}>
            <cylinderGeometry args={[pk.r * 0.1, pk.r * 0.16, pk.r * 0.42, 7]} />
            <meshStandardMaterial color="#5F7B45" roughness={0.9} />
          </mesh>
        </group>
      ))}

      {/* Olive vines */}
      {vines.length > 0 && (
        <instancedMesh ref={vineRef} args={[undefined, undefined, vines.length]} raycast={noRay} frustumCulled={false}>
          <cylinderGeometry args={[1, 1, 1, 6]} />
          <meshStandardMaterial color="#ffffff" roughness={0.92} />
        </instancedMesh>
      )}

      {/* Rounded pumpkin leaves */}
      {leaves.length > 0 && (
        <instancedMesh ref={leafRef} args={[undefined, undefined, leaves.length]} raycast={noRay} frustumCulled={false}>
          <circleGeometry args={[1, 10]} />
          <meshStandardMaterial color="#ffffff" roughness={0.92} side={THREE.DoubleSide} />
        </instancedMesh>
      )}
    </group>
  );
}

/**
 * Cute miniature scarecrow (Stage 7-1-5): decorative background prop near the wheat field (non-interactive).
 * Round beige head with tiny eyes & smile, straw hat, orange plaid shirt, brown overalls, straw cuffs & wooden post.
 */
export function Scarecrow({
  position,
  rotY = 0,
}: {
  position: [number, number, number];
  rotY?: number;
}) {
  // Cozy warm orange plaid CanvasTexture for the shirt (disposed on unmount)
  const plaidTex = useMemo(() => {
    if (typeof document === "undefined") return null;
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const g = c.getContext("2d")!;
    g.fillStyle = "#E08748";
    g.fillRect(0, 0, 128, 128);
    g.fillStyle = "rgba(182,88,52,0.45)";
    for (let i = 0; i < 128; i += 32) {
      g.fillRect(i, 0, 12, 128);
      g.fillRect(0, i, 128, 12);
    }
    g.fillStyle = "rgba(252,232,196,0.52)";
    for (let i = 16; i < 128; i += 32) {
      g.fillRect(i, 0, 4, 128);
      g.fillRect(0, i, 128, 4);
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(2, 2);
    return t;
  }, []);
  useEffect(() => () => plaidTex?.dispose(), [plaidTex]);

  const straw = "#E2C276";
  const wood = "#8E6344";
  const overalls = "#855D40";

  return (
    <group position={position} rotation={[0, rotY, 0]}>
      {/* Wooden support post planted into the ground */}
      <mesh position={[0, 0.56, 0]} raycast={noRay}>
        <cylinderGeometry args={[0.045, 0.055, 1.24, 10]} />
        <meshStandardMaterial color={wood} roughness={0.92} />
      </mesh>
      {/* Horizontal wooden arm crossbar */}
      <mesh position={[0, 1.02, 0]} rotation={[0, 0, Math.PI / 2]} raycast={noRay}>
        <cylinderGeometry args={[0.032, 0.032, 1.18, 8]} />
        <meshStandardMaterial color={wood} roughness={0.92} />
      </mesh>

      {/* Orange plaid shirt torso */}
      <mesh position={[0, 0.94, 0]} scale={[1.05, 1, 0.82]} raycast={noRay}>
        <cylinderGeometry args={[0.17, 0.21, 0.44, 14]} />
        <meshStandardMaterial map={plaidTex} color="#ffffff" roughness={0.9} />
      </mesh>
      {/* Outstretched plaid sleeves */}
      {([-1, 1] as const).map((dir) => (
        <group key={dir} position={[dir * 0.34, 1.02, 0]}>
          <mesh rotation={[0, 0, Math.PI / 2]} raycast={noRay}>
            <cylinderGeometry args={[0.068, 0.082, 0.42, 10]} />
            <meshStandardMaterial map={plaidTex} color="#ffffff" roughness={0.9} />
          </mesh>
          {/* Straw peeking out of sleeve cuffs */}
          {[-0.03, 0, 0.03].map((oy, si) => (
            <mesh key={si} position={[dir * 0.24, oy, (si - 1) * 0.025]} rotation={[0, 0, dir * (Math.PI / 2 + (si - 1) * 0.22)]} raycast={noRay}>
              <coneGeometry args={[0.022, 0.14, 5]} />
              <meshStandardMaterial color={straw} roughness={0.92} />
            </mesh>
          ))}
        </group>
      ))}

      {/* Brown overalls lower body + bib + shoulder straps */}
      <mesh position={[0, 0.72, 0]} scale={[1.08, 1, 0.86]} raycast={noRay}>
        <cylinderGeometry args={[0.20, 0.22, 0.24, 14]} />
        <meshStandardMaterial color={overalls} roughness={0.92} />
      </mesh>
      {/* Overall bib front & back (360° finished) */}
      <mesh position={[0, 0.92, 0.145]} raycast={noRay}>
        <boxGeometry args={[0.22, 0.2, 0.04]} />
        <meshStandardMaterial color={overalls} roughness={0.92} />
      </mesh>
      <mesh position={[0, 0.92, -0.145]} raycast={noRay}>
        <boxGeometry args={[0.22, 0.2, 0.04]} />
        <meshStandardMaterial color={overalls} roughness={0.92} />
      </mesh>
      {/* Two shoulder straps & tiny cream buttons */}
      {([-0.085, 0.085] as const).map((sx, i) => (
        <group key={i}>
          <mesh position={[sx, 1.08, 0]} raycast={noRay}>
            <boxGeometry args={[0.042, 0.18, 0.30]} />
            <meshStandardMaterial color={overalls} roughness={0.92} />
          </mesh>
          <mesh position={[sx, 0.99, 0.168]} raycast={noRay}>
            <sphereGeometry args={[0.018, 8, 8]} />
            <meshStandardMaterial color="#F6E6C8" roughness={0.85} />
          </mesh>
        </group>
      ))}
      {/* Short trouser legs + straw peeking out at the bottom */}
      {([-0.1, 0.1] as const).map((lx, i) => (
        <group key={i} position={[lx, 0.54, 0]}>
          <mesh raycast={noRay}>
            <cylinderGeometry args={[0.075, 0.068, 0.18, 10]} />
            <meshStandardMaterial color={overalls} roughness={0.92} />
          </mesh>
          {[-0.025, 0, 0.025].map((ox, si) => (
            <mesh key={si} position={[ox, -0.12, (si - 1) * 0.02]} rotation={[0.15 * (si - 1), 0, Math.PI + (si - 1) * 0.2]} raycast={noRay}>
              <coneGeometry args={[0.02, 0.12, 5]} />
              <meshStandardMaterial color={straw} roughness={0.92} />
            </mesh>
          ))}
        </group>
      ))}

      {/* Cute round beige burlap head */}
      <group position={[0, 1.33, 0]}>
        <mesh scale={[1, 0.96, 0.96]} raycast={noRay}>
          <sphereGeometry args={[0.21, 16, 14]} />
          <meshStandardMaterial color="#EAD5B5" roughness={0.9} />
        </mesh>
        {/* Tiny dark-brown eyes */}
        {([-0.065, 0.065] as const).map((ex, i) => (
          <mesh key={i} position={[ex, 0.025, 0.188]} raycast={noRay}>
            <sphereGeometry args={[0.022, 8, 8]} />
            <meshStandardMaterial color="#4A3527" roughness={0.8} />
          </mesh>
        ))}
        {/* Soft rosy cheeks */}
        {([-0.11, 0.11] as const).map((cx, i) => (
          <mesh key={i} position={[cx, -0.02, 0.168]} scale={[1.2, 0.75, 0.5]} raycast={noRay}>
            <sphereGeometry args={[0.026, 8, 8]} />
            <meshStandardMaterial color="#E49E8E" roughness={0.9} />
          </mesh>
        ))}
        {/* Gentle smiling mouth (3 small curved beads) */}
        {([-0.032, 0, 0.032] as const).map((mx, i) => (
          <mesh key={i} position={[mx, i === 1 ? -0.056 : -0.046, 0.194]} raycast={noRay}>
            <sphereGeometry args={[0.012, 8, 8]} />
            <meshStandardMaterial color="#6D4B38" roughness={0.85} />
          </mesh>
        ))}

        {/* Cute tilted beige straw hat */}
        <group position={[0, 0.15, -0.01]} rotation={[-0.08, 0, 0.12]}>
          {/* Wide soft hat brim */}
          <mesh scale={[1, 0.14, 1]} raycast={noRay}>
            <cylinderGeometry args={[0.35, 0.37, 0.16, 18]} />
            <meshStandardMaterial color="#DFC084" roughness={0.92} />
          </mesh>
          {/* Rounded hat crown */}
          <mesh position={[0, 0.1, 0]} scale={[1, 0.85, 1]} raycast={noRay}>
            <sphereGeometry args={[0.19, 16, 12]} />
            <meshStandardMaterial color="#E5C88E" roughness={0.92} />
          </mesh>
          {/* Warm terracotta hatband */}
          <mesh position={[0, 0.042, 0]} raycast={noRay}>
            <cylinderGeometry args={[0.196, 0.2, 0.045, 16]} />
            <meshStandardMaterial color="#C86D4B" roughness={0.88} />
          </mesh>
        </group>
      </group>
    </group>
  );
}
