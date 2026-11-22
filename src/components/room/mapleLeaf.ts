/**
 * Unified miniature maple leaf design (Stage 7-1-1), shared by the wallpaper canvas, the 3D leaf texture
 * (fallen / falling / pile leaves) and the 3D door & clock ornament.
 * Pure geometry data + canvas helpers: no three.js import, safe during SSR.
 *
 * Unit space: y up, tip at (0, 1), stem base near (0, -0.42). 7 lobes (top + 3 per side), soft rounded edges.
 */
export type Pt = [number, number];

const HALF: Pt[] = [
  [0.15, 0.64], [0.5, 0.84], [0.36, 0.46], [0.96, 0.38], [0.54, 0.16], [0.74, -0.16], [0.22, -0.2],
];

/** Number of leaf lobes (top lobe + 3 on each side). */
export const MAPLE_LOBES = 7;

/** Full closed outline (clockwise from the top tip). Smoothed through quadratic mid-point curves when traced. */
export const MAPLE_OUTLINE: Pt[] = [
  [0, 1],
  ...HALF,
  [0, -0.42],
  ...HALF.slice().reverse().map(([x, y]): Pt => [-x, y]),
];

/** Central vein + branch veins as [x1, y1, x2, y2] segments. */
export const MAPLE_VEINS: [number, number, number, number][] = [
  [0, -0.4, 0, 0.9],
  [0, 0.1, 0.4, 0.72], [0, 0.0, 0.8, 0.36], [0, -0.1, 0.6, -0.12],
  [0, 0.1, -0.4, 0.72], [0, 0.0, -0.8, 0.36], [0, -0.1, -0.6, -0.12],
];

/** Short leaf stem [x1, y1, x2, y2]. */
export const MAPLE_STEM: [number, number, number, number] = [0, -0.4, 0, -0.72];

interface PathLike {
  moveTo(x: number, y: number): unknown;
  quadraticCurveTo(cx: number, cy: number, x: number, y: number): unknown;
  closePath(): unknown;
}

/** Traces the soft maple outline onto a Canvas2D path or THREE.Shape. `flipY` is true for canvas (y down). */
export function traceMapleOutline(p: PathLike, size: number, flipY: boolean): void {
  const k = flipY ? -1 : 1;
  const pts = MAPLE_OUTLINE.map(([x, y]): Pt => [x * size, y * size * k]);
  const mid = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const n = pts.length;
  const s = mid(pts[n - 1]!, pts[0]!);
  p.moveTo(s[0], s[1]);
  for (let i = 0; i < n; i++) {
    const a = pts[i]!;
    const m = mid(a, pts[(i + 1) % n]!);
    p.quadraticCurveTo(a[0], a[1], m[0], m[1]);
  }
  p.closePath();
}

export interface MapleLeafStyle {
  fill: string;
  vein: string;
  stem: string;
}

/** Draws one maple leaf centred on its origin at (x, y); `size` = px per unit, `rot` = radians (0 = tip up). */
export function drawMapleLeaf(c: CanvasRenderingContext2D, x: number, y: number, size: number, rot: number, style: MapleLeafStyle): void {
  c.save();
  c.translate(x, y);
  c.rotate(rot);
  c.lineCap = "round";
  c.lineJoin = "round";
  // stem first so the leaf body overlaps its base
  c.strokeStyle = style.stem;
  c.lineWidth = Math.max(0.9, size * 0.07);
  c.beginPath();
  c.moveTo(MAPLE_STEM[0] * size, -MAPLE_STEM[1] * size);
  c.lineTo(MAPLE_STEM[2] * size, -MAPLE_STEM[3] * size);
  c.stroke();
  c.fillStyle = style.fill;
  c.beginPath();
  traceMapleOutline(c, size, true);
  c.fill();
  c.strokeStyle = style.vein;
  c.lineWidth = Math.max(0.6, size * 0.035);
  c.beginPath();
  for (const [x1, y1, x2, y2] of MAPLE_VEINS) {
    c.moveTo(x1 * size, -y1 * size);
    c.lineTo(x2 * size, -y2 * size);
  }
  c.stroke();
  c.restore();
}
