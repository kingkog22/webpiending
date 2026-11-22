import { createElement, type ReactNode } from "react";
import { AutumnBed, AutumnChair, AutumnDesk } from "./autumnFurniture";
import { WinterBed, WinterChair, WinterDesk } from "./winterFurniture";
import {
  WinterBookshelf,
  WinterCushion,
  WinterDresser,
  WinterFrame,
  WinterFullMirror,
  WinterIndoorTree,
  WinterLamp,
  WinterPartition,
  WinterPlant,
  WinterRoundTable,
  WinterRug,
  WinterSideTable,
  WinterSofa,
  WinterTvStand,
  WinterVanity,
  WinterWardrobe,
} from "./winterShopFurniture";
import {
  AutumnBookshelf,
  AutumnCushion,
  AutumnDresser,
  AutumnFrame,
  AutumnFullMirror,
  AutumnIndoorTree,
  AutumnLamp,
  AutumnPartition,
  AutumnPlant,
  AutumnRoundTable,
  AutumnRug,
  AutumnSideTable,
  AutumnSofa,
  AutumnTvStand,
  AutumnVanity,
  AutumnWardrobe,
} from "./autumnShopFurniture";
import {
  SpringBed,
  SpringBookshelf,
  SpringChair,
  SpringCushion,
  SpringDesk,
  SpringDresser,
  SpringFrame,
  SpringFullMirror,
  SpringIndoorTree,
  SpringLamp,
  SpringPartition,
  SpringPlant,
  SpringRoundTable,
  SpringRug,
  SpringSideTable,
  SpringSofa,
  SpringTvStand,
  SpringVanity,
  SpringWardrobe,
} from "./springFurniture";
import {
  SummerBed,
  SummerBookshelf,
  SummerChair,
  SummerCushion,
  SummerDesk,
  SummerDresser,
  SummerFrame,
  SummerFullMirror,
  SummerIndoorTree,
  SummerLamp,
  SummerPartition,
  SummerPlant,
  SummerRoundTable,
  SummerRug,
  SummerSideTable,
  SummerSofa,
  SummerTvStand,
  SummerVanity,
  SummerWardrobe,
} from "./summerFurniture";
import type { SeasonalThemeId, ThemeId } from "@/lib/catalog";

/** Active personal-room theme IDs (basic + 4 seasons). */
export type PersonalThemeId = "basic" | SeasonalThemeId;

/**
 * Per-theme furniture color & material tokens.
 * Controls wood tones, fabric tones, base/accent colors, and matte miniature surface roughness.
 */
export interface ThemeFurnitureTokens {
  // Base & wood colors
  ivory: string;
  wood: string;
  woodTrim: string;
  woodEdge: string;
  // Fabric & pastel accent colors
  cream: string;
  pink: string;
  pinkDeep: string;
  sage: string;
  sageDeep: string;
  blue: string;
  lavender: string;
  // Material & matte texture parameters
  woodRough: number;
  fabricRough: number;
  ceramicRough: number;
  metalRough: number;
  accentMetalness: number;
}

/**
 * Per-theme room shell (wallpaper, floor pattern, lighting, interior motif/sparkles) configuration.
 */
export interface ThemeRoomShellConfig {
  wall: string;
  wall2: string;
  floor: string;
  trim: string;
  bg: string;
  light: string;
  dark: boolean;
  floorPattern: "plank" | "tile" | "sand";
  motif: string;
  motifColor: string;
  ambientIntensity: number;
  directionalIntensity: number;
  sparkle?: { color: string; size: number; speed: number } | undefined;
  candles?: boolean | undefined;
  /** "blossom" draws cherry blossoms, "summer" draws shells/starfish/droplets, "autumn" draws maple leaves/acorns, "winter" draws snowflakes, "plain" draws solid wall */
  wallPattern?: "text" | "blossom" | "summer" | "autumn" | "winter" | "plain" | undefined;
  /** warm tint of the ambient light (default: white) */
  ambientColor?: string | undefined;
  /** key light position relative to the room center (default [5, 9, 6]) */
  lightOffset?: [number, number, number] | undefined;
  /** shadow edge softness (default 1) */
  shadowRadius?: number | undefined;
  door?: ThemeDoorLook | undefined;
  clock?: ThemeClockLook | undefined;
}

