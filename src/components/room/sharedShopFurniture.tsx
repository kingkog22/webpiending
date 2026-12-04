import * as THREE from "three";
import { Sparkles } from "@react-three/drei";

/** Warm pastel miniature palette matching STARTER_PALETTE in Models.tsx (kept local to avoid circular imports). */
const PAL = {
  ivory: "#FFF5E6",
  wood: "#D6B38A",
  woodTrim: "#C4A077",
  woodDark: "#9E7852",
  cream: "#EADCCB",
  pink: "#F4C5CC",
  pinkDeep: "#E48FA1",
  sage: "#BDD3B1",
  sageDeep: "#9AB88C",
  blue: "#C5DCEB",
  lavender: "#DCD0ED",
  metal: "#55555B",
  silver: "#CFD6E0",
} as const;

const Mat = ({ color, rough = 0.78, metal = 0 }: { color: string; rough?: number; metal?: number }) => (
  <meshStandardMaterial color={color} roughness={rough} metalness={metal} />
);

const GlowMat = ({
  color,
  emissive = color,
  intensity = 1.2,
  rough = 0.3,
}: {
  color: string;
  emissive?: string;
  intensity?: number;
  rough?: number;
}) => (
  <meshStandardMaterial
    color={color}
    emissive={emissive}
    emissiveIntensity={intensity}
    roughness={rough}
    toneMapped={false}
  />
);

const rboxCache = new Map<string, THREE.ExtrudeGeometry>();
function getRoundedBoxGeo(w: number, h: number, d: number, radius: number): THREE.ExtrudeGeometry {
  const b = Math.min(radius, w * 0.28, h * 0.28, d * 0.28);
  const key = `${w.toFixed(3)}|${h.toFixed(3)}|${d.toFixed(3)}|${b.toFixed(3)}`;
  const cached = rboxCache.get(key);
  if (cached) return cached;

  const iw = Math.max(0.002, w - b * 2);
  const ih = Math.max(0.002, h - b * 2);
  const id = Math.max(0.002, d - b * 2);
  const r2d = Math.min(b * 0.85, iw * 0.45, ih * 0.45);
  const x0 = -iw / 2;
  const y0 = -ih / 2;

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

function RBox({
  p,
  s,
  c,
  rad = 0.03,
  rough = 0.82,
  metal = 0,
  rot,
  cast = true,
  receive = true,
}: {
  p: [number, number, number];
  s: [number, number, number];
  c: string;
  rad?: number;
  rough?: number;
  metal?: number;
  rot?: [number, number, number];
  cast?: boolean;
  receive?: boolean;
}) {
  const geo = getRoundedBoxGeo(s[0], s[1], s[2], rad);
  return (
    <mesh geometry={geo} position={p} {...(rot ? { rotation: rot } : {})} castShadow={cast} receiveShadow={receive}>
      <Mat color={c} rough={rough} metal={metal} />
    </mesh>
  );
}

function Box({
  p,
  s,
  c,
  rough = 0.8,
  rot,
  cast = true,
}: {
  p: [number, number, number];
  s: [number, number, number];
  c: string;
  rough?: number;
  rot?: [number, number, number];
  cast?: boolean;
}) {
  return (
    <mesh position={p} {...(rot ? { rotation: rot } : {})} castShadow={cast} receiveShadow>
      <boxGeometry args={s} />
      <Mat color={c} rough={rough} />
    </mesh>
  );
}

/** Deterministic ball-pit pile: 46 balls across 2 organic layers with varied radii (0.082–0.128). */
const BALLPIT_BALLS: { pos: [number, number, number]; r: number; color: string }[] = (() => {
  const palette = ["#ffb7c5", "#ffe39a", "#bfe8f5", "#d9cdf3", "#b9e4d0", "#ffcfa8", "#ffa4bd", "#fff2ba"];
  const balls: { pos: [number, number, number]; r: number; color: string }[] = [];
  let seed = 4219;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  // Bottom dense layer (30 balls)
  const cols = 6;
  const rows = 5;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const bx = -0.56 + (c / (cols - 1)) * 1.12 + (rand() - 0.5) * 0.14;
      const bz = -0.54 + (r / (rows - 1)) * 1.08 + (rand() - 0.5) * 0.14;
      const rad = 0.086 + rand() * 0.04;
      balls.push({
        pos: [
          THREE.MathUtils.clamp(bx, -0.6, 0.6),
          0.085 + rad * 0.82 + rand() * 0.03,
          THREE.MathUtils.clamp(bz, -0.6, 0.6),
        ],
        r: rad,
        color: palette[(r * cols + c) % palette.length]!,
      });
    }
  }
  // Upper overflowing mound layer (16 balls)
  for (let i = 0; i < 16; i++) {
    const angle = (i / 16) * Math.PI * 2 + rand() * 0.4;
    const dist = 0.12 + rand() * 0.44;
    const rad = 0.082 + rand() * 0.042;
    balls.push({
      pos: [
        THREE.MathUtils.clamp(Math.cos(angle) * dist, -0.56, 0.56),
        0.22 + rand() * 0.085,
        THREE.MathUtils.clamp(Math.sin(angle) * dist, -0.56, 0.56),
      ],
      r: rad,
      color: palette[(i * 3 + 2) % palette.length]!,
    });
  }
  return balls;
})();

/** Deterministic popcorn kernels piled inside the popcorn machine glass chamber (34 kernels). */
const POPCORN_KERNELS: { pos: [number, number, number]; r: number; color: string }[] = (() => {
  const colors = ["#ffe373", "#fff0a6", "#ffd252", "#fff6c8", "#ffdc63"];
  const list: { pos: [number, number, number]; r: number; color: string }[] = [];
  let seed = 8831;
  const rand = () => {
    seed = (seed * 48271) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 34; i++) {
    const layer = i < 20 ? 0 : i < 30 ? 1 : 2;
    const spread = layer === 0 ? 0.24 : layer === 1 ? 0.18 : 0.1;
    const x = (rand() - 0.5) * 2 * spread;
    const z = (rand() - 0.5) * 2 * (spread * 0.85);
    const y = 0.77 + layer * 0.055 + rand() * 0.035;
    const r = 0.032 + rand() * 0.018;
    list.push({ pos: [x, y, z], r, color: colors[i % colors.length]! });
  }
  return list;
})();

/** Mini plush bear helper for the claw machine showcase. */
function MiniBearPlush({
  position,
  rotation = [0, 0, 0],
  fur,
  belly,
}: {
  position: [number, number, number];
  rotation?: [number, number, number];
  fur: string;
  belly: string;
}) {
  return (
    <group position={position} rotation={rotation}>
      {/* Plump body */}
      <mesh position={[0, 0.055, 0]} scale={[1.05, 1, 0.92]} castShadow>
        <sphereGeometry args={[0.068, 14, 14]} />
        <Mat color={fur} rough={0.92} />
      </mesh>
      <mesh position={[0, 0.052, 0.048]} scale={[0.75, 0.75, 0.45]}>
        <sphereGeometry args={[0.048, 12, 12]} />
        <Mat color={belly} rough={0.92} />
      </mesh>
      {/* Head */}
      <mesh position={[0, 0.145, 0.008]} castShadow>
        <sphereGeometry args={[0.062, 14, 14]} />
        <Mat color={fur} rough={0.9} />
      </mesh>
      {/* Round ears */}
      {[-0.046, 0.046].map((ex, i) => (
        <mesh key={i} position={[ex, 0.198, 0.004]}>
          <sphereGeometry args={[0.022, 10, 10]} />
          <Mat color={fur} rough={0.9} />
        </mesh>
      ))}
      {/* Snout & eyes */}
      <mesh position={[0, 0.132, 0.062]} scale={[1.15, 0.82, 0.7]}>
        <sphereGeometry args={[0.022, 10, 10]} />
        <Mat color={belly} rough={0.9} />
      </mesh>
      <mesh position={[0, 0.138, 0.078]}>
        <sphereGeometry args={[0.007, 8, 8]} />
        <Mat color="#3b2a22" rough={0.4} />
      </mesh>
      {[-0.022, 0.022].map((ex, i) => (
        <mesh key={i} position={[ex, 0.154, 0.06]}>
          <sphereGeometry args={[0.007, 8, 8]} />
          <Mat color="#231a16" rough={0.3} />
        </mesh>
      ))}
      {/* Tiny paws */}
      {[-0.052, 0.052].map((px, i) => (
        <mesh key={i} position={[px, 0.032, 0.042]}>
          <sphereGeometry args={[0.022, 10, 10]} />
          <Mat color={fur} rough={0.92} />
        </mesh>
      ))}
    </group>
  );
}

/** Mini plush rabbit helper for the claw machine showcase. */
function MiniRabbitPlush({
  position,
  rotation = [0, 0, 0],
  fur,
  innerEar,
}: {
  position: [number, number, number];
  rotation?: [number, number, number];
  fur: string;
  innerEar: string;
}) {
  return (
    <group position={position} rotation={rotation}>
      <mesh position={[0, 0.052, 0]} scale={[1, 1.05, 0.92]} castShadow>
        <sphereGeometry args={[0.064, 14, 14]} />
        <Mat color={fur} rough={0.92} />
      </mesh>
      <mesh position={[0, 0.138, 0.006]} castShadow>
        <sphereGeometry args={[0.058, 14, 14]} />
        <Mat color={fur} rough={0.9} />
      </mesh>
      {/* Tall bunny ears */}
      {[-0.026, 0.026].map((ex, i) => (
        <group key={i} position={[ex, 0.222, 0.004]} rotation={[0.08, 0, i === 0 ? 0.14 : -0.14]}>
          <mesh scale={[0.42, 1.35, 0.34]}>
            <sphereGeometry args={[0.038, 10, 10]} />
            <Mat color={fur} rough={0.9} />
          </mesh>
          <mesh position={[0, -0.004, 0.009]} scale={[0.25, 0.95, 0.22]}>
            <sphereGeometry args={[0.034, 8, 8]} />
            <Mat color={innerEar} rough={0.9} />
          </mesh>
        </group>
      ))}
      {/* Eyes + rosy blush */}
      {[-0.02, 0.02].map((ex, i) => (
        <mesh key={i} position={[ex, 0.146, 0.056]}>
          <sphereGeometry args={[0.007, 8, 8]} />
          <Mat color="#231a16" rough={0.3} />
        </mesh>
      ))}
      {[-0.034, 0.034].map((cx, i) => (
        <mesh key={i} position={[cx, 0.132, 0.048]} scale={[1, 0.7, 0.5]}>
          <sphereGeometry args={[0.011, 8, 8]} />
          <Mat color="#ffa6be" rough={0.9} />
        </mesh>
      ))}
    </group>
  );
}

/** Crisp 3D block letter builder for the photobooth "PHOTO" sign (no Canvas/SSR dependency). */
function PhotoSignLetters() {
  const bar = (x: number, y: number, w: number, h: number, key: string) => (
    <mesh key={key} position={[x, y, 0.028]}>
      <boxGeometry args={[w, h, 0.014]} />
      <GlowMat color="#ffffff" emissive="#fff8fc" intensity={0.95} rough={0.25} />
    </mesh>
  );
  const t = 0.018;
  return (
    <group>
      {/* P (x = -0.26) */}
      {bar(-0.295, 0, t, 0.095, "p1")}
      {bar(-0.262, 0.038, 0.064, t, "p2")}
      {bar(-0.262, 0.002, 0.064, t, "p3")}
      {bar(-0.236, 0.02, t, 0.052, "p4")}
      {/* H (x = -0.13) */}
      {bar(-0.165, 0, t, 0.095, "h1")}
      {bar(-0.105, 0, t, 0.095, "h2")}
      {bar(-0.135, 0, 0.06, t, "h3")}
      {/* O (x = 0) */}
      {bar(-0.034, 0, t, 0.095, "o1")}
      {bar(0.034, 0, t, 0.095, "o2")}
      {bar(0, 0.039, 0.068, t, "o3")}
      {bar(0, -0.039, 0.068, t, "o4")}
      {/* T (x = 0.13) */}
      {bar(0.132, 0.039, 0.076, t, "t1")}
      {bar(0.132, -0.005, t, 0.086, "t2")}
      {/* O (x = 0.26) */}
      {bar(0.228, 0, t, 0.095, "o21")}
      {bar(0.296, 0, t, 0.095, "o22")}
      {bar(0.262, 0.039, 0.068, t, "o23")}
      {bar(0.262, -0.039, 0.068, t, "o24")}
    </group>
  );
}

let tentBackGeoCache: THREE.ExtrudeGeometry | null = null;
/** Flat A-frame rear triangular canvas wall for campingtent, flush with roof slopes. */
function getTentBackGeo(): THREE.ExtrudeGeometry {
  if (tentBackGeoCache) return tentBackGeoCache;
  const s = new THREE.Shape();
  s.moveTo(-0.73, 0.03);
  s.lineTo(0.73, 0.03);
  s.lineTo(0, 1.33);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.04, bevelEnabled: false });
  geo.translate(0, 0, -0.02);
  geo.computeVertexNormals();
  tentBackGeoCache = geo;
  return geo;
}

let beanbagGeoCache: THREE.LatheGeometry | null = null;
let beanbagSeamGeoCache: THREE.TubeGeometry | null = null;
let softFlameGeoCache: THREE.LatheGeometry | null = null;
let teardropBackGeoCache: THREE.LatheGeometry | null = null;
let leafChairBladeGeoCache: THREE.ExtrudeGeometry | null = null;

/**
 * Plump organic leaf blade geometry (base at (0, 0, 0), pointed tip at (0, 0.68, 0))
 * used for both the backrest and horizontal seat of the 1-person leaf chair (`leafchair`).
 */
function getLeafChairBladeGeo(): THREE.ExtrudeGeometry {
  if (leafChairBladeGeoCache) return leafChairBladeGeoCache;
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.bezierCurveTo(0.24, 0.05, 0.36, 0.28, 0.25, 0.5);
  s.bezierCurveTo(0.18, 0.61, 0.07, 0.66, 0, 0.72);
  s.bezierCurveTo(-0.07, 0.66, -0.18, 0.61, -0.25, 0.5);
  s.bezierCurveTo(-0.36, 0.28, -0.24, 0.05, 0, 0);

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.065,
    bevelEnabled: true,
    bevelThickness: 0.038,
    bevelSize: 0.032,
    bevelSegments: 4,
    curveSegments: 18,
  });
  geo.translate(0, 0, -0.0325);
  geo.computeVertexNormals();
  leafChairBladeGeoCache = geo;
  return geo;
}

/**
 * Plump pear/teardrop backrest silhouette rising smoothly behind the scooped seat of 1-person beanbag chairs.
 * Ordered bottom-to-top for outward normals; gently flattened along Z with a soft lumbar hollow on the front (+z).
 */
function getTeardropBackGeo(): THREE.LatheGeometry {
  if (teardropBackGeoCache) return teardropBackGeoCache;
  const profile = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.32, 0.02),
    new THREE.Vector2(0.39, 0.14),
    new THREE.Vector2(0.38, 0.3),
    new THREE.Vector2(0.33, 0.48),
    new THREE.Vector2(0.26, 0.64),
    new THREE.Vector2(0.16, 0.75),
    new THREE.Vector2(0.06, 0.8),
    new THREE.Vector2(0.0, 0.81),
  ];
  const geo = new THREE.LatheGeometry(profile, 32);
  const pos = geo.attributes["position"] as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    let z = pos.getZ(i) * 0.72;
    // Soft lumbar cradle indentation on the front (+z) face of the backrest
    if (z > 0 && y > 0.12 && y < 0.68) {
      const hMask = Math.sin(((y - 0.12) / 0.56) * Math.PI);
      const xMask = Math.max(0, 1 - (x / 0.34) ** 2);
      z -= 0.065 * hMask * xMask;
    }
    pos.setXYZ(i, x * 1.05, y, z);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  teardropBackGeoCache = geo;
  return geo;
}

/** Shared sculpted teardrop 1-person beanbag chair base (scooped sitting bowl + rising teardrop backrest + side bolsters). */
function TeardropBeanbagChair({
  bodyColor,
  seatColor,
  seamColor,
}: {
  bodyColor: string;
  seatColor: string;
  seamColor: string;
}) {
  return (
    <group>
      {/* Plump lower seat base with scooped top depression & side stitched seams */}
      <SculptedBeanbag
        position={[0, 0, 0.07]}
        scale={[0.84, 0.72, 0.9]}
        color={bodyColor}
        seamColor={seamColor}
        tagColor={seatColor}
      />
      {/* Soft contrasting scooped seat inlay cushion highlighting the dipped sitting hollow */}
      <SculptedBeanbag
        position={[0, 0.135, 0.14]}
        scale={[0.56, 0.38, 0.56]}
        color={seatColor}
        seamColor={seamColor}
        tagColor={bodyColor}
      />
      {/* Tall tapered teardrop backrest rising behind the seat */}
      <mesh geometry={getTeardropBackGeo()} position={[0, 0.06, -0.17]} rotation={[-0.18, 0, 0]} castShadow receiveShadow>
        <Mat color={bodyColor} rough={0.94} />
      </mesh>
      {/* Curved stitched seam piping framing the backrest arch */}
      <mesh position={[0, 0.45, -0.19]} rotation={[-0.18, 0, 0]}>
        <torusGeometry args={[0.315, 0.011, 8, 28, Math.PI]} />
        <Mat color={seamColor} rough={0.88} />
      </mesh>
      {/* Two hip-cradling side armrest bolsters merging backrest into seat */}
      {[-0.31, 0.31].map((bx, i) => (
        <mesh
          key={`bolster-${i}`}
          position={[bx, 0.25, 0.01]}
          rotation={[0.25, i === 0 ? 0.26 : -0.26, i === 0 ? 0.22 : -0.22]}
          scale={[0.62, 0.76, 1.15]}
          castShadow
          receiveShadow
        >
          <sphereGeometry args={[0.19, 16, 14]} />
          <Mat color={bodyColor} rough={0.94} />
        </mesh>
      ))}
    </group>
  );
}

