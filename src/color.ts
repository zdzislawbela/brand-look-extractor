/** Colors as a site's CSS writes them, reduced to hex, hue groups and weighted clusters. Pure. */

export type Rgb = [number, number, number];

const hex2 = (n: number) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, "0");
export const toHex = ([r, g, b]: Rgb): string => `#${hex2(r)}${hex2(g)}${hex2(b)}`;

export function fromHex(hex: string): Rgb {
  const h = hex.replace("#", "");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function hslToRgb(h: number, s: number, l: number): Rgb {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0) * 255, f(8) * 255, f(4) * 255];
}

const num = (v: string, scale: number) => (v.endsWith("%") ? (parseFloat(v) / 100) * scale : parseFloat(v));

/** One CSS color value: #rgb, #rgba, #rrggbb, #rrggbbaa, rgb()/rgba(), hsl()/hsla(), comma and space syntax.
 * A mostly transparent color (alpha under 0.5) is a tint, not a brand color: null. Named colors ("red") are
 * skipped on purpose: real sites set brand colors as numbers, and names show up mostly in resets and demos. */
export function parseColor(raw: string): string | null {
  const v = raw.trim().toLowerCase();
  let m = /^#([0-9a-f]{3,8})$/.exec(v);
  if (m) {
    let h = m[1];
    if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join("");
    if (h.length !== 6 && h.length !== 8) return null;
    if (h.length === 8 && parseInt(h.slice(6), 16) < 128) return null;
    return `#${h.slice(0, 6)}`;
  }
  m = /^(rgba?|hsla?)\(([^)]*)\)$/.exec(v);
  if (!m) return null;
  const parts = m[2].split(/[\s,/]+/).filter(Boolean);
  if (parts.length < 3 || parts.slice(0, 3).some((p) => p.startsWith("var"))) return null;
  if (parts[3] !== undefined && num(parts[3], 1) < 0.5) return null;
  if (m[1].startsWith("rgb")) {
    const rgb = parts.slice(0, 3).map((p) => num(p, 255));
    return rgb.some(Number.isNaN) ? null : toHex(rgb as Rgb);
  }
  const h = parseFloat(parts[0]);
  const s = num(parts[1].endsWith("%") ? parts[1] : `${parts[1]}%`, 1);
  const l = num(parts[2].endsWith("%") ? parts[2] : `${parts[2]}%`, 1);
  if ([h, s, l].some(Number.isNaN)) return null;
  return toHex(hslToRgb(((h % 360) + 360) % 360, s, l));
}

/** Every color literal inside a declaration value ("1px solid #c00", "linear-gradient(#fff, rgb(0 0 0))"). */
export function colorsIn(value: string): string[] {
  const out: string[] = [];
  for (const m of value.matchAll(/#[0-9a-f]{3,8}\b|(?:rgba?|hsla?)\([^)]*\)/gi)) {
    const c = parseColor(m[0]);
    if (c) out.push(c);
  }
  return out;
}

export function toHsl(hex: string): { h: number; s: number; l: number } {
  const [r, g, b] = fromHex(hex).map((n) => n / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s, l };
}

/** White, black and greys: every site has them, so they say nothing about a brand. */
export function isNeutral(hex: string): boolean {
  const { s, l } = toHsl(hex);
  return s < 0.15 || l > 0.94 || l < 0.08;
}

/** Twelve hue groups as people name them, red first: wider where the eye sees one color (greens), narrower where
 * it sees several (blues). Each is [from, to) in degrees. */
const RANGES = [
  ["red", 345, 15], ["orange", 15, 40], ["yellow", 40, 65], ["lime", 65, 90], ["green", 90, 150], ["teal", 150, 175],
  ["cyan", 175, 195], ["azure", 195, 215], ["blue", 215, 250], ["violet", 250, 280], ["purple", 280, 310], ["pink", 310, 345],
] as const;
export const HUES = RANGES.map((r) => r[0]);
export type Hue = (typeof RANGES)[number][0];

const inRange = (h: number, from: number, to: number) => (from < to ? h >= from && h < to : h >= from || h < to);
export const hueOf = (hex: string): Hue => {
  const h = toHsl(hex).h;
  return (RANGES.find(([, from, to]) => inRange(h, from, to)) ?? RANGES[0])[0];
};

/** A sample of a hue group: its middle, fairly strong, readable on white. */
export const hueSample = (hue: Hue): string => {
  const [, from, to] = RANGES.find((r) => r[0] === hue) ?? RANGES[0];
  return toHex(hslToRgb((((from + ((to - from + 360) % 360) / 2) % 360) + 360) % 360, 0.65, 0.45));
};

/** How far apart two colors may be and still count as one (the same brand blue rounded two ways). */
const NEAR = 28;
const dist = (a: Rgb, b: Rgb) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Weighted colors merged when near each other; the heaviest of a group names it. Sorted by weight. */
export function mergeNear(weights: Map<string, number>): { hex: string; weight: number }[] {
  const groups: { hex: string; rgb: Rgb; weight: number }[] = [];
  for (const [hex, w] of [...weights].sort((a, b) => b[1] - a[1])) {
    const rgb = fromHex(hex);
    const g = groups.find((x) => dist(x.rgb, rgb) < NEAR);
    if (g) g.weight += w;
    else groups.push({ hex, rgb, weight: w });
  }
  return groups.sort((a, b) => b.weight - a.weight).map(({ hex, weight }) => ({ hex, weight }));
}
