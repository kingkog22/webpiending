// Static game data: furniture, themes, streak rewards, clover economy.
export type SeasonalThemeId = "spring" | "summer" | "autumn" | "winter";
export type LegacyThemeId = "witch" | "princess" | "christmas";
export type ThemeId = "basic" | SeasonalThemeId | LegacyThemeId;

/**
 * floor: stands on the floor and blocks space
 * flat: lies on floor, others may stand on it
 * top: small prop, may sit on surfaces or floor
 * cushion: snaps only to designated spots on bed or sofa (never placed freely on floor)
 */
export type PlacementKind = "floor" | "flat" | "top" | "cushion";

/** A flat area on top of a furniture piece where "top" props can be placed (local coords). */
export interface Surface {
  height: number;
  size: [number, number]; // x, z
  offset?: [number, number];
  /** local areas already taken by built-in decor (e.g. the diary on the desk) */
  reserved?: { at: [number, number]; size: [number, number] }[];
}

export interface FurnitureDef {
  id: string;
  name: string;
  emoji: string;
  price: number; // clovers; 0 = not sold in shop
  theme: ThemeId;
  footprint: [number, number]; // x, z size for clamping / collision
  kind: PlacementKind;
  surface?: Surface;
  wall?: boolean;
  /**
   * Distance from local origin (0, 0) to the actual 3D mesh back surface along local -z.
   * When set, wall clamping lets the back side sit flush against the back (-z) or left (-x) wall
   * without shrinking its furniture-to-furniture collision footprint.
   */
  wallBackExtent?: number;
  /** limited item: never sold, only listed for users who own it */
  limited?: true;
  /** Essential starter furniture in personal room (bed, desk, chair): free, always placed once, cannot be bought again or stored/removed */
  fixed?: true;
  /** Whether an essential starter furniture item can be moved and rotated in the room */
  movable?: boolean;
  /** Part of the 19-item personal room catalog (3 fixed + 16 purchasable) */
  personalCatalog?: true;
  /** Sold in the personal room furniture shop (16 items totaling 1,440 clovers) */
  personalShop?: true;
  /** Sold exclusively in the shared room furniture shop (21 items totaling 1,590 clovers) */
  sharedShop?: true;
  /** Retired shared-shop furniture kept only for backward compatibility with existing rooms/snapshots */
  retired?: true;
  /** Allowed host furniture IDs for snap-only items like cushion */
  snapTargets?: ("bed" | "sofa")[];
}

/**
 * Personal-room 19 furniture items (3 fixed + 16 purchasable = 1,440 clovers)
 * plus legacy/shared-room items preserved for backward compatibility and shared rooms.
 */
