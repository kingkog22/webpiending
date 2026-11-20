import * as THREE from "three";
import { MapleOrnament, Mat, RBox } from "./Models";
import { MAPLE_VEINS, drawMapleLeaf, traceMapleOutline } from "./mapleLeaf";
import {
  getAutumnArchGeo,
  getAutumnSlabGeo,
  getCheckThrowTex,
} from "./autumnFurniture";

/**
 * Autumn (가을) designs for all 16 purchasable personal-room furniture pieces (Stage 7-3).
 * Registered through themeSystem `furnitureRenderers` so ONLY the autumn theme renders them.
 * Preserves exact catalog footprints, surface heights (roundtable 0.68, sidetable 0.58, bookshelf 1.80,
 * dresser 0.92, vanity 0.78, tvstand 0.52), cushion snapping, and sofa seating.
 */
const P = {
  terracotta: "#C47D50",
  terracottaDeep: "#A6633B",
  orange: "#D99A55",
  orangeDeep: "#BE7F3D",
  mustard: "#D9B66B",
  mustardDeep: "#BF9B50",
  cream: "#FFF1DA",
  creamSoft: "#F3E1C4",
  wood: "#A8794F",
  woodDark: "#805738",
  woodLight: "#C09368",
  olive: "#A5AD76",
  oliveDeep: "#88915C",
  brick: "#B66449",
  brass: "#CFA457",
  soil: "#6B4C35",
  leafGreen: "#6E8550",
  mirror: "#DCE6EC",
} as const;

/* ---------- Shared miniature decorative sub-components ---------- */

/** Tiny 3D acorn drawer knob (faces +z). */
function AcornKnob({ position, scale = 1 }: { position: [number, number, number]; scale?: number }) {
  return (
    <group position={position} scale={scale}>
      {/* Warm honey acorn nut */}
      <mesh position={[0, -0.004, 0.012]} scale={[0.9, 1.15, 0.9]} castShadow>
        <sphereGeometry args={[0.022, 12, 10]} />
        <Mat color={P.orange} rough={0.84} />
      </mesh>
      {/* Textured brown cap on top */}
      <mesh position={[0, 0.014, 0.012]} scale={[1.05, 0.62, 1.05]} castShadow>
        <sphereGeometry args={[0.023, 12, 8]} />
        <Mat color={P.woodDark} rough={0.88} />
      </mesh>
      {/* Short rear stem attaching cleanly to drawer face */}
      <mesh position={[0, 0, 0.002]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.008, 0.008, 0.014, 8]} />
        <Mat color={P.woodDark} rough={0.88} />
      </mesh>
    </group>
  );
}

/** Tiny decorative miniature pumpkin (used on bookshelf). */
function MiniPumpkin({ position, scale = 1, color = P.orange }: { position: [number, number, number]; scale?: number; color?: string }) {
  return (
    <group position={position} scale={scale}>
      {[0, 1, 2, 3, 4, 5].map((i) => {
        const a = (i * Math.PI) / 3;
        return (
          <mesh key={i} position={[Math.cos(a) * 0.02, 0.055, Math.sin(a) * 0.02]} scale={[0.058, 0.056, 0.058]} castShadow>
            <sphereGeometry args={[1, 10, 8]} />
            <Mat color={color} rough={0.88} />
          </mesh>
        );
      })}
      <mesh position={[0, 0.115, 0]} rotation={[0.15, 0, -0.1]}>
        <cylinderGeometry args={[0.007, 0.011, 0.032, 6]} />
        <Mat color={P.oliveDeep} rough={0.9} />
      </mesh>
    </group>
  );
}

/* ---------- Cached procedural textures (zero per-frame allocations) ---------- */

/** Computes bounding-box-normalized planar UVs (u in [0,1], v in [0,1]) for a horizontal X-Z ExtrudeGeometry. */
function applyPlanarTopUVs(g: THREE.BufferGeometry): { cx: number; cz: number; w: number; d: number } {
  g.computeBoundingBox();
  const bb = g.boundingBox!;
  const w = bb.max.x - bb.min.x || 1;
  const d = bb.max.z - bb.min.z || 1;
  const pos = g.attributes["position"]!;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    uv[i * 2] = (x - bb.min.x) / w;
    // Canvas y=0 maps to uv.y=1 (top of texture = -z = leaf tip); Canvas y=H maps to uv.y=0 (+z = leaf base)
    uv[i * 2 + 1] = 1 - (z - bb.min.z) / d;
  }
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return { cx: (bb.min.x + bb.max.x) / 2, cz: (bb.min.z + bb.max.z) / 2, w, d };
}

/**
 * Helper to map MAPLE_OUTLINE unit coords [-0.96..+0.96] x [-0.42..+1.0] into a 512x512 canvas
 * matching `applyPlanarTopUVs` (accounting for the exact outline center offset yMid = 0.29).
 */
function setupMapleCanvasSpace(g: CanvasRenderingContext2D, S: number, padRatio = 0.94) {
  // MAPLE_OUTLINE extents: x in [-0.96, +0.96] (w=1.92), y in [-0.42, +1.00] (h=1.42, center y=0.29)
  const scaleX = (S * padRatio) / 1.92;
  const scaleY = (S * padRatio) / 1.42;
  g.translate(S / 2, S / 2 + 0.29 * scaleY);
  return { scaleX, scaleY };
}

let mapleTableTexCache: THREE.CanvasTexture | null = null;
/** Warm wood-grain texture with subtle carved maple leaf veins clipped strictly inside the tabletop silhouette. */
function getMapleTableTex(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  if (mapleTableTexCache) return mapleTableTexCache;
  const S = 512;
  const cv = document.createElement("canvas");
  cv.width = cv.height = S;
  const g = cv.getContext("2d");
  if (!g) return null;
  g.fillStyle = P.wood;
  g.fillRect(0, 0, S, S);
  // Subtle undulating wood grain
  for (let i = 0; i < 24; i++) {
    const y = (i + 0.5) * (S / 24);
    g.strokeStyle = i % 2 === 0 ? "rgba(255,241,218,0.16)" : "rgba(104,64,34,0.16)";
    g.lineWidth = 3.2 + (i % 3);
    g.beginPath();
    for (let x = 0; x <= S; x += 16) {
      const yy = y + Math.sin((x / S) * Math.PI * 2 + i * 0.9) * 3.2;
      if (x === 0) g.moveTo(x, yy); else g.lineTo(x, yy);
    }
    g.stroke();
  }
  // Subtle carved wood leaf veins clipped strictly inside the maple outline (zero protrusion, zero Z-fighting)
  g.save();
  const { scaleX, scaleY } = setupMapleCanvasSpace(g, S, 0.96);
  g.scale(scaleX, scaleY);
  g.beginPath();
  traceMapleOutline(g, 0.94, true);
  g.clip();
  g.lineCap = "round";
  g.strokeStyle = "rgba(116,74,44,0.52)";
  g.lineWidth = 0.036;
  g.beginPath();
  for (const [x1, y1, x2, y2] of MAPLE_VEINS) {
    // Keep vein tips comfortably inside every lobe (0.78 scale from base)
    g.moveTo(x1 * 0.80, -y1 * 0.80);
    g.lineTo(x2 * 0.80, -y2 * 0.80);
  }
  g.stroke();
  g.restore();

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  mapleTableTexCache = tex;
  return tex;
}

let mapleRugTexCache: THREE.CanvasTexture | null = null;
/** Soft terracotta & warm-orange fabric rug texture with cream embroidered veins strictly clipped inside the silhouette. */
function getMapleRugTex(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  if (mapleRugTexCache) return mapleRugTexCache;
  const S = 512;
  const cv = document.createElement("canvas");
  cv.width = cv.height = S;
  const g = cv.getContext("2d");
  if (!g) return null;
  // Soft terracotta outer rim blending into warm autumn orange center
  g.fillStyle = P.terracotta;
  g.fillRect(0, 0, S, S);
  const grd = g.createRadialGradient(S / 2, S * 0.54, S * 0.06, S / 2, S * 0.52, S * 0.48);
  grd.addColorStop(0, "#E09C56");
  grd.addColorStop(0.68, P.terracotta);
  grd.addColorStop(1, "#B26B41");
  g.fillStyle = grd;
  g.fillRect(0, 0, S, S);

  // Soft woven fabric texture (low-contrast broad weave, zero moiré)
  g.fillStyle = "rgba(255,241,218,0.06)";
  for (let y = 0; y < S; y += 12) g.fillRect(0, y, S, 3);
  g.fillStyle = "rgba(128,68,36,0.05)";
  for (let x = 0; x < S; x += 12) g.fillRect(x, 0, 3, S);

  // Clipped inner border & embroidered cream/gold leaf veins (100% guaranteed inside maple silhouette!)
  g.save();
  const { scaleX, scaleY } = setupMapleCanvasSpace(g, S, 0.96);
  g.scale(scaleX, scaleY);
  g.beginPath();
  traceMapleOutline(g, 0.92, true);
  g.clip();

  // Subtle inset cream stitched outline
  g.strokeStyle = "rgba(255,241,218,0.45)";
  g.lineWidth = 0.022;
  g.setLineDash([0.05, 0.035]);
  g.beginPath();
  traceMapleOutline(g, 0.85, true);
  g.stroke();
  g.setLineDash([]);

  // Embroidered cream/pale-gold veins radiating from base toward every lobe, ending well inside the edge
  g.lineCap = "round";
  g.strokeStyle = "#FFF1DA";
  g.lineWidth = 0.044;
  g.beginPath();
  for (const [x1, y1, x2, y2] of MAPLE_VEINS) {
    g.moveTo(x1 * 0.76, -y1 * 0.76);
    g.lineTo(x2 * 0.76, -y2 * 0.76);
  }
  g.stroke();

  g.strokeStyle = "rgba(235,204,132,0.75)";
  g.lineWidth = 0.018;
  g.beginPath();
  for (const [x1, y1, x2, y2] of MAPLE_VEINS) {
    g.moveTo(x1 * 0.76, -y1 * 0.76);
    g.lineTo(x2 * 0.76, -y2 * 0.76);
  }
  g.stroke();
  g.restore();

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  mapleRugTexCache = tex;
  return tex;
}

