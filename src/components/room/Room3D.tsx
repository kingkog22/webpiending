import { Canvas, useFrame, type ThreeEvent } from "@react-three/fiber";
import { ContactShadows, Environment, Lightformer, OrbitControls, Sparkles } from "@react-three/drei";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { furnitureById } from "@/lib/catalog";
import { findPath } from "@/lib/pathing";
import { ThemeBackdrop } from "./ThemeBackdrop";
import { drawMapleLeaf } from "./mapleLeaf";
import { getThemeRoomShell, type ThemeClockLook, type ThemeDoorLook } from "./themeSystem";
import {
  arePlacementsEqual,
  clonePlacements,
  DEFAULT_BOUNDS,
  isMovablePlacement,
  movePlacement,
  placeCushionOn,
  type RoomBounds,
} from "@/lib/placement";
import type { Member, Placement } from "@/lib/store";
import { Character, Clock, Door, FurnitureModel } from "./Models";
import type { CharacterLook, CharacterPose } from "./Character";
import { BASE_DEFAULT_LOOK, sanitizeLook } from "@/lib/character";
import { resolveSharedFurnitureModel } from "@/lib/furnitureModel";
import { useMyLook, useStore } from "@/lib/store";

export interface RoomColors {
  /** theme id (basic/witch/princess/christmas) or a room-color id; picks the visual style */
  id?: string;
  wall: string;
  wall2: string;
  floor: string;
  /** basic-room wall/floor color preset id (kept separate from the theme id) */
  roomColorId?: string | undefined;
}

/** Room shell palettes. basic/witch are source B's PALETTE values; princess/christmas follow the same system. */
interface Palette { wall: string; wall2: string; floor: string; trim: string; bg: string; light: string }
interface RoomStyle {
  p: Palette;
  dark: boolean;
  floor: "plank" | "tile" | "sand";
  motif: string;
  motifColor: string;
  sparkle?: { color: string; size: number; speed: number };
  candles?: boolean;
  /** optional per-theme extras (spring / summer / autumn etc.); undefined = original look */
  blossomWall?: boolean;
  summerWall?: boolean;
  autumnWall?: boolean;
  winterWall?: boolean;
  /** true = no wall motif at all (basic personal room) */
  plainWall?: boolean;
  ambientIntensity?: number;
  directionalIntensity?: number;
  ambientColor?: string;
  lightOffset?: [number, number, number];
  shadowRadius?: number;
  door?: ThemeDoorLook;
  clock?: ThemeClockLook;
}
function shellStyle(id: string): RoomStyle {
  const sh = getThemeRoomShell(id);
  return {
    p: { wall: sh.wall, wall2: sh.wall2, floor: sh.floor, trim: sh.trim, bg: sh.bg, light: sh.light },
    dark: sh.dark,
    floor: sh.floorPattern,
    motif: sh.motif,
    motifColor: sh.motifColor,
    ...(sh.sparkle ? { sparkle: sh.sparkle } : {}),
    ...(sh.candles ? { candles: true } : {}),
    ...(sh.wallPattern === "blossom" ? { blossomWall: true } : {}),
    ...(sh.wallPattern === "summer" ? { summerWall: true } : {}),
    ...(sh.wallPattern === "autumn" ? { autumnWall: true } : {}),
    ...(sh.wallPattern === "winter" ? { winterWall: true } : {}),
    ...(sh.wallPattern === "plain" ? { plainWall: true } : {}),
    ambientIntensity: sh.ambientIntensity,
    directionalIntensity: sh.directionalIntensity,
    ...(sh.ambientColor ? { ambientColor: sh.ambientColor } : {}),
    ...(sh.lightOffset ? { lightOffset: sh.lightOffset } : {}),
    ...(sh.shadowRadius ? { shadowRadius: sh.shadowRadius } : {}),
    ...(sh.door ? { door: sh.door } : {}),
    ...(sh.clock ? { clock: sh.clock } : {}),
  };
}
const THEME_STYLES: Record<string, RoomStyle> = {
  basic: shellStyle("basic"),
  spring: shellStyle("spring"),
  summer: shellStyle("summer"),
  autumn: shellStyle("autumn"),
  winter: shellStyle("winter"),
  witch: { p: { wall: "#3b3350", wall2: "#2f2942", floor: "#4b4a50", trim: "#7cc9a0", bg: "#1d1a28", light: "#c8b8ff" }, dark: true, floor: "tile", motif: "☾", motifColor: "rgba(255,230,150,0.35)", sparkle: { color: "#9ef0c0", size: 3, speed: 0.3 }, candles: true },
  princess: { p: { wall: "#f9dce6", wall2: "#f2c9d7", floor: "#e3b994", trim: "#fff7fa", bg: "#fff1f5", light: "#ffe8f0" }, dark: false, floor: "plank", motif: "♥", motifColor: "rgba(255,255,255,0.45)", sparkle: { color: "#ffd1e3", size: 2.5, speed: 0.25 } },
  christmas: { p: { wall: "#dfece2", wall2: "#cde0d2", floor: "#b8875c", trim: "#fff8ef", bg: "#f1f6ef", light: "#ffe9c9" }, dark: false, floor: "plank", motif: "❄", motifColor: "rgba(255,255,255,0.6)" },
};
/** Theme ids get their full style; custom wall/floor colors keep the user's colors on B's basic look. */
/**
 * Determines whether the back wall should render as a clean solid color without repeating text motifs.
 * Both personal basic rooms and shared rooms use a plain solid wall; seasonal/legacy themes keep their motifs.
 */
export function shouldUsePlainWall(st: Pick<RoomStyle, "plainWall">): boolean {
  return !!st.plainWall;
}

export function roomStyle(c: RoomColors): RoomStyle {
  const t = c.id && c.id !== "basic" ? THEME_STYLES[c.id] : undefined;
  if (t) return t;
  const b = THEME_STYLES["basic"]!;
  // basic theme keeps id "basic"; its (optional) custom wall/floor colors are applied on top.
  const custom = c.id === "basic" ? !!c.roomColorId : true;
  if (!custom) return b;
  return { ...b, p: { ...b.p, wall: c.wall, wall2: c.wall2, floor: c.floor } };
}

/**
 * Resolves every lighting & environment parameter explicitly with concrete defaults
 * so switching from a seasonal theme back to basic never leaves stale R3F light props.
 */
export function resolveRoomLighting(st: RoomStyle) {
  return {
    bg: st.p.bg,
    ambientIntensity: st.ambientIntensity ?? (st.dark ? 0.45 : 0.6),
    ambientColor: st.ambientColor ?? "#ffffff",
    directionalIntensity: st.directionalIntensity ?? (st.dark ? 1 : 1.6),
    directionalColor: st.p.light,
    lightOffset: st.lightOffset ?? ([5, 9, 6] as [number, number, number]),
    shadowRadius: st.shadowRadius ?? 1,
    envLightColor: st.p.light,
  };
}

/**
 * Memoized IBL Environment isolated per theme light color.
 * - `memo` prevents parent re-renders (modal open, hover, room color edits) from recreating `children`
 *   and re-triggering drei's `useLayoutEffect` cubemap capture.
 * - `frames={2}` guarantees the cubemap is captured in `useFrame` AFTER portal `<Lightformer>`s mount,
 *   preventing a dark/empty IBL cubemap after theme switching.
 */
const RoomEnvironment = memo(function RoomEnvironment({ lightColor }: { lightColor: string }) {
  return (
    <Environment resolution={64} frames={2}>
      <Lightformer intensity={1.5} position={[0, 5, 0]} scale={[10, 10, 1]} rotation-x={Math.PI / 2} color={lightColor} />
      <Lightformer intensity={0.8} position={[5, 2, 5]} scale={[10, 2, 1]} color="#ffffff" />
    </Environment>
  );
});

/** Small five-petal cherry blossoms scattered on a soft cream→pink gradient (tile-safe: drawn with wrapped offsets). */
function drawBlossomWall(c: CanvasRenderingContext2D, top: string, bottom: string, blossom: string, seed: number) {
  const g = c.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, top); g.addColorStop(1, bottom);
  c.fillStyle = g; c.fillRect(0, 0, 256, 256);
  c.fillStyle = blossom;
  const flower = (x: number, y: number, r: number, rot: number) => {
    for (let k = 0; k < 5; k++) {
      const a = rot + (k * Math.PI * 2) / 5;
      c.beginPath();
      c.ellipse(x + Math.cos(a) * r, y + Math.sin(a) * r, r * 0.8, r * 0.55, a, 0, Math.PI * 2);
      c.fill();
    }
  };
  for (let i = 0; i < 12; i++) {
    const fx = ((i * 97 + seed * 41) % 256);
    const fy = ((i * 61 + seed * 29 + (i % 3) * 37) % 256);
    const r = 3 + ((i + seed) % 3);
    const rot = (i * 1.3 + seed) % 6.28;
    for (const ox of [-256, 0, 256]) for (const oy of [-256, 0, 256]) flower(fx + ox, fy + oy, r, rot);
  }
}

