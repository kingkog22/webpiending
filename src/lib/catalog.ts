// Static game data: furniture, themes, streak rewards, clover economy.
export type ThemeId = "basic" | "witch" | "princess" | "christmas";

/** floor: stands on the floor and blocks space · flat: lies on floor, others may stand on it · top: small prop, may sit on surfaces */
export type PlacementKind = "floor" | "flat" | "top";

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
  /** limited item: never sold, only listed for users who own it */
  limited?: true;
}

export const FURNITURE: FurnitureDef[] = [
  { id: "bed", name: "침대", emoji: "🛏️", price: 0, theme: "basic", footprint: [1.6, 2.4], kind: "floor", surface: { height: 0.63, size: [1.4, 1.9], offset: [0, 0.2] } },
  { id: "desk", name: "책상", emoji: "🪑", price: 0, theme: "basic", footprint: [2, 1], kind: "floor", surface: { height: 0.87, size: [1.9, 0.85], reserved: [{ at: [0.2, 0.05], size: [1.0, 0.8] }, { at: [0.82, -0.3], size: [0.24, 0.24] }] } },
  { id: "chair", name: "책상 의자", emoji: "💺", price: 0, theme: "basic", footprint: [0.6, 0.6], kind: "floor" },
  { id: "bookshelf", name: "책장", emoji: "📚", price: 0, theme: "basic", footprint: [1.4, 0.6], kind: "floor", surface: { height: 1.8, size: [1.3, 0.5] } },
  { id: "wardrobe", name: "옷장", emoji: "🚪", price: 0, theme: "basic", footprint: [1.4, 0.8], kind: "floor" },
  { id: "rug", name: "러그", emoji: "🟣", price: 0, theme: "basic", footprint: [2.0, 1.6], kind: "flat" },
  { id: "vase", name: "화병", emoji: "🌷", price: 0, theme: "basic", footprint: [0.4, 0.4], kind: "top" },
  { id: "lamp", name: "스탠드 조명", emoji: "💡", price: 12, theme: "basic", footprint: [0.45, 0.45], kind: "top" },
  { id: "plant", name: "몬스테라 화분", emoji: "🪴", price: 15, theme: "basic", footprint: [0.6, 0.6], kind: "top" },
  { id: "sofa", name: "말랑 소파", emoji: "🛋️", price: 38, theme: "basic", footprint: [2, 0.9], kind: "floor" },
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
];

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
}

export const THEMES: ThemeDef[] = [
  { id: "basic", name: "기본", emoji: "🏠", ticketCost: 0, wall: "#fbf6ee", wall2: "#f4ece0", floor: "#ead7bf", bg: "#fffaf3" },
  { id: "witch", name: "마녀", emoji: "🧙", ticketCost: 1, wall: "#d9cdf0", wall2: "#c8b8e8", floor: "#9c87b8", bg: "#efe8fa" },
  { id: "princess", name: "공주", emoji: "👸", ticketCost: 1, wall: "#fbdbe6", wall2: "#f6c8d8", floor: "#f3e1c8", bg: "#fff0f5" },
  { id: "christmas", name: "크리스마스", emoji: "🎅", ticketCost: 2, wall: "#e0efe6", wall2: "#cfe6d8", floor: "#c9a882", bg: "#eef7f1" },
];
export const themeById = (id: ThemeId) => THEMES.find((t) => t.id === id)!;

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

export const STREAK_REWARDS: { days: number; rewards: Reward[] }[] = [
  { days: 3, rewards: [{ kind: "clover", amount: 10 }] },
  { days: 7, rewards: [{ kind: "clover", amount: 25 }, { kind: "fashionTicket", amount: 1 }] },
  { days: 15, rewards: [{ kind: "clover", amount: 50 }, { kind: "ticket", amount: 2 }] },
  { days: 30, rewards: [{ kind: "clover", amount: 100 }, { kind: "ticket", amount: 5 }] },
];

export const ECONOMY = {
  startClovers: 120,
  firstDiaryOfDay: 5,
  extraDiary: 0,
  startTickets: 1,
};
