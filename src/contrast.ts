/** WCAG contrast on #rrggbb: tells which text color reads on a brand color. Pure. */

/** WCAG AA for body text. */
export const MIN_CONTRAST = 4.5;

const HEX = /^#[0-9a-f]{6}$/;
export const isHex = (v: unknown): v is string => typeof v === "string" && HEX.test(v);

const channel = (c: number): number => {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};

/** WCAG relative luminance of #rrggbb. */
export function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Black or white, whichever reads better on `bg`, with its ratio. */
export function textOn(bg: string): { text: "#000000" | "#ffffff"; ratio: number } {
  const black = contrast(bg, "#000000");
  const white = contrast(bg, "#ffffff");
  return black >= white ? { text: "#000000", ratio: black } : { text: "#ffffff", ratio: white };
}
