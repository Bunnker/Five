import {
  isReviewedColorCode,
  reviewedColorPalette,
  type ReviewedColorCode,
} from "../../../web/src/lib/color-palette";
import type { Color } from "./content";

export type SpriteView = {
  src: string;
  imageStyle: string;
  frameStyle: string;
};
export type SilkSwatchView = Color & SpriteView & { available: boolean };
export type AccessoryItemView = SpriteView & {
  id: string;
  name: string;
  colorName: string;
  use: string;
};

const ELEMENT_VISUALS = {
  火: { row: 0, text: "#B32E24", colors: ["red", "orange", "purple", "pink_family"] },
  木: {
    row: 1,
    text: "#17634A",
    colors: ["green", "cyan", "emerald", "lake_blue", "light_green_family"],
  },
  金: { row: 2, text: "#855710", colors: ["white", "ivory", "silver", "gold", "light_family"] },
  水: {
    row: 3,
    text: "#173759",
    colors: ["black", "navy", "royal_blue", "dark_green", "dark_gray_family"],
  },
  土: {
    row: 4,
    text: "#663B1C",
    colors: ["yellow", "coffee", "brown", "khaki", "dark_brown_family"],
  },
} as const;

type Element = keyof typeof ELEMENT_VISUALS;

function isElement(value: string): value is Element {
  return Object.prototype.hasOwnProperty.call(ELEMENT_VISUALS, value);
}

function percent(value: number): string {
  return `${Number(value.toFixed(6))}%`;
}

function sprite(
  src: string,
  imageWidth: number,
  imageHeight: number,
  tileWidth: number,
  tileHeight: number,
  x: number,
  y: number,
): SpriteView {
  // image 的 left/top 按裁图框计算，不沿用 CSS background-position 的剩余空间分母。
  return {
    src,
    imageStyle: `position:absolute;width:${percent((imageWidth / tileWidth) * 100)};height:${percent((imageHeight / tileHeight) * 100)};left:${percent((-x / tileWidth) * 100)};top:${percent((-y / tileHeight) * 100)};max-width:none;`,
    frameStyle: `height:0;padding-top:${percent((tileHeight / tileWidth) * 100)};`,
  };
}

function reviewedCode(color: Color): ReviewedColorCode | undefined {
  if (isReviewedColorCode(color.colorCode)) return color.colorCode;
  return (Object.keys(reviewedColorPalette) as ReviewedColorCode[]).find(
    (code) => reviewedColorPalette[code].name === color.name,
  );
}

export function silkSwatch(color: Color, element: string): SilkSwatchView {
  const fallback: SilkSwatchView = {
    ...color,
    src: "",
    imageStyle: "",
    frameStyle: "height:0;padding-top:98.340249%;",
    available: false,
  };
  if (!isElement(element)) return fallback;
  const group = ELEMENT_VISUALS[element];
  const code = reviewedCode(color);
  const column = code ? (group.colors as readonly string[]).indexOf(code) : -1;
  if (column < 0) return fallback;
  // 768px 应用图是原图等比例缩放；保留1254px原图的校准坐标计算百分比，避免切掉布边。
  const tileWidth = 1205 / 5;
  const tileHeight = 1185 / 5;
  return {
    ...color,
    ...sprite(
      "/assets/silk-color-atlas.png",
      1254,
      1254,
      tileWidth,
      tileHeight,
      24.5 + column * tileWidth,
      32.5 + group.row * tileHeight,
    ),
    available: true,
  };
}

const ACCESSORY_COLORS: Record<Element, readonly [string, string, string]> = {
  火: ["红色", "红色", "红色"],
  木: ["绿色", "绿色", "绿色"],
  金: ["乳白", "乳白", "金色"],
  水: ["藏青", "藏青", "宝蓝"],
  土: ["卡其", "卡其", "棕色"],
};
const ACCESSORIES = [
  { id: "scarf", name: "丝巾", use: "系在领口" },
  { id: "bag", name: "包", use: "随身带一只" },
  { id: "earrings", name: "耳饰", use: "耳边添一点" },
] as const;

export function accessoryItems(element: string): AccessoryItemView[] {
  if (!isElement(element)) return [];
  const tileWidth = 617 / 3;
  const tileHeight = 1024 / 5;
  return ACCESSORIES.map((item, column) => ({
    ...item,
    id: `${element}-${item.id}`,
    colorName: ACCESSORY_COLORS[element][column] ?? "",
    ...sprite(
      "/assets/accessory-atlas.jpg",
      617,
      1024,
      tileWidth,
      tileHeight,
      column * tileWidth,
      ELEMENT_VISUALS[element].row * tileHeight,
    ),
  }));
}

export function elementStyle(element: string): string {
  return `color:${isElement(element) ? ELEMENT_VISUALS[element].text : "#3D3833"};`;
}
