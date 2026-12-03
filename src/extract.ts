/** What one page's HTML and CSS say about a brand's look. No AI: the colors the site paints with, the fonts it
 * sets, its logo and its own words about itself. Pure: the caller fetches, this file only reads text. */
import { colorsIn, isNeutral, mergeNear, parseColor } from "./color.ts";

export type Swatch = { hex: string; share: number; neutral: boolean };
export type PageLook = { colors: Swatch[]; fonts: string[]; logo: string | null; name: string | null; tagline: string | null };

/** Properties that paint: text, fills, borders, shadows. A color only defined (a variable) and never used is not
 * the brand's: Bootstrap and WordPress define a dozen preset hues on every site. */
const PAINT = /^(color|background|background-color|background-image|border(-[a-z]+)*|outline(-color)?|fill|stroke|box-shadow|text-decoration-color|accent-color|caret-color)$/;
/** A variable named like the brand's own color counts even before a use is found (custom themes set it once). */
const BRAND_VAR = /^--(?:[a-z0-9]+-)*(primary|brand|accent|main|secondary|theme|highlight)(-color)?$/;
/** Rules that paint with someone else's colors: preset palettes (WordPress `.has-vivid-red-color`), framework
 * states (Bootstrap's success, info, danger), sliders, lightboxes and cookie banners from a plugin. */
const FOREIGN = /\.has-[a-z0-9-]+-(color|background-color)|wp-preset|\.text-(red|blue|green|yellow|purple|pink|indigo|teal|orange|gray)-\d|\.(alert|text|bg|label|badge|btn|panel|progress-bar|table|list-group-item|callout|notice|toast)-(success|info|warning|danger|error)\b|\.has-(success|warning|error)\b|is-(valid|invalid)|swiper|slick|fancybox|lightbox|glightbox|mfp-|pswp|cookie|cky-|cmplz|onetrust|#ot-|grecaptcha|select2|flatpickr|datepicker|mejs-|leaflet|woocommerce-(message|info|error)/i;

const GENERIC = new Set(["serif", "sans-serif", "monospace", "cursive", "fantasy", "system-ui", "ui-sans-serif", "ui-serif", "ui-monospace", "ui-rounded", "emoji", "math", "inherit", "initial", "unset", "revert", "sans", "apple color emoji", "noto color emoji", "segoe ui emoji", "segoe ui symbol"]);
/** A stack that opens with these is the device's own font (-apple-system, Segoe UI, Roboto…): no choice made. */
const SYSTEM = /^['"]?(-apple-system|system-ui|blinkmacsystemfont|ui-sans-serif)/i;
/** Icon fonts: glyphs, not type. */
const ICONS = /awesome|fontawesome|icon|dashicons|glyph|eicons|material symbols|material icons|genericons|elementskit|swiper|slick|revicons|fa-|fa\b|star ?rating|woocommerce/i;

const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "");

type Decl = { selector: string; prop: string; value: string };

/** Declarations of a stylesheet, flat: the innermost `selector { … }` blocks, @media and @supports unwrapped. */
export function declarations(css: string): Decl[] {
  const out: Decl[] = [];
  for (const m of strip(css).matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
    const selector = m[1].trim();
    for (const d of m[2].split(";")) {
      const i = d.indexOf(":");
      if (i < 0) continue;
      out.push({ selector, prop: d.slice(0, i).trim().toLowerCase(), value: d.slice(i + 1).replace(/!important/i, "").trim() });
    }
  }
  return out;
}

