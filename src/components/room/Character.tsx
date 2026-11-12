// Modular human character. Each visual slot (hair, eyes, expression, hat, glasses,
// headband, outfit) is looked up from a registry so parts can be swapped
// individually by the 캐릭터 꾸미기 screen. All parts are children of the head /
// body groups, so they move with every pose (walk, sit, lie).
import { useRef, type ReactNode } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";

export type HairId = "short" | "bob" | "long" | "ponytail" | "pigtails" | "bun" | "curly" | "spiky";
export type EyeShapeId = "dot" | "round" | "crescent";
export type ExpressionId = "default" | "smile" | "cry" | "angry" | "blank" | "excited" | "hungry" | "sleepy";
export type HatId = "none" | "beanie" | "cap" | "beret" | "straw" | "minicrown" | "partycone" | "starcrown";
export type BackId = "none" | "angelwings" | "devilwings";
export type GlassesId = "none" | "round" | "square" | "sun" | "eyepatch" | "heartsun";
export type HeadbandId = "none" | "ribbon" | "bunny" | "cat" | "flowerpin" | "starpin" | "bigribbon" | "flowercrown" | "devilhorns" | "halo" | "mapleleaf";

export interface CharacterLook {
  skin: string;
  hair: HairId;
  hairColor: string;
  eyeShape: EyeShapeId;
  eyeColor: string;
  expression: ExpressionId;
  top: string; // outfit color
  bottom: string;
  shoes: string;
  hat: HatId;
  glasses: GlassesId;
  headband: HeadbandId;
  /** 등 장식; older saved looks have no value → merged with DEFAULT_LOOK ("none") */
  back: BackId;
}

export const DEFAULT_LOOK: CharacterLook = {
  skin: "#ffe6d5",
  hair: "bob",
  hairColor: "#7a5644",
  eyeShape: "dot",
  eyeColor: "#3d2c24",
  expression: "default",
  top: "#ffb7c5",
  bottom: "#c6d8fb",
  shoes: "#fff6e0",
  hat: "none",
  glasses: "none",
  headband: "none",
  back: "none",
};

// matte, no clay gloss
// Figurine look: render-time only — the saved color id/value is never changed. Each color is nudged
// slightly toward a warm cream and given a faint self-glow so faces stay readable in dark themes.
const WARM = new THREE.Color("#fff1e0");
const toneCache = new Map<string, { c: string; e: string }>();
const tone = (c: string) => {
  let t = toneCache.get(c);
  if (!t) {
    const col = new THREE.Color(c).lerp(WARM, 0.1);
    t = { c: `#${col.getHexString()}`, e: `#${col.clone().multiplyScalar(0.14).getHexString()}` };
    toneCache.set(c, t);
  }
  return t;
};
const Soft = ({ c }: { c: string }) => {
  const t = tone(c);
  return <meshStandardMaterial color={t.c} emissive={t.e} roughness={1} metalness={0} envMapIntensity={0.6} />;
};
const Ink = ({ c = "#4a3428" }: { c?: string }) => <meshBasicMaterial color={c} />;

const HEAD_Y = 0.95;
const HEAD_R = 0.33;

/* ---------- hair registry ---------- */
const RAINBOW = ["#ff9aa2", "#ffc58f", "#ffe89a", "#b5ead7", "#9ec9f5", "#c7b3f0"];
let rainbowTex: THREE.CanvasTexture | null = null;
const getRainbow = () => {
  if (!rainbowTex) {
    const cv = document.createElement("canvas");
    cv.width = 4; cv.height = 128;
    const g = cv.getContext("2d")!;
    const gr = g.createLinearGradient(0, 0, 0, 128);
    RAINBOW.forEach((c, i) => gr.addColorStop(i / (RAINBOW.length - 1), c));
    g.fillStyle = gr; g.fillRect(0, 0, 4, 128);
    rainbowTex = new THREE.CanvasTexture(cv);
    rainbowTex.colorSpace = THREE.SRGBColorSpace;
  }
  return rainbowTex;
};
/** hair material: solid color, or a top-to-bottom pastel rainbow for "rainbow" */
const Hm = ({ c }: { c: string }) =>
  c === "rainbow" ? <meshStandardMaterial map={getRainbow()} emissive="#221a18" roughness={1} metalness={0} envMapIntensity={0.6} /> : <Soft c={c} />;

const cap = (c: string, cut = 0.45) => (
  <mesh position={[0, 0.06, -0.02]} scale={[1.04, 0.95, 1.04]}>
    <sphereGeometry args={[HEAD_R, 24, 16, 0, Math.PI * 2, 0, Math.PI * cut]} />
    <Hm c={c} />
  </mesh>
);
/** back-half shell (z<0) that covers the back of the head down to `cut` */
const backShell = (c: string, cut = 0.68, s = 1.06) => (
  <mesh position={[0, 0.03, -0.02]} scale={[s, 1, s]}>
    <sphereGeometry args={[HEAD_R, 24, 16, Math.PI, Math.PI, 0, Math.PI * cut]} />
    <Hm c={c} />
  </mesh>
);
const sph = (th: number, ph: number, r: number): [number, number, number] =>
  [-Math.cos(ph) * Math.sin(th) * r, Math.cos(th) * r, Math.sin(ph) * Math.sin(th) * r];