export type ThemeParticleMode = "float" | "snow" | "twinkle" | "petal";

/** Optional per-theme door colors (defaults = the original basic door). */
export interface ThemeDoorLook {
  frame?: string; doorway?: string; panel?: string; panelHover?: string; inset?: string; knob?: string;
  /** small blossom ornament on the door panel (spring) */
  blossom?: string;
  /** small seashell motif ornament on the door panel (summer) */
  shell?: string;
  /** small 3D maple leaf ornament on the door panel (autumn) */
  maple?: string;
  /** small 3D white snowflake ornament on the door panel (winter) */
  snowflake?: string;
  /** optional pastel arch header molding on the door (winter) */
  arch?: boolean;
}
/** Optional per-theme wall-clock colors (defaults = the original basic clock). */
export interface ThemeClockLook {
  body?: string; hourHand?: string; minuteHand?: string; secondHand?: string; center?: string;
  /** small blossom ornament on the clock rim (spring) */
  blossom?: string;
  /** small starfish ornament on the clock rim (summer) */
  starfish?: string;
  /** small 3D maple leaf ornament on the clock rim (autumn) */
  maple?: string;
  /** white snowflake outer frame + ice-blue clock dial (winter) */
  snowflake?: string;
  /** optional tinted clock face background */
  faceColor?: string;
}

export interface ThemeParticleLayer {
  mode: ThemeParticleMode;
  color: string;
  count: number;
  size: number;
  speed: number;
  opacity: number;
}

export interface ThemeOceanConfig {
  /** Water surface Y height (kept safely below the room floor bottom at y = -0.20) */
  levelY: number;
  /** Deep/emerald to bright aqua to horizon water gradient */
  colors: [string, string, string];
  /** Wave vertical amplitude & speed */
  waveAmp: number;
  waveSpeed: number;
  /** Water sparkle glint count (rendered via single InstancedMesh) */
  glintCount: number;
  /** Drifting 3D cumulus clouds */
  clouds: boolean;
  /** Legacy detached islands toggle (false for continuous beachfront) */
  islands: boolean;
  /** Continuous beachfront sand plane under & beside the room with curved shoreline */
  beach: boolean;
  /** Number of palm trees on the beach */
  palmCount: number;
}

export interface ThemeForestConfig {
  /** Forest ground Y height (kept cleanly below room floor bottom at y = -0.20) */
  groundY: number;
  /** Number of exterior miniature maple trees around the outer perimeter */
  treeCount: number;
  /** Number of fallen maple leaves scattered on the forest ground (InstancedMesh) */
  fallenLeafCount: number;
  /** Number of gently tumbling falling maple leaves in the air (InstancedMesh) */
  fallingLeafCount: number;
}

export interface ThemeWinterConfig {
  /** Snow terrain ground Y height (kept cleanly below room floor bottom at y = -0.20) */
  groundY: number;
  /** Number of snow-covered exterior conifer trees */
  treeCount: number;
  /** Number of gently falling white snowflakes (InstancedMesh) */
  snowCount: number;
}

export interface ThemeSpringMeadowConfig {
  /** Spring meadow ground Y height (kept cleanly below room floor bottom at y = -0.20) */
  groundY: number;
  /** Number of exterior cherry blossom trees */
  treeCount: number;
}

/**
 * Per-theme exterior backdrop (sky dome gradient, seasonal particles, fog, ambient glow) configuration.
 */
export interface ThemeBackdropConfig {
  sky: [string, string];
  layers: ThemeParticleLayer[];
  fog?: string | undefined;
  glow?: { color: string; intensity: number; pulse?: string | undefined } | undefined;
  /** soft sun disc glowing behind the room (sprite, never blocks the view) */
  sun?: { color: string; opacity: number; size: number } | undefined;
  /** optional seaside ocean + clouds + sand beach exterior (summer) */
  ocean?: ThemeOceanConfig | undefined;
  /** optional autumn maple forest + fallen/falling leaves exterior (autumn) */
  forest?: ThemeForestConfig | undefined;
  /** optional winter snow village + frozen pond + cabin + campfire + conifers exterior (winter) */
  winter?: ThemeWinterConfig | undefined;
  /** optional spring cherry-blossom meadow + picnic + emerald pond exterior (spring, Stage 8-6) */
  springMeadow?: ThemeSpringMeadowConfig | undefined;
}