/** A font's name as a person reads it: quotes off; Next.js `__Inter_d65c78` and its `Fallback` twin back to "Inter". */
export function fontName(raw: string): string | null {
  let n = raw.trim().replace(/^['"]|['"]$/g, "").trim();
  const next = /^__(.+?)_[0-9a-f]{5,}$/i.exec(n);
  if (next) n = next[1].replace(/_/g, " ");
  if (/fallback$/i.test(n) || /^__/.test(n)) return null;
  // One @font-face per weight ("fraunces-bold", "Lato Light"): the family is what is left.
  n = n.replace(/([-_ ]?(thin|hairline|extralight|ultralight|light|book|regular|normal|roman|medium|semibold|demibold|bold|extrabold|ultrabold|heavy|black|italic|oblique|base|variable|vf|webfont|web|\d00))+$/i, "").trim();
  if (n && n === n.toLowerCase()) n = n.replace(/(^|[\s-])\p{L}/gu, (c) => c.toUpperCase());
  if (!n || n.length > 40 || GENERIC.has(n.toLowerCase()) || ICONS.test(n) || /[{}()$]/.test(n)) return null;
  return n;
}

/** Families whose every @font-face covers no Latin letters: patches for one glyph (GitHub's "Noto Sans Backtick
 * Fix" is U+60 only) or a script the brand font lacks. They open stacks but are not the brand's type. */
export function patchFonts(css: string[]): Set<string> {
  const latin = new Map<string, boolean>();
  for (const block of css.join("\n").matchAll(/@font-face\s*\{([^}]*)\}/gi)) {
    const fam = /font-family\s*:\s*([^;]+)/i.exec(block[1]);
    const name = fam && fontName(fam[1]);
    if (!name) continue;
    const range = /unicode-range\s*:\s*([^;]+)/i.exec(block[1]);
    latin.set(name, (latin.get(name) ?? false) || !range || coversLetterA(range[1]));
  }
  return new Set([...latin].filter(([, l]) => !l).map(([n]) => n));
}

/** Whether a unicode-range ("U+0000-00FF, U+0131", "U+00??") includes "a" (U+61). */
function coversLetterA(range: string): boolean {
  return range.split(",").some((part) => {
    const m = /u\+([0-9a-f?]+)(?:-([0-9a-f]+))?/i.exec(part.trim());
    if (!m) return false;
    const lo = parseInt(m[1].replace(/\?/g, "0"), 16);
    const hi = m[2] ? parseInt(m[2], 16) : parseInt(m[1].replace(/\?/g, "f"), 16);
    return lo <= 0x61 && 0x61 <= hi;
  });
}

/** The first real font of a stack ("'Playfair Display', Georgia, serif" → "Playfair Display"); var() resolved. */
function firstFont(value: string, vars: Map<string, string>, skip: Set<string> = new Set(), depth = 0): string | null {
  const v = /^var\((--[\w-]+)(?:,([^)]*))?\)/.exec(value.trim());
  if (v && depth < 4) {
    const def = vars.get(v[1]) ?? v[2];
    return def ? firstFont(def, vars, skip, depth + 1) : null;
  }
  if (SYSTEM.test(value.trim())) return null;
  // A stack that ends in monospace sets code samples, not the brand's type.
  if (/(^|,)\s*monospace\s*$/i.test(value)) return null;
  for (const part of value.split(",")) {
    const n = fontName(part);
    if (n && !skip.has(n)) return n;
  }
  return null;
}

/** Families named in Google Fonts and Bunny Fonts links (`css2?family=Inter:wght@400&family=DM+Serif+Display`). */
export function linkedFonts(html: string): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/(?:fonts\.googleapis\.com|fonts\.bunny\.net)\/css2?\?([^"'\s)>]+)/gi)) {
    const q = m[1].replace(/&amp;/g, "&");
    for (const f of q.matchAll(/family=([^&]+)/g)) {
      for (const fam of decodeURIComponent(f[1].replace(/\+/g, " ")).split("|")) {
        const n = fontName(fam.split(":")[0]);
        if (n) out.push(n);
      }
    }
  }
  return out;
}

const attr = (tag: string, name: string): string | null => {
  const m = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
  return m ? (m[2] ?? m[3] ?? m[4] ?? "").trim() : null;
};

const decode = (s: string) =>
  s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&nbsp;/g, " ").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/\s+/g, " ").trim();

function meta(html: string, key: string): string | null {
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const t = m[0];
    if ((attr(t, "name") ?? attr(t, "property") ?? "").toLowerCase() === key) {
      const c = attr(t, "content");
      if (c) return decode(c);
    }
  }
  return null;
}