/** Subtle tile-safe seaside pattern (scallop shells, spiral conch shells, starfish, droplets) on pastel sky-blue wall for summer. */
function drawSummerWall(c: CanvasRenderingContext2D, top: string, bottom: string, seed: number) {
  const g = c.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, top); g.addColorStop(1, bottom);
  c.fillStyle = g; c.fillRect(0, 0, 256, 256);

  // Scallop shell with scalloped top lobes, bottom hinge ears, and radial ribs
  const scallop = (x: number, y: number, r: number, rot: number) => {
    c.save(); c.translate(x, y); c.rotate(rot);
    c.fillStyle = "rgba(255,250,240,0.68)";
    c.strokeStyle = "rgba(116,184,200,0.44)";
    c.lineWidth = 1.05;
    // Hinge base ears
    c.beginPath();
    c.ellipse(0, r * 0.52, r * 0.44, r * 0.16, 0, 0, Math.PI * 2);
    c.fill();
    // Main ribbed fan body with 5 scalloped lobes along upper rim
    c.beginPath();
    c.moveTo(-r * 0.34, r * 0.48);
    const lobes = 5;
    const startA = -Math.PI * 0.88;
    const endA = -Math.PI * 0.12;
    for (let k = 0; k < lobes; k++) {
      const a0 = startA + ((endA - startA) * k) / lobes;
      const a1 = startA + ((endA - startA) * (k + 1)) / lobes;
      const am = (a0 + a1) * 0.5;
      const x1 = Math.cos(a1) * r;
      const y1 = r * 0.36 + Math.sin(a1) * r;
      const cxp = Math.cos(am) * (r * 1.2);
      const cyp = r * 0.36 + Math.sin(am) * (r * 1.2);
      if (k === 0) c.lineTo(Math.cos(a0) * r, r * 0.36 + Math.sin(a0) * r);
      c.quadraticCurveTo(cxp, cyp, x1, y1);
    }
    c.lineTo(r * 0.34, r * 0.48);
    c.closePath();
    c.fill();
    c.stroke();
    // Radial ribs from bottom hinge to upper rim
    c.beginPath();
    for (let k = 1; k < lobes; k++) {
      const a = startA + ((endA - startA) * k) / lobes;
      c.moveTo(0, r * 0.46);
      c.lineTo(Math.cos(a) * (r * 0.94), r * 0.36 + Math.sin(a) * (r * 0.94));
    }
    c.stroke();
    c.restore();
  };

  // Spiral conch shell (3 stacked tapered whorls + pointed spire)
  const conch = (x: number, y: number, r: number, rot: number) => {
    c.save(); c.translate(x, y); c.rotate(rot);
    c.fillStyle = "rgba(255,247,234,0.66)";
    c.strokeStyle = "rgba(121,192,202,0.44)";
    c.lineWidth = 1.0;
    const whorls: [number, number, number, number][] = [
      [0, r * 0.34, r * 0.62, r * 0.34],
      [0, -r * 0.04, r * 0.48, r * 0.27],
      [0, -r * 0.36, r * 0.32, r * 0.2],
    ];
    for (const [wx, wy, rx, ry] of whorls) {
      c.beginPath();
      c.ellipse(wx, wy, rx, ry, -0.18, 0, Math.PI * 2);
      c.fill();
      c.stroke();
    }
    // Pointed spire tip
    c.beginPath();
    c.moveTo(-r * 0.18, -r * 0.46);
    c.quadraticCurveTo(0, -r * 0.98, r * 0.18, -r * 0.46);
    c.closePath();
    c.fill();
    c.stroke();
    c.restore();
  };

  const starfish = (x: number, y: number, r: number, rot: number) => {
    c.save(); c.translate(x, y); c.rotate(rot);
    c.fillStyle = "rgba(121,207,207,0.38)";
    c.beginPath();
    for (let k = 0; k < 10; k++) {
      const a = (k * Math.PI) / 5 - Math.PI / 2;
      const rad = k % 2 === 0 ? r : r * 0.44;
      if (k === 0) c.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
      else c.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
    }
    c.closePath(); c.fill(); c.restore();
  };

  const droplet = (x: number, y: number, r: number) => {
    c.fillStyle = "rgba(255,255,255,0.48)";
    c.beginPath();
    c.moveTo(x, y - r * 1.25);
    c.quadraticCurveTo(x + r * 0.85, y + r * 0.25, x, y + r * 0.85);
    c.quadraticCurveTo(x - r * 0.85, y + r * 0.25, x, y - r * 1.25);
    c.fill();
  };

  for (let i = 0; i < 12; i++) {
    const fx = (i * 85 + seed * 37) % 256;
    const fy = (i * 63 + seed * 29 + (i % 3) * 31) % 256;
    const rot = ((i * 0.85 + seed) % 0.9) - 0.45;
    for (const ox of [-256, 0, 256]) for (const oy of [-256, 0, 256]) {
      const kind = i % 4;
      if (kind === 0) scallop(fx + ox, fy + oy, 11, rot);
      else if (kind === 1) conch(fx + ox, fy + oy, 10.5, rot);
      else if (kind === 2) starfish(fx + ox, fy + oy, 7.6, rot);
      else droplet(fx + ox, fy + oy, 4.4);
    }
  }
}

/** Soft, fine-grained cream-beige sand texture with gentle wind ripples (tile-safe CanvasTexture, zero 3D grains). */
function drawSandFloor(c: CanvasRenderingContext2D, base: string) {
  c.fillStyle = base;
  c.fillRect(0, 0, 256, 256);

  // Gentle wind-sculpted sinusoidal ripples (tileable along X and Y)
  for (let row = 0; row < 6; row++) {
    const baseY = (row + 0.5) * (256 / 6);
    c.beginPath();
    for (let x = 0; x <= 256; x += 8) {
      const y = baseY + Math.sin((x / 256) * Math.PI * 2 + row * 1.1) * 7.5;
      if (x === 0) c.moveTo(x, y); else c.lineTo(x, y);
    }
    c.strokeStyle = "rgba(255,251,242,0.44)";
    c.lineWidth = 7;
    c.stroke();

    c.beginPath();
    for (let x = 0; x <= 256; x += 8) {
      const y = baseY + 5.5 + Math.sin((x / 256) * Math.PI * 2 + row * 1.1) * 7.5;
      if (x === 0) c.moveTo(x, y); else c.lineTo(x, y);
    }
    c.strokeStyle = "rgba(198,169,129,0.16)";
    c.lineWidth = 4.5;
    c.stroke();
  }

  // Fine soft sand grains (deterministic pseudo-random speckles, no harsh noise)
  let s = 1337;
  const rand = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
  for (let i = 0; i < 650; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const r = 0.7 + rand() * 0.9;
    c.fillStyle = i % 2 === 0 ? "rgba(255,252,244,0.36)" : "rgba(196,166,126,0.22)";
    c.fillRect(x, y, r, r);
  }
}

/** Subtle tile-safe autumn wallpaper (orange/gold/brick maple leaves & cute acorns) on warm cream-beige. */
function drawAutumnWall(c: CanvasRenderingContext2D, top: string, bottom: string, seed: number) {
  const g = c.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, top); g.addColorStop(1, bottom);
  c.fillStyle = g; c.fillRect(0, 0, 256, 256);

  // Unified 7-lobe maple leaf (soft edges, small stem, subtle centre & branch veins) shared with the 3D leaves
  const maple = (x: number, y: number, r: number, rot: number, col: string) =>
    drawMapleLeaf(c, x, y, r * 1.1, rot, { fill: col, vein: "rgba(140,72,46,0.4)", stem: "rgba(172,121,85,0.55)" });

  const acorn = (x: number, y: number, r: number, rot: number) => {
    c.save(); c.translate(x, y); c.rotate(rot);
    // Warm honey nut body
    c.fillStyle = "rgba(222,175,116,0.52)";
    c.beginPath();
    c.ellipse(0, r * 0.18, r * 0.56, r * 0.66, 0, 0, Math.PI * 2);
    c.fill();
    // Textured brown cap
    c.fillStyle = "rgba(172,121,85,0.55)";
    c.beginPath();
    c.ellipse(0, -r * 0.28, r * 0.68, r * 0.34, 0, Math.PI, Math.PI * 2);
    c.closePath();
    c.fill();
    // Tiny top stem
    c.strokeStyle = "rgba(145,98,66,0.55)";
    c.lineWidth = 1.4;
    c.beginPath(); c.moveTo(0, -r * 0.6); c.lineTo(0, -r * 0.95); c.stroke();
    c.restore();
  };

  const leafColors = [
    "rgba(217,139,80,0.46)",  // maple orange
    "rgba(235,186,98,0.48)",  // pumpkin gold
    "rgba(184,109,85,0.42)",  // brick red
  ];
  // Generous spacing (10 motifs per tile) so wallpaper stays cozy and uncluttered
  for (let i = 0; i < 10; i++) {
    const fx = (i * 93 + seed * 43) % 256;
    const fy = (i * 71 + seed * 31 + (i % 3) * 29) % 256;
    const rot = ((i * 1.1 + seed) % 1.0) - 0.5;
    for (const ox of [-256, 0, 256]) for (const oy of [-256, 0, 256]) {
      if (i % 4 === 3) acorn(fx + ox, fy + oy, 7.2, rot);
      else maple(fx + ox, fy + oy, 8.6, rot, leafColors[i % leafColors.length]!);
    }
  }
}

