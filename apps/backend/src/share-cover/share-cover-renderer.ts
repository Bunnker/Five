import { createHash } from "node:crypto";
import type { components } from "@five/api-contract";
import sharp from "sharp";
import { glyphs } from "./glyphs.generated";
import { guoxueLogoBase64, guoxueLogoSha256 } from "./guoxue-logo.generated";
import { portraitBase64 } from "./portrait.generated";

type DailyContent = components["schemas"]["DailyContent"];
export type ShareCoverFormat = components["schemas"]["ShareCoverFormat"];
type GlyphFace = "print" | "brush" | "label";
type GlyphFaceOverrides = Readonly<Record<string, GlyphFace>>;
// The cache identity binds layout AND the exact licensed glyphs / existing portrait bytes.
export const SHARE_COVER_TEMPLATE = `daily-sign-v5-${createHash("sha256")
  .update(JSON.stringify(glyphs))
  .update(portraitBase64)
  .update(guoxueLogoSha256)
  .digest("hex")
  .slice(0, 16)}`;

export function shareCoverKey(
  date: string,
  version: string,
  format: ShareCoverFormat,
  audience?: "women" | "men",
): string {
  const hash = createHash("sha256")
    .update(
      JSON.stringify([
        SHARE_COVER_TEMPLATE,
        date,
        version,
        ...(audience === undefined ? [] : [audience]),
      ]),
    )
    .digest("hex");
  return `cover-${date}-${hash}-${format}.png`;
}

function text(
  value: string,
  x: number,
  y: number,
  size: number,
  face: GlyphFace = "print",
  color = "#333d34",
  maxWidth = 940,
  faceOverrides?: GlyphFaceOverrides,
): string {
  const letters = textGlyphs(value, face, faceOverrides);
  const width = letters.reduce((sum, glyph) => sum + (glyph.advance / glyph.units) * size, 0);
  const actualSize = width > maxWidth ? (size * maxWidth) / width : size;
  let left = x;
  return letters
    .map((glyph) => {
      const scale = actualSize / glyph.units;
      const path = `<path fill="${color}" transform="translate(${left} ${y}) scale(${scale} ${-scale})" d="${glyph.d}"/>`;
      left += glyph.advance * scale;
      return path;
    })
    .join("");
}

function textGlyphs(value: string, face: GlyphFace, faceOverrides?: GlyphFaceOverrides) {
  return [...value].map((character) => {
    const overrideFace = faceOverrides?.[character];
    const glyph =
      (overrideFace ? glyphs[overrideFace]?.[character] : undefined) ??
      glyphs[face]?.[character] ??
      glyphs.print?.[character] ??
      glyphs.label?.[character];
    if (!glyph) throw new Error("Share cover text contains an unsupported glyph");
    return glyph;
  });
}

function renderedTextWidth(
  value: string,
  size: number,
  face: GlyphFace,
  maxWidth: number,
  faceOverrides?: GlyphFaceOverrides,
): number {
  const width = textGlyphs(value, face, faceOverrides).reduce(
    (sum, glyph) => sum + (glyph.advance / glyph.units) * size,
    0,
  );
  return Math.min(width, maxWidth);
}

/** Fixed outlines and the approved original portrait render identically on every Worker. */
export function shareCoverSvg(content: DailyContent | null, format: ShareCoverFormat): string {
  return dailySignSvg(content, format === "timeline" ? 1000 : 800);
}