// curly: a few big overlapping puffs over the top and sides only (never by the cheeks/chin)
const CURLS: [number, number, number, number][] = [
  [0, 0.3, -0.04, 0.17], [-0.19, 0.25, 0.0, 0.15], [0.19, 0.25, 0.0, 0.15],
  [-0.3, 0.08, -0.06, 0.14], [0.3, 0.08, -0.06, 0.14], [0, 0.2, -0.22, 0.17], [0, 0.0, -0.27, 0.15],
];
// spiky: ~3 long blade strands sweeping up and back (side silhouette), wide root → sharp tip
const UP = new THREE.Vector3(0, 1, 0);
const SPIKES = ([[0.22, -1, 0.5, 0.11], [1, -0.7, 0.62, 0.13], [1, 0.3, 0.55, 0.12]] as [number, number, number, number][]).map(([y, z, h, r]) => {
  const d = new THREE.Vector3(0, y, z).normalize();
  const base = d.clone().multiplyScalar(HEAD_R * 0.7);
  const c = base.add(d.clone().multiplyScalar(h / 2));
  return { p: [0, c.y + 0.03, c.z - 0.03] as [number, number, number], q: new THREE.Quaternion().setFromUnitVectors(UP, d), h, r };
});
const HAIR: Record<HairId, (c: string) => ReactNode> = {
  short: (c) => <group>{cap(c, 0.48)}{backShell(c, 0.62, 1.04)}</group>,
  bob: (c) => (
    <group>
      <mesh position={[0, 0.04, -0.03]} scale={[1.08, 1, 1.05]}>
        <sphereGeometry args={[HEAD_R, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.62]} />
        <Hm c={c} />
      </mesh>
      {backShell(c, 0.74, 1.09)}
      <mesh position={[0, 0.17, 0.2]} scale={[1, 0.45, 0.6]}>
        <sphereGeometry args={[0.22, 16, 12]} />
        <Hm c={c} />
      </mesh>
    </group>
  ),
  long: (c) => (
    <group>
      {HAIR.bob(c)}
      {backShell(c, 0.9, 1.1)}
      {/* continuous back curtain from the crown down past the shoulders */}
      <mesh position={[0, -0.2, -0.13]} scale={[1.1, 1, 0.6]}>
        <capsuleGeometry args={[0.28, 0.36, 6, 14]} />
        <Hm c={c} />
      </mesh>
    </group>
  ),
  ponytail: (c) => (
    <group>
      {cap(c, 0.5)}
      {backShell(c, 0.66, 1.05)}
      <mesh position={[0, 0.1, -0.35]}><sphereGeometry args={[0.075, 10, 8]} /><Hm c={c} /></mesh>
      <mesh position={[0, -0.1, -0.4]} rotation={[0.25, 0, 0]}>
        <capsuleGeometry args={[0.08, 0.22, 6, 10]} />
        <Hm c={c} />
      </mesh>
    </group>
  ),
  pigtails: (c) => (
    <group>
      {cap(c)}
      {backShell(c, 0.64, 1.05)}
      {[-1, 1].map((s) => (
        <group key={s}>
          <mesh position={[s * 0.3, 0.06, -0.08]}><sphereGeometry args={[0.06, 10, 8]} /><Hm c={c} /></mesh>
          <mesh position={[s * 0.36, -0.04, -0.06]}><sphereGeometry args={[0.12, 14, 12]} /><Hm c={c} /></mesh>
        </group>
      ))}
    </group>
  ),
  bun: (c) => (
    <group>
      {cap(c)}
      {backShell(c, 0.64, 1.05)}
      <mesh position={[0, 0.36, -0.08]}><sphereGeometry args={[0.13, 14, 12]} /><Hm c={c} /></mesh>
    </group>
  ),
  curly: (c) => (
    <group>
      {cap(c, 0.45)}
      {backShell(c, 0.66, 1.04)}
      {CURLS.map(([x, y, z, r], i) => <mesh key={i} position={[x, y, z]}><sphereGeometry args={[r, 12, 10]} /><Hm c={c} /></mesh>)}
    </group>
  ),
  spiky: (c) => (
    <group>
      {cap(c, 0.5)}
      {backShell(c, 0.64, 1.05)}
      {SPIKES.map((s, i) => (
        <mesh key={i} position={s.p} quaternion={s.q} scale={[0.55, 1, 1]}><coneGeometry args={[s.r, s.h, 8]} /><Hm c={c} /></mesh>
      ))}
    </group>
  ),
};

/* ---------- eyes + expression registry (face sits on +z of head) ---------- */
const Z = HEAD_R - 0.02;
type EyeFn = (x: number) => ReactNode;
/** z of the head surface at (x, y), so base eyes sit on (not inside) the curved face */
const zs = (x: number, y: number) => Math.sqrt(HEAD_R * HEAD_R - x * x - y * y);
const EYE_SHAPES: Record<EyeShapeId, (color: string) => EyeFn> = {
  // 기본 눈: small solid dot
  dot: (c) => (x) => <mesh key={x} position={[x, 0.02, zs(x, 0.02) - 0.005]}><sphereGeometry args={[0.032, 10, 10]} /><Ink c={c} /></mesh>,
  // 동그란 눈: big tall oval with a white highlight
  round: (c) => (x) => (
    <group key={x} position={[x, 0.03, zs(x, 0.03) - 0.01]}>
      <mesh scale={[1, 1.25, 0.5]}><sphereGeometry args={[0.058, 14, 14]} /><Ink c={c} /></mesh>
      <mesh position={[0.018, 0.03, 0.03]}><sphereGeometry args={[0.017, 8, 8]} /><Ink c="#ffffff" /></mesh>
    </group>
  ),
  // 반달 눈: thick upward half-moon arc
  crescent: (c) => (x) => (
    <mesh key={x} position={[x, 0.0, zs(x, 0) + 0.002]}>
      <torusGeometry args={[0.042, 0.017, 8, 14, Math.PI]} /><Ink c={c} />
    </mesh>
  ),
};
const lineEye = (x: number, rot = 0, c = "#3d2c24") => (
  <mesh key={`l${x}`} position={[x, 0.02, Z + 0.005]} rotation={[0, 0, rot]}><boxGeometry args={[0.08, 0.015, 0.01]} /><Ink c={c} /></mesh>
);
const arcMouth = (open = false) => (
  <mesh position={[0, -0.09, Z]} rotation={[0, 0, Math.PI]}>
    <torusGeometry args={[0.045, 0.012, 6, 12, Math.PI]} />
    <Ink c={open ? "#c24a5a" : "#3d2c24"} />
  </mesh>
);
/** upward arc "^" eye; `r` = size */
const arcEye = (x: number, c: string, r = 0.035, y = 0.01) => (
  <mesh key={`a${x}`} position={[x, y, Z]}><torusGeometry args={[r, 0.012, 6, 12, Math.PI]} /><Ink c={c} /></mesh>
);
/** downward arc (sleepy, half-closed lid) */
const lidEye = (x: number, c: string) => (
  <mesh key={`d${x}`} position={[x, 0.03, Z]} rotation={[0, 0, Math.PI]}><torusGeometry args={[0.035, 0.012, 6, 12, Math.PI]} /><Ink c={c} /></mesh>
);
const flatMouth = (w = 0.07) => <mesh position={[0, -0.08, Z + 0.012]}><boxGeometry args={[w, 0.012, 0.01]} /><Ink /></mesh>;
/**
 * Each expression draws its own eyes + mouth. Only "default" uses the base eye shape chosen
 * under 외형, so picking 기본 표정 restores it.
 */