/**
 * Per-furniture seasonal variant descriptor allowing future seasonal stages (4-3 ~ 4-6)
 * to customize decorations, materials, or sub-meshes per furniture item without changing catalog IDs or footprints.
 */
export interface FurnitureSeasonalVariant {
  furnitureId: string;
  themeId: PersonalThemeId;
  tokens: ThemeFurnitureTokens;
  hasCustomOrnament: boolean;
}

export type SeasonalFurnitureRenderer = (props: {
  furnitureId: string;
  themeId: PersonalThemeId;
  tokens: ThemeFurnitureTokens;
  onDiaryClick?: (() => void) | undefined;
}) => ReactNode;

export interface PersonalThemeDesignSpec {
  id: PersonalThemeId;
  furniture: ThemeFurnitureTokens;
  roomShell: ThemeRoomShellConfig;
  backdrop: ThemeBackdropConfig;
  /** Optional per-furniture full model override renderers for this season */
  furnitureRenderers?: Partial<Record<string, SeasonalFurnitureRenderer>> | undefined;
  /** Optional per-furniture additive seasonal ornament renderers (e.g. sofa backrest motif, desk prop) */
  furnitureOrnaments?: Partial<Record<string, SeasonalFurnitureRenderer>> | undefined;
}

/** Base starter palette tokens (PRD v1.0 Section 4.2) used by the basic theme and as the baseline for seasonal extensions. */
export const BASIC_FURNITURE_TOKENS: ThemeFurnitureTokens = {
  ivory: "#FFF5E6",
  wood: "#D6B38A",
  woodTrim: "#C4A077",
  woodEdge: "#C4A077",
  cream: "#EADCCB",
  pink: "#F4C5CC",
  pinkDeep: "#E4ABB5",
  sage: "#BDD3B1",
  sageDeep: "#9AB88C",
  blue: "#C5DCEB",
  lavender: "#DCD0ED",
  woodRough: 0.78,
  fabricRough: 0.9,
  ceramicRough: 0.82,
  metalRough: 0.35,
  accentMetalness: 0.35,
};

const BASIC_ROOM_SHELL: ThemeRoomShellConfig = {
  wall: "#f6e7d3",
  wall2: "#efd9bd",
  floor: "#c89a6b",
  trim: "#fffaf2",
  bg: "#fdf3e6",
  light: "#fff1dc",
  dark: false,
  floorPattern: "plank",
  motif: "✿",
  motifColor: "rgba(255,255,255,0.35)",
  ambientIntensity: 0.6,
  directionalIntensity: 1.6,
};

const BASIC_BACKDROP: ThemeBackdropConfig = {
  sky: ["#fff6e8", "#efd9b8"],
  layers: [{ mode: "float", color: "#ffd98a", count: 70, size: 0.16, speed: 0.12, opacity: 0.7 }],
  glow: { color: "#ffd59a", intensity: 0.35 },
};

/** Spring palette (5-1): sakura pink #F4C5D2, cream ivory #FFF3E1, sprout green #C1D5B5, light wood #DCC19C, butter yellow #FFF0B8. */
export const SPRING_PALETTE = {
  sakura: "#F4C5D2",
  cream: "#FFF3E1",
  sprout: "#C1D5B5",
  wood: "#DCC19C",
  butter: "#FFF0B8",
} as const;

