/** Several brands side by side: which hues the others already hold, which hues nobody holds, which fonts they
 * set, and where your own colors meet theirs. Useful before picking a look in a crowded market. Pure. */
import { HUES, hueOf, hueSample, type Hue } from "./color.ts";
import type { PageLook } from "./extract.ts";

export type Site = PageLook & { url: string; own: boolean };
export type TakenHue = { hue: Hue; sites: string[]; swatches: string[] };
export type Comparison = {
  taken: TakenHue[];
  free: { hue: Hue; sample: string }[];
  otherFonts: { font: string; sites: string[] }[];
  ownShared: { hex: string; hue: Hue; sites: string[] }[];
};

/** A color counts as a site's when it holds at least this share (percent) of its colored weight. */
const HOLDS = 10;

const label = (s: Site) => s.name ?? new URL(s.url).hostname.replace(/^www\./, "");

export function compare(sites: Site[]): Comparison {
  const others = sites.filter((s) => !s.own);
  const byHue = new Map<Hue, TakenHue>();
  for (const s of others) {
    for (const c of s.colors) {
      if (c.neutral || c.share < HOLDS) continue;
      const hue = hueOf(c.hex);
      const t = byHue.get(hue) ?? { hue, sites: [], swatches: [] };
      if (!t.sites.includes(label(s))) t.sites.push(label(s));
      if (t.swatches.length < 6) t.swatches.push(c.hex);
      byHue.set(hue, t);
    }
  }
  const taken = [...byHue.values()].sort((a, b) => b.sites.length - a.sites.length || HUES.indexOf(a.hue) - HUES.indexOf(b.hue));
  // Kept in wheel order: a free hue next to a taken one reads as a near copy, and the order shows that.
  const free = HUES.filter((h) => !byHue.has(h)).map((hue) => ({ hue, sample: hueSample(hue) }));

  const fonts = new Map<string, { font: string; sites: string[] }>();
  for (const s of others) {
    for (const font of s.fonts) {
      const key = font.toLowerCase();
      const e = fonts.get(key) ?? { font, sites: [] };
      if (!e.sites.includes(label(s))) e.sites.push(label(s));
      fonts.set(key, e);
    }
  }
  const otherFonts = [...fonts.values()].sort((a, b) => b.sites.length - a.sites.length || a.font.localeCompare(b.font));

  const own = sites.find((s) => s.own);
  // One line per hue: your strongest color in it (colors come sorted by share).
  const ownShared: Comparison["ownShared"] = [];
  for (const c of (own?.colors ?? []).filter((x) => !x.neutral)) {
    const hue = hueOf(c.hex);
    const t = byHue.get(hue);
    if (t && !ownShared.some((o) => o.hue === hue)) ownShared.push({ hex: c.hex, hue, sites: t.sites });
  }
  return { taken, free, otherFonts, ownShared };
}