let autumnRattanTexCache: THREE.CanvasTexture | null = null;
/** Warm woven rattan basket texture for AutumnIndoorTree planter. */
function getAutumnRattanTex(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  if (autumnRattanTexCache) return autumnRattanTexCache;
  const cv = document.createElement("canvas");
  cv.width = cv.height = 256;
  const g = cv.getContext("2d");
  if (!g) return null;
  g.fillStyle = P.woodLight;
  g.fillRect(0, 0, 256, 256);
  const cell = 32;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const x = c * cell, y = r * cell;
      const horiz = (r + c) % 2 === 0;
      g.fillStyle = horiz ? "#CCA176" : "#B08257";
      if (horiz) g.fillRect(x + 2, y + 6, cell - 4, cell - 12);
      else g.fillRect(x + 6, y + 2, cell - 12, cell - 4);
      g.strokeStyle = "rgba(128,87,56,0.28)";
      g.lineWidth = 1.5;
      g.strokeRect(x + 1, y + 1, cell - 2, cell - 2);
    }
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 2);
  autumnRattanTexCache = tex;
  return tex;
}

/** Per-panel drifting maple-leaf embroidery specifications (Left: 5, Center: 8, Right: 6 — distinct non-grid layouts). */
export const PARTITION_LEAF_LAYOUTS: [number, number, number, number, string][][] = [
  // Left panel: 5 leaves
  [
    [76, 98, 22, -0.32, P.terracotta],
    [182, 168, 19, 0.46, P.mustard],
    [94, 266, 24, -0.18, P.orange],
    [172, 360, 18, 0.58, "#E8C468"],
    [82, 434, 21, -0.42, P.brick],
  ],
  // Center panel: 8 leaves
  [
    [136, 74, 21, 0.18, P.orange],
    [66, 136, 18, -0.45, P.mustard],
    [192, 178, 23, 0.36, P.terracotta],
    [114, 232, 25, -0.22, "#E8C468"],
    [182, 294, 19, 0.52, P.brick],
    [72, 336, 22, -0.34, P.orange],
    [154, 404, 21, 0.28, P.terracotta],
    [92, 456, 17, -0.50, P.mustard],
  ],
  // Right panel: 6 leaves
  [
    [168, 92, 22, 0.34, P.mustard],
    [82, 162, 20, -0.28, P.orange],
    [176, 246, 24, 0.48, P.terracotta],
    [96, 318, 18, -0.52, "#E8C468"],
    [166, 392, 21, 0.22, P.brick],
    [84, 444, 19, -0.30, P.orange],
  ],
];

const partitionPanelTexCache: (THREE.CanvasTexture | null)[] = [null, null, null];
/** Cached cream fabric panel texture with distinct drifting maple-leaf embroidery per panel (0=left, 1=center, 2=right). */
function getPartitionPanelTex(panelIndex: 0 | 1 | 2): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  if (partitionPanelTexCache[panelIndex]) return partitionPanelTexCache[panelIndex];
  const cv = document.createElement("canvas");
  cv.width = 256; cv.height = 512;
  const g = cv.getContext("2d");
  if (!g) return null;
  g.fillStyle = P.cream;
  g.fillRect(0, 0, 256, 512);
  // Subtle warm linen weave
  g.fillStyle = "rgba(168,121,79,0.055)";
  for (let y = 0; y < 512; y += 16) g.fillRect(0, y, 256, 2);
  for (let x = 0; x < 256; x += 16) g.fillRect(x, 0, 2, 512);

  // Drifting embroidered maple leaves (no bare branches, distinct per panel)
  const leaves = PARTITION_LEAF_LAYOUTS[panelIndex]!;
  for (const [lx, ly, sz, rot, col] of leaves) {
    drawMapleLeaf(g, lx, ly, sz, rot, {
      fill: col,
      vein: "rgba(255,245,226,0.55)",
      stem: "rgba(128,87,56,0.7)",
    });
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  partitionPanelTexCache[panelIndex] = tex;
  return tex;
}