const SPRING_ROOM_SHELL: ThemeRoomShellConfig = {
  wall: SPRING_PALETTE.cream,
  wall2: "#FAE3E7",
  floor: "#EBDCC2",
  trim: "#FFF9EE",
  bg: "#FBE3E9",
  light: "#FFEFC6",
  dark: false,
  floorPattern: "plank",
  motif: "✿",
  motifColor: "rgba(244,197,210,0.75)",
  wallPattern: "blossom",
  ambientIntensity: 0.66,
  directionalIntensity: 1.45,
  ambientColor: "#FFF1E2",
  lightOffset: [4.5, 9, 6.5],
  shadowRadius: 5,
  door: {
    frame: SPRING_PALETTE.wood,
    doorway: "#7d6454",
    panel: SPRING_PALETTE.sakura,
    panelHover: "#F8D3DE",
    inset: "#F9DCE4",
    knob: SPRING_PALETTE.butter,
    blossom: "#FFF3E1",
  },
  clock: {
    body: SPRING_PALETTE.sakura,
    hourHand: "#7a5f4d",
    minuteHand: "#957a66",
    secondHand: "#E48FA8",
    center: SPRING_PALETTE.butter,
    blossom: SPRING_PALETTE.cream,
  },
};

const SPRING_BACKDROP: ThemeBackdropConfig = {
  sky: ["#F7CCDA", "#FFF3E1"],
  layers: [
    // drifting cherry petals: varied size / tumble / fall speed, kept sparse for performance
    { mode: "petal", color: SPRING_PALETTE.sakura, count: 46, size: 0.2, speed: 0.38, opacity: 0.88 },
    // warm sunlit dust motes
    { mode: "float", color: SPRING_PALETTE.butter, count: 26, size: 0.14, speed: 0.08, opacity: 0.6 },
  ],
  fog: "#FFE6EC",
  glow: { color: "#FFE9A8", intensity: 0.4 },
  sun: { color: "#FFF0B8", opacity: 0.55, size: 22 },
  springMeadow: {
    groundY: -0.22,
    treeCount: 14,
  },
};

/** Summer palette (6-1): sky #B8DFF5, mint #BCE5DB, cream #FFF5E6, sand #DEC39C, aqua #79CFCF. */
export const SUMMER_PALETTE = {
  sky: "#B8DFF5",
  mint: "#BCE5DB",
  cream: "#FFF5E6",
  sand: "#DEC39C",
  aqua: "#79CFCF",
} as const;

const SUMMER_ROOM_SHELL: ThemeRoomShellConfig = {
  wall: SUMMER_PALETTE.sky,
  wall2: SUMMER_PALETTE.sky,
  floor: "#EFE1C8",
  trim: SUMMER_PALETTE.cream,
  bg: "#D8EFFA",
  light: "#FFF7E2",
  dark: false,
  floorPattern: "sand",
  motif: "✦",
  motifColor: "rgba(255,245,230,0.58)",
  wallPattern: "summer",
  ambientIntensity: 0.68,
  directionalIntensity: 1.55,
  ambientColor: "#EEF8FF",
  lightOffset: [5, 9.5, 6],
  shadowRadius: 4,
  door: {
    frame: SUMMER_PALETTE.cream,
    doorway: "#5d7d8a",
    panel: SUMMER_PALETTE.mint,
    panelHover: "#CBECE3",
    inset: "#D9F2EB",
    knob: SUMMER_PALETTE.cream,
    shell: SUMMER_PALETTE.cream,
  },
  clock: {
    body: SUMMER_PALETTE.cream,
    hourHand: "#4A6675",
    minuteHand: "#698796",
    secondHand: SUMMER_PALETTE.aqua,
    center: SUMMER_PALETTE.aqua,
    starfish: SUMMER_PALETTE.aqua,
  },
};

const SUMMER_BACKDROP: ThemeBackdropConfig = {
  sky: [SUMMER_PALETTE.sky, SUMMER_PALETTE.cream],
  layers: [
    // soft sunlit sea-breeze sparkles outside the room
    { mode: "float", color: SUMMER_PALETTE.cream, count: 28, size: 0.14, speed: 0.08, opacity: 0.55 },
  ],
  fog: "#E5F4FA",
  glow: { color: "#FFF0C8", intensity: 0.42 },
  sun: { color: "#FFF4CC", opacity: 0.62, size: 24 },
  ocean: {
    levelY: -0.34,
    colors: ["#4EB8B8", "#7AD5D5", "#B5E4F3"],
    waveAmp: 0.055,
    waveSpeed: 0.8,
    glintCount: 36,
    clouds: true,
    islands: false,
    beach: true,
    palmCount: 1,
  },
};

