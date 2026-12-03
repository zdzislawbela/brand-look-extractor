/** The main colors of an image's pixels (a logo, a screenshot, a moodboard). The caller decodes the image (a
 * canvas in the browser, sharp or similar in Node) and hands RGBA bytes over; this file only counts. Pure. */

/** Proposals from one image. */
const PROPOSE_MAX = 8;

const hex2 = (v: number) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0");
const toHex = (r: number, g: number, b: number) => `#${hex2(r)}${hex2(g)}${hex2(b)}`;
const rgbOf = (hex: string): [number, number, number] => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

/** Rough perceptual distance between two colors ("redmean"): cheap, and close enough to the eye for clustering. */
export function colorDistance(a: string, b: string): number {
  const [r1, g1, b1] = rgbOf(a);
  const [r2, g2, b2] = rgbOf(b);
  const rm = (r1 + r2) / 2;
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return Math.sqrt((2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db);
}
/** Closer than this, two colors count as one. */
const SAME = 60;

/** Near white or near black: paper and ink, not a brand color. Proposed only when it is most of the image. */
function plain(r: number, g: number, b: number): boolean {
  const hi = Math.max(r, g, b);
  const lo = Math.min(r, g, b);
  return lo > 232 || hi < 28;
}
const PLAIN_SHARE = 0.3;
/** A color under this share of the image is noise (anti-aliasing, a speck). */
const MIN_SHARE = 0.01;

/** `plain`: a near white or near black that made the cut by being much of the image. Worth showing, rarely
 * the color wanted (a logo's white paper), so a UI can leave it unticked. */
export type Proposal = { hex: string; plain: boolean };

/** Up to `max` main colors of RGBA pixels, most used first, each distinct from the others. */
export function extractPalette(pixels: ArrayLike<number>, max = PROPOSE_MAX): Proposal[] {
  // 4 bits a channel: 4096 boxes, each keeps the sum of its pixels.
  const boxes = new Map<number, { n: number; r: number; g: number; b: number }>();
  let total = 0;
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    if (pixels[i + 3] < 200) continue;
    const r = pixels[i];
    const g = pixels[i + 1];
    const b = pixels[i + 2];
    total += 1;
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const box = boxes.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    box.n += 1;
    box.r += r;
    box.g += g;
    box.b += b;
    boxes.set(key, box);
  }
  if (total === 0) return [];
  // Neighbouring boxes of one color join first, so a gradient or a shadow counts as one.
  const groups: { n: number; r: number; g: number; b: number; hex: string }[] = [];
  for (const box of [...boxes.values()].sort((x, y) => y.n - x.n)) {
    const hex = toHex(box.r / box.n, box.g / box.n, box.b / box.n);
    const near = groups.find((g) => colorDistance(g.hex, hex) < SAME);
    if (near) {
      near.n += box.n;
      near.r += box.r;
      near.g += box.g;
      near.b += box.b;
    } else groups.push({ ...box, hex });
  }
  const out: Proposal[] = [];
  for (const g of groups.sort((x, y) => y.n - x.n)) {
    const share = g.n / total;
    if (share < MIN_SHARE) break;
    const [r, gr, b] = [g.r / g.n, g.g / g.n, g.b / g.n];
    const isPlain = plain(r, gr, b);
    if (isPlain && share < PLAIN_SHARE) continue;
    const hex = toHex(r, gr, b);
    if (out.some((o) => colorDistance(o.hex, hex) < SAME)) continue;
    out.push({ hex, plain: isPlain });
    if (out.length >= max) break;
  }
  return out;
}