export const FURNITURE: FurnitureDef[] = [
  // ---- 5-1. 무료 기본 필수 가구 3종 (0 클로버, 이동·회전 가능, 보관·삭제·중복 불가) ----
  { id: "bed", name: "침대", emoji: "🛏️", price: 0, theme: "basic", footprint: [1.6, 2.4], kind: "floor", fixed: true, movable: true, personalCatalog: true, surface: { height: 0.63, size: [1.4, 1.9], offset: [0, 0.2] } },
  { id: "desk", name: "책상", emoji: "🪑", price: 0, theme: "basic", footprint: [2, 1], kind: "floor", fixed: true, movable: true, personalCatalog: true, surface: { height: 0.87, size: [1.9, 0.85], reserved: [{ at: [0.2, 0.05], size: [1.0, 0.8] }, { at: [0.82, -0.3], size: [0.24, 0.24] }] } },
  { id: "chair", name: "의자", emoji: "💺", price: 0, theme: "basic", footprint: [0.6, 0.6], kind: "floor", fixed: true, movable: true, personalCatalog: true },

  // ---- 5-2. 클로버 구매 가구 16종 (총 1,440 클로버) ----
  // 1. 소파 (50)
  { id: "sofa", name: "소파", emoji: "🛋️", price: 50, theme: "basic", footprint: [2, 0.9], kind: "floor", personalCatalog: true, personalShop: true },
  // 2. 원형 테이블 (50)
  { id: "roundtable", name: "원형 테이블", emoji: "⚪", price: 50, theme: "basic", footprint: [1.1, 1.1], kind: "floor", personalCatalog: true, personalShop: true, surface: { height: 0.68, size: [0.9, 0.9] } },
  // 3. 협탁 (50)
  { id: "sidetable", name: "협탁", emoji: "🛎️", price: 50, theme: "basic", footprint: [0.7, 0.7], kind: "floor", personalCatalog: true, personalShop: true, surface: { height: 0.58, size: [0.58, 0.58] } },
  // 4. 책장 (100)
  { id: "bookshelf", name: "책장", emoji: "📚", price: 100, theme: "basic", footprint: [1.4, 0.6], kind: "floor", personalCatalog: true, personalShop: true, surface: { height: 1.8, size: [1.3, 0.5] } },
  // 5. 옷장 (100)
  { id: "wardrobe", name: "옷장", emoji: "🚪", price: 100, theme: "basic", footprint: [1.4, 0.8], kind: "floor", personalCatalog: true, personalShop: true },
  // 6. 서랍장 (100)
  { id: "dresser", name: "서랍장", emoji: "🗄️", price: 100, theme: "basic", footprint: [1.2, 0.65], kind: "floor", personalCatalog: true, personalShop: true, surface: { height: 0.92, size: [1.1, 0.55] } },
  // 7. 스탠드 조명 (50)
  { id: "lamp", name: "스탠드 조명", emoji: "💡", price: 50, theme: "basic", footprint: [0.45, 0.45], kind: "top", personalCatalog: true, personalShop: true },
  // 8. 러그 (50)
  { id: "rug", name: "러그", emoji: "🟣", price: 50, theme: "basic", footprint: [2.0, 1.6], kind: "flat", personalCatalog: true, personalShop: true },
  // 9. 화분 (50)
  { id: "plant", name: "화분", emoji: "🪴", price: 50, theme: "basic", footprint: [0.6, 0.6], kind: "top", personalCatalog: true, personalShop: true },
  // 10. 파티션 (100)
  { id: "partition", name: "파티션", emoji: "🪟", price: 100, theme: "basic", footprint: [1.5, 0.25], kind: "floor", personalCatalog: true, personalShop: true },
  // 11. 액자 (50)
  { id: "frame", name: "액자", emoji: "🖼️", price: 50, theme: "basic", footprint: [0.5, 0.35], kind: "top", personalCatalog: true, personalShop: true },
  // 12. 전신거울 (100)
  { id: "fullmirror", name: "전신거울", emoji: "🪞", price: 100, theme: "basic", footprint: [0.75, 0.45], kind: "floor", personalCatalog: true, personalShop: true },
  // 13. 화장대 (180)
  { id: "vanity", name: "화장대", emoji: "💄", price: 180, theme: "basic", footprint: [1.3, 0.7], kind: "floor", personalCatalog: true, personalShop: true, surface: { height: 0.78, size: [1.15, 0.55], reserved: [{ at: [0, -0.18], size: [0.7, 0.2] }] } },
  // 14. 실내 장식 나무 (180)
  { id: "indoortree", name: "실내 장식 나무", emoji: "🌳", price: 180, theme: "basic", footprint: [1.1, 1.1], kind: "floor", personalCatalog: true, personalShop: true },
  // 15. TV장 일체형 TV (180)
  { id: "tvstand", name: "TV장 일체형 TV", emoji: "📺", price: 180, theme: "basic", footprint: [1.8, 0.65], kind: "floor", personalCatalog: true, personalShop: true, surface: { height: 0.52, size: [1.65, 0.5], reserved: [{ at: [0, 0], size: [1.1, 0.35] }] } },
  // 16. 침대·소파용 쿠션 (50)
  { id: "cushion", name: "침대·소파용 쿠션", emoji: "🛋️", price: 50, theme: "basic", footprint: [0.42, 0.42], kind: "cushion", personalCatalog: true, personalShop: true, snapTargets: ["bed", "sofa"] },

  // ---- 공유룸 및 과거 스냅샷·한정 보상 호환용 가구 (개인룸 상점 미노출) ----
  { id: "vase", name: "화병", emoji: "🌷", price: 0, theme: "basic", footprint: [0.4, 0.4], kind: "top" },
  { id: "beanbag", name: "빈백", emoji: "🫘", price: 20, theme: "basic", footprint: [1, 1], kind: "floor" },
  { id: "cauldron", name: "마법 가마솥", emoji: "🧪", price: 30, theme: "witch", footprint: [1, 1], kind: "floor" },
  { id: "broom", name: "빗자루", emoji: "🧹", price: 10, theme: "witch", footprint: [0.4, 0.4], kind: "floor" },
  { id: "crystal", name: "수정구슬", emoji: "🔮", price: 45, theme: "witch", footprint: [0.5, 0.5], kind: "top" },
  { id: "pumpkin", name: "호박 랜턴", emoji: "🎃", price: 8, theme: "witch", footprint: [0.6, 0.6], kind: "top" },
  { id: "canopy", name: "캐노피 침대", emoji: "👑", price: 50, theme: "princess", footprint: [1.8, 2.4], kind: "floor", surface: { height: 0.63, size: [1.4, 1.9], offset: [0, 0.2] } },
  { id: "mirror", name: "공주 거울", emoji: "🪞", price: 25, theme: "princess", footprint: [0.8, 0.4], kind: "floor", surface: { height: 0.8, size: [0.65, 0.3] } },
  { id: "heartchair", name: "하트 의자", emoji: "💗", price: 18, theme: "princess", footprint: [0.8, 0.8], kind: "floor" },
  { id: "cake", name: "케이크 스탠드", emoji: "🍰", price: 6, theme: "princess", footprint: [0.45, 0.45], kind: "top" },
  { id: "tree", name: "크리스마스 트리", emoji: "🎄", price: 40, theme: "christmas", footprint: [1.2, 1.2], kind: "floor" },
  { id: "gift", name: "선물 상자", emoji: "🎁", price: 5, theme: "christmas", footprint: [0.5, 0.5], kind: "top" },
  { id: "snowman", name: "눈사람", emoji: "⛄", price: 22, theme: "christmas", footprint: [0.8, 0.8], kind: "floor" },
  { id: "acornsquirrel", name: "도토리 다람쥐 피규어", emoji: "🐿️", price: 0, theme: "basic", footprint: [0.36, 0.36], kind: "top", limited: true },
  { id: "fireplace", name: "벽난로", emoji: "🔥", price: 48, theme: "christmas", footprint: [1.8, 0.7], kind: "floor", surface: { height: 1.41, size: [1.9, 0.6], offset: [0, 0.05] } },

  // ---- 6-2. 공유룸 전용 클로버 구매 가구 21종 (총 1,590 클로버) ----
  { id: "trampoline", name: "트램펄린", emoji: "🤸", price: 130, theme: "basic", footprint: [1.5, 1.5], kind: "floor", sharedShop: true },
  { id: "rockinghorse", name: "흔들목마", emoji: "🐴", price: 100, theme: "basic", footprint: [1.1, 0.7], kind: "floor", sharedShop: true },
  { id: "clawmachine", name: "인형뽑기 기계", emoji: "🧸", price: 90, theme: "basic", footprint: [1.0, 0.9], kind: "floor", wallBackExtent: 0.42, sharedShop: true },
  { id: "arcademachine", name: "아케이드 게임기", emoji: "🕹️", price: 80, theme: "basic", footprint: [0.9, 0.85], kind: "floor", wallBackExtent: 0.37, sharedShop: true },
  { id: "ballpit", name: "볼풀장", emoji: "🎪", price: 150, theme: "basic", footprint: [1.8, 1.8], kind: "floor", sharedShop: true },
  { id: "swing", name: "그네", emoji: "🎠", price: 120, theme: "basic", footprint: [1.5, 1.1], kind: "floor", sharedShop: true },
  { id: "sharedtv", name: "대형 TV + TV장", emoji: "📺", price: 80, theme: "basic", footprint: [1.8, 0.65], kind: "floor", wallBackExtent: 0.28, sharedShop: true, surface: { height: 0.52, size: [1.65, 0.5], reserved: [{ at: [0, 0], size: [1.1, 0.35] }] } },
  { id: "photobooth", name: "포토부스", emoji: "📸", price: 70, theme: "basic", footprint: [1.3, 1.1], kind: "floor", wallBackExtent: 0.52, sharedShop: true },
  { id: "campingtent", name: "캠핑 텐트", emoji: "⛺", price: 70, theme: "basic", footprint: [1.7, 1.6], kind: "floor", sharedShop: true },
  { id: "boardgametable", name: "보드게임 테이블", emoji: "🎲", price: 60, theme: "basic", footprint: [1.3, 1.3], kind: "floor", sharedShop: true, surface: { height: 0.68, size: [1.1, 1.1] } },
  { id: "popcorn", name: "팝콘 기계", emoji: "🍿", price: 30, theme: "basic", footprint: [0.85, 0.75], kind: "floor", wallBackExtent: 0.31, sharedShop: true },
  // 공유룸 전용 추가 가구 10종
  { id: "campfire", name: "모닥불", emoji: "🔥", price: 70, theme: "basic", footprint: [1.1, 1.1], kind: "floor", sharedShop: true },
  { id: "karaokebooth", name: "미니 노래방 부스", emoji: "🎤", price: 80, theme: "basic", footprint: [1.3, 1.05], kind: "floor", wallBackExtent: 0.5, sharedShop: true },
  { id: "guestboard", name: "공유 방명록 보드", emoji: "📌", price: 40, theme: "basic", footprint: [0.95, 0.45], kind: "floor", wallBackExtent: 0.27, sharedShop: true },
  { id: "kotatsu", name: "코타츠", emoji: "🍊", price: 65, theme: "basic", footprint: [1.75, 1.75], kind: "floor", sharedShop: true, surface: { height: 0.44, size: [0.95, 0.95], reserved: [{ at: [0, 0], size: [0.65, 0.55] }] } },
  { id: "minipiano", name: "미니 피아노", emoji: "🎹", price: 85, theme: "basic", footprint: [1.25, 1.0], kind: "floor", wallBackExtent: 0.4, sharedShop: true },
  { id: "turntable", name: "LP 턴테이블 + 레코드 선반", emoji: "💿", price: 55, theme: "basic", footprint: [1.1, 0.55], kind: "floor", wallBackExtent: 0.26, sharedShop: true },
  { id: "sharedfireplace", name: "벽난로", emoji: "🧱", price: 75, theme: "basic", footprint: [1.5, 0.65], kind: "floor", wallBackExtent: 0.28, sharedShop: true, surface: { height: 1.24, size: [1.4, 0.52], reserved: [{ at: [0, 0], size: [1.2, 0.36] }] } },
  { id: "bunnybeanbag", name: "토끼 빈백 의자", emoji: "🐰", price: 45, theme: "basic", footprint: [0.95, 0.95], kind: "floor", wallBackExtent: 0.44, sharedShop: true },
  { id: "bearbeanbag", name: "곰돌이 빈백 의자", emoji: "🐻", price: 45, theme: "basic", footprint: [0.95, 0.95], kind: "floor", wallBackExtent: 0.44, sharedShop: true },
  { id: "leafchair", name: "잎사귀 의자", emoji: "🍃", price: 50, theme: "basic", footprint: [0.9, 0.9], kind: "floor", wallBackExtent: 0.38, sharedShop: true },

  // ---- 공유룸 상점 제외(구버전 호환용 5종 — 상점 및 무료 기본 가구 목록 미노출) ----
  { id: "cottoncandy", name: "솜사탕 가게", emoji: "🍭", price: 40, theme: "basic", footprint: [1.1, 0.8], kind: "floor", retired: true },
  { id: "minifountain", name: "미니 분수", emoji: "⛲", price: 40, theme: "basic", footprint: [1.1, 1.1], kind: "floor", retired: true },
  { id: "balloonarch", name: "풍선 아치", emoji: "🎈", price: 30, theme: "basic", footprint: [1.6, 0.5], kind: "floor", retired: true },
  { id: "jukebox", name: "주크박스", emoji: "🎶", price: 70, theme: "basic", footprint: [0.9, 0.6], kind: "floor", retired: true },
  { id: "neonsign", name: "네온사인 조명", emoji: "✨", price: 20, theme: "basic", footprint: [0.5, 0.4], kind: "top", retired: true },
];