/** Autumn palette (7-1): maple orange #D98B50, pumpkin yellow #F2C477, warm cream #FFF1DC, wood brown #AC7955, brick red #B86D55. */
export const AUTUMN_PALETTE = {
  maple: "#D98B50",
  pumpkin: "#F2C477",
  cream: "#FFF1DC",
  wood: "#AC7955",
  brick: "#B86D55",
} as const;

const AUTUMN_ROOM_SHELL: ThemeRoomShellConfig = {
  wall: "#F9ECD7",
  wall2: "#F5E4CA",
  floor: "#D5AC7D",
  trim: "#FFF5E4",
  bg: "#F8E3C6",
  light: "#FFF0D4",
  dark: false,
  floorPattern: "plank",
  motif: "🍁",
  motifColor: "rgba(217,139,80,0.52)",
  wallPattern: "autumn",
  ambientIntensity: 0.65,
  directionalIntensity: 1.52,
  ambientColor: "#FFF5E8",
  lightOffset: [5, 9, 6],
  shadowRadius: 4,
  door: {
    frame: "#C4956D",
    doorway: "#6E4D3A",
    panel: "#E6C6A4",
    panelHover: "#EED3B6",
    inset: "#D9A886",
    knob: AUTUMN_PALETTE.pumpkin,
    maple: AUTUMN_PALETTE.maple,
  },
  clock: {
    body: "#B8845E",
    hourHand: "#5D3E2B",
    minuteHand: "#7D5840",
    secondHand: AUTUMN_PALETTE.maple,
    center: AUTUMN_PALETTE.maple,
    maple: AUTUMN_PALETTE.maple,
  },
};

const AUTUMN_BACKDROP: ThemeBackdropConfig = {
  sky: ["#F5D0A4", AUTUMN_PALETTE.cream],
  layers: [
    // warm golden autumn sunlight motes outside the room
    { mode: "float", color: AUTUMN_PALETTE.pumpkin, count: 24, size: 0.14, speed: 0.08, opacity: 0.52 },
  ],
  fog: AUTUMN_PALETTE.cream,
  glow: { color: "#FFD99B", intensity: 0.38 },
  sun: { color: "#FFE6A8", opacity: 0.58, size: 24 },
  forest: {
    groundY: -0.22,
    treeCount: 15,
    fallenLeafCount: 90,
    fallingLeafCount: 42,
  },
};

/** Winter palette (8-1): snow #F7F5EF, ice blue #C5DEEF, dusty blue #9CAEC9, silver gray #DCDDE3, warm wood #DFCCB5. */
export const WINTER_PALETTE = {
  snow: "#F7F5EF",
  ice: "#C5DEEF",
  dusty: "#9CAEC9",
  silver: "#DCDDE3",
  wood: "#DFCCB5",
} as const;

const WINTER_ROOM_SHELL: ThemeRoomShellConfig = {
  wall: WINTER_PALETTE.ice,
  wall2: "#BCD7EA",
  floor: "#F2E8DB",
  trim: WINTER_PALETTE.snow,
  bg: "#E6F0F8",
  light: "#FFF8EE",
  dark: false,
  floorPattern: "plank",
  motif: "❄",
  motifColor: "rgba(255,255,255,0.65)",
  wallPattern: "winter",
  ambientIntensity: 0.70,
  directionalIntensity: 1.50,
  ambientColor: "#F5FAFF",
  lightOffset: [5, 9, 6],
  shadowRadius: 4,
  door: {
    frame: WINTER_PALETTE.wood,
    doorway: "#63758C",
    panel: WINTER_PALETTE.ice,
    panelHover: "#D3E7F5",
    inset: "#DCECF7",
    knob: "#F3D999",
    snowflake: WINTER_PALETTE.snow,
    arch: true,
  },
  clock: {
    body: WINTER_PALETTE.snow,
    hourHand: "#46586F",
    minuteHand: "#637892",
    secondHand: WINTER_PALETTE.dusty,
    center: WINTER_PALETTE.dusty,
    snowflake: WINTER_PALETTE.snow,
    faceColor: "#DCECF7",
  },
};

