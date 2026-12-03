/** Fetching a page the plain way: its HTML, the first stylesheets it links, and an SVG logo. No browser, no
 * JavaScript run: what the server sends is what gets read. Works on a URL or on a local HTML file. */
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { readLook, stylesheetUrls, type PageLook } from "./extract.ts";

const PAGE_MAX = 2 * 1024 * 1024;
const CSS_MAX = 1024 * 1024;
const SVG_MAX = 200 * 1024;
/** A theme loads a dozen files; the first few hold the look, the rest are plugins. */
const CSS_FILES = 6;
const TIMEOUT_MS = 10_000;
const AGENT = "brand-look-extractor (+https://github.com/zdzislawbela/brand-look-extractor)";

/** "example.com", "http://example.com/about" or a file path, as an absolute URL. */
export function toUrl(target: string, cwd = process.cwd()): string {
  const t = target.trim();
  if (/^(https?|file):\/\//i.test(t)) return t;
  if (/^[\w-]+(\.[\w-]+)+(\/|$)/.test(t) && !/\.html?$/i.test(t)) return `https://${t}`;
  return pathToFileURL(resolve(cwd, t)).href;
}

/** One text resource, cut at `max` bytes; null when it can't be read. */
export async function readText(url: string, max: number): Promise<string | null> {
  try {
    if (url.startsWith("file:")) return (await readFile(fileURLToPath(url))).subarray(0, max).toString("utf8");
    const res = await fetch(url, { headers: { "user-agent": AGENT, accept: "text/html,text/css,image/svg+xml,*/*;q=0.5" }, redirect: "follow", signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok || !res.body) return null;
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of res.body as AsyncIterable<Uint8Array>) {
      chunks.push(chunk);
      size += chunk.length;
      if (size >= max) break;
    }
    return Buffer.concat(chunks).subarray(0, max).toString("utf8");
  } catch {
    return null;
  }
}

export type Look = PageLook & { url: string };

/** The look of one page. Throws when the page itself can't be read; a missing stylesheet only weakens the read. */
export async function loadLook(target: string, read = readText): Promise<Look> {
  const url = toUrl(target);
  const html = await read(url, PAGE_MAX);
  if (html === null) throw new Error(`Could not read ${url}`);
  const sheets = stylesheetUrls(html, url).slice(0, CSS_FILES);
  const css = (await Promise.all(sheets.map((s) => read(s, CSS_MAX)))).filter((c): c is string => c !== null);
  const first = readLook(html, css, url);
  // An SVG logo is text and its fills are the brand's own colors; a bitmap would need decoding, so it is left out.
  const svg = first.logo && /\.svg(\?|$)/i.test(first.logo) ? await read(first.logo, SVG_MAX) : null;
  return { url, ...(svg ? readLook(html, css, url, svg) : first) };
}