/** 19 personal-room furniture items (3 fixed + 16 shop items). */
export const PERSONAL_FURNITURE: FurnitureDef[] = FURNITURE.filter((f) => f.personalCatalog);

/** 16 purchasable personal-room furniture items (sum = 1,440 clovers). */
export const PERSONAL_SHOP_FURNITURE: FurnitureDef[] = FURNITURE.filter((f) => f.personalShop);

/** 21 purchasable shared-room furniture items (sum = 1,590 clovers). */
export const SHARED_SHOP_FURNITURE: FurnitureDef[] = FURNITURE.filter((f) => f.sharedShop);

/** limited furniture shows up only for owners; everything else follows the normal rules */
export const isFurnitureVisible = (id: string, owned: string[]) => !furnitureById(id)?.limited || owned.includes(id);

export const furnitureById = (id: string) => FURNITURE.find((f) => f.id === id);

export interface ThemeDef {
  id: ThemeId;
  name: string;
  emoji: string;
  ticketCost: number;
  wall: string;
  wall2: string;
  floor: string;
  bg: string;
  /** false = design unfinished: hidden from purchase/apply for general users (dev preview only). */
  released?: boolean | undefined;
}

/** All 5 personal-room themes released to general users (basic free + 4 seasonal themes at 1 ticket each). */
export const PERSONAL_THEME_CATALOG: ThemeDef[] = [
  { id: "basic", name: "기본", emoji: "🏠", ticketCost: 0, wall: "#fbf6ee", wall2: "#f4ece0", floor: "#ead7bf", bg: "#fffaf3", released: true },
  { id: "spring", name: "봄", emoji: "🌸", ticketCost: 1, wall: "#FFF3E1", wall2: "#FAE3E7", floor: "#EBDCC2", bg: "#FBE3E9", released: true },
  { id: "summer", name: "여름", emoji: "🌊", ticketCost: 1, wall: "#B8DFF5", wall2: "#B8DFF5", floor: "#EFE1C8", bg: "#D8EFFA", released: true },
  { id: "autumn", name: "가을", emoji: "🍁", ticketCost: 1, wall: "#F9ECD7", wall2: "#F5E4CA", floor: "#D5AC7D", bg: "#F8E3C6", released: true },
  { id: "winter", name: "겨울", emoji: "❄️", ticketCost: 1, wall: "#C5DEEF", wall2: "#BCD7EA", floor: "#F2E8DB", bg: "#E6F0F8", released: true },
];