const EXPRESSIONS: Record<ExpressionId, (eye: EyeFn, ec: string) => ReactNode> = {
  default: (eye) => <>{eye(-0.11)}{eye(0.11)}{flatMouth(0.06)}</>,
  smile: (_e, ec) => <>{arcEye(-0.11, ec)}{arcEye(0.11, ec)}{arcMouth()}</>,
  excited: (_e, ec) => (
    <>
      {arcEye(-0.11, ec, 0.045, 0.02)}{arcEye(0.11, ec, 0.045, 0.02)}
      <mesh position={[0, -0.09, Z]}><sphereGeometry args={[0.05, 12, 12]} /><Ink c="#c24a5a" /></mesh>
    </>
  ),
  cry: (_e, ec) => (
    <>
      {lineEye(-0.11, -0.3, ec)}{lineEye(0.11, 0.3, ec)}
      <mesh position={[-0.12, -0.04, Z]}><sphereGeometry args={[0.025, 8, 8]} /><meshBasicMaterial color="#8fc8f5" /></mesh>
      <mesh position={[0.12, -0.04, Z]}><sphereGeometry args={[0.025, 8, 8]} /><meshBasicMaterial color="#8fc8f5" /></mesh>
      <mesh position={[0, -0.1, Z]}><torusGeometry args={[0.04, 0.012, 6, 12, Math.PI]} /><Ink /></mesh>
    </>
  ),
  angry: (_e, ec) => (
    <>
      {[-0.11, 0.11].map((x) => <mesh key={x} position={[x, 0.0, Z]}><sphereGeometry args={[0.028, 10, 10]} /><Ink c={ec} /></mesh>)}
      <group position={[0, 0.05, 0]}>{lineEye(-0.11, -0.45, ec)}{lineEye(0.11, 0.45, ec)}</group>
      <mesh position={[0, -0.1, Z]}><torusGeometry args={[0.04, 0.012, 6, 12, Math.PI]} /><Ink /></mesh>
    </>
  ),
  blank: (_e, ec) => <>{lineEye(-0.11, 0, ec)}{lineEye(0.11, 0, ec)}{flatMouth()}</>,
  hungry: (_e, ec) => (
    <>
      {EYE_SHAPES.round(ec)(-0.11)}{EYE_SHAPES.round(ec)(0.11)}
      <mesh position={[0, -0.09, Z]} scale={[1, 1.3, 0.5]}><sphereGeometry args={[0.04, 12, 12]} /><Ink c="#c24a5a" /></mesh>
      <mesh position={[0.03, -0.13, Z]}><sphereGeometry args={[0.015, 8, 8]} /><meshBasicMaterial color="#8fc8f5" /></mesh>
    </>
  ),
  sleepy: (_e, ec) => <>{lidEye(-0.11, ec)}{lidEye(0.11, ec)}<mesh position={[0, -0.08, Z]}><sphereGeometry args={[0.02, 8, 8]} /><Ink /></mesh></>,
};