/** Delicate tile-safe winter wallpaper (varied white 6-branch snowflakes & soft dots) on ice-blue gradient. */
function drawWinterWall(c: CanvasRenderingContext2D, top: string, bottom: string, seed: number) {
  const g = c.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, top); g.addColorStop(1, bottom);
  c.fillStyle = g; c.fillRect(0, 0, 256, 256);

  const drawFlake = (x: number, y: number, r: number, rot: number, alpha: number, detailed: boolean) => {
    c.save();
    c.translate(x, y);
    c.rotate(rot);
    c.strokeStyle = `rgba(255,255,255,${alpha})`;
    c.fillStyle = `rgba(255,255,255,${alpha})`;
    c.lineCap = "round";
    c.lineWidth = Math.max(1.1, r * 0.13);
    for (let k = 0; k < 6; k++) {
      c.save();
      c.rotate((k * Math.PI) / 3);
      c.beginPath();
      c.moveTo(0, 0);
      c.lineTo(0, -r);
      c.stroke();
      if (detailed) {
        const b1 = r * 0.54;
        const t1 = r * 0.30;
        c.beginPath();
        c.moveTo(-t1 * 0.65, -b1 - t1 * 0.55);
        c.lineTo(0, -b1);
        c.lineTo(t1 * 0.65, -b1 - t1 * 0.55);
        c.stroke();
      }
      c.restore();
    }
    c.beginPath();
    c.arc(0, 0, r * 0.18, 0, Math.PI * 2);
    c.fill();
    c.restore();
  };

  // Generous spacing (9 snowflakes + 7 tiny snow dots per tile) so wallpaper stays calm and uncluttered
  const radii = [10.2, 7.6, 8.8, 6.4, 9.5, 7.2, 8.2, 6.8, 9.0];
  for (let i = 0; i < 9; i++) {
    const fx = (i * 89 + seed * 47) % 256;
    const fy = (i * 73 + seed * 29 + (i % 3) * 31) % 256;
    const r = radii[i % radii.length]!;
    const rot = ((i * 0.41 + seed * 0.23) % 1.0) * (Math.PI / 3);
    const alpha = 0.52 + (i % 3) * 0.11;
    for (const ox of [-256, 0, 256]) for (const oy of [-256, 0, 256]) {
      drawFlake(fx + ox, fy + oy, r, rot, alpha, r >= 7.5);
    }
  }
  // Tiny delicate snow specks between flakes
  for (let i = 0; i < 7; i++) {
    const dx = (i * 107 + seed * 61 + 37) % 256;
    const dy = (i * 83 + seed * 41 + 19) % 256;
    const rad = 1.4 + (i % 3) * 0.55;
    c.fillStyle = "rgba(255,255,255,0.46)";
    for (const ox of [-256, 0, 256]) for (const oy of [-256, 0, 256]) {
      c.beginPath();
      c.arc(dx + ox, dy + oy, rad, 0, Math.PI * 2);
      c.fill();
    }
  }
}