let cabinSceneTexCache: THREE.CanvasTexture | null = null;
/** Storybook autumn maple forest & cozy wooden cabin landscape CanvasTexture (used by Frame & TV screen). */
function getCabinSceneTex(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  if (cabinSceneTexCache) return cabinSceneTexCache;
  const cv = document.createElement("canvas");
  cv.width = 256; cv.height = 192;
  const g = cv.getContext("2d");
  if (!g) return null;
  // Golden sunset sky
  const sky = g.createLinearGradient(0, 0, 0, 128);
  sky.addColorStop(0, "#EAB87D");
  sky.addColorStop(1, "#FFF1DA");
  g.fillStyle = sky;
  g.fillRect(0, 0, 256, 192);
  // Warm setting sun
  g.fillStyle = "rgba(255,244,205,0.85)";
  g.beginPath(); g.arc(192, 54, 24, 0, Math.PI * 2); g.fill();
  // Rolling autumn hills
  g.fillStyle = "#B89B5E";
  g.beginPath(); g.moveTo(0, 132); g.quadraticCurveTo(75, 96, 155, 124); g.quadraticCurveTo(215, 108, 256, 128); g.lineTo(256, 192); g.lineTo(0, 192); g.closePath(); g.fill();
  g.fillStyle = "#9FA368";
  g.beginPath(); g.moveTo(0, 150); g.quadraticCurveTo(110, 128, 256, 146); g.lineTo(256, 192); g.lineTo(0, 192); g.closePath(); g.fill();
  // Cute maple trees on left & right
  const drawTree = (tx: number, ty: number, sc: number, col: string) => {
    g.fillStyle = P.woodDark;
    g.fillRect(tx - 4 * sc, ty - 22 * sc, 8 * sc, 24 * sc);
    g.fillStyle = col;
    g.beginPath(); g.arc(tx, ty - 30 * sc, 18 * sc, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(tx - 12 * sc, ty - 22 * sc, 13 * sc, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(tx + 12 * sc, ty - 22 * sc, 13 * sc, 0, Math.PI * 2); g.fill();
  };
  drawTree(44, 144, 1.05, P.terracotta);
  drawTree(76, 148, 0.8, P.mustard);
  drawTree(212, 146, 0.95, P.orange);
  // Cozy miniature wooden cabin in center
  g.fillStyle = P.wood;
  g.fillRect(108, 114, 54, 38);
  g.fillStyle = P.brick;
  g.beginPath(); g.moveTo(98, 116); g.lineTo(135, 86); g.lineTo(172, 116); g.closePath(); g.fill();
  // Glowing warm window & little door
  g.fillStyle = "#FFE49C";
  g.fillRect(116, 124, 14, 14);
  g.fillStyle = P.woodDark;
  g.fillRect(140, 126, 13, 26);
  // Drifting leaves in sky
  for (const [lx, ly, col] of [[96, 46, P.terracotta], [156, 62, P.orange], [62, 74, P.mustard]] as [number, number, string][]) {
    g.fillStyle = col;
    g.beginPath(); g.arc(lx, ly, 3.5, 0, Math.PI * 2); g.fill();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  cabinSceneTexCache = tex;
  return tex;
}

/* ---------- Cached 3D geometries ---------- */

let mapleTableGeoCache: THREE.ExtrudeGeometry | null = null;
/** Rounded 7-lobe maple-leaf tabletop geometry in the X-Z plane with normalized planar UVs (thickness 0.068m). */
function getMapleTableGeo(): THREE.ExtrudeGeometry {
  if (mapleTableGeoCache) return mapleTableGeoCache;
  const s = new THREE.Shape();
  traceMapleOutline(s, 0.50, false);
  const depth = 0.044;
  const g = new THREE.ExtrudeGeometry(s, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.018,
    bevelSegments: 3,
    curveSegments: 14,
  });
  g.rotateX(-Math.PI / 2);
  g.center();
  applyPlanarTopUVs(g);
  g.computeVertexNormals();
  mapleTableGeoCache = g;
  return mapleTableGeoCache;
}

let mapleRugGeoCache: THREE.ExtrudeGeometry | null = null;
/** True 3D maple-leaf silhouette rug geometry in the X-Z plane with normalized planar UVs (footprint ~1.96 x 1.56 x 0.022m). */
function getMapleRugGeo(): THREE.ExtrudeGeometry {
  if (mapleRugGeoCache) return mapleRugGeoCache;
  const s = new THREE.Shape();
  traceMapleOutline(s, 0.86, false);
  const g = new THREE.ExtrudeGeometry(s, {
    depth: 0.014,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.012,
    bevelSegments: 2,
    curveSegments: 14,
  });
  g.rotateX(-Math.PI / 2);
  g.center();
  // Fit neatly inside [2.0, 1.6] catalog footprint
  g.scale(1.06, 1, 0.94);
  applyPlanarTopUVs(g);
  g.computeVertexNormals();
  mapleRugGeoCache = g;
  return mapleRugGeoCache;
}

let sofaMapleGeoCache: THREE.ExtrudeGeometry | null = null;
/** Soft, plump low-relief maple-leaf ornament geometry for AutumnSofa backrest (Stage 7-3-3). */
function getSofaMapleGeo(): THREE.ExtrudeGeometry {
  if (sofaMapleGeoCache) return sofaMapleGeoCache;
  const s = new THREE.Shape();
  traceMapleOutline(s, 0.060, false);
  const depth = 0.010;
  const g = new THREE.ExtrudeGeometry(s, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.008,
    bevelSegments: 3,
    curveSegments: 12,
  });
  g.translate(0, -0.016, -depth / 2);
  g.computeVertexNormals();
  sofaMapleGeoCache = g;
  return sofaMapleGeoCache;
}

let sofaBlanketGeoCache: THREE.ExtrudeGeometry | null = null;
/**
 * Single continuous sculpted throw blanket draped smoothly over AutumnSofa's right armrest (x = 0.89).
 * Built as one closed beveled ExtrudeGeometry along a smooth Catmull-Rom profile with continuous arc-length UVs,
 * staying cleanly outside the wooden armrest body (x in [0.81, 0.97]) and top bolster (center (0.89, 0.64), r = 0.068).
 */
export function getSofaBlanketGeo(): THREE.ExtrudeGeometry {
  if (sofaBlanketGeoCache) return sofaBlanketGeoCache;
  // Centerline profile in world (x, y) around the right armrest — smoothly curved with a gentle outer drape fold
  const ctrl = [
    new THREE.Vector2(0.790, 0.495), // inner hem resting softly beside seat cushion
    new THREE.Vector2(0.794, 0.630), // inner vertical rise (clears armrest inner face 0.810)
    new THREE.Vector2(0.824, 0.708), // inner bolster curve
    new THREE.Vector2(0.890, 0.729), // crown over top bolster (clears bolster top 0.708)
    new THREE.Vector2(0.956, 0.708), // outer bolster curve
    new THREE.Vector2(0.988, 0.625), // outer upper shoulder (clears armrest outer face 0.970)
    new THREE.Vector2(0.996, 0.475), // gentle outward cloth drape
    new THREE.Vector2(0.990, 0.315), // lower outer hem (clears sofa base)
  ];
  const curve = new THREE.SplineCurve(ctrl);
  const steps = 40;
  const pts = curve.getPoints(steps);
  const halfT = 0.012; // 24mm cloth thickness (+ bevel)

  const outerPts: THREE.Vector2[] = [];
  const innerPts: THREE.Vector2[] = [];
  for (let i = 0; i <= steps; i++) {
    const p = pts[i]!;
    const prev = pts[Math.max(0, i - 1)]!;
    const next = pts[Math.min(steps, i + 1)]!;
    const tx = next.x - prev.x;
    const ty = next.y - prev.y;
    const len = Math.hypot(tx, ty) || 1;
    // Left-hand normal points outward (away from the armrest center (0.89, 0.50))
    const nx = -ty / len;
    const ny = tx / len;
    outerPts.push(new THREE.Vector2(p.x + nx * halfT, p.y + ny * halfT));
    innerPts.push(new THREE.Vector2(p.x - nx * halfT, p.y - ny * halfT));
  }

  const shape = new THREE.Shape();
  shape.moveTo(outerPts[0]!.x, outerPts[0]!.y);
  for (let i = 1; i < outerPts.length; i++) shape.lineTo(outerPts[i]!.x, outerPts[i]!.y);
  for (let i = innerPts.length - 1; i >= 0; i--) shape.lineTo(innerPts[i]!.x, innerPts[i]!.y);
  shape.closePath();

  const depth = 0.38;
  const g = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.006,
    bevelSegments: 2,
    curveSegments: 8,
  });
  g.translate(0, 0, -depth / 2);

  // Continuous arc-length UVs so the mustard & cream check pattern flows naturally around the fold without seams
  const pos = g.attributes["position"]!;
  const uv = new Float32Array(pos.count * 2);
  const arcLen = new Float32Array(steps + 1);
  for (let i = 1; i <= steps; i++) {
    arcLen[i] = arcLen[i - 1]! + pts[i]!.distanceTo(pts[i - 1]!);
  }
  const totalArc = arcLen[steps]! || 1;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    let bestJ = 0, bestD = Infinity;
    for (let j = 0; j <= steps; j++) {
      const dx = vx - pts[j]!.x;
      const dy = vy - pts[j]!.y;
      const d = dx * dx + dy * dy;
      if (d < bestD) { bestD = d; bestJ = j; }
    }
    uv[i * 2] = (vz + depth / 2) / depth;
    uv[i * 2 + 1] = arcLen[bestJ]! / totalArc;
  }
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  g.computeVertexNormals();
  sofaBlanketGeoCache = g;
  return sofaBlanketGeoCache;
}

/* =========================================================
 * 01. SOFA (AutumnSofa) — footprint [2.0, 0.9], seat height ≈ 0.46m
 * ========================================================= */