/* ---------- accessory registries ---------- */
const starGeo = (r: number, depth: number) => {
  const sh = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2, rr = i % 2 ? r * 0.5 : r;
    if (i) sh.lineTo(Math.sin(a) * rr, Math.cos(a) * rr); else sh.moveTo(0, rr);
  }
  const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 1 });
  g.translate(0, 0, -depth / 2);
  return g;
};
const STAR_BIG = starGeo(0.05, 0.02), STAR_SMALL = starGeo(0.037, 0.016);
const HATS: Record<HatId, ReactNode> = {
  none: null,
  beanie: (
    <group>
      <mesh position={[0, 0.1, 0]}><sphereGeometry args={[HEAD_R + 0.04, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.45]} /><Soft c="#ffe39a" /></mesh>
      <mesh position={[0, 0.46, 0]}><sphereGeometry args={[0.07, 10, 8]} /><Soft c="#fff6e0" /></mesh>
    </group>
  ),
  cap: (
    <group position={[0, 0.1, 0]}>
      <mesh><sphereGeometry args={[HEAD_R + 0.035, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.5]} /><Soft c="#b9e4d0" /></mesh>
      {/* brim starts under the crown's front edge and tilts slightly down */}
      <mesh position={[0, 0.0, 0.36]} rotation={[0.18, 0, 0]} scale={[1, 1, 0.75]}><cylinderGeometry args={[0.21, 0.21, 0.03, 20]} /><Soft c="#a3d9c0" /></mesh>
      <mesh position={[0, 0.37, 0]}><sphereGeometry args={[0.03, 8, 6]} /><Soft c="#a3d9c0" /></mesh>
    </group>
  ),
  beret: (
    <group position={[0.04, 0.3, -0.02]} rotation={[0, 0, -0.2]}>
      <mesh scale={[1, 0.32, 1]}><sphereGeometry args={[0.32, 20, 14]} /><Soft c="#d9cdf3" /></mesh>
      <mesh position={[0, 0.11, 0]}><cylinderGeometry args={[0.02, 0.02, 0.05, 8]} /><Soft c="#b8a6e0" /></mesh>
    </group>
  ),
  straw: (
    <group position={[0, 0.12, 0]}>
      <mesh scale={[1, 0.72, 1]}><sphereGeometry args={[HEAD_R + 0.035, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.5]} /><Soft c="#f3dfae" /></mesh>
      <mesh position={[0, 0.03, 0]}><cylinderGeometry args={[0.56, 0.58, 0.025, 24]} /><Soft c="#ecd29a" /></mesh>
      <mesh position={[0, 0.07, 0]}><cylinderGeometry args={[0.335, 0.34, 0.05, 24, 1, true]} /><Soft c="#ffb3c6" /></mesh>
      <group position={[0.24, 0.08, 0.24]} rotation={[0, Math.PI / 4, 0]}>
        <mesh position={[-0.04, 0, 0]} scale={[1, 0.7, 0.5]}><sphereGeometry args={[0.045, 10, 8]} /><Soft c="#ffb3c6" /></mesh>
        <mesh position={[0.04, 0, 0]} scale={[1, 0.7, 0.5]}><sphereGeometry args={[0.045, 10, 8]} /><Soft c="#ffb3c6" /></mesh>
        <mesh><sphereGeometry args={[0.022, 8, 8]} /><Soft c="#ff9fb5" /></mesh>
      </group>
    </group>
  ),
  minicrown: (
    <group position={[0, 0.33, -0.02]} rotation={[-0.12, 0, 0]}>
      <mesh><cylinderGeometry args={[0.13, 0.12, 0.07, 10]} /><Soft c="#f5d27a" /></mesh>
      {[0, 1, 2, 3, 4].map((i) => {
        const a = (i / 5) * Math.PI * 2;
        return (
          <group key={i} position={[Math.sin(a) * 0.12, 0.06, Math.cos(a) * 0.12]}>
            <mesh><coneGeometry args={[0.035, 0.06, 6]} /><Soft c="#f5d27a" /></mesh>
            <mesh position={[0, 0.035, 0]}><sphereGeometry args={[0.018, 8, 6]} /><Soft c="#fff1c2" /></mesh>
          </group>
        );
      })}
      <mesh position={[0, 0, 0.125]}><sphereGeometry args={[0.022, 8, 6]} /><Soft c="#ffb3c6" /></mesh>
    </group>
  ),
  starcrown: (
    <group position={[0, 0.33, -0.02]} rotation={[-0.12, 0, 0]}>
      <mesh><cylinderGeometry args={[0.14, 0.13, 0.08, 12]} /><Soft c="#f3dc9c" /></mesh>
      <mesh position={[0, -0.035, 0]}><torusGeometry args={[0.135, 0.014, 6, 20]} /><Soft c="#fff1c2" /></mesh>
      {[0, 1, 2, 3, 4].map((i) => {
        const a = (i / 5) * Math.PI * 2;
        const big = i === 0;
        return (
          <group key={i} position={[Math.sin(a) * 0.125, 0.03, Math.cos(a) * 0.125]} rotation={[0, a, 0]}>
            {/* short post rooted in the band, star sits on top of it */}
            <mesh position={[0, 0.03, 0]}><cylinderGeometry args={[0.018, 0.03, 0.06, 6]} /><Soft c="#f3dc9c" /></mesh>
            <mesh position={[0, big ? 0.09 : 0.08, 0]} geometry={big ? STAR_BIG : STAR_SMALL}><Soft c={big ? "#ffe58a" : "#fff1c2"} /></mesh>
          </group>
        );
      })}
      <mesh position={[0, 0, 0.135]}><sphereGeometry args={[0.02, 8, 6]} /><Soft c="#d9c7f5" /></mesh>
    </group>
  ),
  partycone: (
    <group position={[0.05, 0.33, -0.02]} rotation={[-0.1, 0, -0.18]}>
      <mesh position={[0, 0.14, 0]}><coneGeometry args={[0.12, 0.3, 14]} /><Soft c="#d9c7f5" /></mesh>
      {([[0.05, 0.08, 0.09], [-0.06, 0.13, 0.07], [0.02, 0.2, 0.055]] as [number, number, number][]).map(([x, y, z], i) => (
        <mesh key={i} position={[x, y, z]} rotation={[0, 0, Math.PI / 4]} scale={[1, 1, 0.4]}><octahedronGeometry args={[0.022]} /><Soft c="#fff1a8" /></mesh>
      ))}
      <mesh position={[0, 0.3, 0]}><sphereGeometry args={[0.035, 10, 8]} /><Soft c="#ffb3c6" /></mesh>
      <mesh position={[0, -0.005, 0]}><torusGeometry args={[0.115, 0.014, 6, 16]} /><Soft c="#ffb3c6" /></mesh>
    </group>
  ),
};
const frame = "#5b4636";
const HEART = (() => {
  const h = new THREE.Shape();
  h.moveTo(0, -0.5); h.bezierCurveTo(-0.15, -0.3, -0.55, -0.1, -0.5, 0.2);
  h.bezierCurveTo(-0.45, 0.5, -0.1, 0.55, 0, 0.3); h.bezierCurveTo(0.1, 0.55, 0.45, 0.5, 0.5, 0.2);
  h.bezierCurveTo(0.55, -0.1, 0.15, -0.3, 0, -0.5);
  return h;
})();
const heartGeo = (size: number, depth: number) => {
  const g = new THREE.ExtrudeGeometry(HEART, { depth: depth / size, bevelEnabled: false, curveSegments: 6 });
  g.scale(size, size, size);
  return g;
};
const HEART_FRAME = heartGeo(0.16, 0.012), HEART_LENS = heartGeo(0.125, 0.008);
const GLASSES: Record<GlassesId, ReactNode> = {
  none: null,
  round: (
    <group position={[0, 0.02, Z + 0.03]}>
      <mesh position={[-0.11, 0, 0]}><torusGeometry args={[0.065, 0.01, 6, 20]} /><Ink c={frame} /></mesh>
      <mesh position={[0.11, 0, 0]}><torusGeometry args={[0.065, 0.01, 6, 20]} /><Ink c={frame} /></mesh>
      <mesh><boxGeometry args={[0.06, 0.01, 0.01]} /><Ink c={frame} /></mesh>
    </group>
  ),
  square: (
    <group position={[0, 0.02, Z + 0.03]}>
      {[-0.11, 0.11].map((x) => (
        <mesh key={x} position={[x, 0, 0]} rotation={[0, 0, Math.PI / 4]}><torusGeometry args={[0.075, 0.01, 4, 4]} /><Ink c={frame} /></mesh>
      ))}
      <mesh><boxGeometry args={[0.05, 0.01, 0.01]} /><Ink c={frame} /></mesh>
    </group>
  ),
  sun: (
    <group position={[0, 0.02, Z + 0.03]}>
      {[-0.11, 0.11].map((x) => (
        <mesh key={x} position={[x, 0, 0]} scale={[1, 0.8, 0.25]}><sphereGeometry args={[0.07, 14, 10]} /><Ink c="#6b4f5c" /></mesh>
      ))}
      <mesh><boxGeometry args={[0.06, 0.012, 0.01]} /><Ink c="#6b4f5c" /></mesh>
    </group>
  ),
  heartsun: (
    <group position={[0, 0.02, Z + 0.02]}>
      {[-0.11, 0.11].map((x) => (
        <group key={x} position={[x, 0, 0]}>
          <mesh geometry={HEART_FRAME}><Ink c="#ff9fb8" /></mesh>
          <mesh geometry={HEART_LENS} position={[0, 0.003, 0.008]}><Ink c="#d9b8ea" /></mesh>
        </group>
      ))}
      <mesh position={[0, 0.02, 0.008]}><boxGeometry args={[0.05, 0.012, 0.01]} /><Ink c="#ff9fb8" /></mesh>
    </group>
  ),
  eyepatch: (
    // covers the character's own left eye (+x, since the face looks toward +z)
    <group>
      <mesh position={[0.11, 0.0, Z + 0.015]} scale={[1, 0.85, 0.22]}><sphereGeometry args={[0.075, 14, 10]} /><Soft c="#fbf6ec" /></mesh>
    </group>
  ),
};
// hair pins sit on the hair-cap ellipsoid surface; local +z = surface normal, back just touching the hair
/** point on the hair-cap ellipsoid in direction (x,y,z), pushed `off` along the normal; q maps `axis` onto the normal */
const onCap = (x: number, y: number, z: number, off: number, axis = new THREE.Vector3(0, 0, 1)) => {
  const c = new THREE.Vector3(0, 0.06, -0.02), r = new THREE.Vector3(HEAD_R * 1.04, HEAD_R * 0.95, HEAD_R * 1.04);
  const d = new THREE.Vector3(x, y, z).normalize();
  const t = 1 / Math.sqrt((d.x / r.x) ** 2 + (d.y / r.y) ** 2 + (d.z / r.z) ** 2);
  const n = new THREE.Vector3(d.x / r.x ** 2, d.y / r.y ** 2, d.z / r.z ** 2).normalize();
  const p = c.clone().addScaledVector(d, t).addScaledVector(n, off);
  return { p: [p.x, p.y, p.z] as [number, number, number], q: new THREE.Quaternion().setFromUnitVectors(axis, n) };
};
const PIN = (() => {
  const c = new THREE.Vector3(0, 0.06, -0.02), r = new THREE.Vector3(HEAD_R * 1.04, HEAD_R * 0.95, HEAD_R * 1.04);
  const d = new THREE.Vector3(0.75, 0.45, 0.45).normalize();
  const t = 1 / Math.sqrt((d.x / r.x) ** 2 + (d.y / r.y) ** 2 + (d.z / r.z) ** 2);
  const n = new THREE.Vector3(d.x / r.x ** 2, d.y / r.y ** 2, d.z / r.z ** 2).normalize();
  const p = c.clone().addScaledVector(d, t).addScaledVector(n, 0.01);
  return { p: [p.x, p.y, p.z] as [number, number, number], q: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n) };
})();
const FLOWER_CROWN = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
  const a = (i / 8) * Math.PI * 2;
  return { ...onCap(Math.sin(a), 0.95, Math.cos(a), 0.012), c: ["#ffb3c6", "#d9c7f5", "#fff1d0"][i % 3]!, leaf: onCap(Math.sin(a + Math.PI / 8), 0.95, Math.cos(a + Math.PI / 8), 0.004) };
});
/** cylinder/capsule segment from a to b (local +y along the segment) */
const seg = (a: THREE.Vector3, b: THREE.Vector3) => {
  const d = b.clone().sub(a);
  return { p: a.clone().add(b).multiplyScalar(0.5).toArray() as [number, number, number], q: new THREE.Quaternion().setFromUnitVectors(UP, d.clone().normalize()), len: d.length() };
};
/** horn: 6 tapered pieces along a curve rising up, then bending outward (s = side) */
const hornSegs = (s: number) => {
  const N = 6;
  const pt = (t: number) => new THREE.Vector3(s * 0.085 * t * t, -0.012 + 0.2 * t, -0.025 * t * t);
  const r = (t: number) => 0.046 * (1 - t) + 0.004;
  return Array.from({ length: N }, (_, i) => {
    const t0 = i / N, t1 = (i + 1) / N;
    // slight overlap so the pieces read as one smooth horn
    return { ...seg(pt(Math.max(0, t0 - 0.02)), pt(t1)), r0: r(t0), r1: r(t1), tip: i === N - 1 };
  });
};