/**
 * Smooth stylized clay/teardrop 3D flame tongue (height = 1.0, soft rounded base, gently curved S-tip).
 * Avoids rigid traffic-cone silhouettes in campfire.
 */
function getSoftFlameGeo(): THREE.LatheGeometry {
  if (softFlameGeoCache) return softFlameGeoCache;
  const profile = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.2, 0.035),
    new THREE.Vector2(0.34, 0.14),
    new THREE.Vector2(0.37, 0.28),
    new THREE.Vector2(0.31, 0.46),
    new THREE.Vector2(0.21, 0.65),
    new THREE.Vector2(0.11, 0.83),
    new THREE.Vector2(0.038, 0.95),
    new THREE.Vector2(0.0, 1.0),
  ];
  const geo = new THREE.LatheGeometry(profile, 22);
  const pos = geo.attributes["position"] as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const bendX = Math.sin(y * Math.PI * 1.45) * 0.12 * y;
    const bendZ = Math.cos(y * Math.PI * 1.1) * 0.045 * y;
    pos.setXYZ(i, x + bendX, y, z + bendZ);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  softFlameGeoCache = geo;
  return geo;
}

/**
 * Sculpted plump beanbag cushion (unit radius ~0.5, height ~0.46) with a soft concave top center dimple
 * and tactile radial fabric folds radiating outward from the center depression.
 */
function getBeanbagGeo(): THREE.LatheGeometry {
  if (beanbagGeoCache) return beanbagGeoCache;
  const profile = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.33, 0.0),
    new THREE.Vector2(0.46, 0.05),
    new THREE.Vector2(0.51, 0.155),
    new THREE.Vector2(0.495, 0.27),
    new THREE.Vector2(0.435, 0.375),
    new THREE.Vector2(0.32, 0.452),
    new THREE.Vector2(0.205, 0.456),
    new THREE.Vector2(0.11, 0.398),
    new THREE.Vector2(0.045, 0.358),
    new THREE.Vector2(0.0, 0.35),
  ];
  const geo = new THREE.LatheGeometry(profile, 44);
  const pos = geo.attributes["position"] as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z);
    if (y > 0.25 && r > 0.03 && r < 0.47) {
      const ang = Math.atan2(z, x);
      const topMask = Math.sin(THREE.MathUtils.clamp((r - 0.03) / 0.44, 0, 1) * Math.PI);
      const fold = (Math.sin(ang * 6) * 0.018 + Math.cos(ang * 10 + 0.6) * 0.007) * topMask;
      pos.setY(i, y + fold);
    }
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  beanbagGeoCache = geo;
  return geo;
}

/** Curved meridian piping seam running along the outer side profile of the sculpted beanbag. */
function getBeanbagSeamGeo(): THREE.TubeGeometry {
  if (beanbagSeamGeoCache) return beanbagSeamGeoCache;
  const pts = [
    new THREE.Vector3(0.37, 0.015, 0),
    new THREE.Vector3(0.47, 0.065, 0),
    new THREE.Vector3(0.516, 0.16, 0),
    new THREE.Vector3(0.502, 0.275, 0),
    new THREE.Vector3(0.442, 0.38, 0),
    new THREE.Vector3(0.326, 0.456, 0),
    new THREE.Vector3(0.206, 0.46, 0),
    new THREE.Vector3(0.11, 0.402, 0),
  ];
  const curve = new THREE.CatmullRomCurve3(pts);
  beanbagSeamGeoCache = new THREE.TubeGeometry(curve, 24, 0.013, 8, false);
  return beanbagSeamGeoCache;
}

/** Reusable sculpted beanbag pouf/cushion with concave top dimple folds + stitched side seams. */
export function SculptedBeanbag({
  color,
  seamColor,
  tagColor = PAL.ivory,
  scale = [1, 1, 1],
  position = [0, 0, 0],
}: {
  color: string;
  seamColor: string;
  tagColor?: string;
  scale?: [number, number, number];
  position?: [number, number, number];
}) {
  return (
    <group position={position} scale={scale}>
      <mesh geometry={getBeanbagGeo()} castShadow receiveShadow>
        <Mat color={color} rough={0.94} />
      </mesh>
      {/* 4 vertical stitched side panel seams (piping) */}
      {[0, Math.PI / 2, Math.PI, (Math.PI * 3) / 2].map((ang, i) => (
        <mesh key={`vseam-${i}`} geometry={getBeanbagSeamGeo()} rotation={[0, ang, 0]}>
          <Mat color={seamColor} rough={0.88} />
        </mesh>
      ))}
      {/* Horizontal side belt seam piping wrapping the mid-belly */}
      <mesh position={[0, 0.19, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.508, 0.012, 8, 36]} />
        <Mat color={seamColor} rough={0.88} />
      </mesh>
      {/* Soft center tuft crease knot inside the concave top dimple */}
      <mesh position={[0, 0.356, 0]} scale={[1, 0.45, 1]}>
        <sphereGeometry args={[0.044, 12, 10]} />
        <Mat color={seamColor} rough={0.9} />
      </mesh>
      {/* Small woven fabric brand tag stitched into the right side seam */}
      <RBox p={[0.516, 0.19, 0.04]} s={[0.036, 0.052, 0.012]} rad={0.004} c={tagColor} rot={[0, 0.25, -0.1]} />
    </group>
  );
}

/**
 * Renders upgraded & newly added shared-room shop furniture (9 improved + 4 new = 13 models).
 * Returns null for ids handled elsewhere in Models.tsx.
 */