/** The page's CSS that lives in the HTML: <style> blocks and style="" attributes. */
function inlineCss(html: string): string {
  const blocks = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]);
  const attrs = [...html.matchAll(/\sstyle\s*=\s*("([^"]*)"|'([^']*)')/gi)].map((m) => `[style]{${decode(m[2] ?? m[3] ?? "")}}`);
  return [...blocks, ...attrs].join("\n");
}

/** Stylesheet addresses the page loads, in order, absolute. Google Fonts' CSS is left out: its link names the fonts. */
export function stylesheetUrls(html: string, base: string): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const t = m[0];
    const rel = (attr(t, "rel") ?? "").toLowerCase();
    const href = attr(t, "href");
    if (!href || !(rel.split(/\s+/).includes("stylesheet") || (rel.includes("preload") && attr(t, "as") === "style"))) continue;
    try {
      const u = new URL(decode(href), base).href;
      if (!/fonts\.(googleapis|bunny)\.|use\.typekit/.test(u) && !out.includes(u)) out.push(u);
    } catch {
      /* a broken href is skipped */
    }
  }
  return out;
}

/** Review, payment and delivery badges call themselves "logo" too (a footer's google-logo.webp). */
const BADGE = /(google|facebook|instagram|tripadvisor|booking|opentable|trustpilot|trustindex|ubereats|deliveroo|doordash|paypal|klarna|visa|mastercard|amex|apple-pay)/i;

/** The brand's logo: an <img> that calls itself a logo (src, class, id or alt), then the touch icon, then the icon. */
export function logoUrl(html: string, base: string): string | null {
  const abs = (u: string | null) => {
    if (!u || u.startsWith("data:")) return null;
    try {
      const url = new URL(decode(u), base);
      url.hash = "";
      return url.href;
    } catch {
      return null;
    }
  };
  for (const m of html.matchAll(/<img\b[^>]*>/gi)) {
    const t = m[0];
    const src = [attr(t, "src"), attr(t, "data-src"), attr(t, "data-lazy-src")].map(abs).find(Boolean) ?? null;
    // A short alt names the image ("Acme logo"); a long one describes a photo that may only mention a logo.
    const alt = attr(t, "alt") ?? "";
    if (src && !BADGE.test(new URL(src).pathname) && /logo/i.test(`${attr(t, "class") ?? ""} ${attr(t, "id") ?? ""} ${alt.length <= 40 ? alt : ""} ${src}`)) return src;
  }
  const icons = [...html.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0]);
  for (const want of [/apple-touch-icon/, /(^|\s)icon(\s|$)/]) {
    const t = icons.find((x) => want.test((attr(x, "rel") ?? "").toLowerCase()));
    const u = t ? abs(attr(t, "href")) : null;
    if (u) return u;
  }
  return null;
}

/** Letters only, accents off. A few letters have no decomposed form, so NFD leaves them whole. */
const letters = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\u0142/g, "l").replace(/\u00f8/g, "o").replace(/\u0111/g, "d").replace(/[^a-z0-9]/g, "");

/** The brand's name and its line about itself. Name: og:site_name, else the title's part that spells the host
 * ("Courses | Clay Corner" on claycorner.example), else the title's last part. Line: the description, cut to 140. */
export function nameAndTagline(html: string, base: string): { name: string | null; tagline: string | null } {
  const title = decode(/<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? "");
  const parts = title.split(/\s+[|·•–—:-]\s+/).map((s) => s.trim()).filter(Boolean);
  const host = letters(new URL(base).hostname.replace(/^www\./, "").replace(/\.[a-z]+$/, ""));
  // A local file has no host to spell.
  const spells = !host ? [] : parts.filter((p) => {
    const l = letters(p.replace(/\.[a-z]{2,4}$/i, ""));
    return l.length >= 3 && (host.includes(l) || l.includes(host));
  });
  const name = meta(html, "og:site_name") ?? spells.at(-1) ?? parts.at(-1) ?? null;
  const desc = meta(html, "description") ?? meta(html, "og:description") ?? (parts.length > 1 ? parts.find((p) => p !== name) ?? null : null);
  const tagline = desc ? (desc.length > 140 ? `${desc.slice(0, 139).replace(/\s+\S*$/, "")}…` : desc) : null;
  return { name: name ? name.slice(0, 80) : null, tagline };
}