const HORNS = [-1, 1].map((s) => ({ s, ...onCap(s * 0.55, 1, 0.2, -0.01, new THREE.Vector3(0, 1, 0)) }));
/** maple leaf: 5 pointed lobes with notched edges, flat back on z=0 (extruded toward +z) */
// one flat maple leaf: 7 pointed lobes (big top, two upper, two side, two small low), stem notch at the bottom
const MAPLE_LOBES = [[-35, 0.42], [5, 0.72], [48, 0.9], [90, 1], [132, 0.9], [175, 0.72], [215, 0.42]] as const;
const MAPLE_GEO = (() => {
  const sh = new THREE.Shape();
  const pts: [number, number][] = [];
  const at = (deg: number, r: number): [number, number] => [Math.cos((deg * Math.PI) / 180) * r, Math.sin((deg * Math.PI) / 180) * r];
  MAPLE_LOBES.forEach(([deg, r], i) => {
    pts.push(at(deg - 13, r * 0.55), at(deg - 6, r * 0.8), at(deg, r), at(deg + 6, r * 0.8), at(deg + 13, r * 0.55));
    const next = MAPLE_LOBES[i + 1];
    pts.push(next ? at((deg + next[0]) / 2, 0.36) : at(270, 0.12));
  });
  sh.moveTo(pts[0]![0], pts[0]![1]);
  pts.slice(1).forEach(([x, y]) => sh.lineTo(x, y));
  sh.closePath();
  return new THREE.ExtrudeGeometry(sh, { depth: 0.22, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.03, bevelSegments: 1 });
})();
const MAPLE_S = 0.075;
const MAPLE_PIN = onCap(0.75, 0.5, 0.4, 0.004);
const HEADBANDS: Record<HeadbandId, ReactNode> = {
  none: null,
  bigribbon: (
    <group>
      {/* thin band over the top of the head, ear to ear */}
      <mesh position={[0, 0.06, -0.01]} rotation={[-0.25, 0, 0]} scale={[1.07, 0.99, 1]}><torusGeometry args={[HEAD_R, 0.012, 6, 28, Math.PI]} /><Soft c="#ff9fb0" /></mesh>
      <group position={[0.13, 0.36, 0.02]} rotation={[-0.25, 0, -0.35]}>
        <mesh position={[-0.1, 0.01, 0]} rotation={[0, 0, 0.25]} scale={[1, 0.72, 0.5]}><sphereGeometry args={[0.11, 12, 10]} /><Soft c="#ffa9b8" /></mesh>
        <mesh position={[0.1, 0.01, 0]} rotation={[0, 0, -0.25]} scale={[1, 0.72, 0.5]}><sphereGeometry args={[0.11, 12, 10]} /><Soft c="#ffa9b8" /></mesh>
        <mesh position={[-0.05, -0.08, 0.01]} rotation={[0, 0, -0.5]} scale={[0.5, 1, 0.35]}><sphereGeometry args={[0.06, 8, 8]} /><Soft c="#ff9fb0" /></mesh>
        <mesh position={[0.05, -0.08, 0.01]} rotation={[0, 0, 0.5]} scale={[0.5, 1, 0.35]}><sphereGeometry args={[0.06, 8, 8]} /><Soft c="#ff9fb0" /></mesh>
        <mesh position={[0, 0, 0.02]} scale={[1, 1, 0.8]}><sphereGeometry args={[0.045, 10, 10]} /><Soft c="#ff8aa0" /></mesh>
      </group>
    </group>
  ),
  flowercrown: (
    <group>
      {FLOWER_CROWN.map((f, i) => (
        <group key={i}>
          <group position={f.p} quaternion={f.q}>
            {[0, 1, 2, 3, 4].map((k) => {
              const a = (k / 5) * Math.PI * 2;
              return <mesh key={k} position={[Math.cos(a) * 0.028, Math.sin(a) * 0.028, 0]} scale={[1, 1, 0.5]}><sphereGeometry args={[0.024, 7, 5]} /><Soft c={f.c} /></mesh>;
            })}
            <mesh position={[0, 0, 0.01]}><sphereGeometry args={[0.018, 7, 5]} /><Soft c="#fff1a8" /></mesh>
          </group>
          <group position={f.leaf.p} quaternion={f.leaf.q}>
            <mesh scale={[1.6, 0.7, 0.35]}><sphereGeometry args={[0.022, 6, 4]} /><Soft c="#b9e4c0" /></mesh>
          </group>
        </group>
      ))}
    </group>
  ),
  devilhorns: (
    <group>
      {HORNS.map((h) => (
        <group key={h.s} position={h.p} quaternion={h.q}>
          {/* tapered crimson horn: thick round root on the hair, curving up and outward to a sharp tip */}
          {hornSegs(h.s).map((g, i) => (
            <mesh key={i} position={g.p} quaternion={g.q}>
              {g.tip ? <coneGeometry args={[g.r0, g.len, 7]} /> : <cylinderGeometry args={[g.r1, g.r0, g.len, 7]} />}
              <Soft c={i === 0 ? "#b3172a" : "#c8202e"} />
            </mesh>
          ))}
        </group>
      ))}
    </group>
  ),
  halo: (
    <mesh position={[0, 0.46, -0.03]} rotation={[Math.PI / 2 - 0.3, 0, 0]}><torusGeometry args={[0.15, 0.022, 8, 24]} /><Soft c="#ffe7a3" /></mesh>
  ),
  ribbon: (
    <group position={[0.2, 0.27, 0.06]} rotation={[0, 0, -0.4]}>
      <mesh position={[-0.06, 0, 0]} scale={[1, 0.7, 0.5]}><sphereGeometry args={[0.07, 12, 10]} /><Soft c="#ff9fb0" /></mesh>
      <mesh position={[0.06, 0, 0]} scale={[1, 0.7, 0.5]}><sphereGeometry args={[0.07, 12, 10]} /><Soft c="#ff9fb0" /></mesh>
      <mesh><sphereGeometry args={[0.035, 10, 10]} /><Soft c="#ff7f96" /></mesh>
    </group>
  ),
  bunny: (
    <group>
      {/* ears only (no band); bases sink into the hair so they stay attached when turning */}
      {[-1, 1].map((s) => (
        <group key={s} position={[s * 0.12, 0.4, -0.02]} rotation={[0, 0, -s * 0.18]}>
          <mesh scale={[1, 1, 0.55]}><capsuleGeometry args={[0.055, 0.2, 6, 10]} /><Soft c="#fff6f0" /></mesh>
          <mesh position={[0, 0, 0.025]} scale={[0.6, 0.85, 0.3]}><capsuleGeometry args={[0.05, 0.18, 6, 10]} /><Soft c="#ffc2d1" /></mesh>
        </group>
      ))}
    </group>
  ),
  cat: (
    <group>
      {[-0.18, 0.18].map((x) => (
        <group key={x} position={[x, 0.31, -0.01]} rotation={[0, 0, -x * 2.4]}>
          <mesh scale={[1, 1, 0.55]}><coneGeometry args={[0.095, 0.18, 4]} /><Soft c="#3d2c24" /></mesh>
          <mesh position={[0, -0.01, 0.03]} scale={[0.55, 0.7, 0.3]}><coneGeometry args={[0.095, 0.18, 4]} /><Soft c="#ffc2d1" /></mesh>
        </group>
      ))}
    </group>
  ),
  flowerpin: (
    <group position={PIN.p} quaternion={PIN.q}>
      {[0, 1, 2, 3, 4].map((i) => {
        const a = (i / 5) * Math.PI * 2;
        return <mesh key={i} position={[Math.cos(a) * 0.04, Math.sin(a) * 0.04, 0]} scale={[1, 1, 0.45]}><sphereGeometry args={[0.032, 8, 6]} /><Soft c="#ffb3c6" /></mesh>;
      })}
      <mesh position={[0, 0, 0.012]}><sphereGeometry args={[0.026, 8, 6]} /><Soft c="#fff1a8" /></mesh>
    </group>
  ),
  mapleleaf: (
    <group position={MAPLE_PIN.p} quaternion={MAPLE_PIN.q}>
      <group rotation={[0, 0, 0.3]}>
        <mesh scale={[MAPLE_S, MAPLE_S, 0.06]} geometry={MAPLE_GEO}><Soft c="#e0703e" /></mesh>
        {/* soft red blush near the center, deep orange tips come from the base color */}
        <mesh position={[0, 0.012, 0.0165]} scale={[1, 1, 0.15]}><sphereGeometry args={[0.022, 10, 8]} /><Soft c="#cf5a3a" /></mesh>
        {/* 5 thin dark-brown veins from the center to the main lobe tips */}
        {MAPLE_LOBES.slice(1, 6).map(([deg, r]) => {
          const a = (deg * Math.PI) / 180, len = r * MAPLE_S * 0.78;
          return <mesh key={deg} position={[Math.cos(a) * len / 2, Math.sin(a) * len / 2, 0.0175]} rotation={[0, 0, a - Math.PI / 2]}><boxGeometry args={[0.0028, len, 0.002]} /><Soft c="#6b3f26" /></mesh>;
        })}
        {/* short brown stem */}
        <mesh position={[0.003, -0.02, 0.008]} rotation={[0, 0, 0.15]}><cylinderGeometry args={[0.0028, 0.0035, 0.032, 6]} /><Soft c="#7a4a2c" /></mesh>
      </group>
    </group>
  ),
  starpin: (
    <group position={PIN.p} quaternion={PIN.q}>
      {[0, 1, 2, 3, 4].map((i) => {
        const a = (i / 5) * Math.PI * 2;
        return <mesh key={i} position={[Math.sin(a) * 0.04, Math.cos(a) * 0.04, 0]} rotation={[0, 0, -a]} scale={[1, 1, 0.75]}><coneGeometry args={[0.03, 0.06, 6]} /><Soft c="#ffe58a" /></mesh>;
      })}
      <mesh scale={[1, 1, 0.7]}><sphereGeometry args={[0.04, 10, 8]} /><Soft c="#ffe58a" /></mesh>
    </group>
  ),
};