/** Themes general users can purchase & apply (released only — excludes legacy witch/princess/christmas). */
export const THEMES: ThemeDef[] = PERSONAL_THEME_CATALOG.filter((t) => t.released !== false);

/** Returns true for any registered personal theme that supports free preview (excludes legacy themes). */
export const isPreviewablePersonalTheme = (id: string | undefined | null): id is ThemeId =>
  !!id && THEMES.some((t) => t.id === id);

export const previewThemeById = (id: ThemeId | string): ThemeDef =>
  PERSONAL_THEME_CATALOG.find((t) => t.id === id) ?? LEGACY_THEMES.find((t) => t.id === id) ?? PERSONAL_THEME_CATALOG[0]!;

/** Legacy themes removed from new purchase/application, preserved only so past diary room snapshots render with their original look. */
export const LEGACY_THEMES: ThemeDef[] = [
  { id: "witch", name: "마녀", emoji: "🧙", ticketCost: 1, wall: "#d9cdf0", wall2: "#c8b8e8", floor: "#9c87b8", bg: "#efe8fa" },
  { id: "princess", name: "공주", emoji: "👸", ticketCost: 1, wall: "#fbdbe6", wall2: "#f6c8d8", floor: "#f3e1c8", bg: "#fff0f5" },
  { id: "christmas", name: "크리스마스", emoji: "🎅", ticketCost: 1, wall: "#e0efe6", wall2: "#cfe6d8", floor: "#c9a882", bg: "#eef7f1" },
];