const WINTER_BACKDROP: ThemeBackdropConfig = {
  sky: [WINTER_PALETTE.ice, "#F4F7FB"],
  layers: [],
  fog: "#EEF4FA",
  glow: { color: "#FFF3DC", intensity: 0.28 },
  sun: { color: "#FFF8E4", opacity: 0.52, size: 22 },
  winter: {
    groundY: -0.22,
    treeCount: 16,
    snowCount: 90,
  },
};

/**
 * Central registry of the 5 personal-room themes (basic + 4 seasons).
 * In Stage 4-2, seasonal entries inherit the safe baseline structure so each season (spring, summer, autumn, winter)
 * can be independently designed and plugged in during subsequent stages without touching core room/store logic.
 */
export const PERSONAL_THEME_SYSTEM: Record<PersonalThemeId, PersonalThemeDesignSpec> = {
  basic: {
    id: "basic",
    furniture: BASIC_FURNITURE_TOKENS,
    roomShell: { ...BASIC_ROOM_SHELL, wallPattern: "plain" },
    backdrop: BASIC_BACKDROP,
  },
  spring: {
    id: "spring",
    furniture: { ...BASIC_FURNITURE_TOKENS },
    roomShell: SPRING_ROOM_SHELL,
    backdrop: SPRING_BACKDROP,
    // 5-2 & 5-3: spring-only designs for all 19 personal-room furniture pieces
    furnitureRenderers: {
      bed: () => createElement(SpringBed),
      desk: ({ onDiaryClick }) => createElement(SpringDesk, { onDiaryClick }),
      chair: () => createElement(SpringChair),
      sofa: () => createElement(SpringSofa),
      roundtable: () => createElement(SpringRoundTable),
      sidetable: () => createElement(SpringSideTable),
      bookshelf: () => createElement(SpringBookshelf),
      wardrobe: () => createElement(SpringWardrobe),
      dresser: () => createElement(SpringDresser),
      lamp: () => createElement(SpringLamp),
      rug: () => createElement(SpringRug),
      plant: () => createElement(SpringPlant),
      partition: () => createElement(SpringPartition),
      frame: () => createElement(SpringFrame),
      fullmirror: () => createElement(SpringFullMirror),
      vanity: () => createElement(SpringVanity),
      indoortree: () => createElement(SpringIndoorTree),
      tvstand: () => createElement(SpringTvStand),
      cushion: () => createElement(SpringCushion),
    },
  },
  summer: {
    id: "summer",
    furniture: { ...BASIC_FURNITURE_TOKENS },
    roomShell: SUMMER_ROOM_SHELL,
    backdrop: SUMMER_BACKDROP,
    // 6-2 & 6-3: summer-only designs for all 19 personal-room furniture pieces
    furnitureRenderers: {
      bed: () => createElement(SummerBed),
      desk: ({ onDiaryClick }) => createElement(SummerDesk, { onDiaryClick }),
      chair: () => createElement(SummerChair),
      sofa: () => createElement(SummerSofa),
      roundtable: () => createElement(SummerRoundTable),
      sidetable: () => createElement(SummerSideTable),
      bookshelf: () => createElement(SummerBookshelf),
      wardrobe: () => createElement(SummerWardrobe),
      dresser: () => createElement(SummerDresser),
      lamp: () => createElement(SummerLamp),
      rug: () => createElement(SummerRug),
      plant: () => createElement(SummerPlant),
      partition: () => createElement(SummerPartition),
      frame: () => createElement(SummerFrame),
      fullmirror: () => createElement(SummerFullMirror),
      vanity: () => createElement(SummerVanity),
      indoortree: () => createElement(SummerIndoorTree),
      tvstand: () => createElement(SummerTvStand),
      cushion: () => createElement(SummerCushion),
    },
  },
  autumn: {
    id: "autumn",
    furniture: { ...BASIC_FURNITURE_TOKENS },
    roomShell: AUTUMN_ROOM_SHELL,
    backdrop: AUTUMN_BACKDROP,
    // 7-2 & 7-3: autumn-only designs for all 19 personal-room furniture pieces
    furnitureRenderers: {
      bed: () => createElement(AutumnBed),
      desk: ({ onDiaryClick }) => createElement(AutumnDesk, { onDiaryClick }),
      chair: () => createElement(AutumnChair),
      sofa: () => createElement(AutumnSofa),
      roundtable: () => createElement(AutumnRoundTable),
      sidetable: () => createElement(AutumnSideTable),
      bookshelf: () => createElement(AutumnBookshelf),
      wardrobe: () => createElement(AutumnWardrobe),
      dresser: () => createElement(AutumnDresser),
      lamp: () => createElement(AutumnLamp),
      rug: () => createElement(AutumnRug),
      plant: () => createElement(AutumnPlant),
      partition: () => createElement(AutumnPartition),
      frame: () => createElement(AutumnFrame),
      fullmirror: () => createElement(AutumnFullMirror),
      vanity: () => createElement(AutumnVanity),
      indoortree: () => createElement(AutumnIndoorTree),
      tvstand: () => createElement(AutumnTvStand),
      cushion: () => createElement(AutumnCushion),
    },
  },
  winter: {
    id: "winter",
    furniture: { ...BASIC_FURNITURE_TOKENS },
    roomShell: WINTER_ROOM_SHELL,
    backdrop: WINTER_BACKDROP,
    // 8-2 & 8-3: winter-only designs for all 19 personal-room furniture pieces
    furnitureRenderers: {
      bed: () => createElement(WinterBed),
      desk: ({ onDiaryClick }) => createElement(WinterDesk, { onDiaryClick }),
      chair: () => createElement(WinterChair),
      sofa: () => createElement(WinterSofa),
      roundtable: () => createElement(WinterRoundTable),
      sidetable: () => createElement(WinterSideTable),
      bookshelf: () => createElement(WinterBookshelf),
      wardrobe: () => createElement(WinterWardrobe),
      dresser: () => createElement(WinterDresser),
      lamp: () => createElement(WinterLamp),
      rug: () => createElement(WinterRug),
      plant: () => createElement(WinterPlant),
      partition: () => createElement(WinterPartition),
      frame: () => createElement(WinterFrame),
      fullmirror: () => createElement(WinterFullMirror),
      vanity: () => createElement(WinterVanity),
      indoortree: () => createElement(WinterIndoorTree),
      tvstand: () => createElement(WinterTvStand),
      cushion: () => createElement(WinterCushion),
    },
  },
};