function useCanvasTex(draw: (c: CanvasRenderingContext2D) => void, deps: unknown[]) {
  const tex = useMemo(() => {
    const cv = document.createElement("canvas");
    cv.width = cv.height = 256;
    const ctx = cv.getContext("2d");
    if (ctx) draw(ctx);
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => () => tex.dispose(), [tex]);
  return tex;
}

export interface SelectedFurnitureScreenPos {
  uid: string;
  /** Horizontal center of the selected furniture in viewport pixels */
  x: number;
  /** Bottom anchor of the selected furniture in viewport pixels */
  bottomY: number;
  /** Top anchor of the selected furniture in viewport pixels */
  topY: number;
  /** Canvas viewport width in pixels */
  viewportW: number;
  /** Canvas viewport height in pixels */
  viewportH: number;
  /** True while the user is actively dragging a furniture piece */
  dragging: boolean;
}

export interface MemberMotion {
  x: number;
  y?: number | undefined;
  z: number;
  rot?: number | undefined;
  rotationY?: number | undefined;
  pose?: CharacterPose | undefined;
  activity?: "idle" | "walk" | "sit" | "ride" | "jump" | undefined;
  seatUid?: string | null | undefined;
  furnitureId?: string | null | undefined;
  seatIndex?: number | null | undefined;
}

export interface Room3DProps {
  colors: RoomColors;
  placements: Placement[];
  editable?: boolean;
  selected?: string | null;
  /** UID of a newly installing furniture item being actively positioned by the user */
  placingUid?: string | null | undefined;
  onSelect?: (uid: string | null) => void;
  onPlacementsChange?: (p: Placement[]) => void;
  /** Records the pre-change placement snapshot once per atomic user action (e.g. start of a drag gesture). */
  onRecordUndo?: ((snapshot: Placement[]) => void) | undefined;
  /** Emits the 2D screen projection of the currently selected furniture for positioning the floating action popup. */
  onSelectedScreenPos?: ((pos: SelectedFurnitureScreenPos | null) => void) | undefined;
  onDiaryClick?: () => void;
  onDoorClick?: () => void;
  showCharacter?: boolean;
  members?: Member[];
  myId?: string;
  hostId?: string;
  onMemberMove?: (id: string, x: number, z: number, motion?: MemberMotion) => void;
  onSeatBusy?: (furnitureId: string, occupierName?: string) => void;
  height?: number | string;
  /** Floor rectangle; default = original 6x6 room. */
  bounds?: RoomBounds;
}

const WALK_SPEED = 1.5; // units / s
const TURN = 12;
/**
 * Furniture the character can use. `fronts`: local standing spots (first reachable wins),
 * `seat`: local spot of the feet while seated/lying. `lie` items are climbed onto at height `y`.
 */
interface SeatDef {
  fronts: [number, number][];
  seat: [number, number];
  /** Multiple seat slots on the same furniture piece (e.g. left/center/right on sofa). */
  seats?: [number, number][];
  /** Optional per-seat yaw offset relative to furniture rotation (e.g. facing inward around kotatsu or toward piano keys). */
  seatRots?: number[];
  pose: "sit" | "lie";
  y?: number;
  singleUser?: boolean;
  effect?: "bounce" | "rock" | "play";
  activity?: "sit" | "ride" | "jump";
}
const BED: SeatDef = { fronts: [[1.1, 0.3], [-1.1, 0.3], [0, 1.65]], seat: [0, 0.3], pose: "lie", y: 0.6, activity: "sit" };
const SEATS: Record<string, SeatDef> = {
  sofa: {
    fronts: [[0, 0.85], [-0.55, 0.85], [0.55, 0.85]],
    seat: [0, 0.02],
    seats: [[0, 0.02], [-0.52, 0.02], [0.52, 0.02]],
    pose: "sit",
    y: 0,
    activity: "sit",
  },
  chair: { fronts: [[0.62, 0.05], [-0.62, 0.05], [0, -0.62]], seat: [0, -0.04], pose: "sit", y: 0, activity: "sit" },
  bed: BED,
  canopy: BED,
  trampoline: {
    fronts: [[0, 1.0], [1.0, 0], [-1.0, 0]],
    seat: [0, 0],
    seats: [[0, 0], [-0.28, 0.18], [0.28, -0.18], [-0.28, -0.18]],
    pose: "sit",
    y: 0.28,
    effect: "bounce",
    activity: "jump",
  },
  ballpit: {
    fronts: [[0, 1.15], [1.15, 0], [-1.15, 0]],
    seat: [0, 0],
    seats: [[0, 0], [-0.36, -0.25], [0.36, 0.25], [-0.32, 0.28]],
    pose: "sit",
    y: 0.08,
    effect: "play",
    activity: "sit",
  },
  swing: { fronts: [[0, 0.85], [0, -0.85]], seat: [0, 0], pose: "sit", y: 0.35, singleUser: true, effect: "rock", activity: "ride" },
  rockinghorse: { fronts: [[0, 0.65], [0, -0.65]], seat: [0, 0], pose: "sit", y: 0.38, singleUser: true, effect: "rock", activity: "ride" },
  kotatsu: {
    fronts: [[0, 1.05], [0, -1.05], [-1.05, 0], [1.05, 0]],
    seat: [0, 0.68],
    seats: [[0, 0.68], [0, -0.68], [-0.68, 0], [0.68, 0]],
    seatRots: [Math.PI, 0, Math.PI / 2, -Math.PI / 2],
    pose: "sit",
    y: 0.04,
    activity: "sit",
  },
  minipiano: {
    fronts: [[0, 0.82], [-0.58, 0.36], [0.58, 0.36]],
    seat: [0, 0.36],
    seats: [[0, 0.36]],
    seatRots: [Math.PI],
    pose: "sit",
    y: 0.02,
    singleUser: true,
    activity: "sit",
  },
  bunnybeanbag: {
    fronts: [[0, 0.78], [-0.72, 0.18], [0.72, 0.18]],
    seat: [0, 0.12],
    pose: "sit",
    y: 0.08,
    singleUser: true,
    activity: "sit",
  },
  bearbeanbag: {
    fronts: [[0, 0.78], [-0.72, 0.18], [0.72, 0.18]],
    seat: [0, 0.12],
    pose: "sit",
    y: 0.08,
    singleUser: true,
    activity: "sit",
  },
  leafchair: {
    fronts: [[0, 0.78], [-0.72, 0.15], [0.72, 0.15]],
    seat: [0, 0.06],
    pose: "sit",
    y: 0.04,
    singleUser: true,
    activity: "sit",
  },
};
const CLIMB = 0.7; // s, bed climb up / down

type Cmd = { n: number; kind: "go"; x: number; z: number } | { n: number; kind: "sit"; uid: string } | { n: number; kind: "stop" };

const local = (p: Placement, [ox, oz]: [number, number]): [number, number] => [
  p.x + ox * Math.cos(p.rot) + oz * Math.sin(p.rot),
  p.z - ox * Math.sin(p.rot) + oz * Math.cos(p.rot),
];

/** Character that walks along an A* path, turns toward its heading, and can sit on seats. */
function Avatar({
  start, placements, cmd, color, follow, onArrive, look, bounds = DEFAULT_BOUNDS,
}: {
  bounds?: RoomBounds;
  look?: Partial<CharacterLook> | undefined;
  start: [number, number];
  placements: Placement[];
  cmd: Cmd | null;
  color?: string | undefined;
  /** object (e.g. a name tag) that should track this avatar's position */
  follow?: React.RefObject<THREE.Group | null> | undefined;
  onArrive?: ((x: number, z: number, motion?: MemberMotion) => void) | undefined;
}) {
  const ref = useRef<THREE.Group>(null);
  const path = useRef<[number, number][]>([]);
  const pendingSit = useRef<string | null>(null);
  const sitting = useRef<{
    uid: string;
    furnitureId: string;
    seatIndex: number;
    x: number;
    z: number;
    rot: number;
    front: [number, number];
    pose: "sit" | "lie";
    y?: number;
    effect?: SeatDef["effect"];
    activity?: SeatDef["activity"];
  } | null>(null);
  /** smooth hop between the floor and a bed; `done` runs when it lands */
  const hop = useRef<{ from: THREE.Vector3; to: THREE.Vector3; t: number; done: () => void } | null>(null);
  const afterHop = useRef<{ x: number; z: number } | null>(null);
  const [pose, setPose] = useState<CharacterPose>("idle");
  const placementsRef = useRef(placements);
  placementsRef.current = placements;
  const lastEmitAt = useRef<number>(0);

  const emitMotion = (
    x: number,
    y: number,
    z: number,
    rot: number,
    p: CharacterPose,
    activity: MemberMotion["activity"],
    seatUid?: string | null,
    furnitureId?: string | null,
    seatIndex?: number | null,
  ) => {
    const safeX = Number.isFinite(x) ? x : 0;
    const isGround = activity === "idle" || activity === "walk" || p === "idle" || p === "walk";
    const safeY = !isGround && Number.isFinite(y) && y >= 0 ? y : 0;
    const safeZ = Number.isFinite(z) ? z : 0.8;
    const safeRot = Number.isFinite(rot) ? rot : 0;
    onArrive?.(safeX, safeZ, {
      x: safeX,
      y: safeY,
      z: safeZ,
      rot: safeRot,
      rotationY: safeRot,
      pose: p,
      activity,
      seatUid: isGround ? null : (seatUid ?? null),
      furnitureId: isGround ? null : (furnitureId ?? null),
      seatIndex: isGround ? null : (seatIndex ?? null),
    });
  };

  const startHop = (to: THREE.Vector3, done: () => void) => {
    const g = ref.current!;
    hop.current = { from: g.position.clone(), to, t: 0, done };
  };

  /** Stands up. Sofa: instant (unchanged). Bed: climbs down first; returns false while that is in progress. */
  const standUp = (): boolean => {
    const s = sitting.current;
    const g = ref.current;
    if (!s || !g) return true;
    const fx = Number.isFinite(s.front[0]) ? s.front[0] : (Number.isFinite(g.position.x) ? g.position.x : 0);
    const fz = Number.isFinite(s.front[1]) ? s.front[1] : (Number.isFinite(g.position.z) ? g.position.z : 0.8);
    const safeRot = Number.isFinite(g.rotation.y) ? g.rotation.y : 0;
    if (s.pose === "lie") {
      setPose("idle");
      startHop(new THREE.Vector3(fx, 0, fz), () => {
        sitting.current = null;
        g.position.set(fx, 0, fz);
        g.rotation.z = 0;
        emitMotion(fx, 0, fz, safeRot, "idle", "idle", null, null, null);
      });
      return false;
    }
    g.position.set(fx, 0, fz);
    g.rotation.z = 0;
    sitting.current = null;
    setPose("idle");
    emitMotion(fx, 0, fz, safeRot, "idle", "idle", null, null, null);
    return true;
  };

  const walkTo = (x: number, z: number) => {
    const g = ref.current!;
    path.current = findPath(placementsRef.current, g.position.x, g.position.z, x, z, bounds);
    if (path.current.length) setPose("walk");
  };

  useEffect(() => {
    const g = ref.current;
    if (!cmd || !g) return;
    const all = placementsRef.current;
    if (cmd.kind === "stop") {
      // entering 꾸미기 mode: end any walk / pending sit, get off seats
      pendingSit.current = null;
      afterHop.current = null;
      path.current = [];
      if (!hop.current && sitting.current) standUp();
      else if (!sitting.current && !hop.current) setPose("idle");
      return;
    }
    if (cmd.kind === "go") {
      pendingSit.current = null;
      if (hop.current || !standUp()) { afterHop.current = { x: cmd.x, z: cmd.z }; return; }
      walkTo(cmd.x, cmd.z);
      return;
    }
    if (sitting.current?.uid === cmd.uid || hop.current) return;
    const p = all.find((q) => q.uid === cmd.uid);
    const seat = p && SEATS[p.furnitureId];
    if (!p || !seat) return;
    if (sitting.current && !standUp()) return; // still climbing down from a bed; ignore
    // pick the reachable standing spot that is closest along the path
    let best: { f: [number, number]; path: [number, number][]; len: number } | null = null;
    for (const lf of seat.fronts) {
      const f = local(p, lf);
      const pth = findPath(all, g.position.x, g.position.z, f[0], f[1], bounds);
      const end = pth[pth.length - 1] ?? [g.position.x, g.position.z];
      if (Math.hypot(end[0] - f[0], end[1] - f[1]) > 0.35) continue;
      let len = 0, px = g.position.x, pz = g.position.z;
      for (const [x, z] of pth) { len += Math.hypot(x - px, z - pz); px = x; pz = z; }
      if (!best || len < best.len) best = { f, path: pth, len };
    }
    if (!best) return;
    path.current = best.path;
    pendingSit.current = cmd.uid;
    if (path.current.length) setPose("walk");
    else path.current = [[g.position.x, g.position.z]];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cmd?.n]);

  // If the seat is moved or put away while seated, stand up at its new front.
  useEffect(() => {
    const s = sitting.current;
    const g = ref.current;
    if (!s || !g || hop.current) return;
    const p = placements.find((q) => q.uid === s.uid);
    if (!p || p.x !== s.x || p.z !== s.z || p.rot !== s.rot) {
      const seat = p && SEATS[p.furnitureId];
      const f = p && seat ? local(p, seat.fronts[0]!) : s.front;
      const fx = Number.isFinite(f[0]) ? f[0] : 0;
      const fz = Number.isFinite(f[1]) ? f[1] : 0.8;
      g.position.set(fx, 0, fz);
      g.rotation.z = 0;
      sitting.current = null;
      setPose("idle");
      emitMotion(fx, 0, fz, Number.isFinite(g.rotation.y) ? g.rotation.y : 0, "idle", "idle", null, null, null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placements]);

  useFrame((state, raw) => {
    const g = ref.current;
    const s = sitting.current;
    if (g && follow?.current) follow.current.position.set(g.position.x, s?.pose === "lie" ? g.position.y - 0.75 : s ? (s.y ?? 0) + 0.22 : 0, g.position.z);
    if (!g) return;
    const dt = Math.min(raw, 0.05);
    const h = hop.current;
    if (h) {
      h.t = Math.min(1, h.t + dt / CLIMB);
      const e = h.t * h.t * (3 - 2 * h.t);
      g.position.lerpVectors(h.from, h.to, e);
      g.position.y += Math.sin(Math.PI * h.t) * 0.25; // little hop
      if (h.t >= 1) {
        g.position.copy(h.to);
        hop.current = null;
        h.done();
        const nxt = afterHop.current;
        afterHop.current = null;
        if (nxt) walkTo(nxt.x, nxt.z);
      }
      return;
    }
    if (s) {
      const baseY = s.y ?? 0;
      if (s.effect === "bounce") {
        g.position.y = baseY + Math.abs(Math.sin(state.clock.elapsedTime * 5.2)) * 0.42;
      } else if (s.effect === "rock") {
        g.position.y = baseY;
        g.rotation.z = Math.sin(state.clock.elapsedTime * 3.2) * 0.14;
      } else if (s.effect === "play") {
        g.position.y = baseY + Math.sin(state.clock.elapsedTime * 3.5) * 0.06;
      }
      return;
    }
    const next = path.current[0];
    if (!next) return;
    const dx = next[0] - g.position.x;
    const dz = next[1] - g.position.z;
    const dist = Math.hypot(dx, dz);
    const step = WALK_SPEED * dt;
    if (dist > 1e-3) {
      const target = Math.atan2(dx, dz);
      let d = target - g.rotation.y;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      g.rotation.y += d * (1 - Math.exp(-TURN * dt));
    }
    if (dist <= step) {
      g.position.x = next[0];
      g.position.z = next[1];
      path.current.shift();
      if (!path.current.length) {
        const uid = pendingSit.current;
        pendingSit.current = null;
        const p = uid ? placementsRef.current.find((q) => q.uid === uid) : null;
        const seat = p && SEATS[p.furnitureId];
        if (p && seat) {
          const slots = seat.seats ?? [seat.seat];
          let chosenIdx = 0;
          let bestDist = Infinity;
          for (let idx = 0; idx < slots.length; idx++) {
            const [candX, candZ] = local(p, slots[idx]!);
            const dSlot = Math.hypot(candX - g.position.x, candZ - g.position.z);
            if (dSlot < bestDist) {
              bestDist = dSlot;
              chosenIdx = idx;
            }
          }
          const [sx, sz] = local(p, slots[chosenIdx]!);
          const front: [number, number] = [g.position.x, g.position.z];
          const seatRot = p.rot + (seat.seatRots?.[chosenIdx] ?? 0);
          g.rotation.y = seatRot;
          const seatY = (p.y ?? 0) + (seat.y ?? 0);
          const act = seat.activity ?? (seat.effect === "bounce" ? "jump" : seat.effect === "rock" ? "ride" : "sit");
          sitting.current = {
            uid: p.uid,
            furnitureId: p.furnitureId,
            seatIndex: chosenIdx,
            x: p.x,
            z: p.z,
            rot: p.rot,
            front,
            pose: seat.pose,
            y: seatY,
            effect: seat.effect,
            activity: act,
          };
          if (seat.pose === "lie") {
            setPose("idle");
            startHop(new THREE.Vector3(sx, seatY, sz), () => {
              setPose("lie");
              emitMotion(sx, seatY, sz, seatRot, "lie", act, p.uid, p.furnitureId, chosenIdx);
            });
          } else {
            g.position.set(sx, seatY, sz);
            setPose("sit");
            emitMotion(sx, seatY, sz, seatRot, "sit", act, p.uid, p.furnitureId, chosenIdx);
          }
        } else {
          setPose("idle");
          emitMotion(g.position.x, 0, g.position.z, g.rotation.y, "idle", "idle", null, null, null);
        }
      }
    } else {
      g.position.x += (dx / dist) * step;
      g.position.z += (dz / dist) * step;
      const now = performance.now();
      if (now - lastEmitAt.current >= 65) {
        lastEmitAt.current = now;
        emitMotion(g.position.x, 0, g.position.z, g.rotation.y, "walk", "walk", null, null, null);
      }
    }
  });

  return (
    <group ref={ref} position={[start[0], 0, start[1]]}>
      <Character color={look ? undefined : color} look={look} pose={pose} />
    </group>
  );
}

/** Remote member avatar with smooth delta-based damping and exact furniture seat/height/rotation alignment. */
function RemoteAvatar({
  member,
  placements,
  isHost,
}: {
  member: Member;
  placements: Placement[];
  isHost: boolean;
}) {
  const ref = useRef<THREE.Group>(null);
  const tagRef = useRef<THREE.Group>(null);
  const initialized = useRef(false);
  const wasSeatedRef = useRef(false);
  const lastValidPosRef = useRef<{ x: number; z: number; rot: number }>({
    x: Number.isFinite(member.x) ? member.x : 0,
    z: Number.isFinite(member.z) ? member.z : 0.8,
    rot: 0,
  });

  // Resolve this remote member's own CharacterLook (never falling back to local user's look)
  const storedLook = useStore((s) => s.characterLooks?.[member.id]);
  const remoteLook = useMemo<CharacterLook | undefined>(() => {
    const raw = member.look ?? storedLook;
    return raw ? sanitizeLook({ ...BASE_DEFAULT_LOOK, ...raw }) : undefined;
  }, [member.look, storedLook]);

  // Resolve exact furniture placement if the remote member is seated/riding/jumping on a piece of furniture
  const resolvedTarget = useMemo(() => {
    const safeInX = Number.isFinite(member.x)
      ? THREE.MathUtils.clamp(member.x, -12, 12)
      : lastValidPosRef.current.x;
    const safeInZ = Number.isFinite(member.z)
      ? THREE.MathUtils.clamp(member.z, -12, 12)
      : lastValidPosRef.current.z;

    const rawPoseStr: string = typeof member.pose === "string" ? member.pose : "";
    const normalizedPose: CharacterPose | undefined =
      rawPoseStr === "stand" || rawPoseStr === "idle"
        ? "idle"
        : rawPoseStr === "walk" || rawPoseStr === "sit" || rawPoseStr === "lie"
          ? (rawPoseStr as CharacterPose)
          : undefined;

    const explicitlyStandingOrWalking =
      member.activity === "idle" ||
      member.activity === "walk" ||
      normalizedPose === "idle" ||
      normalizedPose === "walk";

    const fId = explicitlyStandingOrWalking ? null : member.furnitureId;
    const seatDef = fId ? SEATS[fId] : undefined;
    let matchedPlacement: Placement | undefined;
    if (!explicitlyStandingOrWalking && member.seatUid) {
      matchedPlacement = placements.find((p) => p.uid === member.seatUid);
    }
    if (!explicitlyStandingOrWalking && !matchedPlacement && fId) {
      const candidates = placements.filter((p) => p.furnitureId === fId);
      if (candidates.length === 1) {
        matchedPlacement = candidates[0];
      } else if (candidates.length > 1) {
        let best: Placement | undefined;
        let minD = Infinity;
        for (const c of candidates) {
          const d = Math.hypot(c.x - safeInX, c.z - safeInZ);
          if (d < minD) {
            minD = d;
            best = c;
          }
        }
        matchedPlacement = best;
      }
    }

    const isSeatedActivity =
      !explicitlyStandingOrWalking &&
      (member.activity === "sit" ||
        member.activity === "ride" ||
        member.activity === "jump" ||
        normalizedPose === "sit" ||
        normalizedPose === "lie" ||
        Boolean(member.seatUid && seatDef));

    if (matchedPlacement && seatDef && isSeatedActivity) {
      const slots = seatDef.seats ?? [seatDef.seat];
      const slotIdx =
        typeof member.seatIndex === "number" && member.seatIndex >= 0 && member.seatIndex < slots.length
          ? member.seatIndex
          : 0;
      const [sx, sz] = local(matchedPlacement, slots[slotIdx]!);
      const sy = Math.max(0, (matchedPlacement.y ?? 0) + (seatDef.y ?? 0));
      const safeSeatX = Number.isFinite(sx) ? sx : safeInX;
      const safeSeatZ = Number.isFinite(sz) ? sz : safeInZ;
      const safeSeatRot = Number.isFinite(matchedPlacement.rot) ? matchedPlacement.rot : 0;
      lastValidPosRef.current = { x: safeSeatX, z: safeSeatZ, rot: safeSeatRot };
      return {
        x: safeSeatX,
        y: Number.isFinite(sy) ? sy : 0,
        z: safeSeatZ,
        rot: safeSeatRot,
        pose: seatDef.pose,
        effect: seatDef.effect,
        seated: true,
      };
    }

    const rawRot =
      typeof member.rotationY === "number" && Number.isFinite(member.rotationY)
        ? member.rotationY
        : typeof member.rot === "number" && Number.isFinite(member.rot)
          ? member.rot
          : Math.atan2(-safeInX, 1 - safeInZ);
    const safeRot = Number.isFinite(rawRot) ? rawRot : lastValidPosRef.current.rot;
    const rawY =
      isSeatedActivity && typeof member.y === "number" && Number.isFinite(member.y) && member.y >= 0
        ? member.y
        : isSeatedActivity && typeof seatDef?.y === "number" && seatDef.y >= 0
          ? seatDef.y
          : 0;
    const effectivePose: CharacterPose =
      normalizedPose ??
      (isSeatedActivity
        ? "sit"
        : member.activity === "walk"
          ? "walk"
          : "idle");
    const effect = isSeatedActivity
      ? (seatDef?.effect ??
        (member.activity === "jump" ? "bounce" : member.activity === "ride" ? "rock" : undefined))
      : undefined;

    lastValidPosRef.current = { x: safeInX, z: safeInZ, rot: safeRot };

    return {
      x: safeInX,
      y: rawY,
      z: safeInZ,
      rot: safeRot,
      pose: effectivePose,
      effect,
      seated: isSeatedActivity,
    };
  }, [
    member.x,
    member.y,
    member.z,
    member.rot,
    member.rotationY,
    member.pose,
    member.activity,
    member.seatUid,
    member.furnitureId,
    member.seatIndex,
    placements,
  ]);

  const initialMountPos = useRef<[number, number, number]>([
    resolvedTarget.x,
    resolvedTarget.y,
    resolvedTarget.z,
  ]);

  useFrame((state, raw) => {
    const g = ref.current;
    if (!g) return;
    g.visible = true;
    if (!initialized.current) {
      g.position.set(resolvedTarget.x, resolvedTarget.y, resolvedTarget.z);
      g.rotation.y = resolvedTarget.rot;
      wasSeatedRef.current = resolvedTarget.seated;
      initialized.current = true;
    }

    // Recover immediately if any coordinate was ever corrupted to NaN
    if (!Number.isFinite(g.position.x) || !Number.isFinite(g.position.y) || !Number.isFinite(g.position.z)) {
      g.position.set(resolvedTarget.x, Math.max(0, resolvedTarget.y), resolvedTarget.z);
    }
    if (!Number.isFinite(g.rotation.y)) {
      g.rotation.y = resolvedTarget.rot;
    }

    // On stand-up transition (seated -> standing/walking), snap y to ground (0) and clear roll
    if (wasSeatedRef.current && !resolvedTarget.seated) {
      g.position.y = 0;
      g.rotation.z = 0;
    }
    wasSeatedRef.current = resolvedTarget.seated;

    const dt = Math.min(raw, 0.05);
    const dist = Math.hypot(resolvedTarget.x - g.position.x, resolvedTarget.z - g.position.z);
    if (!Number.isFinite(dist) || dist > 3.5) {
      // Snap immediately if far out of sync (e.g. initial room entry)
      g.position.x = resolvedTarget.x;
      g.position.z = resolvedTarget.z;
    } else {
      const lambda = resolvedTarget.seated ? 18 : 14;
      g.position.x = THREE.MathUtils.damp(g.position.x, resolvedTarget.x, lambda, dt);
      g.position.z = THREE.MathUtils.damp(g.position.z, resolvedTarget.z, lambda, dt);
    }

    let dRot = resolvedTarget.rot - g.rotation.y;
    dRot = Math.atan2(Math.sin(dRot), Math.cos(dRot));
    if (Number.isFinite(dRot)) {
      g.rotation.y = THREE.MathUtils.damp(g.rotation.y, g.rotation.y + dRot, 16, dt);
    }

    const baseY = Math.max(0, Number.isFinite(resolvedTarget.y) ? resolvedTarget.y : 0);
    if (resolvedTarget.effect === "bounce") {
      g.position.y = baseY + Math.abs(Math.sin(state.clock.elapsedTime * 5.2)) * 0.42;
      g.rotation.z = 0;
    } else if (resolvedTarget.effect === "rock") {
      g.position.y = THREE.MathUtils.damp(g.position.y, baseY, 16, dt);
      g.rotation.z = Math.sin(state.clock.elapsedTime * 3.2) * 0.14;
    } else if (resolvedTarget.effect === "play") {
      g.position.y = baseY + Math.sin(state.clock.elapsedTime * 3.5) * 0.06;
      g.rotation.z = 0;
    } else {
      g.position.y = Math.max(0, THREE.MathUtils.damp(g.position.y, baseY, 18, dt));
      g.rotation.z = 0;
    }

    if (tagRef.current) {
      tagRef.current.visible = true;
      const tagOffset = resolvedTarget.pose === "lie" ? -0.45 : resolvedTarget.pose === "sit" ? 0.22 : 0;
      tagRef.current.position.set(g.position.x, g.position.y + tagOffset, g.position.z);
    }
  });

  const subPageBadge = member.subPage === "diary" ? " 📝" : "";
  const label = `${isHost ? "👑 " : ""}${member.name}${subPageBadge}`;

  return (
    <>
      <group ref={ref} position={initialMountPos.current}>
        <Character color={remoteLook ? undefined : member.color} look={remoteLook} pose={resolvedTarget.pose} />
      </group>
      <group ref={tagRef} position={initialMountPos.current}>
        <NameTag text={label} />
      </group>
    </>
  );
}

/** Name label drawn as a camera-facing sprite (no DOM overlay, so it never drops out). */
function NameTag({ text }: { text: string }) {
  const tex = useMemo(() => {
    const c = document.createElement("canvas");
    const g = c.getContext("2d")!;
    const font = "600 44px 'Jua', 'Gaegu', sans-serif";
    g.font = font;
    const w = Math.ceil(g.measureText(text).width) + 48;
    c.width = w; c.height = 72;
    g.font = font;
    g.fillStyle = "#fffdf7";
    g.beginPath(); g.roundRect(0, 0, w, 72, 36); g.fill();
    g.fillStyle = "#5b4636"; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(text, w / 2, 38);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return { t, aspect: w / 72 };
  }, [text]);
  // Built imperatively: dev source-injection adds DOM attributes to JSX elements, which R3F rejects on sprites.
  const holder = useRef<THREE.Group>(null);
  useEffect(() => {
    const mat = new THREE.SpriteMaterial({ map: tex.t, depthTest: false, transparent: true });
    const sp = new THREE.Sprite(mat);
    sp.position.set(0, 1.7, 0);
    sp.scale.set(0.22 * tex.aspect, 0.22, 1);
    sp.renderOrder = 10;
    holder.current?.add(sp);
    return () => { sp.removeFromParent(); mat.dispose(); tex.t.dispose(); };
  }, [tex]);
  return <group ref={holder} />;
}

interface DragState {
  id: string;
  sx: number;
  sy: number;
  ox: number;
  oz: number;
  moved: boolean;
  startPlacements: Placement[];
  recordedUndo: boolean;
}

function Scene(props: Room3DProps & { setOrbit: (v: boolean) => void }) {
  const { colors, placements, editable, selected, onSelect, onPlacementsChange, members, myId, onMemberMove, setOrbit } = props;
  const B = props.bounds ?? DEFAULT_BOUNDS;
  const W = B.maxX - B.minX, D = B.maxZ - B.minZ, CX = (B.minX + B.maxX) / 2, CZ = (B.minZ + B.maxZ) / 2;
  const drag = useRef<DragState | null>(null);
  const pressAt = useRef<{ x: number; y: number } | null>(null);
  const floorDown = useRef<{ x: number; y: number } | null>(null);
  const localP = useRef(placements);
  localP.current = placements;
  const [cmd, setCmd] = useState<Cmd | null>(null);
  const cmdN = useRef(0);
  const myTag = useRef<THREE.Group>(null);
  const issue = (c: Omit<Cmd, "n"> & Record<string, unknown>) => setCmd({ ...(c as Cmd), n: ++cmdN.current });
  const myLook = useMyLook();
  /** Living mode (editable=false): clicks drive the character. 꾸미기 mode (editable): clicks only select/move furniture. */
  const hasAvatar = !editable && (!!props.showCharacter || !!(myId && members?.some((m) => m.id === myId)));
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    if (editable) issue({ kind: "stop" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editable]);

  const lastScreenPosKey = useRef<string>("");
  useFrame(({ camera, size }) => {
    if (!props.onSelectedScreenPos) return;
    if (!editable || !selected) {
      if (lastScreenPosKey.current !== "null") {
        lastScreenPosKey.current = "null";
        props.onSelectedScreenPos(null);
      }
      return;
    }
    const p = localP.current.find((q) => q.uid === selected);
    if (!p) {
      if (lastScreenPosKey.current !== "null") {
        lastScreenPosKey.current = "null";
        props.onSelectedScreenPos(null);
      }
      return;
    }
    const def = furnitureById(p.furnitureId);
    const [fw, fd] = def?.footprint ?? [1, 1];
    const radius = Math.max(fw, fd) * 0.5;
    const baseY = p.y ?? 0;
    const approxH =
      def?.kind === "flat"
        ? 0.05
        : def?.kind === "cushion"
          ? 0.22
          : def?.surface?.height ?? 1.0;

    const centerV = new THREE.Vector3(p.x, baseY + approxH * 0.35, p.z).project(camera);
    const bottomV = new THREE.Vector3(p.x + radius * 0.35, baseY, p.z + radius * 0.35).project(camera);
    const topV = new THREE.Vector3(p.x - radius * 0.2, baseY + approxH, p.z - radius * 0.2).project(camera);

    const x = Math.round((centerV.x * 0.5 + 0.5) * size.width);
    const yCenter = Math.round((-centerV.y * 0.5 + 0.5) * size.height);
    const bottomY = Math.round(Math.max(yCenter + 22, (-bottomV.y * 0.5 + 0.5) * size.height + 14));
    const topY = Math.round(Math.min(yCenter - 22, (-topV.y * 0.5 + 0.5) * size.height - 14));
    const dragging = !!drag.current?.moved;

    const key = `${p.uid}:${x}:${bottomY}:${topY}:${size.width}:${size.height}:${dragging}`;
    if (key !== lastScreenPosKey.current) {
      lastScreenPosKey.current = key;
      props.onSelectedScreenPos({
        uid: p.uid,
        x,
        bottomY,
        topY,
        viewportW: size.width,
        viewportH: size.height,
        dragging,
      });
    }
  });

  useEffect(() => {
    // Each new gesture starts with no floor press; the floor sets it only if nothing above it took the event.
    const downCap = () => { floorDown.current = null; };
    const up = () => {
      drag.current = null;
      setBlocked(false);
      setOrbit(true);
      document.body.style.cursor = "";
    };
    window.addEventListener("pointerdown", downCap, true);
    window.addEventListener("pointerup", up);
    return () => {
      window.removeEventListener("pointerdown", downCap, true);
      window.removeEventListener("pointerup", up);
    };
  }, [setOrbit]);

  const onFloorMove = (e: ThreeEvent<PointerEvent>) => {
    const d = drag.current;
    if (!d) return;
    if (!d.moved) {
      if (Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 5) return;
      d.moved = true;
      document.body.style.cursor = "grabbing";
    }
    // keep the grab point under the cursor instead of snapping the item's centre to it
    const ray = e.ray.clone();
    ray.origin.x -= d.ox;
    ray.origin.z -= d.oz;
    const next = movePlacement(localP.current, d.id, ray, B);
    setBlocked(!next);
    if (next && !arePlacementsEqual(localP.current, next)) {
      if (!d.recordedUndo && !arePlacementsEqual(d.startPlacements, next)) {
        props.onRecordUndo?.(d.startPlacements);
        d.recordedUndo = true;
      }
      localP.current = next;
      onPlacementsChange?.(next);
    }
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const stableB = useMemo(() => B, [B.minX, B.maxX, B.minZ, B.maxZ]);
  const st = roomStyle(colors);
  const p = st.p;
  const floorTex = useCanvasTex((c) => {
    if (st.floor === "sand") {
      drawSandFloor(c, p.floor);
      return;
    }
    c.fillStyle = p.floor; c.fillRect(0, 0, 256, 256);
    if (st.floor === "tile") {
      for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
        c.fillStyle = `rgba(255,255,255,${0.03 + ((x * 7 + y * 3) % 5) * 0.015})`;
        c.fillRect(x * 64 + 2, y * 64 + 2, 60, 60);
      }
    } else {
      for (let i = 0; i < 8; i++) {
        c.fillStyle = i % 2 ? "rgba(0,0,0,0.06)" : "rgba(255,255,255,0.05)";
        c.fillRect(0, i * 32, 256, 30);
      }
    }
  }, [p.floor, st.floor]);
  floorTex.repeat.set((W + 0.3) / 4, (D + 0.3) / 4);
  // Both walls ALWAYS carry a texture map (solid fill when the theme has no pattern) so the material
  // never toggles between map/no-map — a toggle left stale shader state when switching themes in place.
  const plainWall = shouldUsePlainWall(st);
  const wallTex = useCanvasTex((c) => {
    if (st.blossomWall) { drawBlossomWall(c, p.wall, "#FBE6E4", st.motifColor, 7); return; }
    if (st.summerWall) { drawSummerWall(c, p.wall, "#D2ECFA", 7); return; }
    if (st.autumnWall) { drawAutumnWall(c, p.wall, "#F4E1C5", 7); return; }
    if (st.winterWall) { drawWinterWall(c, p.wall, "#D6E8F5", 7); return; }
    c.fillStyle = p.wall; c.fillRect(0, 0, 256, 256);
    if (plainWall) return; // basic: clean solid wall, no motif at any room color
    c.fillStyle = st.motifColor;
    c.font = "20px serif";
    for (let i = 0; i < 18; i++) c.fillText(st.motif, (i * 53) % 256, (i * 97) % 256);
  }, [p.wall, st.motif, st.motifColor, st.blossomWall, st.summerWall, st.autumnWall, st.winterWall, plainWall]);
  wallTex.repeat.set((W + 0.3) / 4, 3.4 / 4);
  // side (left) wall: matches back wall pattern for seasonal themes, otherwise a flat wall2 fill
  const sideTex = useCanvasTex((c) => {
    if (st.blossomWall) { drawBlossomWall(c, p.wall2, "#F8DADD", st.motifColor, 3); return; }
    if (st.summerWall) { drawSummerWall(c, p.wall2, "#D2ECFA", 3); return; }
    if (st.autumnWall) { drawAutumnWall(c, p.wall2, "#F0D9BA", 3); return; }
    if (st.winterWall) { drawWinterWall(c, p.wall2, "#CDE1F0", 3); return; }
    c.fillStyle = p.wall2; c.fillRect(0, 0, 256, 256);
  }, [p.wall2, st.motifColor, st.blossomWall, st.summerWall, st.autumnWall, st.winterWall]);
  sideTex.repeat.set((D + 0.3) / 4, 3.4 / 4);
  const S = Math.max(W, D) / 2 + 1;
  const lighting = resolveRoomLighting(st);
  const lo = lighting.lightOffset;

  return (
    <>
      <color attach="background" args={[lighting.bg]} />
      <ambientLight intensity={lighting.ambientIntensity} color={lighting.ambientColor} />
      <directionalLight
        position={[CX + lo[0], lo[1], CZ + lo[2]]}
        intensity={lighting.directionalIntensity}
        color={lighting.directionalColor}
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-radius={lighting.shadowRadius}
        shadow-camera-left={-S}
        shadow-camera-right={S}
        shadow-camera-top={S}
        shadow-camera-bottom={-S}
      />
      <RoomEnvironment key={lighting.envLightColor} lightColor={lighting.envLightColor} />

      {/* immersive surroundings outside the walls; keyed so a theme switch disposes the old effect */}
      <ThemeBackdrop key={THEME_STYLES[colors.id ?? ""] ? colors.id : "basic"} themeId={colors.id} bounds={stableB} />

      {/* floor (grows toward +x/+z; back & left walls stay put so saved coordinates never move) */}
      <mesh position={[CX + 0.15 / 2 - 0.075, -0.1, CZ - 0.075 + 0.15 / 2]} receiveShadow>
        <boxGeometry args={[W + 0.3, 0.2, D + 0.3]} />
        <meshStandardMaterial color="#ffffff" map={floorTex} roughness={0.8} />
      </mesh>
      {/* walls */}
      <mesh position={[B.minX - 0.075, 1.6, CZ - 0.075]} receiveShadow>
        <boxGeometry args={[0.15, 3.4, D + 0.3]} />
        <meshStandardMaterial color="#ffffff" map={sideTex} />
      </mesh>
      <mesh position={[CX - 0.075, 1.6, B.minZ - 0.075]} receiveShadow>
        <boxGeometry args={[W + 0.3, 3.4, 0.15]} />
        <meshStandardMaterial color="#ffffff" map={wallTex} />
      </mesh>
      {/* baseboard trims */}
      <mesh position={[CX, 0.1, B.minZ + 0.03]}><boxGeometry args={[W, 0.2, 0.06]} /><meshStandardMaterial color={p.trim} /></mesh>
      <mesh position={[B.minX + 0.03, 0.1, CZ]}><boxGeometry args={[0.06, 0.2, D]} /><meshStandardMaterial color={p.trim} /></mesh>

      {/* theme effects */}
      {st.sparkle && (
        <Sparkles count={Math.round(40 * (W * D) / 36)} scale={[W - 0.5, 3, D - 0.5]} position={[CX, 1.8, CZ]} size={st.sparkle.size} color={st.sparkle.color} speed={st.sparkle.speed} />
      )}
      {st.candles && [[B.minX + 0.5, 3.0, B.minZ + 0.5], [B.maxX - 0.5, 3.1, B.minZ + 0.5], [B.minX + 0.5, 2.9, B.maxZ - 1]].map((pos, i) => (
        <group key={i} position={pos as [number, number, number]}>
          <mesh><cylinderGeometry args={[0.005, 0.005, 0.7]} /><meshBasicMaterial color="#222222" /></mesh>
          <mesh position-y={-0.4}><cylinderGeometry args={[0.06, 0.06, 0.18]} /><meshStandardMaterial color="#f3ead2" /></mesh>
          <mesh position-y={-0.27}><sphereGeometry args={[0.04]} /><meshBasicMaterial color="#ffb347" /></mesh>
        </group>
      ))}

      {/* drag catcher: much larger than the room so the cursor over tall/back furniture
          (whose floor ray lands behind the wall) still moves the dragged item */}
      {editable && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.002, 0]} onPointerMove={onFloorMove}>
          <planeGeometry args={[60, 60]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        </mesh>
      )}
      {/* click catcher */}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[CX, 0.001, CZ]}
        onPointerDown={(e) => (floorDown.current = { x: e.clientX, y: e.clientY })}
        onClick={(e) => {
          const d = floorDown.current;
          if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 5) return; // furniture press or orbit drag
          if (editable && props.placingUid) {
            const before = clonePlacements(localP.current);
            const next = movePlacement(localP.current, props.placingUid, e.ray, B);
            setBlocked(!next);
            if (next && !arePlacementsEqual(before, next)) {
              props.onRecordUndo?.(before);
              localP.current = next;
              onPlacementsChange?.(next);
            }
            onSelect?.(props.placingUid);
            return;
          }
          onSelect?.(null);
          if (hasAvatar) issue({ kind: "go", x: e.point.x, z: e.point.z });
        }}
      >
        <planeGeometry args={[W, D]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>

      {/* fixed: door on left wall far-left, clock on right wall high & far-right */}
      <group position={[B.minX + 0.02, 0, 2.2]}>
        <Door onClick={props.onDoorClick} look={st.door} />
      </group>
      <group position={[2.35, 2.55, B.minZ + 0.02]}>
        <Clock look={st.clock} />
      </group>

      {placements.filter((p) => Boolean(furnitureById(p.furnitureId))).map((p) => (
        <group
          key={p.uid}
          position={[p.x, p.y ?? 0, p.z]}
          rotation={[0, p.rot, 0]}
          onPointerDown={(e) => {
            const seat = SEATS[p.furnitureId] && hasAvatar;
            if (!editable && !seat) return;
            e.stopPropagation();
            pressAt.current = { x: e.clientX, y: e.clientY };
            if (!editable) return;
            if (props.placingUid && p.uid !== props.placingUid) {
              const placingItem = localP.current.find((q) => q.uid === props.placingUid);
              const placingDef = placingItem ? furnitureById(placingItem.furnitureId) : undefined;
              const clickedDef = furnitureById(p.furnitureId);
              if (placingDef?.kind === "cushion" && (p.furnitureId === "bed" || p.furnitureId === "sofa")) {
                const before = clonePlacements(localP.current);
                const next = placeCushionOn(localP.current, p.uid, props.placingUid);
                setBlocked(!next);
                if (next && !arePlacementsEqual(before, next)) {
                  props.onRecordUndo?.(before);
                  localP.current = next;
                  onPlacementsChange?.(next);
                }
                onSelect?.(props.placingUid);
                return;
              }
              if ((placingDef?.kind === "top" && clickedDef?.surface) || clickedDef?.kind === "flat") {
                const before = clonePlacements(localP.current);
                const next = movePlacement(localP.current, props.placingUid, e.ray, B);
                setBlocked(!next);
                if (next && !arePlacementsEqual(before, next)) {
                  props.onRecordUndo?.(before);
                  localP.current = next;
                  onPlacementsChange?.(next);
                }
                onSelect?.(props.placingUid);
                return;
              }
            }
            onSelect?.(p.uid);
            if (!isMovablePlacement(p)) return;
            const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(p.y ?? 0));
            const hit = e.ray.intersectPlane(ground, new THREE.Vector3());
            // Small props & cushions follow the cursor directly
            const kind = furnitureById(p.furnitureId)?.kind;
            const top = kind === "top" || kind === "cushion";
            drag.current = {
              id: p.uid,
              sx: e.clientX,
              sy: e.clientY,
              ox: hit && !top ? hit.x - p.x : 0,
              oz: hit && !top ? hit.z - p.z : 0,
              moved: false,
              startPlacements: clonePlacements(localP.current),
              recordedUndo: false,
            };
            setOrbit(false);
          }}
          onClick={(e) => {
            const seat = SEATS[p.furnitureId];
            if (!seat || !hasAvatar) return;
            e.stopPropagation();
            const pr = pressAt.current;
            if (drag.current?.moved || !pr || Math.hypot(e.clientX - pr.x, e.clientY - pr.y) > 5) return; // a drag, not a click
            if (seat.singleUser && members) {
              const occupier = members.find((m) => m.id !== myId && m.seatUid === p.uid);
              if (occupier) {
                props.onSeatBusy?.(p.furnitureId, occupier.name);
                return;
              }
            }
            issue({ kind: "sit", uid: p.uid });
          }}
          onPointerOver={() => {
            if (editable && isMovablePlacement(p)) document.body.style.cursor = "grab";
            else if (SEATS[p.furnitureId] && hasAvatar) document.body.style.cursor = "pointer";
          }}
          onPointerOut={() => { if (!drag.current) document.body.style.cursor = ""; }}
        >
          {(() => {
            const sharedModel = members ? resolveSharedFurnitureModel(p.furnitureId) : null;
            return (
              <FurnitureModel
                id={sharedModel ? sharedModel.modelId : p.furnitureId}
                themeId={sharedModel ? sharedModel.themeId : colors.id}
                shared={!!members}
                onDiaryClick={props.onDiaryClick}
              />
            );
          })()}
          {editable && selected === p.uid && (
            <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.04, 0]} scale={p.furnitureId === "rug" ? [2.0 * 0.53, 1.6 * 0.53, 1] : Math.max(...(furnitureById(p.furnitureId)?.footprint ?? [1, 1])) * 0.62}>
              <ringGeometry args={[0.9, 1.0, 40]} />
              <meshBasicMaterial color={blocked ? "#e5484d" : "#ff9fb0"} />
            </mesh>
          )}
        </group>
      ))}

      {props.showCharacter && <Avatar start={[0.4, 0.9]} placements={placements} cmd={cmd} look={myLook} bounds={B} />}

      {members?.map((m) =>
        m.id === myId ? (
          <Avatar
            key={m.id}
            start={[m.x, m.z]}
            placements={placements}
            cmd={cmd}
            bounds={B}
            color={m.color}
            look={myLook}
            follow={myTag}
            onArrive={(x, z, motion) => onMemberMove?.(m.id, x, z, motion)}
          />
        ) : (
          <RemoteAvatar key={m.id} member={m} placements={placements} isHost={props.hostId === m.id} />
        ),
      )}

      {members?.filter((m) => m.id === myId).map((m) => (
        <group key={m.id} ref={myTag} position={[m.x, 0, m.z]}>
          <NameTag text={`${props.hostId === m.id ? "👑" : "⭐"} ${m.name}`} />
        </group>
      ))}

      <ContactShadows position={[CX, 0.005, CZ]} opacity={0.35} scale={Math.max(W, D) + 2} blur={2} far={3} />
    </>
  );
}

export default function Room3D(props: Room3DProps) {
  const [orbit, setOrbit] = useState(true);
  const b = props.bounds ?? DEFAULT_BOUNDS;
  const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
  const k = Math.max(b.maxX - b.minX, b.maxZ - b.minZ) / 6; // 1 at Lv.1 → original camera exactly
  return (
    <div style={{ height: props.height ?? "100%", width: "100%" }} className="touch-none">
      <Canvas key={k} shadows camera={{ position: [cx + 8.5 * k, 0.9 + 6.9 * k, cz + 8.5 * k], fov: 38 }} dpr={[1, 2]}>
        <Scene {...props} setOrbit={setOrbit} />
        <OrbitControls
          enabled={orbit}
          enablePan={false}
          target={[cx, 0.9, cz]}
          minDistance={9 * k}
          maxDistance={16 * k}
          minPolarAngle={0.85}
          maxPolarAngle={0.85}
          minAzimuthAngle={Math.PI / 4 - 0.75}
          maxAzimuthAngle={Math.PI / 4 + 0.75}
          enableDamping
        />
      </Canvas>
    </div>
  );
}