/** Returns true only if `id` is registered in the active `THEMES` catalog and can be purchased/applied. */
export const isAvailableTheme = (id: string | undefined | null): id is ThemeId =>
  !!id && THEMES.some((t) => t.id === id);

/** Resolves active or legacy snapshot theme definitions; falls back to "basic" only for unknown/unregistered theme ids. */
export const themeById = (id: ThemeId | string): ThemeDef =>
  THEMES.find((t) => t.id === id) ?? LEGACY_THEMES.find((t) => t.id === id) ?? THEMES[0]!;

export const ROOM_COLORS = [
  { id: "white", name: "화이트", wall: "#ffffff", wall2: "#f5f5f5", floor: "#efe7dc" },
  { id: "ivory", name: "아이보리", wall: "#fbf4e4", wall2: "#f4ead2", floor: "#e8d3b4" },
  { id: "pink", name: "핑크", wall: "#fde2ea", wall2: "#f8d0dc", floor: "#f0dcc8" },
  { id: "lavender", name: "라벤더", wall: "#e7defa", wall2: "#d9cdf3", floor: "#dccfe0" },
  { id: "sky", name: "하늘색", wall: "#dcecfb", wall2: "#cbe1f6", floor: "#d9d2c4" },
  { id: "mint", name: "민트", wall: "#daf3e8", wall2: "#c8ebdc", floor: "#dccdb4" },
];