/** Weights: theme-color and an SVG logo's fills speak for the brand most; a brand-named variable next; each
 * painting declaration once. */
const W = { theme: 12, logo: 10, brandVar: 6, paint: 1, svgFill: 1 };

/** The look of one page: its HTML, the CSS it loads (in order) and, when the logo is an SVG, that file. */
export function readLook(html: string, css: string[], base: string, logoSvg: string | null = null): PageLook {
  const decls = [inlineCss(html), ...css].flatMap(declarations);
  const vars = new Map<string, string>();
  for (const d of decls) if (d.prop.startsWith("--") && !vars.has(d.prop)) vars.set(d.prop, d.value);

  const weights = new Map<string, number>();
  const add = (hex: string, w: number) => weights.set(hex, (weights.get(hex) ?? 0) + w);
  const resolve = (value: string, depth = 0): string =>
    depth > 4 ? value : value.replace(/var\((--[\w-]+)(?:,([^)]*))?\)/g, (_, name: string, dflt?: string) => resolve(vars.get(name) ?? dflt ?? "", depth + 1));

  const theme = meta(html, "theme-color");
  const themeHex = theme ? parseColor(theme) : null;
  if (themeHex) add(themeHex, W.theme);
  for (const [name, value] of vars) if (BRAND_VAR.test(name) && !FOREIGN.test(name)) for (const c of colorsIn(resolve(value))) add(c, W.brandVar);

  const patches = patchFonts(css.concat(inlineCss(html)));
  const fontCount = new Map<string, number>();
  const addFont = (n: string, w: number) => fontCount.set(n, (fontCount.get(n) ?? 0) + w);
  for (const d of decls) {
    if (FOREIGN.test(d.selector)) continue;
    if (PAINT.test(d.prop)) for (const c of colorsIn(resolve(d.value))) add(c, W.paint);
    if (d.prop === "font-family") {
      const f = firstFont(d.value, vars, patches);
      if (f) addFont(f, 1);
    }
  }
  for (const m of html.matchAll(/\s(?:fill|stroke)\s*=\s*["']([^"']+)["']/gi)) {
    const c = parseColor(m[1]);
    if (c) add(c, W.svgFill);
  }
  if (logoSvg) {
    const fills = [...logoSvg.matchAll(/(?:fill|stroke|stop-color)\s*[=:]\s*["']?\s*(#[0-9a-f]{3,8}|rgba?\([^)]*\))/gi)].map((m) => parseColor(m[1])).filter((c): c is string => !!c);
    for (const c of new Set(fills)) add(c, W.logo);
  }
  // A font the page links from Google Fonts was chosen; counted above any one declaration.
  for (const f of linkedFonts(html)) addFont(f, 3);

  const merged = mergeNear(weights).map((c) => ({ ...c, neutral: isNeutral(c.hex) }));
  const chroma = merged.filter((c) => !c.neutral);
  const chromaTotal = chroma.reduce((s, c) => s + c.weight, 0);
  // Main colors: chromatic ones with at least 4% of the colored weight, at most 5; a site in only greys shows its two greys.
  const colors: Swatch[] = chroma.length
    ? chroma.filter((c) => c.weight / chromaTotal >= 0.04).slice(0, 5).map((c) => ({ hex: c.hex, share: Math.round((c.weight / chromaTotal) * 100), neutral: false }))
    : merged.slice(0, 2).map((c, _, a) => ({ hex: c.hex, share: Math.round((c.weight / a.reduce((s, x) => s + x.weight, 0)) * 100), neutral: true }));

  const fonts = [...fontCount].sort((a, b) => b[1] - a[1]).map(([n]) => n);
  // "BourtonHand-Base" and "BourtonHand-DropStripesA" are layers of one family: the first one stands for both.
  const family = (n: string) => n.toLowerCase().split("-")[0].replace(/\s+/g, "");
  const uniqueFonts = fonts.filter((n, i) => fonts.findIndex((x) => family(x) === family(n)) === i).slice(0, 3);
  return { colors, fonts: uniqueFonts, logo: logoUrl(html, base), ...nameAndTagline(html, base) };
}