function dailySignSvg(content: DailyContent | null, height: number, code?: Buffer): string {
  const poster = Boolean(code);
  const square = height > 800;
  const photoY = square ? 280 : 170;
  const photoHeight = square ? 570 : 549;
  const photoWidth = (photoHeight * 536) / 784;
  const photoX = 940 - photoWidth;
  const logoWidth = Math.min(photoWidth - 16, square ? 350 : 330);
  const logoHeight = (logoWidth * 233) / 679;
  const logoX = photoX + (photoWidth - logoWidth) / 2;
  const logoY = square ? 105 : 28;
  const date = content
    ? `${content.fortuneDate.slice(0, 4)}年${Number(content.fortuneDate.slice(5, 7))}月${Number(content.fortuneDate.slice(8, 10))}日`
    : "每日五行";
  const calendar = content?.calendar;
  const ganzhi =
    calendar?.ganzhiYear && calendar.ganzhiMonth
      ? `${calendar.ganzhiYear}年 ${calendar.ganzhiMonth}月 ${calendar.ganzhiDay}日`
      : calendar
        ? `${calendar.ganzhiDay}日`
        : "";
  const footer = square ? 925 : 748;
  const footerText = "查看当日五行穿衣 吉色穿搭";
  const footerTextX = 52;
  const footerTextSize = 34;
  const footerTextOverrides = { 衣: "brush" } as const;
  const footerArrowX =
    footerTextX +
    renderedTextWidth(footerText, footerTextSize, "label", 880, footerTextOverrides) +
    18;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${poster ? 960 : 1000}" height="${poster ? 1280 : height}" viewBox="0 0 1000 ${height}">
  <rect width="1000" height="${height}" fill="#faf8f2"/>
  <rect x="30" y="32" width="52" height="52" rx="3" fill="#a73625"/>
  ${text("五", 36, 74, 39, "print", "#fffef9")}${text("每日五行", 100, 71, 35, "label")}
  ${text(date, 52, 208, 72, "print", "#333d34", square ? 880 : photoX - 85)}
  ${calendar ? text(`农历：${calendar.lunarDateText}`, 55, 265, 34, "print", "#736b5a", photoX - 80) : ""}
  ${text(ganzhi, 55, 310, 34, "print", "#736b5a", photoX - 80)}
  <image x="${logoX}" y="${logoY}" width="${logoWidth}" height="${logoHeight}" href="data:image/jpeg;base64,${guoxueLogoBase64}" preserveAspectRatio="none"/>
  <image x="${photoX}" y="${photoY}" width="${photoWidth}" height="${photoHeight}" href="data:image/jpeg;base64,${portraitBase64}"/>
  <rect x="${photoX}" y="${photoY}" width="${photoWidth}" height="${photoHeight}" fill="none" stroke="#c5b490" stroke-width="2"/>
  ${text(calendar ? "当日五行" : "穿搭参考", 58, square ? 480 : 440, 32, "label", "#736b5a")}
  ${calendar ? text(calendar.dayElementLabel, 48, square ? 760 : 655, square ? 270 : 230, "brush") : ""}
  <path d="M52 ${footer - 42} H948" fill="none" stroke="#d8cebb" stroke-width="1"/>
  ${text(footerText, footerTextX, footer + 8, footerTextSize, "label", "#333d34", 880, footerTextOverrides)}
  <path d="M${footerArrowX} ${footer - 5} h50 m-12 -10 l12 10 -12 10" fill="none" stroke="#333d34" stroke-width="2"/>
  ${
    code
      ? `<image x="55" y="1005" width="275" height="275" href="data:image/png;base64,${code.toString("base64")}"/>
    ${text("长按识别小程序码", 380, 1120, 35, "label")}
    ${text("传统文化参考", 380, 1180, 27, "label", "#736b5a")}`
      : ""
  }
  </svg>`;
}

export class ShareCoverRenderer {
  async render(content: DailyContent | null, format: ShareCoverFormat): Promise<Buffer> {
    return sharp(Buffer.from(shareCoverSvg(content, format)))
      .png({ palette: true, quality: 90, compressionLevel: 9 })
      .toBuffer();
  }
  async renderPoster(content: DailyContent, code: Buffer): Promise<Buffer> {
    return sharp(Buffer.from(dailySignSvg(content, 4000 / 3, code)))
      .png({ compressionLevel: 9 })
      .toBuffer();
  }
}