export function isPersonalThemeId(id: string | undefined | null): id is PersonalThemeId {
  return id === "basic" || id === "spring" || id === "summer" || id === "autumn" || id === "winter";
}

/** Resolves the full design specification for a theme ID, safely defaulting to `"basic"`. */
export function getThemeDesignSpec(themeId?: string | null): PersonalThemeDesignSpec {
  if (isPersonalThemeId(themeId)) {
    return PERSONAL_THEME_SYSTEM[themeId];
  }
  return PERSONAL_THEME_SYSTEM.basic;
}

/** Resolves the furniture color & material tokens for a theme ID. */
export function getThemeFurnitureTokens(themeId?: string | null): ThemeFurnitureTokens {
  return getThemeDesignSpec(themeId).furniture;
}

/** Resolves the room shell (wall, floor, lighting, motif) configuration for a theme ID. */
export function getThemeRoomShell(themeId?: string | null): ThemeRoomShellConfig {
  return getThemeDesignSpec(themeId).roomShell;
}

/** Resolves the exterior backdrop (sky, particles, glow) configuration for a theme ID. */
export function getThemeBackdrop(themeId?: string | null): ThemeBackdropConfig {
  return getThemeDesignSpec(themeId).backdrop;
}

/** Resolves the per-furniture seasonal variant descriptor for a furniture item under a given theme ID. */
export function getFurnitureSeasonalVariant(
  furnitureId: string,
  themeId?: string | null,
): FurnitureSeasonalVariant {
  const spec = getThemeDesignSpec(themeId);
  const hasCustomOrnament = Boolean(
    spec.furnitureRenderers?.[furnitureId] || spec.furnitureOrnaments?.[furnitureId],
  );
  return {
    furnitureId,
    themeId: spec.id,
    tokens: spec.furniture,
    hasCustomOrnament,
  };
}