/** 등 장식: parented to the torso (not the head) so wings follow walk/sit/lie.
 *  Local wing frame: +x = outward, +y = up; wings spread past the arms so they read from the front. */
const wingPair = (part: ReactNode) => [-1, 1].map((s) => (
  <group key={s} position={[s * 0.05, 0, 0]} rotation={[0, s * 0.16, 0]} scale={[s, 1, 1]}>{part}</group>
));
// angel: one soft rounded wing (upper curve rising outward, rounded tip, 4 scalloped feather tips below),
// plus two smaller inner layers in slightly different creams to suggest overlapping feather rows.
const angelShape = (k: number) => {
  const sh = new THREE.Shape();
  const P = (x: number, y: number) => [x * k, y * k] as const;
  sh.moveTo(...P(0, 0.05));
  sh.bezierCurveTo(...P(0.12, 0.2), ...P(0.3, 0.32), ...P(0.42, 0.26));
  sh.quadraticCurveTo(...P(0.5, 0.2), ...P(0.46, 0.1));
  // scalloped lower edge: each feather tip bulges down/outward
  sh.quadraticCurveTo(...P(0.47, 0.0), ...P(0.38, 0.0));
  sh.quadraticCurveTo(...P(0.36, -0.1), ...P(0.26, -0.06));
  sh.quadraticCurveTo(...P(0.22, -0.14), ...P(0.13, -0.07));
  sh.quadraticCurveTo(...P(0.07, -0.11), ...P(0.02, -0.03));
  sh.lineTo(...P(0, 0.05));
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.018, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 2, curveSegments: 8 });
  g.translate(0, 0, -0.009);
  return g;
};
const ANGEL_LAYERS = [
  { g: angelShape(1), c: "#fbf2e1", z: 0, y: 0 },
  { g: angelShape(0.74), c: "#fff8ec", z: 0.02, y: 0.04 },
  { g: angelShape(0.46), c: "#fffdf7", z: 0.038, y: 0.08 },
];
// devil: bat wing — bones from back root to wrist and spike tip, fingers fan out, scalloped membrane between
const DW = { root: new THREE.Vector3(0, 0.02, 0), wrist: new THREE.Vector3(0.28, 0.22, 0), tip: new THREE.Vector3(0.54, 0.34, 0), f: [new THREE.Vector3(0.5, -0.06, 0), new THREE.Vector3(0.34, -0.16, 0), new THREE.Vector3(0.15, -0.13, 0)] };
const devilMembrane = (() => {
  const sh = new THREE.Shape();
  sh.moveTo(0, 0.03); sh.lineTo(DW.wrist.x, DW.wrist.y); sh.lineTo(DW.tip.x, DW.tip.y);
  sh.quadraticCurveTo(0.43, 0.1, DW.f[0]!.x, DW.f[0]!.y);
  sh.quadraticCurveTo(0.38, 0.0, DW.f[1]!.x, DW.f[1]!.y);
  sh.quadraticCurveTo(0.22, -0.03, DW.f[2]!.x, DW.f[2]!.y);
  sh.quadraticCurveTo(0.07, -0.02, 0, -0.04);
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.014, bevelEnabled: false, curveSegments: 6 });
  g.translate(0, 0, -0.007);
  return g;
})();
const DEVIL_BONES = [seg(DW.root, DW.wrist), seg(DW.wrist, DW.tip), ...DW.f.map((f) => seg(DW.wrist, f))];
const BACKS: Record<BackId, ReactNode> = {
  none: null,
  angelwings: (
    <group>
      {wingPair(
        <group>
          {ANGEL_LAYERS.map((l, i) => (
            <mesh key={i} geometry={l.g} position={[0, l.y, l.z]}><Soft c={l.c} /></mesh>
          ))}
        </group>,
      )}
    </group>
  ),
  devilwings: (
    <group>
      {wingPair(
        <group>
          <mesh geometry={devilMembrane}><Soft c="#8e1b24" /></mesh>
          {DEVIL_BONES.map((g, i) => (
            <mesh key={i} position={g.p} quaternion={g.q}><cylinderGeometry args={[i < 2 ? 0.016 : 0.012, i < 2 ? 0.02 : 0.014, g.len, 6]} /><Soft c="#2a1416" /></mesh>
          ))}
          {/* sharp claw at the top spike */}
          <mesh position={[DW.tip.x + 0.02, DW.tip.y + 0.012, 0]} rotation={[0, 0, -1.1]}><coneGeometry args={[0.018, 0.06, 6]} /><Soft c="#2a1416" /></mesh>
          <mesh position={DW.wrist.toArray()}><sphereGeometry args={[0.022, 6, 5]} /><Soft c="#2a1416" /></mesh>
        </group>,
      )}
    </group>
  ),
};