export function AutumnSofa() {
  const checkTex = getCheckThrowTex();
  const sofaMapleGeo = getSofaMapleGeo();
  const blanketGeo = getSofaBlanketGeo();
  return (
    <group>
      {/* 4 tapered rounded wood legs */}
      {([[-0.84, -0.32], [0.84, -0.32], [-0.84, 0.32], [0.84, 0.32]] as [number, number][]).map(([x, z], i) => (
        <mesh key={i} position={[x, 0.085, z]} castShadow>
          <cylinderGeometry args={[0.044, 0.032, 0.17, 14]} />
          <Mat color={P.woodDark} rough={0.82} />
        </mesh>
      ))}
      {/* Rounded warm-wood sofa base frame */}
      <RBox p={[0, 0.22, 0]} s={[1.92, 0.14, 0.84]} c={P.wood} rad={0.042} r={0.84} />

      {/* Plush terracotta seat cushions (2 wide rounded cushions + cream piping trim) */}
      {[-0.44, 0.44].map((x) => (
        <group key={x} position={[x, 0.36, 0.04]}>
          <RBox p={[0, 0, 0]} s={[0.84, 0.19, 0.72]} c={P.terracotta} rad={0.075} r={0.92} />
          <RBox p={[0, 0.088, 0.34]} s={[0.76, 0.024, 0.028]} c={P.cream} rad={0.01} r={0.9} />
        </group>
      ))}

      {/* Plush terracotta backrest (solid front & back) + wood rear rail */}
      <RBox p={[0, 0.64, -0.31]} s={[1.76, 0.56, 0.22]} c={P.terracotta} rad={0.085} r={0.92} />
      <RBox p={[0, 0.64, -0.415]} s={[1.78, 0.48, 0.045]} c={P.wood} rad={0.018} r={0.84} />
      {/* 3 uniform plump creamy mustard-gold maple-leaf low-relief ornaments on backrest (Stage 7-3-3) */}
      {[-0.44, 0, 0.44].map((x) => (
        <mesh key={x} geometry={sofaMapleGeo} position={[x, 0.65, -0.198]} castShadow receiveShadow>
          <Mat color="#ECCB7D" rough={0.9} />
        </mesh>
      ))}
      <RBox p={[0, 0.90, -0.24]} s={[1.64, 0.026, 0.026]} c={P.cream} rad={0.012} r={0.9} />

      {/* Rounded warm-wood armrests on both sides */}
      {[-0.89, 0.89].map((x) => (
        <group key={x} position={[x, 0.44, 0]}>
          <RBox p={[0, 0, 0]} s={[0.16, 0.38, 0.82]} c={P.wood} rad={0.055} r={0.84} />
          <mesh position={[0, 0.20, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
            <capsuleGeometry args={[0.068, 0.68, 6, 12]} />
            <Mat color={P.woodLight} rough={0.82} />
          </mesh>
        </group>
      ))}

      {/* Single continuous mustard & cream check throw blanket draped smoothly over the right armrest */}
      <mesh geometry={blanketGeo} position={[0, 0, 0.06]} castShadow receiveShadow>
        <meshStandardMaterial color="#ffffff" {...(checkTex ? { map: checkTex } : { color: P.mustard })} roughness={0.92} />
      </mesh>
    </group>
  );
}

/* =========================================================
 * 02. ROUND TABLE (AutumnRoundTable) — footprint [1.1, 1.1], exact top y = 0.68m
 * Stage 7-3-2: single plump rounded wooden center pedestal + wide rounded circular wooden base
 * (keeps the exact maple-leaf tabletop, wood grain & clipped carved veins).
 * ========================================================= */
export function AutumnRoundTable() {
  const woodTex = getMapleTableTex();
  const topGeo = getMapleTableGeo();
  return (
    <group>
      {/* Rounded maple-leaf silhouette wooden tabletop (exact top y = 0.68m) with UV-clipped carved veins */}
      <mesh geometry={topGeo} position={[0, 0.646, 0]} castShadow receiveShadow>
        <meshStandardMaterial color="#ffffff" {...(woodTex ? { map: woodTex } : { color: P.wood })} roughness={0.82} />
      </mesh>
      {/* Tapered under-table mounting collar connecting tabletop smoothly to center column */}
      <mesh position={[0, 0.598, 0]} castShadow>
        <cylinderGeometry args={[0.23, 0.145, 0.068, 24]} />
        <Mat color={P.woodDark} rough={0.84} />
      </mesh>
      {/* Single plump warm-wood center pedestal column + soft turned waist ring */}
      <mesh position={[0, 0.34, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.105, 0.128, 0.50, 24]} />
        <Mat color={P.wood} rough={0.82} />
      </mesh>
      <mesh position={[0, 0.36, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
        <torusGeometry args={[0.118, 0.020, 10, 24]} />
        <Mat color={P.woodDark} rough={0.84} />
      </mesh>
      {/* Wide, softly rounded circular wooden pedestal base seated firmly at y = 0 */}
      <mesh position={[0, 0.088, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.145, 0.265, 0.068, 28]} />
        <Mat color={P.woodDark} rough={0.84} />
      </mesh>
      <mesh position={[0, 0.032, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.335, 0.355, 0.064, 32]} />
        <Mat color={P.wood} rough={0.82} />
      </mesh>
      <mesh position={[0, 0.052, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
        <torusGeometry args={[0.332, 0.022, 10, 32]} />
        <Mat color={P.wood} rough={0.82} />
      </mesh>
    </group>
  );
}

/* =========================================================
 * 03. SIDE TABLE (AutumnSideTable) — footprint [0.7, 0.7], exact top y = 0.58m
 * Stage 7-3-1: legs pulled inward & extended cleanly into lower pumpkin curve (zero gap, zero protrusion).
 * ========================================================= */
export function AutumnSideTable() {
  return (
    <group>
      {/* 4 short rounded warm-wood legs firmly embedded inside the lower pumpkin body (y = 0..0.22, inside r=0.205) */}
      {([[-0.145, -0.145], [0.145, -0.145], [-0.145, 0.145], [0.145, 0.145]] as [number, number][]).map(([x, z], i) => (
        <mesh key={i} position={[x, 0.11, z]} castShadow>
          <cylinderGeometry args={[0.042, 0.030, 0.22, 14]} />
          <Mat color={P.woodDark} rough={0.84} />
        </mesh>
      ))}
      {/* Plump orange pumpkin-shaped body (8 smooth radial ribs, y = 0.09..0.55) */}
      <group position={[0, 0.32, 0]}>
        {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
          const a = (i * Math.PI) / 4;
          return (
            <mesh key={i} position={[Math.cos(a) * 0.105, 0, Math.sin(a) * 0.105]} scale={[0.20, 0.23, 0.20]} castShadow receiveShadow>
              <sphereGeometry args={[1, 16, 12]} />
              <Mat color={i % 2 === 0 ? P.orange : P.terracotta} rough={0.88} />
            </mesh>
          );
        })}
      </group>
      {/* Small front drawer face + acorn knob cleanly seated against front of pumpkin */}
      <RBox p={[0, 0.34, 0.285]} s={[0.28, 0.14, 0.036]} c={P.creamSoft} rad={0.016} r={0.88} />
      <AcornKnob position={[0, 0.34, 0.304]} scale={0.9} />
      {/* Round cream tabletop (exact top y = 0.58m) seated directly onto pumpkin collar */}
      <mesh position={[0, 0.552, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.335, 0.325, 0.056, 28]} />
        <Mat color={P.cream} rough={0.86} />
      </mesh>
      <mesh position={[0, 0.52, 0]}>
        <cylinderGeometry args={[0.305, 0.29, 0.024, 28]} />
        <Mat color={P.wood} rough={0.84} />
      </mesh>
    </group>
  );
}

/* =========================================================
 * 04. BOOKSHELF (AutumnBookshelf) — footprint [1.4, 0.6], exact top y = 1.80m
 * ========================================================= */
export function AutumnBookshelf() {
  const archCrown = getAutumnArchGeo(1.36, 0.08, 0.24, 0.56, 0.02);
  const shelfYs = [0.16, 0.56, 0.96, 1.36];
  const bookRows: { y: number; items: [number, number, number, string, number?][] }[] = [
    { y: 0.19, items: [[-0.48, 0.07, 0.26, P.terracotta], [-0.39, 0.06, 0.23, P.cream], [-0.31, 0.07, 0.27, P.olive], [-0.21, 0.065, 0.24, P.mustard, 0.14], [0.22, 0.07, 0.26, P.brick], [0.31, 0.06, 0.22, P.cream], [0.40, 0.07, 0.25, P.orange]] },
    { y: 0.59, items: [[-0.46, 0.065, 0.25, P.mustard], [-0.38, 0.07, 0.27, P.terracotta], [-0.29, 0.06, 0.22, P.cream], [0.16, 0.07, 0.26, P.olive], [0.25, 0.065, 0.24, P.cream], [0.35, 0.07, 0.27, P.brick, -0.12]] },
    { y: 0.99, items: [[-0.46, 0.07, 0.26, P.olive], [-0.37, 0.065, 0.23, P.cream], [-0.28, 0.07, 0.25, P.orange], [0.28, 0.07, 0.25, P.terracotta], [0.38, 0.065, 0.27, P.mustard]] },
    { y: 1.39, items: [[-0.44, 0.07, 0.24, P.brick], [-0.35, 0.065, 0.22, P.cream], [-0.26, 0.065, 0.25, P.mustard], [0.32, 0.07, 0.24, P.olive], [0.41, 0.065, 0.22, P.cream]] },
  ];
  return (
    <group>
      {/* 4 short sturdy wood feet */}
      {([[-0.56, -0.2], [0.56, -0.2], [-0.56, 0.2], [0.56, 0.2]] as [number, number][]).map(([x, z], i) => (
        <mesh key={i} position={[x, 0.06, z]} castShadow>
          <cylinderGeometry args={[0.044, 0.036, 0.12, 12]} />
          <Mat color={P.woodDark} rough={0.84} />
        </mesh>
      ))}
      {/* Solid side boards + completely closed full back panel (360° finished, real deep shelves) */}
      {[-0.64, 0.64].map((x) => (
        <RBox key={x} p={[x, 0.94, 0]} s={[0.08, 1.66, 0.56]} c={P.wood} rad={0.02} r={0.84} />
      ))}
      <RBox p={[0, 0.94, -0.26]} s={[1.32, 1.66, 0.045]} c={P.woodDark} rad={0.012} r={0.86} />
      {/* Top surface cap at exact y = 1.80m + subtle decorative arch molding on back */}
      <RBox p={[0, 1.77, 0]} s={[1.38, 0.06, 0.58]} c={P.wood} rad={0.02} r={0.84} />
      <mesh geometry={archCrown} position={[0, 1.54, -0.02]} scale={[0.96, 0.85, 0.16]} castShadow>
        <Mat color={P.woodDark} rough={0.84} />
      </mesh>
      {/* 4 real deep horizontal shelves */}
      {shelfYs.map((y) => (
        <RBox key={y} p={[0, y, 0.01]} s={[1.22, 0.045, 0.50]} c={P.woodLight} rad={0.012} r={0.84} />
      ))}
      {/* Autumn & cream books arranged with varied heights and natural leans */}
      {bookRows.map((row, ri) =>
        row.items.map(([bx, bw, bh, col, tilt = 0], bi) => (
          <group key={`${ri}-${bi}`} position={[bx, row.y + bh / 2, 0.04]} rotation={[0, 0, tilt]}>
            <RBox p={[0, 0, 0]} s={[bw, bh, 0.24]} c={col} rad={0.01} r={0.88} />
          </group>
        )),
      )}
      {/* Cute miniature pumpkin & acorn ornaments resting cleanly on the shelves */}
      <MiniPumpkin position={[0.02, 0.585, 0.06]} scale={1.05} color={P.orange} />
      <MiniPumpkin position={[-0.04, 1.385, 0.05]} scale={0.9} color={P.terracotta} />
      <group position={[0.06, 1.03, 0.07]} scale={2.4}>
        <mesh position={[0, 0, 0]} scale={[0.85, 1.15, 0.85]} castShadow><sphereGeometry args={[0.022, 12, 10]} /><Mat color={P.orange} rough={0.86} /></mesh>
        <mesh position={[0, 0.022, 0]} scale={[1.02, 0.62, 1.02]} castShadow><sphereGeometry args={[0.022, 12, 8]} /><Mat color={P.woodDark} rough={0.88} /></mesh>
      </group>
    </group>
  );
}

/* =========================================================
 * 05. WARDROBE (AutumnWardrobe) — footprint [1.4, 0.8]
 * ========================================================= */
export function AutumnWardrobe() {
  const crownGeo = getAutumnArchGeo(1.26, 0.06, 0.24, 0.72, 0.022);
  return (
    <group>
      {/* 4 rounded wood feet */}
      {([[-0.56, -0.28], [0.56, -0.28], [-0.56, 0.28], [0.56, 0.28]] as [number, number][]).map(([x, z], i) => (
        <mesh key={i} position={[x, 0.06, z]} castShadow>
          <cylinderGeometry args={[0.048, 0.038, 0.12, 14]} />
          <Mat color={P.woodDark} rough={0.84} />
        </mesh>
      ))}
      {/* Solid warm-wood wardrobe body (finished front, back & sides) */}
      <RBox p={[0, 0.98, 0]} s={[1.36, 1.72, 0.74]} c={P.wood} rad={0.04} r={0.84} />
      {/* Rounded arch crown decoration on top */}
      <mesh geometry={crownGeo} position={[0, 1.81, 0]} castShadow receiveShadow>
        <Mat color={P.woodDark} rough={0.84} />
      </mesh>
      {/* Olive-green double doors + cream inset molding frames (cleanly proud, zero Z-fighting) + maple-leaf knobs */}
      {[-0.31, 0.31].map((x, idx) => (
        <group key={x} position={[x, 0.98, 0.376]}>
          <RBox p={[0, 0, 0]} s={[0.58, 1.54, 0.032]} c={P.olive} rad={0.018} r={0.88} />
          {/* Upper & lower cream molding panels */}
          <RBox p={[0, 0.36, 0.018]} s={[0.44, 0.62, 0.014]} c={P.cream} rad={0.008} r={0.9} />
          <RBox p={[0, -0.38, 0.018]} s={[0.44, 0.56, 0.014]} c={P.cream} rad={0.008} r={0.9} />
          {/* Small 3D maple-leaf handle toward center */}
          <MapleOrnament color={P.terracotta} stem={P.woodDark} position={[idx === 0 ? 0.21 : -0.21, 0.02, 0.03]} scale={0.95} />
        </group>
      ))}
      {/* Subtle cream molding strip on left/right sides & back for 360° polish */}
      {[-0.684, 0.684].map((x) => (
        <RBox key={x} p={[x, 0.98, 0]} s={[0.014, 1.44, 0.54]} c={P.woodLight} rad={0.006} r={0.86} />
      ))}
    </group>
  );
}

/* =========================================================
 * 06. DRESSER (AutumnDresser) — footprint [1.2, 0.65], exact top y = 0.92m
 * ========================================================= */
export function AutumnDresser() {
  const drawerRows: [number, string][] = [
    [0.72, P.cream],
    [0.48, P.mustard],
    [0.24, P.terracotta],
  ];
  return (
    <group>
      {/* 4 tapered rounded wood legs */}
      {([[-0.48, -0.22], [0.48, -0.22], [-0.48, 0.22], [0.48, 0.22]] as [number, number][]).map(([x, z], i) => (
        <mesh key={i} position={[x, 0.06, z]} castShadow>
          <cylinderGeometry args={[0.042, 0.032, 0.12, 14]} />
          <Mat color={P.woodDark} rough={0.84} />
        </mesh>
      ))}
      {/* Cream & warm-wood rounded body + exact top y = 0.92m */}
      <RBox p={[0, 0.49, 0]} s={[1.14, 0.76, 0.60]} c={P.creamSoft} rad={0.035} r={0.88} />
      <mesh geometry={getAutumnSlabGeo(1.20, 0.64, 0.06, 0.08)} position={[0, 0.89, 0]} castShadow receiveShadow>
        <Mat color={P.wood} rough={0.82} />
      </mesh>
      {/* 3 tiers of cleanly separated drawers (terracotta, mustard, cream) + 2 acorn knobs per drawer */}
      {drawerRows.map(([y, col]) => (
        <group key={y} position={[0, y, 0.308]}>
          <RBox p={[0, 0, 0]} s={[1.02, 0.19, 0.028]} c={col} rad={0.016} r={0.88} />
          <AcornKnob position={[-0.26, 0, 0.018]} scale={0.92} />
          <AcornKnob position={[0.26, 0, 0.018]} scale={0.92} />
        </group>
      ))}
    </group>
  );
}

/* =========================================================
 * 07. LAMP (AutumnLamp) — footprint [0.45, 0.45], kind "top"
 * ========================================================= */
export function AutumnLamp() {
  return (
    <group>
      {/* Rounded warm-wood base + slender wood stem */}
      <mesh position={[0, 0.03, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.14, 0.16, 0.06, 22]} />
        <Mat color={P.woodDark} rough={0.84} />
      </mesh>
      <mesh position={[0, 0.24, 0]} castShadow>
        <cylinderGeometry args={[0.024, 0.032, 0.38, 14]} />
        <Mat color={P.wood} rough={0.84} />
      </mesh>
      {/* Cute acorn-shaped lampshade: glowing cream nut + brown acorn cap + stem finial */}
      <group position={[0, 0.47, 0]}>
        <mesh position={[0, -0.02, 0]} scale={[1, 1.08, 1]} castShadow>
          <sphereGeometry args={[0.145, 20, 16]} />
          <meshStandardMaterial color={P.cream} emissive="#FFE2A4" emissiveIntensity={0.48} roughness={0.85} />
        </mesh>
        {/* Brown acorn cap */}
        <mesh position={[0, 0.075, 0]} scale={[1.08, 0.62, 1.08]} castShadow>
          <sphereGeometry args={[0.155, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.56]} />
          <Mat color={P.woodDark} rough={0.88} />
        </mesh>
        <mesh position={[0, 0.075, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.162, 0.016, 8, 24]} />
          <Mat color={P.wood} rough={0.86} />
        </mesh>
        {/* Little curved acorn stem on top */}
        <mesh position={[0, 0.185, 0]} rotation={[0.14, 0, -0.1]}>
          <cylinderGeometry args={[0.012, 0.018, 0.06, 8]} />
          <Mat color={P.woodDark} rough={0.88} />
        </mesh>
        {/* Soft bounded warm golden glow (limited intensity so nearby furniture/character never wash out) */}
        <pointLight position={[0, -0.06, 0]} color="#FFE09E" intensity={0.32} distance={2.6} decay={2} />
      </group>
    </group>
  );
}

/* =========================================================
 * 08. RUG (AutumnRug) — footprint [2.0, 1.6], kind "flat"
 * Stage 7-3-1: true 3D maple-leaf silhouette with UV-aligned, canvas-clipped embroidered cream/gold veins
 * (100% impossible for veins to protrude past the silhouette or Z-fight).
 * ========================================================= */
export function AutumnRug() {
  const geo = getMapleRugGeo();
  const rugTex = getMapleRugTex();
  return (
    <group>
      <mesh geometry={geo} position={[0, 0.011, 0]} receiveShadow>
        <meshStandardMaterial color="#ffffff" {...(rugTex ? { map: rugTex } : { color: P.terracotta })} roughness={0.95} />
      </mesh>
    </group>
  );
}

/* =========================================================
 * 09. PLANT (AutumnPlant) — footprint [0.6, 0.6], kind "top"
 * Stage 7-3-1: dark warm brown soil (#795438) seated cleanly ABOVE pot cylinder top (y = 0.236 > 0.2195),
 * framed inside the cream torus rim so the cream pot top never hides the soil.
 * ========================================================= */
export function AutumnPlant() {
  const mums: [number, number, number, string, number][] = [
    [0, 0.42, 0.02, P.mustard, 1.05],
    [-0.10, 0.36, 0.07, P.orange, 0.92],
    [0.10, 0.37, 0.05, "#F2C75C", 0.95],
    [-0.06, 0.38, -0.09, P.terracotta, 0.88],
    [0.08, 0.34, -0.08, P.mustard, 0.86],
  ];
  return (
    <group>
      {/* Warm brown wood saucer */}
      <mesh position={[0, 0.016, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.165, 0.145, 0.032, 22]} />
        <Mat color={P.wood} rough={0.84} />
      </mesh>
      {/* Cream ceramic pot (top at y = 0.2195) + rolled cream top rim at y = 0.236 */}
      <mesh position={[0, 0.122, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.155, 0.118, 0.195, 22]} />
        <Mat color={P.cream} rough={0.84} />
      </mesh>
      <mesh position={[0, 0.236, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.154, 0.016, 10, 24]} />
        <Mat color={P.cream} rough={0.86} />
      </mesh>
      {/* Warm dark brown soil (#795438) cleanly above pot top (y = 0.225..0.237) inside the cream rim */}
      <mesh position={[0, 0.226, 0]} receiveShadow>
        <cylinderGeometry args={[0.144, 0.140, 0.022, 22]} />
        <Mat color="#795438" rough={0.96} />
      </mesh>
      {/* Green stems rising from soil to each chrysanthemum (never piercing pot bottom) */}
      {mums.map(([mx, my, mz, col, sc], idx) => {
        const stemH = my - 0.21;
        return (
          <group key={idx}>
            <mesh position={[mx * 0.55, 0.21 + stemH / 2, mz * 0.55]} rotation={[mz * 1.1, 0, -mx * 1.1]}>
              <cylinderGeometry args={[0.009, 0.011, stemH, 8]} />
              <Mat color={P.leafGreen} rough={0.9} />
            </mesh>
            {/* Multi-layered chrysanthemum bloom (outer + inner petal rings + golden center) */}
            <group position={[mx, my, mz]} scale={sc}>
              {[0, 1, 2, 3, 4, 5, 6, 7].map((p) => {
                const a = (p * Math.PI) / 4;
                return (
                  <mesh key={p} position={[Math.cos(a) * 0.036, 0, Math.sin(a) * 0.036]} scale={[0.026, 0.018, 0.026]} castShadow>
                    <sphereGeometry args={[1, 8, 8]} />
                    <Mat color={col} rough={0.88} />
                  </mesh>
                );
              })}
              {[0, 1, 2, 3, 4, 5].map((p) => {
                const a = (p * Math.PI) / 3 + 0.25;
                return (
                  <mesh key={p} position={[Math.cos(a) * 0.02, 0.016, Math.sin(a) * 0.02]} scale={[0.02, 0.016, 0.02]} castShadow>
                    <sphereGeometry args={[1, 8, 8]} />
                    <Mat color={P.cream} rough={0.9} />
                  </mesh>
                );
              })}
              <mesh position={[0, 0.022, 0]}>
                <sphereGeometry args={[0.016, 8, 8]} />
                <Mat color={P.mustardDeep} rough={0.88} />
              </mesh>
            </group>
          </group>
        );
      })}
      {/* Green foliage leaves tucked above soil rim */}
      {[0, 1, 2, 3, 4, 5].map((i) => {
        const a = (i * Math.PI) / 3 + 0.4;
        return (
          <mesh key={i} position={[Math.cos(a) * 0.11, 0.265, Math.sin(a) * 0.11]} rotation={[0.45 * Math.sin(a), -a, -0.45 * Math.cos(a)]} scale={[0.065, 0.014, 0.038]} castShadow>
            <sphereGeometry args={[1, 10, 8]} />
            <Mat color={i % 2 === 0 ? P.leafGreen : P.oliveDeep} rough={0.9} />
          </mesh>
        );
      })}
    </group>
  );
}

/* =========================================================
 * 10. PARTITION (AutumnPartition) — footprint [1.5, 0.25]
 * Stage 7-3-1: 3-panel arched wood screen with 3 distinct cached maple-leaf embroidery patterns (5 / 8 / 6 leaves, no branches).
 * ========================================================= */
export function AutumnPartition() {
  const tex0 = getPartitionPanelTex(0);
  const tex1 = getPartitionPanelTex(1);
  const tex2 = getPartitionPanelTex(2);
  const panelTex = [tex0, tex1, tex2] as const;
  const panelArch = getAutumnArchGeo(0.47, 1.36, 0.18, 0.044, 0.012);
  const panels: { x: number; z: number; ry: number }[] = [
    { x: -0.46, z: 0.04, ry: 0.22 },
    { x: 0, z: -0.02, ry: 0 },
    { x: 0.46, z: 0.04, ry: -0.22 },
  ];
  return (
    <group>
      {panels.map((pn, i) => {
        const tex = panelTex[i as 0 | 1 | 2];
        return (
          <group key={i} position={[pn.x, 0, pn.z]} rotation={[0, pn.ry, 0]}>
            {/* Solid arched warm-wood frame */}
            <mesh geometry={panelArch} position={[0, 0.04, 0]} castShadow receiveShadow>
              <Mat color={P.wood} rough={0.84} />
            </mesh>
            {/* Distinct embroidered cream fabric panel cleanly proud on BOTH front & back (zero holes, zero Z-fighting) */}
            <mesh position={[0, 0.78, 0]} castShadow receiveShadow>
              <boxGeometry args={[0.37, 1.24, 0.052]} />
              <meshStandardMaterial color="#ffffff" {...(tex ? { map: tex } : { color: P.cream })} roughness={0.92} />
            </mesh>
            {/* Two little feet under each panel */}
            {[-0.18, 0.18].map((fx) => (
              <mesh key={fx} position={[fx, 0.025, 0]} castShadow>
                <cylinderGeometry args={[0.02, 0.018, 0.05, 10]} />
                <Mat color={P.woodDark} rough={0.84} />
              </mesh>
            ))}
          </group>
        );
      })}
      {/* Small warm brass hinges connecting the 3 panels */}
      {[-0.23, 0.23].map((hx) =>
        [0.42, 1.16].map((hy) => (
          <mesh key={`${hx}-${hy}`} position={[hx, hy, 0.01]} castShadow>
            <cylinderGeometry args={[0.014, 0.014, 0.075, 10]} />
            <Mat color={P.brass} rough={0.55} />
          </mesh>
        )),
      )}
    </group>
  );
}

/* =========================================================
 * 11. FRAME (AutumnFrame) — footprint [0.5, 0.35], kind "top"
 * Warm wood tabletop frame with custom autumn cabin painting + solid back & rear easel
 * ========================================================= */
export function AutumnFrame() {
  const artTex = getCabinSceneTex();
  return (
    <group>
      {/* Gently tilted tabletop picture frame */}
      <group position={[0, 0.22, 0.02]} rotation={[-0.16, 0, 0]}>
        {/* Solid warm-wood outer frame (finished 360°) */}
        <RBox p={[0, 0, 0]} s={[0.42, 0.34, 0.034]} c={P.wood} rad={0.014} r={0.84} />
        {/* Cream mat border cleanly proud on front */}
        <RBox p={[0, 0, 0.016]} s={[0.34, 0.26, 0.008]} c={P.cream} rad={0.004} r={0.9} />
        {/* Custom storybook autumn forest & cabin painting cleanly in front of mat */}
        <mesh position={[0, 0, 0.022]}>
          <planeGeometry args={[0.28, 0.21]} />
          <meshStandardMaterial color="#ffffff" {...(artTex ? { map: artTex } : { color: P.orange })} roughness={0.86} />
        </mesh>
        {/* Solid rear backing plate */}
        <RBox p={[0, 0, -0.018]} s={[0.36, 0.28, 0.008]} c={P.woodDark} rad={0.004} r={0.88} />
      </group>
      {/* Rear easel support leg strictly behind frame (z < -0.02, never pierces front) */}
      <mesh position={[0, 0.14, -0.075]} rotation={[0.34, 0, 0]} castShadow>
        <boxGeometry args={[0.055, 0.28, 0.022]} />
        <Mat color={P.woodDark} rough={0.86} />
      </mesh>
    </group>
  );
}

/* =========================================================
 * 12. FULL MIRROR (AutumnFullMirror) — footprint [0.75, 0.45]
 * Stage 7-3-1: non-overlapping Z layers (continuous arch back at z=-0.022, wood frame at z=0, front-only cream
 * trim at z=+0.026, glass at z=+0.035) + rear easel stand strictly behind back panel (zero front penetration).
 * ========================================================= */
export const AUTUMN_MIRROR_SPEC = {
  mirrorPos: [0, 0.02, 0.04] as const,
  mirrorRotX: -0.08,
  backLocalZ: -0.034, // rear-most surface of backArch
  standLegCenter: [0.20, 0.52, -0.195] as const,
  standLegHeight: 0.96,
  standLegRadius: 0.022,
  standLegRotX: 0.16,
} as const;

export function AutumnFullMirror() {
  const outerArch = getAutumnArchGeo(0.66, 1.30, 0.32, 0.056, 0.016);
  const backArch = getAutumnArchGeo(0.62, 1.26, 0.30, 0.024, 0.006);
  const creamRimArch = getAutumnArchGeo(0.56, 1.22, 0.27, 0.014, 0.004);
  const glassArch = getAutumnArchGeo(0.50, 1.18, 0.24, 0.008, 0.002);
  return (
    <group>
      {/* Gently leaned arched mirror body */}
      <group position={[0, 0.02, 0.04]} rotation={[AUTUMN_MIRROR_SPEC.mirrorRotX, 0, 0]}>
        {/* Outer wood arch frame (z in [-0.028, +0.028]) */}
        <mesh geometry={outerArch} castShadow receiveShadow>
          <Mat color={P.wood} rough={0.84} />
        </mesh>
        {/* Continuous 1-piece solid arch back panel strictly behind outerArch (z in [-0.034, -0.010], zero Z-fighting) */}
        <mesh geometry={backArch} position={[0, 0.02, -0.022]} castShadow receiveShadow>
          <Mat color={P.woodDark} rough={0.88} />
        </mesh>
        {/* Front-only cream inner border strictly on +z (z in [+0.019, +0.033], never touches back face) */}
        <mesh geometry={creamRimArch} position={[0, 0.04, 0.026]} castShadow>
          <Mat color={P.cream} rough={0.9} />
        </mesh>
        {/* Mirror glass strictly proud on front (z in [+0.031, +0.039]) */}
        <mesh geometry={glassArch} position={[0, 0.06, 0.035]}>
          <meshStandardMaterial color={P.mirror} roughness={0.14} metalness={0.55} />
        </mesh>
        {/* Subtle mirror shine highlight */}
        <RBox p={[-0.1, 1.02, 0.041]} s={[0.04, 0.38, 0.003]} rad={0.001} rot={[0, 0, -0.35]} c={P.cream} rough={0.3} cast={false} receive={false} />
        {/* Orange & mustard 3D maple leaves tucked on upper-right edge of frame */}
        <MapleOrnament color={P.terracotta} stem={P.woodDark} position={[0.24, 1.42, 0.044]} rotation={[0, 0, -0.35]} scale={1.35} />
        <MapleOrnament color={P.mustard} stem={P.woodDark} position={[0.29, 1.30, 0.042]} rotation={[0, 0, -0.75]} scale={1.05} />
      </group>
      {/* Rear wooden A-frame easel strictly behind back panel (verified via Matrix4 in tests: zero front penetration) */}
      {[-AUTUMN_MIRROR_SPEC.standLegCenter[0], AUTUMN_MIRROR_SPEC.standLegCenter[0]].map((x) => (
        <mesh
          key={x}
          position={[x, AUTUMN_MIRROR_SPEC.standLegCenter[1], AUTUMN_MIRROR_SPEC.standLegCenter[2]]}
          rotation={[AUTUMN_MIRROR_SPEC.standLegRotX, 0, 0]}
          castShadow
        >
          <cylinderGeometry args={[AUTUMN_MIRROR_SPEC.standLegRadius, AUTUMN_MIRROR_SPEC.standLegRadius, AUTUMN_MIRROR_SPEC.standLegHeight, 10]} />
          <Mat color={P.woodDark} rough={0.84} />
        </mesh>
      ))}
      {/* Rear hinge bar & lower stabilizer crossbar + floor skids */}
      <RBox p={[0, 0.96, -0.115]} s={[0.44, 0.038, 0.036]} c={P.woodDark} rad={0.01} r={0.84} />
      <RBox p={[0, 0.32, -0.22]} s={[0.42, 0.034, 0.034]} c={P.woodDark} rad={0.01} r={0.84} />
      {[-0.26, 0.26].map((x) => (
        <RBox key={x} p={[x, 0.025, -0.12]} s={[0.06, 0.048, 0.34]} c={P.wood} rad={0.014} r={0.84} />
      ))}
    </group>
  );
}

/* =========================================================
 * 13. VANITY (AutumnVanity) — footprint [1.3, 0.7], exact top y = 0.78m
 * Warm wood tabletop, cream drawers with acorn knobs, pumpkin-silhouette mirror & cosmetics
 * ========================================================= */
export function AutumnVanity() {
  return (
    <group>
      {/* 4 tapered rounded wood legs + side stretchers */}
      {([[-0.54, -0.24], [0.54, -0.24], [-0.54, 0.24], [0.54, 0.24]] as [number, number][]).map(([x, z], i) => (
        <mesh key={i} position={[x, 0.34, z]} castShadow>
          <cylinderGeometry args={[0.04, 0.028, 0.68, 14]} />
          <Mat color={P.wood} rough={0.82} />
        </mesh>
      ))}
      {[-0.54, 0.54].map((x) => (
        <RBox key={x} p={[x, 0.16, 0]} s={[0.036, 0.036, 0.46]} c={P.woodDark} rad={0.014} r={0.84} />
      ))}
      {/* Apron + 2 cream drawers with small acorn knobs */}
      <RBox p={[0, 0.65, 0]} s={[1.18, 0.16, 0.58]} c={P.wood} rad={0.024} r={0.84} />
      {[-0.29, 0.29].map((x) => (
        <group key={x} position={[x, 0.65, 0.298]}>
          <RBox p={[0, 0, 0]} s={[0.50, 0.115, 0.024]} c={P.cream} rad={0.012} r={0.9} />
          <AcornKnob position={[0, 0, 0.016]} scale={0.82} />
        </group>
      ))}
      {/* Rounded warm-wood tabletop (exact top y = 0.78m) */}
      <mesh geometry={getAutumnSlabGeo(1.26, 0.66, 0.06, 0.12)} position={[0, 0.75, 0]} castShadow receiveShadow>
        <Mat color={P.woodLight} rough={0.82} />
      </mesh>

      {/* Plump pumpkin-silhouette mirror in reserved rear zone [0, 0.78, -0.20] (solid back + rear supports) */}
      <group position={[0, 1.12, -0.20]}>
        {/* Multi-lobe plump pumpkin wooden frame (solid front & back) */}
        {([[-0.17, 0], [0, 0.02], [0.17, 0]] as [number, number][]).map(([ox, oy], i) => (
          <mesh key={i} position={[ox, oy, 0]} scale={[0.20, 0.27, 0.055]} castShadow receiveShadow>
            <sphereGeometry args={[1, 18, 14]} />
            <Mat color={P.orange} rough={0.86} />
          </mesh>
        ))}
        {/* Cute olive-green pumpkin stem at top of mirror */}
        <mesh position={[0, 0.30, 0]} rotation={[0.1, 0, -0.14]} castShadow>
          <cylinderGeometry args={[0.02, 0.03, 0.09, 8]} />
          <Mat color={P.oliveDeep} rough={0.88} />
        </mesh>
        {/* Cream inner rim & reflective mirror glass strictly on front (+z = 0.056, facing +z) */}
        <mesh position={[0, 0, 0.048]} rotation={[Math.PI / 2, 0, 0]} scale={[1.18, 1, 0.96]}>
          <cylinderGeometry args={[0.22, 0.22, 0.014, 24]} />
          <Mat color={P.cream} rough={0.9} />
        </mesh>
        <mesh position={[0, 0, 0.058]} scale={[1.16, 0.94, 1]}>
          <circleGeometry args={[0.20, 24]} />
          <meshStandardMaterial color={P.mirror} roughness={0.14} metalness={0.55} />
        </mesh>
        {/* Two sturdy wood support posts connecting mirror cleanly down to tabletop behind mirror */}
        {[-0.18, 0.18].map((x) => (
          <mesh key={x} position={[x, -0.22, -0.02]} castShadow>
            <cylinderGeometry args={[0.022, 0.024, 0.26, 10]} />
            <Mat color={P.woodDark} rough={0.84} />
          </mesh>
        ))}
      </group>

      {/* Mustard & terracotta cosmetic props seated cleanly on y = 0.78m */}
      <group position={[-0.44, 0.78, -0.04]}>
        <mesh position={[0, 0.045, 0]} castShadow><cylinderGeometry args={[0.042, 0.042, 0.09, 14]} /><Mat color={P.mustard} rough={0.78} /></mesh>
        <mesh position={[0, 0.105, 0]}><cylinderGeometry args={[0.024, 0.024, 0.032, 12]} /><Mat color={P.cream} rough={0.82} /></mesh>
      </group>
      <group position={[0.42, 0.78, -0.02]}>
        <mesh position={[0, 0.035, 0]} castShadow><cylinderGeometry args={[0.055, 0.052, 0.07, 16]} /><Mat color={P.terracotta} rough={0.82} /></mesh>
        <mesh position={[0, 0.075, 0]}><cylinderGeometry args={[0.056, 0.056, 0.016, 16]} /><Mat color={P.cream} rough={0.86} /></mesh>
      </group>
      <mesh position={[0.29, 0.815, 0.06]} castShadow>
        <cylinderGeometry args={[0.018, 0.018, 0.07, 10]} />
        <Mat color={P.brick} rough={0.8} />
      </mesh>
    </group>
  );
}

/* =========================================================
 * 14. INDOOR TREE (AutumnIndoorTree) — footprint [1.1, 1.1]
 * Mini indoor maple tree in woven rattan basket planter; cleanly separated foliage puffs (zero color blotching)
 * ========================================================= */
export function AutumnIndoorTree() {
  const rattanTex = getAutumnRattanTex();
  // Cleanly separated foliage clusters: each puff sits at its own distinct coordinate so differently-colored
  // domes never graze/blotch across each other's surfaces!
  const puffs: [number, number, number, number, string][] = [
    [0, 1.62, 0, 0.30, P.orange],
    [-0.28, 1.36, 0.10, 0.24, P.brick],
    [0.29, 1.38, -0.08, 0.25, P.mustard],
    [0.14, 1.24, 0.26, 0.22, P.terracotta],
    [-0.16, 1.26, -0.25, 0.22, P.mustard],
    [0.02, 1.88, -0.02, 0.21, P.terracotta],
  ];
  return (
    <group>
      {/* Round woven rattan basket planter + rim + recessed brown soil */}
      <mesh position={[0, 0.24, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.31, 0.24, 0.48, 24]} />
        <meshStandardMaterial color="#ffffff" {...(rattanTex ? { map: rattanTex } : { color: P.woodLight })} roughness={0.9} />
      </mesh>
      <mesh position={[0, 0.48, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.305, 0.024, 10, 26]} />
        <Mat color={P.wood} rough={0.86} />
      </mesh>
      <mesh position={[0, 0.455, 0]} receiveShadow>
        <cylinderGeometry args={[0.285, 0.28, 0.03, 22]} />
        <Mat color={P.soil} rough={0.96} />
      </mesh>

      {/* Natural brown trunk & forked branches terminating cleanly inside the foliage puffs */}
      <mesh position={[0, 0.94, 0]} castShadow>
        <cylinderGeometry args={[0.055, 0.09, 0.98, 14]} />
        <Mat color={P.woodDark} rough={0.9} />
      </mesh>
      <mesh position={[-0.14, 1.18, 0.05]} rotation={[0.12, 0, 0.56]} castShadow>
        <cylinderGeometry args={[0.028, 0.042, 0.38, 10]} />
        <Mat color={P.woodDark} rough={0.9} />
      </mesh>
      <mesh position={[0.15, 1.20, -0.04]} rotation={[-0.1, 0, -0.54]} castShadow>
        <cylinderGeometry args={[0.028, 0.042, 0.38, 10]} />
        <Mat color={P.woodDark} rough={0.9} />
      </mesh>

      {/* Plump autumn maple foliage puffs (red, orange, gold) */}
      {puffs.map(([x, y, z, r, col], i) => (
        <mesh key={i} position={[x, y, z]} scale={[1.08, 0.88, 1.08]} castShadow receiveShadow>
          <sphereGeometry args={[r, 20, 14]} />
          <Mat color={col} rough={0.9} />
        </mesh>
      ))}
    </group>
  );
}

/* =========================================================
 * 15. TV & TV STAND (AutumnTvStand) — footprint [1.8, 0.65], exact stand top y = 0.52m
 * Built from discrete boards for real recessed shelves (ZERO overlapping coplanar planes -> ZERO brown striping!)
 * ========================================================= */
export function AutumnTvStand() {
  const screenTex = getCabinSceneTex();
  return (
    <group>
      {/* 4 tapered rounded wood legs */}
      {([[-0.76, -0.22], [0.76, -0.22], [-0.76, 0.22], [0.76, 0.22]] as [number, number][]).map(([x, z], i) => (
        <mesh key={i} position={[x, 0.06, z]} castShadow>
          <cylinderGeometry args={[0.042, 0.032, 0.12, 14]} />
          <Mat color={P.woodDark} rough={0.84} />
        </mesh>
      ))}
      {/* Discrete cabinet boards: bottom, top (exact y = 0.52m), left/right walls, solid back, 2 dividers & middle shelf */}
      <RBox p={[0, 0.145, 0]} s={[1.72, 0.05, 0.58]} c={P.wood} rad={0.016} r={0.84} />
      <RBox p={[0, 0.495, 0]} s={[1.76, 0.05, 0.62]} c={P.woodLight} rad={0.018} r={0.82} />
      {[-0.82, 0.82].map((x) => (
        <RBox key={x} p={[x, 0.32, 0]} s={[0.06, 0.31, 0.56]} c={P.wood} rad={0.014} r={0.84} />
      ))}
      {/* Solid recessed back panel (never overlaps side/top/bottom faces) */}
      <RBox p={[0, 0.32, -0.265]} s={[1.60, 0.30, 0.036]} c={P.woodDark} rad={0.008} r={0.86} />
      {/* Two vertical inner dividers creating 3 real deep cubbies */}
      {[-0.32, 0.32].map((x) => (
        <RBox key={x} p={[x, 0.32, 0.01]} s={[0.045, 0.30, 0.51]} c={P.woodDark} rad={0.01} r={0.84} />
      ))}
      {/* Center open shelf inside middle cubby */}
      <RBox p={[0, 0.32, 0.01]} s={[0.58, 0.036, 0.48]} c={P.woodLight} rad={0.01} r={0.84} />
      {/* Cute side cabinet doors on left & right cubbies (cleanly proud on +z, zero Z-fighting) */}
      {[-0.57, 0.57].map((x, idx) => (
        <group key={x} position={[x, 0.32, 0.275]}>
          <RBox p={[0, 0, 0]} s={[0.42, 0.27, 0.024]} c={P.creamSoft} rad={0.012} r={0.88} />
          <AcornKnob position={[idx === 0 ? 0.14 : -0.14, 0, 0.014]} scale={0.78} />
        </group>
      ))}

      {/* Rounded terracotta retro TV seated cleanly on y = 0.52m */}
      <group position={[0, 0.52, -0.02]}>
        {/* Little TV feet */}
        {[-0.34, 0.34].map((x) => (
          <mesh key={x} position={[x, 0.02, 0]} castShadow>
            <cylinderGeometry args={[0.036, 0.032, 0.04, 12]} />
            <Mat color={P.woodDark} rough={0.84} />
          </mesh>
        ))}
        {/* Rounded terracotta TV cabinet (finished 360°) */}
        <RBox p={[0, 0.36, 0]} s={[0.96, 0.66, 0.34]} c={P.terracotta} rad={0.075} r={0.86} />
        {/* Cream front screen bezel cleanly proud of cabinet */}
        <RBox p={[-0.07, 0.36, 0.168]} s={[0.66, 0.50, 0.026]} c={P.cream} rad={0.04} r={0.88} />
        {/* Warm autumn landscape TV screen cleanly in front of bezel */}
        <mesh position={[-0.07, 0.36, 0.184]}>
          <planeGeometry args={[0.57, 0.42]} />
          <meshStandardMaterial color="#ffffff" {...(screenTex ? { map: screenTex } : { color: P.mustard })} roughness={0.45} />
        </mesh>
        {/* Retro cream rotary dials & speaker grille on right side */}
        {[0.46, 0.34].map((ky, i) => (
          <mesh key={i} position={[0.35, ky, 0.178]} rotation={[Math.PI / 2, 0, 0]} castShadow>
            <cylinderGeometry args={[0.042, 0.046, 0.028, 16]} />
            <Mat color={P.cream} rough={0.84} />
          </mesh>
        ))}
        {[0.24, 0.20, 0.16].map((sy, i) => (
          <RBox key={i} p={[0.35, sy, 0.172]} s={[0.10, 0.014, 0.012]} c={P.woodDark} rad={0.005} r={0.86} />
        ))}
        {/* Cute V-shaped retro rabbit-ear antenna on top */}
        <mesh position={[0, 0.70, -0.02]} castShadow>
          <sphereGeometry args={[0.038, 12, 10]} />
          <Mat color={P.woodDark} rough={0.82} />
        </mesh>
        {([-0.42, 0.42] as const).map((rz, i) => (
          <group key={i} position={[0, 0.71, -0.02]} rotation={[0, 0, rz]}>
            <mesh position={[0, 0.14, 0]} castShadow>
              <cylinderGeometry args={[0.007, 0.009, 0.28, 8]} />
              <Mat color={P.brass} rough={0.5} />
            </mesh>
            <mesh position={[0, 0.28, 0]}>
              <sphereGeometry args={[0.016, 8, 8]} />
              <Mat color={P.cream} rough={0.8} />
            </mesh>
          </group>
        ))}
      </group>
    </group>
  );
}

/* =========================================================
 * 16. CUSHION (AutumnCushion) — footprint [0.42, 0.42], kind "cushion", snaps to bed & sofa
 * Stage 7-3-1: V-knit texture removed; soft matte solid orange fabric lets the 8 ribbed pumpkin lobes shine
 * naturally (shared getKnitDuvetTex in autumnFurniture.tsx remains completely untouched for AutumnBed).
 * ========================================================= */
export function AutumnCushion() {
  return (
    <group position={[0, 0.115, 0]}>
      {/* 8 overlapping rounded matte pumpkin-orange fabric lobes */}
      {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
        const a = (i * Math.PI) / 4;
        return (
          <mesh key={i} position={[Math.cos(a) * 0.058, 0, Math.sin(a) * 0.058]} scale={[0.125, 0.115, 0.125]} castShadow receiveShadow>
            <sphereGeometry args={[1, 16, 12]} />
            <Mat color={i % 2 === 0 ? "#D68246" : "#CE7A40"} rough={0.94} />
          </mesh>
        );
      })}
      {/* Soft cream button tuft & tiny curved green-brown stem at center top */}
      <mesh position={[0, 0.105, 0]} scale={[1, 0.5, 1]}>
        <sphereGeometry args={[0.032, 12, 8]} />
        <Mat color={P.cream} rough={0.92} />
      </mesh>
      <mesh position={[0, 0.14, 0]} rotation={[0.18, 0, -0.14]} castShadow>
        <cylinderGeometry args={[0.011, 0.017, 0.056, 8]} />
        <Mat color={P.oliveDeep} rough={0.9} />
      </mesh>
    </group>
  );
}
