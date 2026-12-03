// GET /api/fetch?url=… → { url, html, css: [] }. Reads a page and its stylesheets for the browser demo, which
// can't fetch other sites itself (CORS). It returns text only and never runs it; every request goes through the
// guard in _guard.js. The extraction itself still runs in the visitor's browser.
import { CSS_MAX, FetchError, PAGE_MAX, rateLimiter, safeFetch } from "./_guard.js";
import { stylesheetUrls } from "../dist/extract.js";

const CSS_FILES = 10;
/** Vercel caps a function's response at 4.5 MB; stylesheets past this total are left out. */
const TOTAL_MAX = 3.5 * 1024 * 1024;
const allow = rateLimiter(20, 60_000);

/** @param {unknown} body @param {number} [status] */
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": status === 200 ? "public, max-age=0, s-maxage=600" : "no-store" },
  });

/** @param {Request} request */
export async function GET(request) {
  const ip = request.headers.get("x-real-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  if (!allow(ip)) return json({ error: "Too many reads in a minute. Wait a moment and try again." }, 429);
  const target = new URL(request.url).searchParams.get("url") ?? "";
  try {
    const page = await safeFetch(target, { max: PAGE_MAX, accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5" });
    if (!/<html|<head|<body|<title|<link|<meta/i.test(page.text.slice(0, 64 * 1024))) throw new FetchError("That address is not a web page.", 502);
    const sheets = stylesheetUrls(page.text, page.url).slice(0, CSS_FILES);
    const read = await Promise.all(sheets.map((s) => safeFetch(s, { max: CSS_MAX, accept: "text/css,*/*;q=0.1" }).then((r) => r.text, () => null)));
    /** @type {string[]} */
    const css = [];
    let total = Buffer.byteLength(page.text);
    for (const c of read) {
      if (c === null || total + Buffer.byteLength(c) > TOTAL_MAX) continue;
      css.push(c);
      total += Buffer.byteLength(c);
    }
    return json({ url: page.url, html: page.text, css });
  } catch (e) {
    if (e instanceof FetchError) return json({ error: e.message }, e.status);
    console.error(e);
    return json({ error: "Something went wrong reading that site." }, 500);
  }
}