export function renderSharedShopFurniture(id: string) {
  switch (id) {
    /* -------------------- 1. 흔들목마 (개선) -------------------- */
    case "rockinghorse":
      return (
        <group>
          {/* Curved wooden rocker rails (left & right) */}
          {[-0.21, 0.21].map((z, sideIdx) => (
            <group key={`rail-${sideIdx}`} position={[0, 0, z]}>
              {[
                [-0.42, 0.14, 0.36],
                [-0.26, 0.078, 0.21],
                [-0.09, 0.048, 0.07],
                [0.09, 0.048, -0.07],
                [0.26, 0.078, -0.21],
                [0.42, 0.14, -0.36],
              ].map(([rx, ry, rz], i) => (
                <RBox
                  key={i}
                  p={[rx!, ry!, 0]}
                  s={[0.19, 0.055, 0.058]}
                  rad={0.016}
                  c={PAL.woodTrim}
                  rot={[0, 0, rz!]}
                />
              ))}
            </group>
          ))}
          {/* Rocker crossbars */}
          <RBox p={[-0.24, 0.095, 0]} s={[0.06, 0.04, 0.42]} rad={0.012} c={PAL.wood} />
          <RBox p={[0.24, 0.095, 0]} s={[0.06, 0.04, 0.42]} rad={0.012} c={PAL.wood} />

          {/* 4 angled wooden legs connecting torso to rockers */}
          {[
            [-0.2, 0.24, -0.13, -0.18],
            [-0.2, 0.24, 0.13, -0.18],
            [0.2, 0.24, -0.13, 0.18],
            [0.2, 0.24, 0.13, 0.18],
          ].map(([lx, ly, lz, rotZ], i) => (
            <mesh key={`leg-${i}`} position={[lx!, ly!, lz!]} rotation={[0, 0, rotZ!]} castShadow>
              <cylinderGeometry args={[0.044, 0.036, 0.34, 12]} />
              <Mat color={PAL.ivory} rough={0.82} />
            </mesh>
          ))}
          {/* Cute pastel hoof tips */}
          {[
            [-0.24, 0.105, -0.13],
            [-0.24, 0.105, 0.13],
            [0.24, 0.105, -0.13],
            [0.24, 0.105, 0.13],
          ].map(([hx, hy, hz], i) => (
            <mesh key={`hoof-${i}`} position={[hx!, hy!, hz!]} castShadow>
              <cylinderGeometry args={[0.042, 0.044, 0.055, 12]} />
              <Mat color={PAL.pinkDeep} rough={0.78} />
            </mesh>
          ))}

          {/* Plump rounded horse body */}
          <RBox p={[0, 0.42, 0]} s={[0.56, 0.27, 0.29]} rad={0.11} c={PAL.ivory} rough={0.82} />
          <mesh position={[-0.22, 0.43, 0]} scale={[0.9, 0.96, 1]} castShadow>
            <sphereGeometry args={[0.138, 16, 16]} />
            <Mat color={PAL.ivory} rough={0.82} />
          </mesh>
          <mesh position={[0.21, 0.45, 0]} scale={[0.95, 0.98, 1]} castShadow>
            <sphereGeometry args={[0.136, 16, 16]} />
            <Mat color={PAL.ivory} rough={0.82} />
          </mesh>

          {/* Soft pastel pink saddle & trim */}
          <RBox p={[-0.03, 0.555, 0]} s={[0.28, 0.065, 0.31]} rad={0.028} c={PAL.pinkDeep} rough={0.86} />
          <RBox p={[-0.03, 0.525, 0]} s={[0.22, 0.05, 0.32]} rad={0.016} c="#ffe39a" rough={0.72} />

          {/* Tapered rounded neck + handle pegs */}
          <mesh position={[0.26, 0.62, 0]} rotation={[0, 0, -0.26]} castShadow>
            <cylinderGeometry args={[0.088, 0.118, 0.3, 16]} />
            <Mat color={PAL.ivory} rough={0.82} />
          </mesh>
          <mesh position={[0.29, 0.72, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
            <cylinderGeometry args={[0.018, 0.018, 0.34, 10]} />
            <Mat color={PAL.woodTrim} />
          </mesh>
          {[-0.17, 0.17].map((hz, i) => (
            <mesh key={`grip-${i}`} position={[0.29, 0.72, hz]}>
              <sphereGeometry args={[0.024, 10, 10]} />
              <Mat color={PAL.pinkDeep} />
            </mesh>
          ))}

          {/* Rounded head + cute pink muzzle + eyes & blush */}
          <mesh position={[0.31, 0.79, 0]} scale={[1.15, 0.96, 0.9]} castShadow>
            <sphereGeometry args={[0.118, 16, 16]} />
            <Mat color={PAL.ivory} rough={0.82} />
          </mesh>
          <mesh position={[0.42, 0.765, 0]} scale={[1.12, 0.86, 0.82]} castShadow>
            <sphereGeometry args={[0.086, 16, 16]} />
            <Mat color={PAL.pink} rough={0.84} />
          </mesh>
          {/* Eyes & rosy cheeks */}
          {[-0.088, 0.088].map((ez, i) => (
            <group key={`face-${i}`}>
              <mesh position={[0.36, 0.815, ez]}>
                <sphereGeometry args={[0.018, 10, 10]} />
                <Mat color="#2a2224" rough={0.3} />
              </mesh>
              <mesh position={[0.368, 0.822, ez * 1.12]}>
                <sphereGeometry args={[0.006, 8, 8]} />
                <Mat color="#ffffff" rough={0.2} />
              </mesh>
              <mesh position={[0.39, 0.778, ez * 0.96]} scale={[1, 0.7, 0.5]}>
                <sphereGeometry args={[0.022, 10, 10]} />
                <Mat color="#ff9fb6" rough={0.88} />
              </mesh>
            </group>
          ))}

          {/* Cute pointed horse ears (with pink inner ears) */}
          {[-0.055, 0.055].map((ez, i) => (
            <group key={`ear-${i}`} position={[0.27, 0.91, ez]} rotation={[i === 0 ? -0.22 : 0.22, 0, 0.14]}>
              <mesh castShadow>
                <coneGeometry args={[0.038, 0.105, 12]} />
                <Mat color={PAL.ivory} rough={0.82} />
              </mesh>
              <mesh position={[0.012, -0.006, 0]} scale={[0.55, 0.72, 0.65]}>
                <coneGeometry args={[0.032, 0.08, 10]} />
                <Mat color={PAL.pink} rough={0.85} />
              </mesh>
            </group>
          ))}

          {/* Fluffy pastel mane puffs along head & neck */}
          {[
            [0.33, 0.905, 0, 0.042],
            [0.24, 0.875, 0, 0.052],
            [0.20, 0.805, 0, 0.055],
            [0.175, 0.725, 0, 0.056],
            [0.155, 0.645, 0, 0.052],
            [0.135, 0.575, 0, 0.046],
          ].map(([mx, my, mz, mr], i) => (
            <mesh key={`mane-${i}`} position={[mx!, my!, mz!]} castShadow>
              <sphereGeometry args={[mr!, 12, 12]} />
              <Mat color={i % 2 === 0 ? "#f7b3c4" : "#f4c5cc"} rough={0.9} />
            </mesh>
          ))}

          {/* Fluffy curved tail puffs behind rump */}
          {[
            [-0.33, 0.48, 0, 0.055],
            [-0.39, 0.43, 0, 0.064],
            [-0.43, 0.355, 0, 0.058],
            [-0.45, 0.285, 0, 0.042],
          ].map(([tx, ty, tz, tr], i) => (
            <mesh key={`tail-${i}`} position={[tx!, ty!, tz!]} castShadow>
              <sphereGeometry args={[tr!, 12, 12]} />
              <Mat color={i % 2 === 0 ? "#f7b3c4" : "#f4c5cc"} rough={0.9} />
            </mesh>
          ))}
        </group>
      );

    /* -------------------- 3. 인형뽑기 기계 (개선) -------------------- */
    case "clawmachine":
      return (
        <group>
          {/* Pastel pink lower cabinet base */}
          <RBox p={[0, 0.36, 0]} s={[0.9, 0.72, 0.82]} rad={0.04} c={PAL.pink} />
          {/* Cream decorative side trim & front panel */}
          <RBox p={[0, 0.35, 0.405]} s={[0.76, 0.56, 0.03]} rad={0.02} c={PAL.ivory} />
          {/* Recessed prize chute door (left front) */}
          <RBox p={[-0.18, 0.25, 0.42]} s={[0.28, 0.28, 0.04]} rad={0.016} c="#43384c" rough={0.5} />
          <RBox p={[-0.18, 0.31, 0.438]} s={[0.22, 0.1, 0.015]} rad={0.008} c={PAL.pinkDeep} />
          {/* Coin slot (right front) */}
          <RBox p={[0.2, 0.3, 0.422]} s={[0.14, 0.2, 0.025]} rad={0.01} c={PAL.silver} metal={0.5} rough={0.35} />
          <Box p={[0.2, 0.33, 0.436]} s={[0.02, 0.06, 0.01]} c="#222" />

          {/* Front control ledge + joystick + grab button */}
          <RBox p={[0, 0.68, 0.45]} s={[0.84, 0.08, 0.18]} rad={0.024} c={PAL.pinkDeep} />
          {/* Joystick */}
          <mesh position={[-0.16, 0.74, 0.47]} castShadow>
            <cylinderGeometry args={[0.012, 0.012, 0.07, 10]} />
            <Mat color={PAL.silver} metal={0.6} rough={0.3} />
          </mesh>
          <mesh position={[-0.16, 0.785, 0.47]} castShadow>
            <sphereGeometry args={[0.032, 12, 12]} />
            <Mat color="#ff6f9c" rough={0.3} />
          </mesh>
          {/* Push button */}
          <mesh position={[0.12, 0.73, 0.47]} castShadow>
            <cylinderGeometry args={[0.038, 0.042, 0.026, 16]} />
            <GlowMat color="#ffe27a" emissive="#ffd040" intensity={0.65} />
          </mesh>

          {/* Interior floor mat of showcase */}
          <Box p={[0, 0.725, 0]} s={[0.82, 0.02, 0.74]} c="#fff3f8" />

          {/* 4 pastel corner pillars of glass case */}
          {[
            [-0.41, 1.12, -0.37],
            [0.41, 1.12, -0.37],
            [-0.41, 1.12, 0.37],
            [0.41, 1.12, 0.37],
          ].map(([px, py, pz], i) => (
            <RBox key={`post-${i}`} p={[px!, py!, pz!]} s={[0.065, 0.8, 0.065]} rad={0.016} c={PAL.pinkDeep} />
          ))}

          {/* Cute plushies piled inside (bears + rabbits + star pillow) */}
          <MiniBearPlush position={[-0.2, 0.73, 0.08]} rotation={[0, 0.35, 0]} fur="#c59062" belly="#f7e2c8" />
          <MiniRabbitPlush position={[0.18, 0.73, 0.1]} rotation={[0, -0.3, 0]} fur="#ffd6e5" innerEar="#ff9ab8" />
          <MiniBearPlush position={[0.02, 0.73, -0.15]} rotation={[0, 0.1, 0]} fur="#f5ebdc" belly="#ffffff" />
          <MiniRabbitPlush position={[-0.22, 0.73, -0.16]} rotation={[0, 0.55, 0]} fur="#d9cdf3" innerEar="#ffb6ce" />
          {/* Extra yellow plushie tucked in back-right */}
          <MiniBearPlush position={[0.23, 0.73, -0.14]} rotation={[0, -0.5, 0]} fur="#ffe18c" belly="#fff8de" />

          {/* Overhead crane gantry rails + metallic 3-prong claw */}
          <Box p={[0, 1.44, -0.02]} s={[0.76, 0.028, 0.035]} c={PAL.silver} rough={0.35} />
          <RBox p={[0.04, 1.41, 0.02]} s={[0.14, 0.07, 0.12]} rad={0.016} c={PAL.blue} />
          {/* Cable */}
          <mesh position={[0.04, 1.26, 0.02]}>
            <cylinderGeometry args={[0.008, 0.008, 0.26, 8]} />
            <Mat color={PAL.silver} metal={0.7} rough={0.25} />
          </mesh>
          {/* Claw hub + 3 angled metallic prongs */}
          <group position={[0.04, 1.13, 0.02]}>
            <mesh>
              <cylinderGeometry args={[0.036, 0.028, 0.045, 12]} />
              <Mat color={PAL.silver} metal={0.75} rough={0.22} />
            </mesh>
            {[0, (Math.PI * 2) / 3, (Math.PI * 4) / 3].map((ang, i) => (
              <group key={`prong-${i}`} rotation={[0, ang, 0]}>
                {/* Upper angled arm */}
                <mesh position={[0.045, -0.042, 0]} rotation={[0, 0, 0.58]}>
                  <boxGeometry args={[0.016, 0.09, 0.016]} />
                  <Mat color={PAL.silver} metal={0.8} rough={0.2} />
                </mesh>
                {/* Lower inward hook */}
                <mesh position={[0.055, -0.105, 0]} rotation={[0, 0, -0.45]}>
                  <boxGeometry args={[0.015, 0.075, 0.015]} />
                  <Mat color={PAL.silver} metal={0.8} rough={0.2} />
                </mesh>
              </group>
            ))}
          </group>

          {/* Transparent glass showcase panes */}
          {[
            { p: [0, 1.12, 0.37] as [number, number, number], s: [0.78, 0.74, 0.015] as [number, number, number] },
            { p: [0, 1.12, -0.37] as [number, number, number], s: [0.78, 0.74, 0.015] as [number, number, number] },
            { p: [-0.41, 1.12, 0] as [number, number, number], s: [0.015, 0.74, 0.7] as [number, number, number] },
            { p: [0.41, 1.12, 0] as [number, number, number], s: [0.015, 0.74, 0.7] as [number, number, number] },
          ].map((pane, i) => (
            <mesh key={`glass-${i}`} position={pane.p}>
              <boxGeometry args={pane.s} />
              <meshStandardMaterial color="#e8f6ff" transparent opacity={0.22} roughness={0.1} depthWrite={false} />
            </mesh>
          ))}

          {/* Rounded pastel marquee top header */}
          <RBox p={[0, 1.56, 0]} s={[0.92, 0.16, 0.84]} rad={0.04} c={PAL.pinkDeep} />
          <RBox p={[0, 1.56, 0.422]} s={[0.64, 0.09, 0.025]} rad={0.016} c="#fff6e0" />
          {/* Decorative glowing dots on marquee */}
          {[-0.24, -0.12, 0, 0.12, 0.24].map((dx, i) => (
            <mesh key={`mled-${i}`} position={[dx, 1.56, 0.44]}>
              <sphereGeometry args={[0.018, 10, 10]} />
              <GlowMat color={["#ff7db0", "#ffe17d", "#8ce4ff", "#ffe17d", "#ff7db0"][i]!} intensity={1.0} />
            </mesh>
          ))}
        </group>
      );

    /* -------------------- 4. 팝콘 기계 (개선 — 빨간 줄무늬 + 노란 팝콘) -------------------- */
    case "popcorn":
      return (
        <group>
          {/* Classic carnival cart lower body with crisp red & white vertical stripes */}
          <RBox p={[0, 0.39, 0]} s={[0.68, 0.68, 0.56]} rad={0.03} c="#fff7ea" />
          {/* Front & back red vertical stripes */}
          {[-0.24, -0.08, 0.08, 0.24].map((sx, i) => (
            <group key={`fstripe-${i}`}>
              <Box p={[sx, 0.39, 0.282]} s={[0.08, 0.62, 0.012]} c="#df4652" rough={0.72} />
              <Box p={[sx, 0.39, -0.282]} s={[0.08, 0.62, 0.012]} c="#df4652" rough={0.72} />
            </group>
          ))}
          {/* Left & right red vertical stripes */}
          {[-0.18, 0, 0.18].map((sz, i) => (
            <group key={`sstripe-${i}`}>
              <Box p={[-0.342, 0.39, sz]} s={[0.012, 0.62, 0.085]} c="#df4652" rough={0.72} />
              <Box p={[0.342, 0.39, sz]} s={[0.012, 0.62, 0.085]} c="#df4652" rough={0.72} />
            </group>
          ))}
          {/* Red & gold cart counter rim */}
          <RBox p={[0, 0.74, 0]} s={[0.74, 0.06, 0.62]} rad={0.018} c="#df4652" />
          <RBox p={[0, 0.07, 0]} s={[0.72, 0.06, 0.6]} rad={0.018} c="#df4652" />

          {/* Compact vintage red & gold side wheels sitting flush against the cart side panels */}
          {[-0.352, 0.352].map((wx, i) => (
            <group key={`wheel-${i}`} position={[wx, 0.115, 0]} rotation={[0, Math.PI / 2, 0]}>
              <mesh castShadow>
                <torusGeometry args={[0.095, 0.015, 10, 24]} />
                <Mat color="#df4652" rough={0.6} />
              </mesh>
              <mesh rotation={[Math.PI / 2, 0, 0]}>
                <cylinderGeometry args={[0.026, 0.026, 0.026, 12]} />
                <Mat color="#f5cc6c" metal={0.45} rough={0.35} />
              </mesh>
              {[0, Math.PI / 3, (Math.PI * 2) / 3].map((ang, sIdx) => (
                <mesh key={sIdx} rotation={[0, 0, ang]}>
                  <boxGeometry args={[0.175, 0.012, 0.012]} />
                  <Mat color="#f5cc6c" metal={0.4} rough={0.4} />
                </mesh>
              ))}
            </group>
          ))}
          {/* Compact side push handle hugging the right cart wall */}
          <mesh position={[0.385, 0.62, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
            <cylinderGeometry args={[0.014, 0.014, 0.34, 10]} />
            <Mat color="#f5cc6c" metal={0.4} rough={0.35} />
          </mesh>
          {[-0.14, 0.14].map((hz, i) => (
            <Box key={`hbar-${i}`} p={[0.362, 0.62, hz]} s={[0.052, 0.018, 0.018]} c="#f5cc6c" />
          ))}

          {/* 4 crimson corner posts of popping showcase */}
          {[
            [-0.31, 1.05, -0.25],
            [0.31, 1.05, -0.25],
            [-0.31, 1.05, 0.25],
            [0.31, 1.05, 0.25],
          ].map(([px, py, pz], i) => (
            <RBox key={`ppost-${i}`} p={[px!, py!, pz!]} s={[0.045, 0.58, 0.045]} rad={0.012} c="#df4652" />
          ))}

          {/* Warm buttery yellow popcorn kernel mound piled inside glass */}
          {POPCORN_KERNELS.map((k, i) => (
            <mesh key={`pop-${i}`} position={k.pos} castShadow>
              <sphereGeometry args={[k.r, 10, 10]} />
              <Mat color={k.color} rough={0.88} />
            </mesh>
          ))}

          {/* Hanging stainless steel popcorn kettle inside */}
          <mesh position={[0, 1.24, 0]}>
            <cylinderGeometry args={[0.012, 0.012, 0.18, 8]} />
            <Mat color={PAL.silver} metal={0.7} rough={0.25} />
          </mesh>
          <mesh position={[0, 1.13, 0]} castShadow>
            <cylinderGeometry args={[0.125, 0.105, 0.11, 18]} />
            <Mat color={PAL.silver} metal={0.75} rough={0.22} />
          </mesh>
          <mesh position={[0, 1.19, 0]}>
            <cylinderGeometry args={[0.132, 0.132, 0.018, 18]} />
            <Mat color="#df4652" rough={0.55} />
          </mesh>

          {/* Transparent glass showcase walls */}
          {[
            { p: [0, 1.05, 0.25] as [number, number, number], s: [0.58, 0.54, 0.012] as [number, number, number] },
            { p: [0, 1.05, -0.25] as [number, number, number], s: [0.58, 0.54, 0.012] as [number, number, number] },
            { p: [-0.31, 1.05, 0] as [number, number, number], s: [0.012, 0.54, 0.46] as [number, number, number] },
            { p: [0.31, 1.05, 0] as [number, number, number], s: [0.012, 0.54, 0.46] as [number, number, number] },
          ].map((pane, i) => (
            <mesh key={`pglass-${i}`} position={pane.p}>
              <boxGeometry args={pane.s} />
              <meshStandardMaterial color="#fff9eb" transparent opacity={0.22} roughness={0.1} depthWrite={false} />
            </mesh>
          ))}

          {/* Red & white striped awning canopy roof */}
          <RBox p={[0, 1.38, 0]} s={[0.74, 0.12, 0.62]} rad={0.03} c="#df4652" />
          {[-0.22, 0, 0.22].map((rx, i) => (
            <Box key={`rstripe-${i}`} p={[rx, 1.39, 0]} s={[0.11, 0.125, 0.63]} c="#fff7ea" rough={0.75} />
          ))}
          <mesh position={[0, 1.48, 0]}>
            <sphereGeometry args={[0.042, 12, 12]} />
            <Mat color="#f5cc6c" metal={0.45} rough={0.35} />
          </mesh>
        </group>
      );

    /* -------------------- 5. 아케이드 게임기 (개선 — 픽셀 화면 발광 + 컬러 버튼) -------------------- */
    case "arcademachine":
      return (
        <group>
          {/* Main pastel-lavender & deep-indigo retro arcade cabinet */}
          <RBox p={[0, 0.58, -0.04]} s={[0.8, 1.16, 0.66]} rad={0.04} c={PAL.lavender} />
          {/* Side trim accents */}
          {[-0.402, 0.402].map((sx, i) => (
            <Box key={`atrim-${i}`} p={[sx, 0.68, -0.02]} s={[0.016, 1.18, 0.58]} c="#7d6aa8" rough={0.65} />
          ))}

          {/* Top glowing marquee header box */}
          <RBox p={[0, 1.24, 0.04]} s={[0.82, 0.22, 0.72]} rad={0.036} c="#6d5c9b" />
          <mesh position={[0, 1.24, 0.402]}>
            <boxGeometry args={[0.68, 0.13, 0.016]} />
            <GlowMat color="#ff9ad5" emissive="#ff6cc4" intensity={1.1} />
          </mesh>
          {/* Marquee pixel star accents */}
          {[-0.22, 0, 0.22].map((mx, i) => (
            <mesh key={`mstar-${i}`} position={[mx, 1.24, 0.415]}>
              <boxGeometry args={[0.045, 0.045, 0.01]} />
              <GlowMat color="#fff07a" emissive="#ffe24a" intensity={1.4} />
            </mesh>
          ))}

          {/* Angled dark CRT monitor bezel & glowing pixel game screen */}
          <group position={[0, 0.91, 0.28]} rotation={[-0.22, 0, 0]}>
            <RBox p={[0, 0, 0]} s={[0.7, 0.46, 0.06]} rad={0.02} c="#23283d" rough={0.35} />
            {/* Glowing deep-blue screen glass */}
            <mesh position={[0, 0, 0.032]}>
              <boxGeometry args={[0.58, 0.36, 0.01]} />
              <GlowMat color="#121c3a" emissive="#1a2c61" intensity={0.75} rough={0.2} />
            </mesh>

            {/* Pixel HUD: 3 red hearts + cyan score bar */}
            {[-0.23, -0.18, -0.13].map((hx, i) => (
              <mesh key={`heart-${i}`} position={[hx, 0.135, 0.04]}>
                <boxGeometry args={[0.026, 0.024, 0.008]} />
                <GlowMat color="#ff5c7a" emissive="#ff3b63" intensity={1.5} />
              </mesh>
            ))}
            <mesh position={[0.14, 0.135, 0.04]}>
              <boxGeometry args={[0.18, 0.02, 0.008]} />
              <GlowMat color="#6cf2ff" emissive="#42e8ff" intensity={1.35} />
            </mesh>

            {/* 3 glowing pixel alien invaders */}
            {[
              { x: -0.16, y: 0.05, c: "#6aff9b" },
              { x: 0, y: 0.065, c: "#ff77d4" },
              { x: 0.16, y: 0.05, c: "#ffe85c" },
            ].map((inv, idx) => (
              <group key={`inv-${idx}`} position={[inv.x, inv.y, 0.04]}>
                <mesh position={[0, 0, 0]}>
                  <boxGeometry args={[0.075, 0.042, 0.008]} />
                  <GlowMat color={inv.c} intensity={1.45} />
                </mesh>
                <mesh position={[-0.032, -0.028, 0]}>
                  <boxGeometry args={[0.02, 0.02, 0.008]} />
                  <GlowMat color={inv.c} intensity={1.45} />
                </mesh>
                <mesh position={[0.032, -0.028, 0]}>
                  <boxGeometry args={[0.02, 0.02, 0.008]} />
                  <GlowMat color={inv.c} intensity={1.45} />
                </mesh>
                <mesh position={[-0.022, 0.028, 0]}>
                  <boxGeometry args={[0.016, 0.016, 0.008]} />
                  <GlowMat color={inv.c} intensity={1.45} />
                </mesh>
                <mesh position={[0.022, 0.028, 0]}>
                  <boxGeometry args={[0.016, 0.016, 0.008]} />
                  <GlowMat color={inv.c} intensity={1.45} />
                </mesh>
              </group>
            ))}

            {/* Glowing pixel player ship + upward laser beam */}
            <mesh position={[0, -0.115, 0.04]}>
              <boxGeometry args={[0.095, 0.026, 0.008]} />
              <GlowMat color="#5ce1ff" emissive="#38d4ff" intensity={1.55} />
            </mesh>
            <mesh position={[0, -0.092, 0.04]}>
              <boxGeometry args={[0.032, 0.024, 0.008]} />
              <GlowMat color="#5ce1ff" emissive="#38d4ff" intensity={1.55} />
            </mesh>
            <mesh position={[0, -0.03, 0.04]}>
              <boxGeometry args={[0.016, 0.055, 0.008]} />
              <GlowMat color="#fff066" emissive="#ffe033" intensity={1.7} />
            </mesh>
          </group>

          {/* Control deck with red ball-top joystick + 6 colorful arcade buttons */}
          <RBox p={[0, 0.62, 0.36]} s={[0.76, 0.095, 0.28]} rad={0.026} c={PAL.ivory} />
          {/* Joystick */}
          <mesh position={[-0.2, 0.675, 0.38]}>
            <cylinderGeometry args={[0.048, 0.052, 0.012, 16]} />
            <Mat color="#2b3042" rough={0.4} />
          </mesh>
          <mesh position={[-0.2, 0.715, 0.38]} castShadow>
            <cylinderGeometry args={[0.012, 0.012, 0.075, 10]} />
            <Mat color={PAL.silver} metal={0.7} rough={0.25} />
          </mesh>
          <mesh position={[-0.2, 0.76, 0.38]} castShadow>
            <sphereGeometry args={[0.036, 14, 14]} />
            <Mat color="#ff4f68" rough={0.25} />
          </mesh>
          {/* 6 colorful arcade buttons (2 rows x 3 cols) */}
          {[
            [-0.01, 0.34, "#ff5b6e"],
            [0.105, 0.34, "#ffd84d"],
            [0.22, 0.34, "#58d68d"],
            [-0.01, 0.425, "#5eb8ff"],
            [0.105, 0.425, "#c58aff"],
            [0.22, 0.425, "#ff8fc8"],
          ].map(([bx, bz, col], i) => (
            <mesh key={`abtn-${i}`} position={[bx as number, 0.676, bz as number]} castShadow>
              <cylinderGeometry args={[0.032, 0.036, 0.022, 14]} />
              <GlowMat color={col as string} intensity={0.55} />
            </mesh>
          ))}

          {/* Front coin-return door with 2 glowing coin lights */}
          <RBox p={[0, 0.3, 0.295]} s={[0.3, 0.34, 0.03]} rad={0.016} c="#2c3145" rough={0.45} />
          {[-0.065, 0.065].map((cx, i) => (
            <mesh key={`coin-${i}`} position={[cx, 0.34, 0.314]}>
              <boxGeometry args={[0.052, 0.065, 0.01]} />
              <GlowMat color="#ff8547" emissive="#ff6224" intensity={1.1} />
            </mesh>
          ))}
        </group>
      );

    /* -------------------- 6. 볼풀장 (개선 — 다양한 크기 + 46개 이상 풍성한 공) -------------------- */
    case "ballpit":
      return (
        <group>
          {/* Soft padded perimeter walls */}
          <RBox p={[0, 0.23, -0.78]} s={[1.7, 0.46, 0.16]} rad={0.065} c={PAL.blue} rough={0.88} />
          <RBox p={[0, 0.23, 0.78]} s={[1.7, 0.46, 0.16]} rad={0.065} c={PAL.blue} rough={0.88} />
          <RBox p={[-0.78, 0.23, 0]} s={[0.16, 0.46, 1.48]} rad={0.065} c={PAL.pink} rough={0.88} />
          <RBox p={[0.78, 0.23, 0]} s={[0.16, 0.46, 1.48]} rad={0.065} c={PAL.pink} rough={0.88} />
          {/* Soft cream corner cap bolsters */}
          {[
            [-0.78, 0.24, -0.78],
            [0.78, 0.24, -0.78],
            [-0.78, 0.24, 0.78],
            [0.78, 0.24, 0.78],
          ].map(([cx, cy, cz], i) => (
            <mesh key={`bcor-${i}`} position={[cx!, cy!, cz!]} castShadow>
              <cylinderGeometry args={[0.1, 0.1, 0.47, 16]} />
              <Mat color={PAL.ivory} rough={0.88} />
            </mesh>
          ))}
          {/* Cushioned floor mat */}
          <RBox p={[0, 0.04, 0]} s={[1.48, 0.08, 1.48]} rad={0.025} c={PAL.ivory} rough={0.92} />

          {/* 46 varied-size organic pastel balls across 2 overflowing layers */}
          {BALLPIT_BALLS.map((b, i) => (
            <mesh key={`ball-${i}`} position={b.pos} castShadow receiveShadow>
              <sphereGeometry args={[b.r, 12, 12]} />
              <Mat color={b.color} rough={0.42} />
            </mesh>
          ))}
        </group>
      );

    /* -------------------- 7. 포토부스 (개선 — 커튼 주름 + PHOTO 간판 + 카메라 렌즈) -------------------- */
    case "photobooth":
      return (
        <group>
          {/* Booth base floor + recessed interior walls (right-front open doorway!) */}
          <RBox p={[0, 0.04, 0]} s={[1.22, 0.08, 1.02]} rad={0.025} c={PAL.cream} />
          {/* Back wall */}
          <RBox p={[0, 0.86, -0.45]} s={[1.2, 1.62, 0.1]} rad={0.03} c={PAL.ivory} />
          {/* Soft pink interior photo backdrop */}
          <Box p={[0.2, 0.85, -0.39]} s={[0.66, 1.45, 0.02]} c="#ffe0ea" rough={0.9} />
          {/* Left kiosk block (houses camera lens & photo dispenser) */}
          <RBox p={[-0.36, 0.86, 0.03]} s={[0.48, 1.62, 0.94]} rad={0.035} c={PAL.ivory} />
          {/* Right side wall */}
          <RBox p={[0.55, 0.86, 0.02]} s={[0.1, 1.62, 0.96]} rad={0.03} c={PAL.ivory} />
          {/* Roof */}
          <RBox p={[0, 1.66, 0]} s={[1.24, 0.1, 1.04]} rad={0.03} c={PAL.pink} />

          {/* Cute round photo stool visible inside the booth */}
          <mesh position={[0.22, 0.24, -0.08]} castShadow>
            <cylinderGeometry args={[0.03, 0.05, 0.42, 12]} />
            <Mat color={PAL.silver} metal={0.5} rough={0.35} />
          </mesh>
          <mesh position={[0.22, 0.46, -0.08]} castShadow>
            <cylinderGeometry args={[0.17, 0.17, 0.06, 18]} />
            <Mat color={PAL.pinkDeep} rough={0.85} />
          </mesh>

          {/* Curtain rod + pleated entrance curtain folds (7 undulating folds across right doorway) */}
          <mesh position={[0.2, 1.54, 0.46]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.016, 0.016, 0.66, 10]} />
            <Mat color={PAL.silver} metal={0.65} rough={0.3} />
          </mesh>
          {[0, 1, 2, 3, 4, 5, 6].map((i) => {
            const x = -0.05 + i * 0.072;
            const zWave = 0.455 + (i % 2 === 0 ? 0.022 : -0.018);
            return (
              <mesh key={`fold-${i}`} position={[x, 0.82, zWave]} scale={[0.92, 1, 0.65]} castShadow>
                <cylinderGeometry args={[0.044, 0.048, 1.42, 12]} />
                <Mat color={i % 2 === 0 ? "#ef8ca6" : "#f7a8be"} rough={0.92} />
              </mesh>
            );
          })}

          {/* Exterior camera lens + LED ring flash + printed photo strip tray on left front kiosk */}
          <group position={[-0.36, 1.24, 0.505]}>
            {/* Camera badge plate */}
            <RBox p={[0, 0, 0]} s={[0.34, 0.28, 0.03]} rad={0.02} c={PAL.pink} />
            {/* Glowing ring flash */}
            <mesh position={[0, 0.01, 0.022]}>
              <torusGeometry args={[0.082, 0.013, 10, 24]} />
              <GlowMat color="#ffffff" emissive="#fff2f8" intensity={1.3} />
            </mesh>
            {/* Camera lens barrel & glossy glass */}
            <mesh position={[0, 0.01, 0.024]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.062, 0.068, 0.038, 20]} />
              <Mat color="#2a2e3d" rough={0.3} metal={0.4} />
            </mesh>
            <mesh position={[0, 0.01, 0.045]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.046, 0.046, 0.008, 20]} />
              <Mat color="#3b5e8c" rough={0.1} metal={0.6} />
            </mesh>
            {/* Tiny red recording dot */}
            <mesh position={[0.11, 0.085, 0.02]}>
              <sphereGeometry args={[0.014, 10, 10]} />
              <GlowMat color="#ff5c7a" intensity={1.4} />
            </mesh>
          </group>

          {/* Sample 4-cut photo strips display */}
          {[-0.44, -0.28].map((px, idx) => (
            <group key={`strip-${idx}`} position={[px, 0.84, 0.512]} rotation={[0, 0, idx === 0 ? 0.05 : -0.06]}>
              <Box p={[0, 0, 0]} s={[0.105, 0.3, 0.01]} c="#ffffff" rough={0.5} />
              {[0.095, 0.03, -0.035, -0.1].map((sy, j) => (
                <Box
                  key={j}
                  p={[0, sy, 0.007]}
                  s={[0.08, 0.052, 0.004]}
                  c={["#ffd1e0", "#c9ebff", "#ffe8a6", "#d6f5d6"][(j + idx) % 4]!}
                />
              ))}
            </group>
          ))}

          {/* Recessed photo pickup slot with emerging photo strip */}
          <RBox p={[-0.36, 0.44, 0.502]} s={[0.26, 0.14, 0.03]} rad={0.012} c="#3e3647" />
          <Box p={[-0.36, 0.42, 0.525]} s={[0.08, 0.12, 0.008]} c="#ffffff" rot={[0.35, 0, 0]} />

          {/* Top glowing "PHOTO" lightbox signboard */}
          <group position={[0, 1.82, 0.32]}>
            <RBox p={[0, 0, 0]} s={[0.88, 0.22, 0.16]} rad={0.035} c={PAL.pinkDeep} />
            <Box p={[0, 0, 0.075]} s={[0.78, 0.15, 0.012]} c="#f27a9d" rough={0.35} />
            <group position={[0, 0, 0.062]}>
              <PhotoSignLetters />
            </group>
            {/* Warm marquee bulbs on top edge */}
            {[-0.34, -0.17, 0, 0.17, 0.34].map((bx, i) => (
              <mesh key={`bulb-${i}`} position={[bx, 0.125, 0.04]}>
                <sphereGeometry args={[0.022, 10, 10]} />
                <GlowMat color="#fff3b8" emissive="#ffdf7a" intensity={1.3} />
              </mesh>
            ))}
          </group>
        </group>
      );

    /* -------------------- 8. 캠핑 텐트 (개선 — 넓게 열린 정면 입구 + 잘 보이는 내부 매트·램프) -------------------- */
    case "campingtent":
      return (
        <group>
          {/* Soft sage groundsheet base */}
          <RBox p={[0, 0.03, 0]} s={[1.54, 0.06, 1.46]} rad={0.025} c={PAL.sage} rough={0.92} />

          {/* Interior cozy quilted sleeping mat + pillow + folded blanket (shifted forward for clear front visibility) */}
          <RBox p={[-0.1, 0.085, 0.06]} s={[0.94, 0.065, 1.1]} rad={0.028} c="#fff6e8" rough={0.92} />
          <RBox p={[-0.1, 0.125, 0.28]} s={[0.88, 0.045, 0.5]} rad={0.022} c="#f4b8c2" rough={0.92} />
          <RBox p={[-0.1, 0.145, -0.24]} s={[0.54, 0.1, 0.26]} rad={0.045} c={PAL.blue} rough={0.92} />

          {/* Warm glowing camping lantern placed clearly inside the open doorway */}
          <group position={[0.28, 0.065, 0.3]} scale={[1.15, 1.15, 1.15]}>
            <mesh position={[0, 0.035, 0]} castShadow>
              <cylinderGeometry args={[0.075, 0.085, 0.07, 16]} />
              <Mat color="#596858" rough={0.5} metal={0.3} />
            </mesh>
            <mesh position={[0, 0.13, 0]}>
              <cylinderGeometry args={[0.06, 0.064, 0.135, 16]} />
              <GlowMat color="#ffe99e" emissive="#ffb03b" intensity={1.75} rough={0.18} />
            </mesh>
            <mesh position={[0, 0.212, 0]} castShadow>
              <coneGeometry args={[0.085, 0.065, 16]} />
              <Mat color="#596858" rough={0.5} metal={0.3} />
            </mesh>
            <mesh position={[0, 0.248, 0]}>
              <torusGeometry args={[0.045, 0.008, 8, 16, Math.PI]} />
              <Mat color={PAL.silver} metal={0.6} rough={0.3} />
            </mesh>
            <pointLight position={[0, 0.24, 0.08]} intensity={1.5} distance={2.8} color="#ffc46b" />
          </group>

          {/* Left & right angled canvas tent roof slopes (leaving front +z wide open!) */}
          <group position={[-0.39, 0.68, 0]} rotation={[0, 0, -0.49]}>
            <RBox p={[0, 0, 0]} s={[0.055, 1.48, 1.4]} rad={0.015} c={PAL.cream} rough={0.9} />
            <Box p={[-0.032, -0.52, 0]} s={[0.012, 0.34, 1.38]} c={PAL.sageDeep} rough={0.9} />
          </group>
          <group position={[0.39, 0.68, 0]} rotation={[0, 0, 0.49]}>
            <RBox p={[0, 0, 0]} s={[0.055, 1.48, 1.4]} rad={0.015} c={PAL.cream} rough={0.9} />
            <Box p={[0.032, -0.52, 0]} s={[0.012, 0.34, 1.38]} c={PAL.sageDeep} rough={0.9} />
          </group>
          {/* Clean flat rear A-frame triangle canvas wall closing the back (-z) */}
          <mesh geometry={getTentBackGeo()} position={[0, 0, -0.69]} castShadow receiveShadow>
            <Mat color={PAL.cream} rough={0.9} />
          </mesh>

          {/* Crossed wooden A-frame poles at front & back + ridge pole (set cleanly along outer roof edges) */}
          <mesh position={[0, 1.32, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
            <cylinderGeometry args={[0.028, 0.028, 1.54, 12]} />
            <Mat color={PAL.woodTrim} />
          </mesh>
          {[0.72, -0.72].map((pz, idx) => (
            <group key={`poles-${idx}`} position={[0, 0, pz]}>
              <mesh position={[-0.37, 0.72, 0]} rotation={[0, 0, -0.49]} castShadow>
                <cylinderGeometry args={[0.024, 0.028, 1.62, 10]} />
                <Mat color={PAL.woodDark} />
              </mesh>
              <mesh position={[0.37, 0.72, 0]} rotation={[0, 0, 0.49]} castShadow>
                <cylinderGeometry args={[0.024, 0.028, 1.62, 10]} />
                <Mat color={PAL.woodDark} />
              </mesh>
            </group>
          ))}

          {/* Trim tied-back canvas flaps tucked low and wide along the outer doorway edges for an unobstructed view */}
          {[-1, 1].map((side) => (
            <group key={`flap-${side}`} position={[side * 0.59, 0.37, 0.68]} rotation={[0, 0, side * 0.49]}>
              <mesh castShadow>
                <cylinderGeometry args={[0.048, 0.062, 0.76, 14]} />
                <Mat color="#f8f0e2" rough={0.92} />
              </mesh>
              {/* Leather tie strap */}
              <mesh position={[0, -0.02, 0]}>
                <cylinderGeometry args={[0.06, 0.06, 0.042, 14]} />
                <Mat color={PAL.woodDark} rough={0.75} />
              </mesh>
            </group>
          ))}

          {/* Small pastel bunting garland tucked high near the front peak */}
          {[-0.18, -0.09, 0, 0.09, 0.18].map((fx, i) => (
            <mesh
              key={`flag-${i}`}
              position={[fx, 1.24 - Math.abs(fx) * 0.35, 0.735]}
              rotation={[0, 0, Math.PI]}
            >
              <coneGeometry args={[0.036, 0.062, 3]} />
              <Mat color={["#ffb7c5", "#ffe39a", "#bfe8f5", "#d9cdf3", "#b9e4d0"][i]!} rough={0.85} />
            </mesh>
          ))}
        </group>
      );

    /* -------------------- 9. 보드게임 테이블 (개선 — 고대비 보드판 + 말 + 카드 + 주사위) -------------------- */
    case "boardgametable":
      return (
        <group>
          {/* Rounded light-wood tabletop & apron */}
          <RBox p={[0, 0.64, 0]} s={[1.22, 0.08, 1.22]} rad={0.03} c={PAL.wood} />
          <RBox p={[0, 0.58, 0]} s={[1.06, 0.06, 1.06]} rad={0.02} c={PAL.woodTrim} />
          {/* 4 tapered wooden table legs */}
          {[
            [-0.48, 0.3, -0.48],
            [0.48, 0.3, -0.48],
            [-0.48, 0.3, 0.48],
            [0.48, 0.3, 0.48],
          ].map(([lx, ly, lz], i) => (
            <mesh key={`bleg-${i}`} position={[lx!, ly!, lz!]} castShadow>
              <cylinderGeometry args={[0.048, 0.036, 0.6, 14]} />
              <Mat color={PAL.woodTrim} />
            </mesh>
          ))}

          {/* High-contrast dark navy board frame + bright cream center mat */}
          <RBox p={[0, 0.688, 0]} s={[0.84, 0.022, 0.84]} rad={0.01} c="#2b3f57" rough={0.65} />
          <Box p={[0, 0.701, 0]} s={[0.52, 0.008, 0.52]} c="#fff7e6" rough={0.85} />

          {/* Colorful perimeter path tiles around all 4 sides */}
          {([-0.32, -0.16, 0, 0.16, 0.32] as number[]).map((t, i) => {
            const cols = ["#f26d7d", "#ffd15c", "#6bc5f0", "#6fd4a0", "#b896ee"];
            return (
              <group key={`tiles-${i}`}>
                <Box p={[t, 0.702, -0.32]} s={[0.135, 0.009, 0.135]} c={cols[i % 5]!} />
                <Box p={[t, 0.702, 0.32]} s={[0.135, 0.009, 0.135]} c={cols[(i + 2) % 5]!} />
                {i > 0 && i < 4 && (
                  <>
                    <Box p={[-0.32, 0.702, t]} s={[0.135, 0.009, 0.135]} c={cols[(i + 1) % 5]!} />
                    <Box p={[0.32, 0.702, t]} s={[0.135, 0.009, 0.135]} c={cols[(i + 3) % 5]!} />
                  </>
                )}
              </group>
            );
          })}

          {/* Two central card draw piles (Chance & Treasure decks) */}
          <group position={[-0.12, 0.72, -0.08]} rotation={[0, 0.35, 0]}>
            <RBox p={[0, 0, 0]} s={[0.14, 0.036, 0.19]} rad={0.008} c="#fffdf7" />
            <Box p={[0, 0.02, 0]} s={[0.12, 0.004, 0.17]} c="#ff9f5a" />
          </group>
          <group position={[0.12, 0.72, 0.09]} rotation={[0, -0.28, 0]}>
            <RBox p={[0, 0, 0]} s={[0.14, 0.036, 0.19]} rad={0.008} c="#fffdf7" />
            <Box p={[0, 0.02, 0]} s={[0.12, 0.004, 0.17]} c="#68bff5" />
          </group>

          {/* 4 colorful player pawns standing on board tiles */}
          {[
            { pos: [-0.32, 0.708, 0.32] as [number, number, number], c: "#ef5266" },
            { pos: [-0.16, 0.708, 0.32] as [number, number, number], c: "#4ba6f5" },
            { pos: [0.32, 0.708, -0.16] as [number, number, number], c: "#ffcb3d" },
            { pos: [-0.32, 0.708, -0.16] as [number, number, number], c: "#4ec986" },
          ].map((pawn, i) => (
            <group key={`pawn-${i}`} position={pawn.pos}>
              <mesh position={[0, 0.042, 0]} castShadow>
                <coneGeometry args={[0.032, 0.084, 14]} />
                <Mat color={pawn.c} rough={0.4} />
              </mesh>
              <mesh position={[0, 0.092, 0]} castShadow>
                <sphereGeometry args={[0.024, 12, 12]} />
                <Mat color={pawn.c} rough={0.35} />
              </mesh>
            </group>
          ))}

          {/* Fanned player cards near front & right edges of tabletop */}
          {[-0.06, 0, 0.06].map((cx, i) => (
            <Box
              key={`fcard-${i}`}
              p={[cx - 0.2, 0.688 + i * 0.003, 0.5]}
              s={[0.085, 0.006, 0.12]}
              c={["#ffe6ef", "#e3f4ff", "#fff5cc"][i]!}
              rot={[0, (i - 1) * 0.22, 0]}
            />
          ))}
          {[-0.05, 0.03].map((cz, i) => (
            <Box
              key={`rcard-${i}`}
              p={[0.5, 0.688 + i * 0.003, cz + 0.18]}
              s={[0.12, 0.006, 0.085]}
              c={["#e8f8ec", "#f0e6ff"][i]!}
              rot={[0, (i - 0.5) * 0.24, 0]}
            />
          ))}

          {/* 2 crisp ivory dice with dark pips */}
          {[
            { p: [-0.08, 0.728, 0.14] as [number, number, number], rot: [0, 0.35, 0] as [number, number, number] },
            { p: [0.06, 0.728, -0.12] as [number, number, number], rot: [0, -0.5, 0] as [number, number, number] },
          ].map((d, i) => (
            <group key={`dice-${i}`} position={d.p} rotation={d.rot}>
              <RBox p={[0, 0, 0]} s={[0.058, 0.058, 0.058]} rad={0.012} c="#ffffff" rough={0.35} />
              {i === 0 ? (
                <>
                  <mesh position={[-0.014, 0.031, -0.014]}><sphereGeometry args={[0.006, 8, 8]} /><Mat color="#222" /></mesh>
                  <mesh position={[0.014, 0.031, 0.014]}><sphereGeometry args={[0.006, 8, 8]} /><Mat color="#222" /></mesh>
                  <mesh position={[0, 0.031, 0]}><sphereGeometry args={[0.006, 8, 8]} /><Mat color="#ef5266" /></mesh>
                </>
              ) : (
                <>
                  <mesh position={[-0.014, 0.031, -0.014]}><sphereGeometry args={[0.006, 8, 8]} /><Mat color="#222" /></mesh>
                  <mesh position={[0.014, 0.031, -0.014]}><sphereGeometry args={[0.006, 8, 8]} /><Mat color="#222" /></mesh>
                  <mesh position={[-0.014, 0.031, 0.014]}><sphereGeometry args={[0.006, 8, 8]} /><Mat color="#222" /></mesh>
                  <mesh position={[0.014, 0.031, 0.014]}><sphereGeometry args={[0.006, 8, 8]} /><Mat color="#222" /></mesh>
                </>
              )}
            </group>
          ))}
        </group>
      );

    /* ==================== 신규 가구 ==================== */

    /* -------------------- 12. 모닥불 (신규 — 70 클로버) -------------------- */
    case "campfire":
      return (
        <group>
          {/* Warm earthy ash bed */}
          <mesh position={[0, 0.025, 0]} receiveShadow>
            <cylinderGeometry args={[0.42, 0.46, 0.05, 24]} />
            <Mat color="#635852" rough={0.96} />
          </mesh>
          {/* Glowing ember coal center */}
          <mesh position={[0, 0.055, 0]}>
            <cylinderGeometry args={[0.24, 0.28, 0.03, 18]} />
            <GlowMat color="#ff6d30" emissive="#ff4c14" intensity={1.1} rough={0.8} />
          </mesh>

          {/* Ring of 10 smooth rounded river stones */}
          {Array.from({ length: 10 }, (_, i) => {
            const ang = (i / 10) * Math.PI * 2;
            const r = 0.42 + (i % 2) * 0.025;
            const sz = 0.11 + (i % 3) * 0.016;
            const cols = ["#9c968e", "#b3aba0", "#8b857e", "#c2b9ac"];
            return (
              <mesh
                key={`stone-${i}`}
                position={[Math.cos(ang) * r, sz * 0.62, Math.sin(ang) * r]}
                scale={[1.15, 0.72, 0.95]}
                rotation={[0, ang, 0]}
                castShadow
                receiveShadow
              >
                <sphereGeometry args={[sz, 12, 10]} />
                <Mat color={cols[i % cols.length]!} rough={0.9} />
              </mesh>
            );
          })}

          {/* Crossed rustic firewood logs */}
          {[0, 0.9, 1.85, 2.75, 3.85].map((ang, i) => (
            <group key={`log-${i}`} rotation={[0, ang, 0]}>
              <mesh position={[0.14, 0.14, 0]} rotation={[0, 0, 1.08]} castShadow>
                <cylinderGeometry args={[0.055, 0.064, 0.56, 12]} />
                <Mat color={i % 2 === 0 ? "#8a5f3d" : "#754e31"} rough={0.9} />
              </mesh>
              {/* Warm cut-wood end cap */}
              <mesh position={[0.38, 0.05, 0]} rotation={[0, 0, 1.08]}>
                <cylinderGeometry args={[0.05, 0.05, 0.01, 10]} />
                <Mat color="#dfb88e" rough={0.85} />
              </mesh>
            </group>
          ))}

          {/* Multi-layered soft organic 3D clay flames (teardrop/wavy tongues, no rigid cones) */}
          <group position={[0, 0.12, 0]}>
            {/* Outer warm coral-orange curved flame petals */}
            <mesh geometry={getSoftFlameGeo()} position={[0, 0, 0]} scale={[0.56, 0.52, 0.54]} rotation={[0, 0.2, 0.04]}>
              <GlowMat color="#ff6a2e" emissive="#ff4c14" intensity={1.32} rough={0.42} />
            </mesh>
            <mesh geometry={getSoftFlameGeo()} position={[-0.1, 0, 0.08]} scale={[0.38, 0.4, 0.36]} rotation={[0.14, 1.3, 0.22]}>
              <GlowMat color="#ff7a33" emissive="#ff5c18" intensity={1.38} rough={0.4} />
            </mesh>
            <mesh geometry={getSoftFlameGeo()} position={[0.11, 0, -0.06]} scale={[0.38, 0.42, 0.36]} rotation={[-0.12, 2.8, -0.2]}>
              <GlowMat color="#ff8533" emissive="#ff661a" intensity={1.38} rough={0.4} />
            </mesh>
            {/* Mid golden-amber flame tongues */}
            <mesh geometry={getSoftFlameGeo()} position={[0.05, 0.02, 0.07]} scale={[0.34, 0.38, 0.34]} rotation={[0.1, -0.9, -0.14]}>
              <GlowMat color="#ffa333" emissive="#ff8518" intensity={1.48} rough={0.36} />
            </mesh>
            <mesh geometry={getSoftFlameGeo()} position={[-0.07, 0.02, -0.07]} scale={[0.32, 0.36, 0.32]} rotation={[-0.1, 2.1, 0.14]}>
              <GlowMat color="#ffb038" emissive="#ff901c" intensity={1.48} rough={0.36} />
            </mesh>
            {/* Bright inner cream-yellow glowing heart flames */}
            <mesh geometry={getSoftFlameGeo()} position={[0, 0.03, 0.01]} scale={[0.3, 0.33, 0.29]} rotation={[0, 0.8, -0.05]}>
              <GlowMat color="#ffeb85" emissive="#ffd447" intensity={1.65} rough={0.3} />
            </mesh>
            {/* Floating playful flame wisps licking upward */}
            <mesh geometry={getSoftFlameGeo()} position={[-0.04, 0.42, 0.03]} scale={[0.11, 0.14, 0.11]} rotation={[0.1, 0.4, 0.15]}>
              <GlowMat color="#ffbc47" emissive="#ff9924" intensity={1.55} rough={0.32} />
            </mesh>
            <mesh geometry={getSoftFlameGeo()} position={[0.06, 0.39, -0.02]} scale={[0.095, 0.12, 0.095]} rotation={[-0.08, 2.4, -0.18]}>
              <GlowMat color="#ffe270" emissive="#ffc436" intensity={1.6} rough={0.3} />
            </mesh>
          </group>

          {/* Cute roasting skewer with toasted marshmallow resting on a stone */}
          <group position={[0.38, 0.14, 0.26]} rotation={[0.1, -0.65, 0.35]}>
            <mesh>
              <cylinderGeometry args={[0.008, 0.008, 0.48, 8]} />
              <Mat color={PAL.woodTrim} />
            </mesh>
            <mesh position={[0, 0.22, 0]}>
              <cylinderGeometry args={[0.032, 0.032, 0.065, 12]} />
              <Mat color="#fff7eb" rough={0.85} />
            </mesh>
          </group>

          {/* Rising golden sparks + warm cozy light */}
          <Sparkles count={14} scale={[0.55, 0.75, 0.55]} position={[0, 0.58, 0]} size={3.2} color="#ffd175" />
          <pointLight position={[0, 0.55, 0]} intensity={1.6} distance={3.2} color="#ffaa52" />
        </group>
      );

    /* -------------------- 13. 미니 노래방 부스 (신규 — 80 클로버) -------------------- */
    case "karaokebooth":
      return (
        <group>
          {/* Booth floor base + illuminated pink stage ring */}
          <RBox p={[0, 0.04, 0]} s={[1.24, 0.08, 0.98]} rad={0.025} c="#453b59" />
          <mesh position={[0, 0.084, 0.06]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[0.36, 0.016, 10, 32]} />
            <GlowMat color="#ff8cc8" emissive="#ff5eb2" intensity={1.4} />
          </mesh>

          {/* Pastel lavender & cream open-front acoustic booth walls */}
          <RBox p={[0, 0.88, -0.44]} s={[1.22, 1.66, 0.1]} rad={0.03} c={PAL.lavender} />
          <RBox p={[-0.56, 0.88, 0]} s={[0.1, 1.66, 0.96]} rad={0.03} c={PAL.ivory} />
          <RBox p={[0.56, 0.88, 0]} s={[0.1, 1.66, 0.96]} rad={0.03} c={PAL.ivory} />
          <RBox p={[0, 1.72, 0]} s={[1.26, 0.1, 1.0]} rad={0.035} c="#9e87cc" />

          {/* Front pillar vertical LED light strips (left pink, right sky-cyan) */}
          {[
            { x: -0.56, color: "#ff92cc", emissive: "#ff66b8" },
            { x: 0.56, color: "#88f0ff", emissive: "#52e4ff" },
          ].map((strip, i) => (
            <group key={`pled-${i}`} position={[strip.x, 0.88, 0.486]}>
              <mesh>
                <cylinderGeometry args={[0.011, 0.011, 1.46, 10]} />
                <GlowMat color={strip.color} emissive={strip.emissive} intensity={1.35} />
              </mesh>
              {[-0.74, 0.74].map((cy, j) => (
                <mesh key={j} position={[0, cy, 0]}>
                  <cylinderGeometry args={[0.016, 0.016, 0.028, 10]} />
                  <Mat color={PAL.silver} metal={0.6} rough={0.3} />
                </mesh>
              ))}
            </group>
          ))}

          {/* Upper purple rim horizontal LED trim line + pastel mini LED beads */}
          <mesh position={[0, 1.72, 0.506]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.01, 0.01, 1.16, 10]} />
            <GlowMat color="#ffd6ec" emissive="#ff96cc" intensity={1.25} />
          </mesh>
          {[-0.48, -0.32, -0.16, 0, 0.16, 0.32, 0.48].map((lx, i) => (
            <mesh key={`topled-${i}`} position={[lx, 1.72, 0.514]}>
              <sphereGeometry args={[0.016, 10, 10]} />
              <GlowMat
                color={["#ff8cc8", "#ffe675", "#7eeeff", "#ffffff", "#7eeeff", "#ffe675", "#ff8cc8"][i]!}
                intensity={1.45}
              />
            </mesh>
          ))}

          {/* Right front pillar mini coin/song control button panel */}
          <group position={[0.56, 0.96, 0.504]}>
            <RBox p={[0, 0, 0]} s={[0.088, 0.25, 0.028]} rad={0.01} c="#36314a" rough={0.4} />
            {/* Tiny glowing track LED bar */}
            <mesh position={[0, 0.082, 0.016]}>
              <boxGeometry args={[0.056, 0.028, 0.006]} />
              <GlowMat color="#7eeeff" emissive="#4ce2ff" intensity={1.35} />
            </mesh>
            {/* 4 colorful mini push buttons (2x2) */}
            {[
              [-0.018, 0.022, "#ff7aa8"],
              [0.018, 0.022, "#ffe26a"],
              [-0.018, -0.022, "#72ebb0"],
              [0.018, -0.022, "#75d6ff"],
            ].map(([bx, by, col], i) => (
              <mesh key={`kbtn-${i}`} position={[bx as number, by as number, 0.018]} rotation={[Math.PI / 2, 0, 0]}>
                <cylinderGeometry args={[0.012, 0.013, 0.012, 12]} />
                <GlowMat color={col as string} intensity={0.9} />
              </mesh>
            ))}
            {/* Coin slot indicator */}
            <Box p={[0, -0.078, 0.016]} s={[0.014, 0.042, 0.008]} c={PAL.silver} />
          </group>

          {/* Left front pillar glowing ON-AIR status badge */}
          <group position={[-0.56, 1.38, 0.498]}>
            <RBox p={[0, 0, 0]} s={[0.084, 0.052, 0.022]} rad={0.01} c="#36314a" rough={0.4} />
            <mesh position={[0, 0, 0.013]}>
              <boxGeometry args={[0.056, 0.022, 0.006]} />
              <GlowMat color="#ff6fa8" emissive="#ff4791" intensity={1.5} />
            </mesh>
          </group>

          {/* Acoustic foam soundproof tile grid on back wall */}
          {[-0.32, 0, 0.32].map((ax, i) =>
            [0.42, 0.78, 1.14, 1.46].map((ay, j) => (
              <RBox
                key={`foam-${i}-${j}`}
                p={[ax, ay, -0.382]}
                s={[0.26, 0.28, 0.025]}
                rad={0.01}
                c={(i + j) % 2 === 0 ? "#c8b8e8" : "#dfd4f5"}
                rough={0.94}
              />
            )),
          )}

          {/* Wall-mounted glowing karaoke lyric monitor */}
          <group position={[0, 1.12, -0.355]}>
            <RBox p={[0, 0, 0]} s={[0.62, 0.4, 0.04]} rad={0.018} c="#24273a" rough={0.35} />
            <mesh position={[0, 0, 0.022]}>
              <boxGeometry args={[0.54, 0.32, 0.008]} />
              <GlowMat color="#1a224a" emissive="#253470" intensity={0.85} />
            </mesh>
            {/* Glowing colorful pitch/melody bars & lyric strip */}
            {[
              [-0.18, 0.06, 0.12, "#ff82c4"],
              [-0.02, 0.09, 0.14, "#6cf2ff"],
              [0.14, 0.04, 0.12, "#ffe675"],
              [-0.08, -0.02, 0.22, "#78f2b8"],
            ].map(([lx, ly, lw, col], i) => (
              <mesh key={`lyr-${i}`} position={[lx as number, ly as number, 0.03]}>
                <boxGeometry args={[lw as number, 0.028, 0.008]} />
                <GlowMat color={col as string} intensity={1.45} />
              </mesh>
            ))}
            <mesh position={[0, -0.1, 0.03]}>
              <boxGeometry args={[0.42, 0.034, 0.008]} />
              <GlowMat color="#ffffff" emissive="#e8f8ff" intensity={1.2} />
            </mesh>
          </group>

          {/* Hanging sparkly disco mirrorball from ceiling */}
          <mesh position={[0, 1.59, 0.06]}>
            <cylinderGeometry args={[0.008, 0.008, 0.18, 8]} />
            <Mat color={PAL.silver} metal={0.7} rough={0.25} />
          </mesh>
          <mesh position={[0, 1.46, 0.06]}>
            <icosahedronGeometry args={[0.105, 1]} />
            <meshStandardMaterial color="#e6eeff" metalness={0.88} roughness={0.12} emissive="#9bb8ff" emissiveIntensity={0.35} />
          </mesh>
          <Sparkles count={10} scale={[0.5, 0.35, 0.45]} position={[0, 1.44, 0.08]} size={2.4} color="#ffe8ff" />

          {/* Standing stage microphone with pastel pink foam windscreen */}
          <group position={[0.02, 0.08, 0.16]}>
            <mesh position={[0, 0.015, 0]} castShadow>
              <cylinderGeometry args={[0.14, 0.15, 0.03, 20]} />
              <Mat color="#34384a" rough={0.4} metal={0.5} />
            </mesh>
            <mesh position={[0, 0.48, 0]} castShadow>
              <cylinderGeometry args={[0.015, 0.018, 0.94, 10]} />
              <Mat color={PAL.silver} metal={0.75} rough={0.25} />
            </mesh>
            {/* Tilted mic grip & pink foam mic ball */}
            <group position={[0, 0.97, 0.02]} rotation={[0.45, 0, 0]}>
              <mesh castShadow>
                <cylinderGeometry args={[0.022, 0.016, 0.14, 12]} />
                <Mat color="#2f3342" rough={0.35} metal={0.4} />
              </mesh>
              <mesh position={[0, 0.09, 0]} castShadow>
                <sphereGeometry args={[0.044, 14, 14]} />
                <Mat color="#ff8cb8" rough={0.88} />
              </mesh>
            </group>
          </group>

          {/* Mini side shelf + karaoke remote control */}
          <RBox p={[-0.43, 0.62, -0.08]} s={[0.18, 0.05, 0.34]} rad={0.012} c={PAL.pink} />
          <RBox p={[-0.43, 0.66, -0.08]} s={[0.09, 0.024, 0.18]} rad={0.008} c="#30354a" />

          {/* Top glowing marquee with 3D music note emblem */}
          <RBox p={[0, 1.85, 0.28]} s={[0.72, 0.18, 0.14]} rad={0.03} c="#7a64b8" />
          <group position={[0, 1.85, 0.36]}>
            <mesh position={[-0.08, -0.028, 0]}>
              <sphereGeometry args={[0.032, 12, 12]} />
              <GlowMat color="#ff96cc" emissive="#ff6bb8" intensity={1.5} />
            </mesh>
            <mesh position={[-0.055, 0.025, 0]}>
              <boxGeometry args={[0.018, 0.1, 0.014]} />
              <GlowMat color="#ff96cc" emissive="#ff6bb8" intensity={1.5} />
            </mesh>
            <mesh position={[0.06, -0.018, 0]}>
              <sphereGeometry args={[0.032, 12, 12]} />
              <GlowMat color="#85f0ff" emissive="#52e4ff" intensity={1.5} />
            </mesh>
            <mesh position={[0.085, 0.035, 0]}>
              <boxGeometry args={[0.018, 0.1, 0.014]} />
              <GlowMat color="#85f0ff" emissive="#52e4ff" intensity={1.5} />
            </mesh>
            <mesh position={[0.015, 0.072, 0]} rotation={[0, 0, 0.08]}>
              <boxGeometry args={[0.16, 0.022, 0.014]} />
              <GlowMat color="#ffe675" emissive="#ffd447" intensity={1.5} />
            </mesh>
          </group>
        </group>
      );

    /* -------------------- 14. 공유 방명록 보드 (신규 — 40 클로버) -------------------- */
    case "guestboard":
      return (
        <group>
          {/* Sturdy A-frame wooden easel legs */}
          {[-0.36, 0.36].map((lx, i) => (
            <group key={`elegs-${i}`}>
              <RBox p={[lx, 0.62, 0.04]} s={[0.052, 1.24, 0.052]} rad={0.012} c={PAL.woodTrim} rot={[-0.12, 0, 0]} />
              <RBox p={[lx, 0.56, -0.14]} s={[0.046, 1.12, 0.046]} rad={0.012} c={PAL.woodDark} rot={[0.24, 0, 0]} />
            </group>
          ))}
          {/* Horizontal crossbar */}
          <RBox p={[0, 0.28, -0.05]} s={[0.74, 0.045, 0.24]} rad={0.012} c={PAL.wood} />

          {/* Tilted wood-framed cork & polaroid memo board */}
          <group position={[0, 0.86, 0.02]} rotation={[-0.12, 0, 0]}>
            {/* Outer warm wood frame */}
            <RBox p={[0, 0, 0]} s={[0.88, 0.72, 0.052]} rad={0.02} c={PAL.wood} />
            {/* Corkboard inner surface */}
            <Box p={[0, 0, 0.022]} s={[0.78, 0.62, 0.014]} c="#d9af84" rough={0.94} />

            {/* Bottom marker tray with 3 colorful pastel markers */}
            <RBox p={[0, -0.375, 0.065]} s={[0.76, 0.036, 0.09]} rad={0.01} c={PAL.woodTrim} />
            {[
              [-0.18, "#ff7fa8"],
              [-0.04, "#6ec8f5"],
              [0.1, "#7fd69f"],
            ].map(([mx, col], i) => (
              <mesh key={`marker-${i}`} position={[mx as number, -0.345, 0.072]} rotation={[0, 0, Math.PI / 2]}>
                <cylinderGeometry args={[0.012, 0.012, 0.11, 10]} />
                <Mat color={col as string} rough={0.45} />
              </mesh>
            ))}

            {/* 3 tilted Polaroid photos with cute pastel mini scenes */}
            {[
              { p: [-0.23, 0.12, 0.034] as [number, number, number], rot: 0.08, sky: "#bfe8ff", hill: "#a2d69c", pin: "#ff6e9c" },
              { p: [0.02, 0.14, 0.035] as [number, number, number], rot: -0.05, sky: "#ffe2ec", hill: "#ffb0c8", pin: "#ffe066" },
              { p: [0.25, 0.1, 0.034] as [number, number, number], rot: 0.07, sky: "#e6f7ea", hill: "#7ad69a", pin: "#7acfff" },
            ].map((pol, i) => (
              <group key={`pol-${i}`} position={pol.p} rotation={[0, 0, pol.rot]}>
                <Box p={[0, 0, 0]} s={[0.175, 0.215, 0.008]} c="#ffffff" rough={0.6} />
                <Box p={[0, 0.022, 0.006]} s={[0.145, 0.135, 0.004]} c={pol.sky} />
                <Box p={[0, -0.02, 0.008]} s={[0.145, 0.05, 0.004]} c={pol.hill} />
                {/* Pushpin */}
                <mesh position={[0, 0.095, 0.012]}>
                  <sphereGeometry args={[0.014, 10, 10]} />
                  <Mat color={pol.pin} rough={0.35} />
                </mesh>
              </group>
            ))}

            {/* 4 colorful pastel sticky notes pinned along lower half */}
            {[
              { p: [-0.25, -0.14, 0.034] as [number, number, number], rot: -0.07, c: "#fff09c", pin: "#ff7a9e" },
              { p: [-0.08, -0.16, 0.035] as [number, number, number], rot: 0.06, c: "#ffd6e6", pin: "#6ec8f5" },
              { p: [0.1, -0.13, 0.034] as [number, number, number], rot: -0.04, c: "#d4f5e2", pin: "#ffb26b" },
              { p: [0.26, -0.16, 0.035] as [number, number, number], rot: 0.09, c: "#e6dbfa", pin: "#7ad69a" },
            ].map((note, i) => (
              <group key={`note-${i}`} position={note.p} rotation={[0, 0, note.rot]}>
                <Box p={[0, 0, 0]} s={[0.13, 0.13, 0.007]} c={note.c} rough={0.85} />
                {/* Tiny faux handwriting lines */}
                <Box p={[0, 0.018, 0.005]} s={[0.085, 0.008, 0.003]} c="#7a6d65" />
                <Box p={[-0.01, -0.008, 0.005]} s={[0.065, 0.008, 0.003]} c="#7a6d65" />
                <mesh position={[0, 0.054, 0.01]}>
                  <sphereGeometry args={[0.012, 10, 10]} />
                  <Mat color={note.pin} rough={0.35} />
                </mesh>
              </group>
            ))}

            {/* Top decorative mini string + pastel paper bunting */}
            <mesh position={[0, 0.285, 0.034]} rotation={[0, 0, Math.PI / 2]}>
              <cylinderGeometry args={[0.003, 0.003, 0.74, 6]} />
              <Mat color="#fff7eb" />
            </mesh>
            {[-0.28, -0.14, 0, 0.14, 0.28].map((gx, i) => (
              <mesh key={`gflag-${i}`} position={[gx, 0.262, 0.036]} rotation={[0, 0, Math.PI]}>
                <coneGeometry args={[0.026, 0.044, 3]} />
                <Mat color={["#ffb7c5", "#ffe39a", "#b9e4d0", "#bfe8f5", "#d9cdf3"][i]!} />
              </mesh>
            ))}
          </group>
        </group>
      );

    /* -------------------- 15. 코타츠 (신규 — 65 클로버, 4인 좌석 + 귤 바구니·찻잔) -------------------- */
    case "kotatsu":
      return (
        <group>
          {/* Soft cream floor mat beneath the kotatsu */}
          <RBox p={[0, 0.012, 0]} s={[1.64, 0.024, 1.64]} rad={0.04} c="#f6ece0" rough={0.95} cast={false} />
          <RBox p={[0, 0.016, 0]} s={[1.46, 0.022, 1.46]} rad={0.03} c="#fceee6" rough={0.95} cast={false} />

          {/* Warm quilted kotatsu comforter skirt draping warmly to the floor */}
          <RBox p={[0, 0.095, 0]} s={[1.22, 0.16, 1.22]} rad={0.07} c="#efa89c" rough={0.94} />
          <RBox p={[0, 0.225, 0]} s={[1.12, 0.2, 1.12]} rad={0.075} c="#f4b8ad" rough={0.94} />
          <RBox p={[0, 0.34, 0]} s={[1.02, 0.12, 1.02]} rad={0.055} c="#f7c4ba" rough={0.94} />
          {/* Cream quilted trim stripes draping along all 4 sides */}
          {[-0.28, 0.28].map((t, i) => (
            <group key={`kstripe-${i}`}>
              <Box p={[t, 0.18, 0.565]} s={[0.055, 0.26, 0.016]} c="#fff4e4" rough={0.92} />
              <Box p={[t, 0.18, -0.565]} s={[0.055, 0.26, 0.016]} c="#fff4e4" rough={0.92} />
              <Box p={[0.565, 0.18, t]} s={[0.016, 0.26, 0.055]} c="#fff4e4" rough={0.92} />
              <Box p={[-0.565, 0.18, t]} s={[0.016, 0.26, 0.055]} c="#fff4e4" rough={0.92} />
            </group>
          ))}
          {/* Corner puffy blanket drape folds */}
          {[
            [-0.54, 0.11, -0.54],
            [0.54, 0.11, -0.54],
            [-0.54, 0.11, 0.54],
            [0.54, 0.11, 0.54],
          ].map(([cx, cy, cz], i) => (
            <mesh key={`kcor-${i}`} position={[cx!, cy!, cz!]} scale={[1.1, 0.72, 1.1]} castShadow receiveShadow>
              <sphereGeometry args={[0.14, 14, 12]} />
              <Mat color="#efa89c" rough={0.94} />
            </mesh>
          ))}

          {/* Warm light-wood square low tabletop */}
          <RBox p={[0, 0.415, 0]} s={[0.98, 0.062, 0.98]} rad={0.024} c={PAL.wood} rough={0.74} />
          <RBox p={[0, 0.448, 0]} s={[0.88, 0.012, 0.88]} rad={0.01} c="#e2c39d" rough={0.78} />

          {/* 4 plush floor zabuton cushions placed around all 4 sides */}
          {[
            { p: [0, 0.048, 0.68] as [number, number, number], c: PAL.pink, btn: PAL.pinkDeep },
            { p: [0, 0.048, -0.68] as [number, number, number], c: PAL.blue, btn: "#93b8d4" },
            { p: [-0.68, 0.048, 0] as [number, number, number], c: PAL.sage, btn: PAL.sageDeep },
            { p: [0.68, 0.048, 0] as [number, number, number], c: PAL.lavender, btn: "#b29ed6" },
          ].map((cush, i) => (
            <group key={`zabuton-${i}`} position={cush.p}>
              <RBox p={[0, 0, 0]} s={[0.42, 0.075, 0.42]} rad={0.034} c={cush.c} rough={0.93} />
              <mesh position={[0, 0.036, 0]} scale={[1, 0.5, 1]}>
                <sphereGeometry args={[0.024, 10, 10]} />
                <Mat color={cush.btn} rough={0.88} />
              </mesh>
            </group>
          ))}

          {/* Woven tangerine basket filled with glossy bright tangerines (left-center on tabletop) */}
          <group position={[-0.17, 0.454, -0.05]}>
            <mesh position={[0, 0.04, 0]} castShadow>
              <cylinderGeometry args={[0.145, 0.11, 0.08, 20]} />
              <Mat color="#d8b07a" rough={0.88} />
            </mesh>
            <mesh position={[0, 0.08, 0]} rotation={[Math.PI / 2, 0, 0]}>
              <torusGeometry args={[0.142, 0.015, 8, 24]} />
              <Mat color="#c2965e" rough={0.85} />
            </mesh>
            {[
              [-0.055, 0.085, 0.03],
              [0.055, 0.085, 0.035],
              [0, 0.085, -0.055],
              [-0.052, 0.085, -0.045],
              [0.058, 0.085, -0.04],
              [-0.02, 0.13, 0.01],
              [0.036, 0.125, -0.015],
            ].map(([tx, ty, tz], i) => (
              <group key={`mikan-${i}`} position={[tx!, ty!, tz!]}>
                <mesh scale={[1, 0.84, 1]} castShadow>
                  <sphereGeometry args={[0.042, 12, 12]} />
                  <Mat color={i % 2 === 0 ? "#ff8c24" : "#ff9d36"} rough={0.42} />
                </mesh>
                {i >= 5 && (
                  <mesh position={[0.012, 0.038, 0]} rotation={[0, 0, -0.5]}>
                    <boxGeometry args={[0.024, 0.008, 0.014]} />
                    <Mat color="#59a85d" rough={0.75} />
                  </mesh>
                )}
              </group>
            ))}
          </group>

          {/* Wooden tea tray with ceramic teapot + 2 green-tea teacups (right-front on tabletop) */}
          <group position={[0.18, 0.454, 0.08]}>
            <RBox p={[0, 0.012, 0]} s={[0.34, 0.02, 0.24]} rad={0.008} c={PAL.woodTrim} />
            {/* Teapot */}
            <group position={[-0.07, 0.022, -0.01]}>
              <mesh position={[0, 0.052, 0]} scale={[1, 0.88, 1]} castShadow>
                <sphereGeometry args={[0.064, 16, 14]} />
                <Mat color="#e9f2e4" rough={0.42} />
              </mesh>
              <mesh position={[0, 0.112, 0]}>
                <sphereGeometry args={[0.016, 10, 10]} />
                <Mat color={PAL.sageDeep} rough={0.45} />
              </mesh>
              {/* Spout & side handle */}
              <mesh position={[0.068, 0.062, 0]} rotation={[0, 0, -0.75]}>
                <cylinderGeometry args={[0.01, 0.016, 0.055, 10]} />
                <Mat color="#e9f2e4" rough={0.42} />
              </mesh>
              <mesh position={[-0.068, 0.055, 0]} rotation={[0, 0, 0.2]}>
                <torusGeometry args={[0.032, 0.009, 8, 14, Math.PI * 1.2]} />
                <Mat color={PAL.woodDark} rough={0.7} />
              </mesh>
            </group>
            {/* 2 warm matcha teacups */}
            {[
              [0.08, 0.022, -0.045],
              [0.095, 0.022, 0.052],
            ].map(([cx, cy, cz], i) => (
              <group key={`cup-${i}`} position={[cx!, cy!, cz!]}>
                <mesh position={[0, 0.028, 0]} castShadow>
                  <cylinderGeometry args={[0.034, 0.028, 0.055, 14]} />
                  <Mat color={i === 0 ? "#fff6e8" : "#f7dfe6"} rough={0.4} />
                </mesh>
                <mesh position={[0, 0.052, 0]} rotation={[-Math.PI / 2, 0, 0]}>
                  <circleGeometry args={[0.028, 14]} />
                  <Mat color="#8ec47a" rough={0.25} />
                </mesh>
              </group>
            ))}
          </group>
        </group>
      );

    /* -------------------- 16. 미니 피아노 (신규 — 85 클로버, 업라이트 피아노 + 흑백 건반 + 전용 의자) -------------------- */
    case "minipiano":
      return (
        <group>
          {/* Upright piano main body (pastel ivory + warm light-wood trim) */}
          <group position={[0, 0, -0.18]}>
            {/* Lower kickboard & side pillars */}
            <RBox p={[0, 0.06, 0.04]} s={[1.12, 0.12, 0.42]} rad={0.02} c={PAL.woodTrim} />
            <RBox p={[0, 0.6, -0.02]} s={[1.14, 1.04, 0.36]} rad={0.035} c={PAL.ivory} rough={0.68} />
            {/* Decorative wood side trim panels */}
            {[-0.56, 0.56].map((sx, i) => (
              <RBox key={`pside-${i}`} p={[sx, 0.6, 0.02]} s={[0.06, 1.06, 0.42]} rad={0.02} c={PAL.wood} rough={0.72} />
            ))}
            {/* Inset warm front cabinet paneling */}
            <RBox p={[0, 0.36, 0.155]} s={[0.96, 0.42, 0.024]} rad={0.015} c="#f6e7d4" rough={0.78} />
            <RBox p={[0, 0.94, 0.155]} s={[0.96, 0.28, 0.024]} rad={0.015} c="#f6e7d4" rough={0.78} />
            {/* Top beveled piano lid */}
            <RBox p={[0, 1.14, -0.01]} s={[1.2, 0.065, 0.44]} rad={0.024} c={PAL.wood} rough={0.7} />

            {/* 3 shiny brass foot pedals */}
            {[-0.085, 0, 0.085].map((px, i) => (
              <RBox key={`pedal-${i}`} p={[px, 0.055, 0.25]} s={[0.036, 0.024, 0.095]} rad={0.008} c="#e8c36b" rough={0.28} metal={0.65} />
            ))}

            {/* Protruding keybed desk & supporting front legs */}
            <RBox p={[0, 0.63, 0.22]} s={[1.14, 0.085, 0.28]} rad={0.024} c={PAL.wood} rough={0.72} />
            {[-0.48, 0.48].map((lx, i) => (
              <mesh key={`pleg-${i}`} position={[lx, 0.34, 0.3]} castShadow>
                <cylinderGeometry args={[0.034, 0.026, 0.56, 12]} />
                <Mat color={PAL.woodTrim} />
              </mesh>
            ))}

            {/* Keyboard recessed dark backing */}
            <Box p={[0, 0.678, 0.23]} s={[0.98, 0.02, 0.18]} c="#2c2833" rough={0.5} />
            {/* 14 crisp white piano keys */}
            {Array.from({ length: 14 }, (_, i) => {
              const kx = -0.455 + i * 0.07;
              return (
                <RBox
                  key={`wk-${i}`}
                  p={[kx, 0.692, 0.24]}
                  s={[0.062, 0.026, 0.165]}
                  rad={0.006}
                  c="#ffffff"
                  rough={0.32}
                />
              );
            })}
            {/* 10 glossy raised black sharp/flat keys (authentic 2-3-2-3 octave grouping) */}
            {[0, 1, 3, 4, 5, 7, 8, 10, 11, 12].map((idx) => {
              const bx = -0.42 + idx * 0.07;
              return (
                <RBox
                  key={`bk-${idx}`}
                  p={[bx, 0.71, 0.205]}
                  s={[0.036, 0.024, 0.105]}
                  rad={0.005}
                  c="#24242c"
                  rough={0.25}
                />
              );
            })}

            {/* Built-in music stand holding an open cream sheet music book */}
            <RBox p={[0, 0.79, 0.18]} s={[0.52, 0.026, 0.06]} rad={0.008} c={PAL.woodTrim} />
            <group position={[0, 0.91, 0.16]} rotation={[-0.22, 0, 0]}>
              <RBox p={[-0.105, 0, 0]} s={[0.2, 0.24, 0.012]} rad={0.004} c="#fffdf8" rough={0.7} rot={[0, 0.08, 0]} />
              <RBox p={[0.105, 0, 0]} s={[0.2, 0.24, 0.012]} rad={0.004} c="#fffdf8" rough={0.7} rot={[0, -0.08, 0]} />
              {[-0.06, -0.01, 0.04, 0.08].map((sy, j) => (
                <group key={`staff-${j}`}>
                  <Box p={[-0.105, sy, 0.01]} s={[0.14, 0.007, 0.003]} c="#6e6578" />
                  <Box p={[0.105, sy, 0.01]} s={[0.14, 0.007, 0.003]} c="#6e6578" />
                </group>
              ))}
            </group>

            {/* Cute mini wood metronome & pastel bud vase on top of piano lid */}
            <group position={[-0.36, 1.175, 0.02]}>
              <mesh position={[0, 0.065, 0]} castShadow>
                <coneGeometry args={[0.055, 0.13, 4]} />
                <Mat color={PAL.woodDark} rough={0.65} />
              </mesh>
              <Box p={[0, 0.06, 0.032]} s={[0.028, 0.085, 0.006]} c="#fff3db" />
            </group>
            <group position={[0.38, 1.175, 0.02]}>
              <mesh position={[0, 0.055, 0]} castShadow>
                <cylinderGeometry args={[0.03, 0.042, 0.11, 14]} />
                <Mat color={PAL.pink} rough={0.5} />
              </mesh>
              <mesh position={[0, 0.13, 0]}>
                <sphereGeometry args={[0.035, 12, 12]} />
                <Mat color="#fff0a6" rough={0.85} />
              </mesh>
            </group>
          </group>

          {/* Matching dedicated piano bench placed in front of the keyboard (z = 0.36) */}
          <group position={[0, 0, 0.36]}>
            {[
              [-0.26, 0.2, -0.12],
              [0.26, 0.2, -0.12],
              [-0.26, 0.2, 0.12],
              [0.26, 0.2, 0.12],
            ].map(([lx, ly, lz], i) => (
              <mesh key={`sleg-${i}`} position={[lx!, ly!, lz!]} castShadow>
                <cylinderGeometry args={[0.028, 0.022, 0.4, 10]} />
                <Mat color={PAL.woodTrim} />
              </mesh>
            ))}
            <RBox p={[0, 0.4, 0]} s={[0.62, 0.065, 0.32]} rad={0.018} c={PAL.wood} />
            <RBox p={[0, 0.46, 0]} s={[0.58, 0.075, 0.28]} rad={0.03} c={PAL.pink} rough={0.9} />
            {[-0.14, 0.14].map((bx, i) => (
              <mesh key={`bbtn-${i}`} position={[bx, 0.498, 0]} scale={[1, 0.5, 1]}>
                <sphereGeometry args={[0.018, 10, 10]} />
                <Mat color={PAL.pinkDeep} />
              </mesh>
            ))}
          </group>
        </group>
      );

    /* -------------------- 17. LP 턴테이블 + 레코드 선반 (신규 — 55 클로버) -------------------- */
    case "turntable":
      return (
        <group>
          {/* 4 angled tapered mid-century wood legs */}
          {[
            [-0.44, 0.08, -0.18, 0.14],
            [0.44, 0.08, -0.18, -0.14],
            [-0.44, 0.08, 0.18, 0.14],
            [0.44, 0.08, 0.18, -0.14],
          ].map(([lx, ly, lz, rz], i) => (
            <mesh key={`tleg-${i}`} position={[lx!, ly!, lz!]} rotation={[0, 0, rz!]} castShadow>
              <cylinderGeometry args={[0.028, 0.018, 0.18, 10]} />
              <Mat color={PAL.woodDark} />
            </mesh>
          ))}

          {/* Warm light-wood record console cabinet with open LP cubbies */}
          <RBox p={[0, 0.18, 0]} s={[1.04, 0.055, 0.46]} rad={0.016} c={PAL.wood} />
          <RBox p={[0, 0.7, 0]} s={[1.06, 0.055, 0.48]} rad={0.018} c={PAL.wood} />
          <RBox p={[0, 0.44, -0.21]} s={[1.02, 0.48, 0.04]} rad={0.012} c={PAL.woodTrim} />
          {[-0.495, -0.14, 0.19, 0.495].map((dx, i) => (
            <RBox key={`div-${i}`} p={[dx, 0.44, 0]} s={[0.045, 0.48, 0.44]} rad={0.012} c={PAL.woodTrim} />
          ))}

          {/* Colorful vertical LP album jackets packed neatly in left & center cubbies */}
          {[
            // Left cubby (7 sleeves)
            { x: -0.43, c: "#ff8fb8", rot: 0 },
            { x: -0.395, c: "#ffe074", rot: 0 },
            { x: -0.36, c: "#7ccdf5", rot: 0 },
            { x: -0.325, c: "#fff5e2", rot: 0 },
            { x: -0.29, c: "#9ad9a8", rot: 0 },
            { x: -0.255, c: "#c9a8f5", rot: 0 },
            { x: -0.205, c: "#ffa878", rot: -0.14 },
            // Center cubby (7 sleeves)
            { x: -0.085, c: "#f27c8e", rot: 0 },
            { x: -0.05, c: "#8de4d8", rot: 0 },
            { x: -0.015, c: "#ffd86b", rot: 0 },
            { x: 0.02, c: "#b8c7ff", rot: 0 },
            { x: 0.055, c: "#f7c4d6", rot: 0 },
            { x: 0.09, c: "#ffe8b5", rot: 0 },
            { x: 0.135, c: "#87cf9c", rot: -0.12 },
          ].map((lp, i) => (
            <RBox
              key={`lp-${i}`}
              p={[lp.x, 0.415, 0.01]}
              s={[0.024, 0.39, 0.37]}
              rad={0.004}
              c={lp.c}
              rough={0.62}
              rot={[0, 0, lp.rot]}
            />
          ))}

          {/* Right cubby: front-facing featured pastel album cover leaning back */}
          <group position={[0.34, 0.41, 0.06]} rotation={[-0.18, 0, 0]}>
            <RBox p={[0, 0, 0]} s={[0.26, 0.36, 0.018]} rad={0.005} c="#fff6e6" rough={0.6} />
            <Box p={[0, 0.03, 0.011]} s={[0.21, 0.22, 0.004]} c="#ffb5c8" />
            <mesh position={[0, 0.05, 0.015]}>
              <circleGeometry args={[0.058, 20]} />
              <Mat color="#ffe68a" rough={0.6} />
            </mesh>
            <Box p={[0, -0.115, 0.011]} s={[0.16, 0.022, 0.004]} c="#5a4f66" />
          </group>

          {/* Top Turntable Deck (left-center) */}
          <group position={[-0.14, 0.728, 0]}>
            {/* Cream/walnut plinth */}
            <RBox p={[0, 0.042, 0]} s={[0.58, 0.084, 0.4]} rad={0.02} c={PAL.ivory} rough={0.55} />
            <RBox p={[0, 0.014, 0]} s={[0.6, 0.028, 0.42]} rad={0.012} c={PAL.woodDark} />

            {/* Glossy black vinyl LP platter + grooves + coral label + spindle */}
            <group position={[-0.06, 0.088, 0]}>
              <mesh castShadow>
                <cylinderGeometry args={[0.172, 0.175, 0.016, 32]} />
                <Mat color={PAL.silver} metal={0.6} rough={0.3} />
              </mesh>
              <mesh position={[0, 0.011, 0]}>
                <cylinderGeometry args={[0.164, 0.164, 0.008, 32]} />
                <Mat color="#1b1c24" rough={0.2} metal={0.35} />
              </mesh>
              {[0.135, 0.105, 0.08].map((gr, i) => (
                <mesh key={`vgr-${i}`} position={[0, 0.016, 0]} rotation={[Math.PI / 2, 0, 0]}>
                  <torusGeometry args={[gr, 0.0022, 6, 32]} />
                  <Mat color="#393b4a" rough={0.3} metal={0.4} />
                </mesh>
              ))}
              <mesh position={[0, 0.016, 0]}>
                <cylinderGeometry args={[0.056, 0.056, 0.004, 20]} />
                <Mat color="#ff85a8" rough={0.55} />
              </mesh>
              <mesh position={[0, 0.022, 0]}>
                <cylinderGeometry args={[0.009, 0.009, 0.016, 10]} />
                <Mat color={PAL.silver} metal={0.75} rough={0.2} />
              </mesh>
            </group>

            {/* Brushed silver tonearm assembly resting on vinyl */}
            <group position={[0.18, 0.095, -0.095]}>
              <mesh castShadow>
                <cylinderGeometry args={[0.038, 0.044, 0.03, 16]} />
                <Mat color={PAL.silver} metal={0.7} rough={0.25} />
              </mesh>
              <mesh position={[-0.052, 0.02, 0.095]} rotation={[Math.PI / 2, 0, 0.45]}>
                <cylinderGeometry args={[0.007, 0.007, 0.23, 8]} />
                <Mat color={PAL.silver} metal={0.8} rough={0.2} />
              </mesh>
              <RBox p={[-0.105, 0.016, 0.19]} s={[0.028, 0.018, 0.048]} rad={0.005} c="#262834" rot={[0, 0.45, 0]} />
            </group>

            {/* Control knob + glowing green power LED */}
            <mesh position={[0.21, 0.092, 0.12]}>
              <cylinderGeometry args={[0.022, 0.024, 0.022, 14]} />
              <Mat color={PAL.silver} metal={0.65} rough={0.28} />
            </mesh>
            <mesh position={[0.21, 0.088, 0.055]}>
              <sphereGeometry args={[0.01, 8, 8]} />
              <GlowMat color="#6ef5a8" emissive="#42e88a" intensity={1.5} />
            </mesh>

            {/* Hinged translucent dust cover propped open behind */}
            <group position={[0, 0.08, -0.19]} rotation={[-0.78, 0, 0]}>
              <mesh position={[0, 0.16, 0]}>
                <boxGeometry args={[0.56, 0.32, 0.012]} />
                <meshStandardMaterial color="#eef7ff" transparent opacity={0.24} roughness={0.1} depthWrite={false} />
              </mesh>
            </group>
          </group>

          {/* Compact retro wood bookshelf speaker next to the turntable */}
          <group position={[0.34, 0.728, 0.01]}>
            <RBox p={[0, 0.145, 0]} s={[0.24, 0.29, 0.22]} rad={0.02} c={PAL.woodTrim} />
            <RBox p={[0, 0.145, 0.108]} s={[0.19, 0.24, 0.014]} rad={0.01} c="#3e3645" rough={0.85} />
            <mesh position={[0, 0.095, 0.118]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.06, 0.06, 0.01, 20]} />
              <Mat color="#231f28" rough={0.5} />
            </mesh>
            <mesh position={[0, 0.205, 0.118]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.036, 0.036, 0.01, 18]} />
              <Mat color="#d9b87a" rough={0.4} metal={0.4} />
            </mesh>
          </group>
        </group>
      );

    /* -------------------- 18. 벽난로 (신규 — 75 클로버, 벽돌·우드 프레임 + 발광 불꽃 + 선반 장식) -------------------- */
    case "sharedfireplace":
      return (
        <group>
          {/* Stone hearth plinth base */}
          <RBox p={[0, 0.04, 0.03]} s={[1.48, 0.08, 0.62]} rad={0.022} c={PAL.cream} rough={0.88} />

          {/* Main fireplace backing body + recessed dark firebox */}
          <RBox p={[0, 0.61, -0.06]} s={[1.38, 1.08, 0.44]} rad={0.025} c="#f6ece0" rough={0.88} />
          <Box p={[0, 0.44, 0.06]} s={[0.76, 0.68, 0.26]} c="#272128" rough={0.92} />

          {/* Cute staggered terracotta/pastel brick surround around the firebox */}
          {[
            // Left brick pier (6 rows)
            [-0.49, 0.14], [-0.46, 0.24], [-0.49, 0.34], [-0.46, 0.44], [-0.49, 0.54], [-0.46, 0.64],
            // Right brick pier (6 rows)
            [0.49, 0.14], [0.46, 0.24], [0.49, 0.34], [0.46, 0.44], [0.49, 0.54], [0.46, 0.64],
          ].map(([bx, by], i) => (
            <RBox
              key={`bside-${i}`}
              p={[bx!, by!, 0.165]}
              s={[0.17, 0.076, 0.042]}
              rad={0.01}
              c={["#d89179", "#e3a48d", "#cf846c", "#e8b49f"][i % 4]!}
              rough={0.86}
            />
          ))}
          {/* Upper brick lintel rows above firebox */}
          {[-0.45, -0.27, -0.09, 0.09, 0.27, 0.45].map((bx, i) => (
            <group key={`btop-${i}`}>
              <RBox p={[bx, 0.78, 0.165]} s={[0.16, 0.076, 0.042]} rad={0.01} c={["#e3a48d", "#d89179", "#e8b49f"][i % 3]!} rough={0.86} />
              <RBox p={[bx * 0.94, 0.88, 0.165]} s={[0.16, 0.076, 0.042]} rad={0.01} c={["#cf846c", "#e3a48d", "#d89179"][(i + 1) % 3]!} rough={0.86} />
            </group>
          ))}

          {/* Warm light-wood outer frame pillars & top mantel shelf */}
          {[-0.64, 0.64].map((px, i) => (
            <RBox key={`fpcol-${i}`} p={[px, 0.61, 0.08]} s={[0.13, 1.08, 0.42]} rad={0.025} c={PAL.wood} rough={0.74} />
          ))}
          <RBox p={[0, 1.07, 0.1]} s={[1.42, 0.12, 0.44]} rad={0.024} c={PAL.woodTrim} rough={0.74} />
          <RBox p={[0, 1.18, 0.06]} s={[1.5, 0.1, 0.56]} rad={0.028} c={PAL.wood} rough={0.72} />

          {/* Glowing firebox interior: wrought-iron grate, crossed firewood logs & layered clay flames */}
          <group position={[0, 0.1, 0.12]}>
            {/* Glowing ember bed */}
            <mesh position={[0, 0.025, 0]}>
              <cylinderGeometry args={[0.24, 0.27, 0.036, 18]} />
              <GlowMat color="#ff6a2b" emissive="#ff4712" intensity={1.15} rough={0.8} />
            </mesh>
            {/* Wrought iron grate bars */}
            {[-0.2, -0.07, 0.07, 0.2].map((gx, i) => (
              <Box key={`grate-${i}`} p={[gx, 0.06, 0.08]} s={[0.02, 0.11, 0.02]} c="#35323c" />
            ))}
            <Box p={[0, 0.055, 0.08]} s={[0.48, 0.02, 0.02]} c="#35323c" />

            {/* Crossed firewood logs */}
            <mesh position={[-0.06, 0.085, 0]} rotation={[0.12, 0.35, 1.38]} castShadow>
              <cylinderGeometry args={[0.046, 0.052, 0.42, 10]} />
              <Mat color="#7d5334" rough={0.9} />
            </mesh>
            <mesh position={[0.06, 0.095, -0.02]} rotation={[-0.1, -0.4, -1.32]} castShadow>
              <cylinderGeometry args={[0.044, 0.05, 0.4, 10]} />
              <Mat color="#916340" rough={0.9} />
            </mesh>

            {/* Layered glowing clay flames */}
            <mesh position={[0, 0.25, 0]} scale={[1, 1.2, 0.85]}>
              <coneGeometry args={[0.17, 0.36, 14]} />
              <GlowMat color="#ff6d30" emissive="#ff4d14" intensity={1.45} rough={0.38} />
            </mesh>
            <mesh position={[-0.09, 0.21, 0.03]} rotation={[0.1, 0, 0.22]}>
              <coneGeometry args={[0.1, 0.26, 12]} />
              <GlowMat color="#ff9d33" emissive="#ff7c14" intensity={1.5} rough={0.35} />
            </mesh>
            <mesh position={[0.09, 0.22, 0.02]} rotation={[0.08, 0, -0.22]}>
              <coneGeometry args={[0.1, 0.28, 12]} />
              <GlowMat color="#ffad36" emissive="#ff8c1a" intensity={1.5} rough={0.35} />
            </mesh>
            <mesh position={[0, 0.19, 0.03]}>
              <coneGeometry args={[0.095, 0.22, 12]} />
              <GlowMat color="#fff099" emissive="#ffd84d" intensity={1.7} rough={0.28} />
            </mesh>
            <Sparkles count={12} scale={[0.45, 0.42, 0.22]} position={[0, 0.34, 0.04]} size={2.8} color="#ffd47a" />
            <pointLight position={[0, 0.32, 0.28]} intensity={1.75} distance={3.4} color="#ffad58" />
          </group>

          {/* Upper mantel shelf decor (clock, trailing plant, glowing candles & mini frame) */}
          {/* Center: vintage pastel-mint round mantel clock */}
          <group position={[0, 1.35, 0.06]}>
            <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
              <cylinderGeometry args={[0.115, 0.115, 0.075, 22]} />
              <Mat color={PAL.sage} rough={0.6} />
            </mesh>
            <mesh position={[0, 0, 0.04]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.09, 0.09, 0.008, 20]} />
              <Mat color="#fffaf0" rough={0.5} />
            </mesh>
            <Box p={[0, 0.022, 0.048]} s={[0.01, 0.052, 0.006]} c="#353142" />
            <Box p={[0.022, 0, 0.048]} s={[0.044, 0.01, 0.006]} c="#353142" />
            <RBox p={[0, -0.11, 0]} s={[0.16, 0.028, 0.085]} rad={0.008} c={PAL.woodDark} />
          </group>

          {/* Left: mini ceramic pot with plump trailing sage plant */}
          <group position={[-0.48, 1.23, 0.06]}>
            <mesh position={[0, 0.055, 0]} castShadow>
              <cylinderGeometry args={[0.065, 0.052, 0.11, 14]} />
              <Mat color={PAL.ivory} rough={0.65} />
            </mesh>
            {[
              [0, 0.13, 0, 0.055],
              [-0.045, 0.115, 0.03, 0.042],
              [0.048, 0.12, 0.02, 0.042],
              [-0.075, 0.075, 0.06, 0.032],
              [-0.09, 0.03, 0.085, 0.026],
            ].map(([lx, ly, lz, lr], i) => (
              <mesh key={`fleaf-${i}`} position={[lx!, ly!, lz!]} castShadow>
                <sphereGeometry args={[lr!, 10, 10]} />
                <Mat color={i % 2 === 0 ? PAL.sageDeep : "#7fa872"} rough={0.85} />
              </mesh>
            ))}
          </group>

          {/* Right: 2 glowing cream pillar candles + mini pastel photo frame */}
          <group position={[0.42, 1.23, 0.09]}>
            {[
              { x: -0.055, h: 0.145, r: 0.032 },
              { x: 0.035, h: 0.105, r: 0.028 },
            ].map((cnd, i) => (
              <group key={`candle-${i}`} position={[cnd.x, 0, i === 0 ? -0.02 : 0.02]}>
                <mesh position={[0, cnd.h / 2, 0]} castShadow>
                  <cylinderGeometry args={[cnd.r, cnd.r, cnd.h, 14]} />
                  <Mat color="#fff6e6" rough={0.78} />
                </mesh>
                <mesh position={[0, cnd.h + 0.024, 0]}>
                  <coneGeometry args={[0.013, 0.038, 10]} />
                  <GlowMat color="#ffe680" emissive="#ffaa2b" intensity={1.7} />
                </mesh>
              </group>
            ))}
          </group>
          <group position={[0.58, 1.33, -0.02]} rotation={[-0.14, -0.22, 0]}>
            <RBox p={[0, 0, 0]} s={[0.17, 0.2, 0.022]} rad={0.008} c={PAL.pink} />
            <Box p={[0, 0, 0.013]} s={[0.125, 0.15, 0.006]} c="#dff2ff" />
            <Box p={[0, -0.04, 0.016]} s={[0.125, 0.06, 0.004]} c={PAL.sage} />
          </group>
        </group>
      );

    /* -------------------- 19. 토끼 빈백 의자 (45 클로버 — 선명한 눈·코·입 + 긴 토끼 귀 + 폼폼 꼬리) -------------------- */
    case "bunnybeanbag":
      return (
        <group>
          <TeardropBeanbagChair bodyColor="#f7c6d4" seatColor="#fff6eb" seamColor="#de96ab" />

          {/* Two tall bunny ears perched atop the teardrop backrest (left perky, right gentle playful tilt) */}
          <group position={[-0.115, 0.79, -0.27]} rotation={[0.14, 0.08, 0.16]}>
            <mesh position={[0, 0.17, 0]} scale={[0.56, 1.52, 0.38]} castShadow>
              <sphereGeometry args={[0.122, 16, 14]} />
              <Mat color="#f7c6d4" rough={0.92} />
            </mesh>
            <mesh position={[0, 0.165, 0.036]} scale={[0.36, 1.2, 0.22]}>
              <sphereGeometry args={[0.112, 14, 12]} />
              <Mat color="#fff4ea" rough={0.9} />
            </mesh>
          </group>
          <group position={[0.115, 0.79, -0.27]} rotation={[0.22, -0.08, -0.22]}>
            <mesh position={[0, 0.16, 0]} scale={[0.56, 1.46, 0.38]} castShadow>
              <sphereGeometry args={[0.122, 16, 14]} />
              <Mat color="#f7c6d4" rough={0.92} />
            </mesh>
            <mesh position={[0, 0.155, 0.036]} scale={[0.36, 1.14, 0.22]}>
              <sphereGeometry args={[0.112, 14, 12]} />
              <Mat color="#fff4ea" rough={0.9} />
            </mesh>
          </group>

          {/* Crisp bunny face aligned directly to the teardrop backrest front surface */}
          <group position={[0, 0.06, -0.17]} rotation={[-0.18, 0, 0]}>
            {/* Clear glossy dark oval eyes + crisp white highlights */}
            {[-0.092, 0.092].map((ex, i) => (
              <group key={`beye-${i}`} position={[ex, 0.58, 0.172]}>
                <mesh scale={[0.92, 1.12, 0.65]}>
                  <sphereGeometry args={[0.025, 14, 12]} />
                  <Mat color="#2a1e24" rough={0.22} />
                </mesh>
                <mesh position={[ex < 0 ? 0.006 : -0.006, 0.009, 0.015]}>
                  <sphereGeometry args={[0.0075, 8, 8]} />
                  <Mat color="#ffffff" rough={0.15} />
                </mesh>
              </group>
            ))}
            {/* Soft rosy cheeks */}
            {[-0.145, 0.145].map((cx, i) => (
              <mesh key={`bcheek-${i}`} position={[cx, 0.528, 0.158]} scale={[1.28, 0.78, 0.36]}>
                <sphereGeometry args={[0.03, 12, 10]} />
                <Mat color="#ff9eb8" rough={0.9} />
              </mesh>
            ))}
            {/* Cute pink oval bunny nose */}
            <mesh position={[0, 0.535, 0.186]} scale={[1.25, 0.85, 0.58]}>
              <sphereGeometry args={[0.017, 12, 10]} />
              <Mat color="#e67396" rough={0.55} />
            </mesh>
            {/* Neat bunny "w" smile mouth below nose */}
            <mesh position={[0, 0.517, 0.183]}>
              <cylinderGeometry args={[0.0045, 0.0045, 0.022, 8]} />
              <Mat color="#593c47" rough={0.6} />
            </mesh>
            {[-0.018, 0.018].map((mx, i) => (
              <mesh key={`bmouth-${i}`} position={[mx, 0.507, 0.183]} rotation={[0, 0, Math.PI]}>
                <torusGeometry args={[0.018, 0.005, 8, 14, Math.PI]} />
                <Mat color="#593c47" rough={0.6} />
              </mesh>
            ))}
          </group>

          {/* Fluffy ivory pom-pom bunny tail at the rear lower back */}
          <group position={[0, 0.2, -0.45]}>
            {[
              [0, 0, 0, 0.095],
              [-0.045, 0.035, -0.025, 0.06],
              [0.045, 0.032, -0.025, 0.06],
              [0, -0.038, -0.035, 0.058],
              [0, 0.045, -0.035, 0.056],
            ].map(([tx, ty, tz, tr], i) => (
              <mesh key={`btail-${i}`} position={[tx!, ty!, tz!]} castShadow>
                <sphereGeometry args={[tr!, 12, 12]} />
                <Mat color="#fff9f2" rough={0.95} />
              </mesh>
            ))}
          </group>
        </group>
      );

    /* -------------------- 20. 곰돌이 빈백 의자 (45 클로버 — 깔끔한 눈·코·입 + 둥근 곰 귀 + 하단 작은 발바닥 포인트) -------------------- */
    case "bearbeanbag":
      return (
        <group>
          <TeardropBeanbagChair bodyColor="#d8b28a" seatColor="#fbf0e0" seamColor="#ab8057" />

          {/* Two plump round teddy bear ears on top of the backrest */}
          {[-0.18, 0.18].map((ex, i) => (
            <group key={`bear-ear-${i}`} position={[ex, 0.78, -0.25]} rotation={[0.1, 0, i === 0 ? 0.25 : -0.25]}>
              <mesh scale={[1, 0.96, 0.62]} castShadow>
                <sphereGeometry args={[0.105, 16, 14]} />
                <Mat color="#d8b28a" rough={0.92} />
              </mesh>
              <mesh position={[0, -0.005, 0.048]} scale={[0.66, 0.66, 0.35]}>
                <sphereGeometry args={[0.095, 14, 12]} />
                <Mat color="#fbf0e0" rough={0.9} />
              </mesh>
            </group>
          ))}

          {/* Clean, non-overlapping teddy bear face aligned directly to the backrest front surface */}
          <group position={[0, 0.06, -0.17]} rotation={[-0.18, 0, 0]}>
            {/* Glossy dark round eyes + crisp white catchlight */}
            {[-0.094, 0.094].map((ex, i) => (
              <group key={`beareye-${i}`} position={[ex, 0.585, 0.172]}>
                <mesh scale={[1, 1.05, 0.68]}>
                  <sphereGeometry args={[0.023, 14, 12]} />
                  <Mat color="#2b1f18" rough={0.22} />
                </mesh>
                <mesh position={[ex < 0 ? 0.006 : -0.006, 0.008, 0.015]}>
                  <sphereGeometry args={[0.007, 8, 8]} />
                  <Mat color="#ffffff" rough={0.15} />
                </mesh>
              </group>
            ))}
            {/* Soft rosy cheeks */}
            {[-0.145, 0.145].map((cx, i) => (
              <mesh key={`bearcheek-${i}`} position={[cx, 0.532, 0.158]} scale={[1.22, 0.78, 0.36]}>
                <sphereGeometry args={[0.028, 12, 10]} />
                <Mat color="#f5a3b0" rough={0.9} />
              </mesh>
            ))}
            {/* Plump cream snout muzzle */}
            <mesh position={[0, 0.514, 0.185]} scale={[1.28, 0.92, 0.55]}>
              <sphereGeometry args={[0.066, 16, 14]} />
              <Mat color="#fff6e8" rough={0.92} />
            </mesh>
            {/* Dark-brown oval bear nose */}
            <mesh position={[0, 0.536, 0.22]} scale={[1.3, 0.85, 0.6]}>
              <sphereGeometry args={[0.018, 12, 10]} />
              <Mat color="#4a3122" rough={0.4} />
            </mesh>
            {/* Clean bear smile mouth centered on the cream snout */}
            <mesh position={[0, 0.515, 0.219]}>
              <cylinderGeometry args={[0.0045, 0.0045, 0.024, 8]} />
              <Mat color="#4a3122" rough={0.5} />
            </mesh>
            {[-0.017, 0.017].map((mx, i) => (
              <mesh key={`bearmouth-${i}`} position={[mx, 0.504, 0.218]} rotation={[0, 0, Math.PI]}>
                <torusGeometry args={[0.017, 0.0048, 8, 14, Math.PI]} />
                <Mat color="#4a3122" rough={0.5} />
              </mesh>
            ))}
          </group>

          {/* Small subtle stitched bear paw-pad detail tucked neatly on the lower front-right hem (away from face) */}
          <group position={[0.25, 0.125, 0.415]} rotation={[0.18, 0.45, 0]} scale={[0.56, 0.56, 0.56]}>
            <mesh scale={[1.15, 0.95, 0.32]}>
              <sphereGeometry args={[0.082, 14, 12]} />
              <Mat color="#fbf0e0" rough={0.92} />
            </mesh>
            <mesh position={[0, -0.014, 0.026]} scale={[1.2, 0.88, 0.45]}>
              <sphereGeometry args={[0.032, 10, 10]} />
              <Mat color="#9e714a" rough={0.85} />
            </mesh>
            {[
              [-0.034, 0.026, 0.026],
              [0, 0.038, 0.026],
              [0.034, 0.026, 0.026],
            ].map(([px, py, pz], i) => (
              <mesh key={`lowtoe-${i}`} position={[px!, py!, pz!]} scale={[0.92, 1.08, 0.45]}>
                <sphereGeometry args={[0.015, 8, 8]} />
                <Mat color="#9e714a" rough={0.85} />
              </mesh>
            ))}
          </group>
        </group>
      );

    /* -------------------- 21. 잎사귀 의자 (신규 — 50 클로버, 파스텔 그린·민트·연두 잎사귀 등받이 & 좌석 체어) -------------------- */
    case "leafchair":
      return (
        <group>
          {/* 4 slender splayed light-wood chair legs + under-seat cross support */}
          {[
            [-0.25, 0.165, -0.22, -0.14, 0.14],
            [0.25, 0.165, -0.22, -0.14, -0.14],
            [-0.26, 0.165, 0.22, 0.14, 0.14],
            [0.26, 0.165, 0.22, 0.14, -0.14],
          ].map(([lx, ly, lz, rx, rz], i) => (
            <group key={`lleg-${i}`} position={[lx!, ly!, lz!]} rotation={[rx!, 0, rz!]}>
              <mesh castShadow>
                <cylinderGeometry args={[0.028, 0.02, 0.35, 12]} />
                <Mat color={PAL.wood} rough={0.76} />
              </mesh>
              <mesh position={[0, -0.17, 0]}>
                <sphereGeometry args={[0.022, 10, 10]} />
                <Mat color={PAL.woodDark} rough={0.75} />
              </mesh>
            </group>
          ))}
          <RBox p={[0, 0.31, 0]} s={[0.46, 0.04, 0.42]} rad={0.014} c={PAL.woodTrim} />

          {/* Horizontal plump mint-lime leaf-shaped seat cushion (pointed leaf tip extending forward +z) */}
          <group position={[0, 0.35, -0.31]} rotation={[Math.PI / 2, 0, 0]} scale={[1.15, 1.08, 1.05]}>
            <mesh geometry={getLeafChairBladeGeo()} castShadow receiveShadow>
              <Mat color="#b8e6b8" rough={0.86} />
            </mesh>
            {/* Raised pale-mint midrib & branching leaf veins on the seat top */}
            <mesh position={[0, 0.35, -0.056]}>
              <cylinderGeometry args={[0.008, 0.013, 0.56, 8]} />
              <Mat color="#e5f8df" rough={0.82} />
            </mesh>
            {[0.2, 0.36, 0.5].map((vy, idx) => (
              <group key={`svein-${idx}`}>
                <mesh position={[-0.085 + idx * 0.012, vy + 0.04, -0.055]} rotation={[0, 0, 0.65]}>
                  <cylinderGeometry args={[0.005, 0.007, 0.18 - idx * 0.03, 6]} />
                  <Mat color="#e5f8df" rough={0.82} />
                </mesh>
                <mesh position={[0.085 - idx * 0.012, vy + 0.04, -0.055]} rotation={[0, 0, -0.65]}>
                  <cylinderGeometry args={[0.005, 0.007, 0.18 - idx * 0.03, 6]} />
                  <Mat color="#e5f8df" rough={0.82} />
                </mesh>
              </group>
            ))}
          </group>

          {/* Tall sculpted pastel-green leaf-shaped backrest with stem spine & delicate branching veins */}
          <group position={[0, 0.33, -0.25]} rotation={[-0.18, 0, 0]} scale={[1.22, 1.12, 1.05]}>
            <mesh geometry={getLeafChairBladeGeo()} castShadow receiveShadow>
              <Mat color="#8ed19a" rough={0.86} />
            </mesh>
            {/* Central leaf midrib stem on front face */}
            <mesh position={[0, 0.35, 0.055]}>
              <cylinderGeometry args={[0.008, 0.014, 0.58, 8]} />
              <Mat color="#d9f4d4" rough={0.8} />
            </mesh>
            {/* Symmetrical branching leaf veins */}
            {[0.18, 0.34, 0.49].map((vy, idx) => (
              <group key={`bvein-${idx}`}>
                <mesh position={[-0.09 + idx * 0.015, vy + 0.045, 0.054]} rotation={[0, 0, 0.68]}>
                  <cylinderGeometry args={[0.005, 0.0075, 0.19 - idx * 0.032, 6]} />
                  <Mat color="#d9f4d4" rough={0.8} />
                </mesh>
                <mesh position={[0.09 - idx * 0.015, vy + 0.045, 0.054]} rotation={[0, 0, -0.68]}>
                  <cylinderGeometry args={[0.005, 0.0075, 0.19 - idx * 0.032, 6]} />
                  <Mat color="#d9f4d4" rough={0.8} />
                </mesh>
              </group>
            ))}
            {/* Charming tiny sprout leaflet peeking from the lower right back stem */}
            <mesh
              geometry={getLeafChairBladeGeo()}
              position={[0.14, 0.08, -0.02]}
              rotation={[0.08, -0.25, -0.82]}
              scale={[0.38, 0.38, 0.65]}
              castShadow
            >
              <Mat color="#c8eb9e" rough={0.86} />
            </mesh>
          </group>

          {/* Two curved lime-mint mini-leaf armrests opening gracefully outward on left & right sides */}
          {[-1, 1].map((side) => (
            <group key={`larm-${side}`} rotation={[0, side * -1.42, 0]}>
              <mesh
                geometry={getLeafChairBladeGeo()}
                position={[0, 0.34, -0.31]}
                rotation={[-0.42, 0, 0]}
                scale={[0.58, 0.5, 0.82]}
                castShadow
                receiveShadow
              >
                <Mat color="#cdeca4" rough={0.88} />
              </mesh>
            </group>
          ))}

          {/* Cozy little cream-butter dewdrop round lumbar pillow tucked on the leaf seat */}
          <group position={[-0.1, 0.45, -0.11]} rotation={[-0.22, 0.22, 0.08]}>
            <mesh scale={[1.2, 0.92, 0.62]} castShadow>
              <sphereGeometry args={[0.115, 16, 14]} />
              <Mat color="#fff7d6" rough={0.92} />
            </mesh>
            <mesh position={[0, 0, 0.068]} scale={[1, 1, 0.5]}>
              <sphereGeometry args={[0.018, 10, 10]} />
              <Mat color="#8ed19a" rough={0.82} />
            </mesh>
          </group>
        </group>
      );

    default:
      return null;
  }
}