export type CharacterPose = "idle" | "walk" | "sit" | "lie";

export function Character({ color, bob = true, look, pose = "idle" }: { color?: string | undefined; bob?: boolean; look?: Partial<CharacterLook> | undefined; pose?: CharacterPose }) {
  const L: CharacterLook = { ...DEFAULT_LOOK, ...(color ? { top: color } : {}), ...look };
  const ref = useRef<THREE.Group>(null);
  const legs = useRef<(THREE.Group | null)[]>([]);
  const arms = useRef<(THREE.Group | null)[]>([]);
  useFrame(({ clock }, dt) => {
    const t = clock.elapsedTime;
    const k = 1 - Math.exp(-14 * Math.min(dt, 0.05));
    const g = ref.current;
    if (g) {
      // lying: tip backwards around the feet so the face points up and the head goes toward local -z
      const tilt = pose === "lie" ? -Math.PI / 2 : 0;
      g.rotation.x += (tilt - g.rotation.x) * (1 - Math.exp(-6 * Math.min(dt, 0.05)));
      const y = pose === "lie" ? 0.3 : pose === "sit" ? 0.22 : pose === "walk" ? Math.abs(Math.sin(t * 9)) * 0.05 : bob ? Math.abs(Math.sin(t * 2.2)) * 0.04 : 0;
      g.position.y += (y - g.position.y) * (pose === "walk" ? 1 : k);
    }
    legs.current.forEach((l, i) => {
      if (!l) return;
      const s = i ? 1 : -1;
      const target = pose === "sit" ? -Math.PI / 2 : pose === "walk" ? Math.sin(t * 9) * 0.6 * s : 0;
      l.rotation.x += (target - l.rotation.x) * k;
    });
    arms.current.forEach((a, i) => {
      if (!a) return;
      const s = i ? 1 : -1;
      const target = pose === "walk" ? -Math.sin(t * 9) * 0.5 * s : pose === "sit" ? -0.5 : pose === "lie" ? 0.15 : 0;
      a.rotation.x += (target - a.rotation.x) * k;
    });
  });
  const eye = (EYE_SHAPES[L.eyeShape] ?? EYE_SHAPES.dot)(L.eyeColor);
  // hats sit over the hair; hide bulky top hair parts that would poke through
  const hairId: HairId = !HAIR[L.hair] ? "short" : !["none", "minicrown", "partycone", "starcrown"].includes(L.hat) && ["bun", "curly", "spiky"].includes(L.hair) ? "short" : L.hair;
  const headband: HeadbandId = HEADBANDS[L.headband] !== undefined ? L.headband : "none";
  return (
    <group ref={ref}>
      {/* legs + shoes, pivoting at the hip */}
      {[-0.09, 0.09].map((x, i) => (
        <group key={x} ref={(el) => { legs.current[i] = el; }} position={[x, 0.3, 0]}>
          <mesh position={[0, -0.13, 0]} castShadow><capsuleGeometry args={[0.065, 0.14, 6, 12]} /><Soft c={L.bottom} /></mesh>
          <mesh position={[0, -0.25, 0.03]} scale={[1, 0.6, 1.3]} castShadow><sphereGeometry args={[0.08, 12, 10]} /><Soft c={L.shoes} /></mesh>
        </group>
      ))}
      {/* torso */}
      <mesh position={[0, 0.45, 0]} castShadow><capsuleGeometry args={[0.2, 0.14, 8, 16]} /><Soft c={L.top} /></mesh>
      {/* 등 장식 — on the torso back; flattened while lying so it doesn't cut deep into the bed */}
      <group key={`k-${L.back}`} position={[0, 0.52, -0.2]} scale={pose === "lie" ? [0.85, 0.85, 0.3] : [1, 1, 1]}>{BACKS[L.back] ?? null}</group>
      {/* arms + hands, swinging at the shoulder */}
      {[-1, 1].map((s, i) => (
        <group key={s} ref={(el) => { arms.current[i] = el; }} position={[s * 0.165, 0.58, 0]}>
          {/* shoulder pivot sits inside the torso edge, so the upper arm overlaps the shoulder in every pose */}
          <group rotation={[0, 0, s * 0.2]}>
            <mesh position={[0, -0.08, 0]} castShadow><capsuleGeometry args={[0.055, 0.13, 6, 10]} /><Soft c={L.top} /></mesh>
            <mesh position={[0, -0.19, 0]}><sphereGeometry args={[0.055, 10, 10]} /><Soft c={L.skin} /></mesh>
          </group>
        </group>
      ))}
      {/* head — every hair/face/accessory part is parented here so it follows all poses */}
      <group position={[0, HEAD_Y, 0]}>
        <mesh castShadow><sphereGeometry args={[HEAD_R, 28, 24]} /><Soft c={L.skin} /></mesh>
        {[-0.3, 0.3].map((x) => (
          <mesh key={x} position={[x, 0, 0]}><sphereGeometry args={[0.055, 10, 10]} /><Soft c={L.skin} /></mesh>
        ))}
        <group key={`h-${hairId}`}>{HAIR[hairId](L.hairColor)}</group>
        <group key={`e-${L.expression}-${L.eyeShape}`}>{(EXPRESSIONS[L.expression] ?? EXPRESSIONS.default)(eye, L.eyeColor)}</group>
        <mesh position={[-0.19, -0.05, Z - 0.04]}><sphereGeometry args={[0.045, 10, 10]} /><meshBasicMaterial color="#ffb3bd" transparent opacity={0.7} /></mesh>
        <mesh position={[0.19, -0.05, Z - 0.04]}><sphereGeometry args={[0.045, 10, 10]} /><meshBasicMaterial color="#ffb3bd" transparent opacity={0.7} /></mesh>
        <group key={`g-${L.glasses}`}>{GLASSES[L.glasses]}</group>
        <group key={`b-${L.hat === "none" ? headband : "none"}`}>{L.hat === "none" && HEADBANDS[headband]}</group>
        <group key={`t-${L.hat}`}>{HATS[L.hat]}</group>
      </group>
    </group>
  );
}