export type Reward =
  | { kind: "clover"; amount: number }
  | { kind: "furniture"; id: string }
  | { kind: "ticket"; amount: number }
  /** fashion item reward; id unset = item not decided yet ("준비 중"), nothing is granted */
  | { kind: "fashion"; id?: string }
  /** personal fashion draw ticket (same balance used by the 패션 뽑기 screen) */
  | { kind: "fashionTicket"; amount: number };

/** Consecutive personal diary writing tiers (clovers for first diary of the day). */
export const DIARY_TIERS = [
  { minDay: 1, maxDay: 7, clovers: 24, label: "연속 1~7일" },
  { minDay: 8, maxDay: 21, clovers: 30, label: "연속 8~21일" },
  { minDay: 22, maxDay: Infinity, clovers: 35, label: "연속 22일 이후" },
] as const;

export function diaryCloversForStreak(streak: number): number {
  const s = Math.max(1, streak);
  if (s <= 7) return 24;
  if (s <= 21) return 30;
  return 35;
}

export function nextDiaryTierInfo(streak: number): { nextDay: number; nextClovers: number } | null {
  if (streak < 8) return { nextDay: 8, nextClovers: 30 };
  if (streak < 22) return { nextDay: 22, nextClovers: 35 };
  return null;
}

/** Consecutive personal diary writing milestones (+20 clovers each at 7, 14, 21, 28 days). */
export const STREAK_REWARDS: { days: number; rewards: Reward[] }[] = [
  { days: 7, rewards: [{ kind: "clover", amount: 20 }] },
  { days: 14, rewards: [{ kind: "clover", amount: 20 }] },
  { days: 21, rewards: [{ kind: "clover", amount: 20 }] },
  { days: 28, rewards: [{ kind: "clover", amount: 20 }] },
];

/** Cumulative personal diary day milestones for theme exchange tickets (1 ticket each at 7, 14, 21, 28 days). */
export const TICKET_MILESTONES: { count: number; tickets: number }[] = [
  { count: 7, tickets: 1 },
  { count: 14, tickets: 1 },
  { count: 21, tickets: 1 },
  { count: 28, tickets: 1 },
];

export const ECONOMY = {
  startClovers: 150,
  firstDiaryOfDay: 24,
  extraDiary: 0,
  startTickets: 1,
};
