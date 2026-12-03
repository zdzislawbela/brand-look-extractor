// Fetching a stranger's URL from our server, safely. The demo's visitors choose the address, so every request is
// checked before a socket opens: http or https only, standard ports only, and no address inside a private
// network (loopback, LAN, link-local, cloud metadata). The check runs in the socket's own DNS lookup, so the
// address that was checked is the address that gets connected to (no DNS rebinding between check and connect),
// and it runs again on every redirect hop. Files starting with "_" in api/ are not routes on Vercel.
import { BlockList, isIP } from "node:net";
import { lookup as dnsLookup } from "node:dns";
import http from "node:http";
import https from "node:https";
import zlib from "node:zlib";

export const PAGE_MAX = 2 * 1024 * 1024;
export const CSS_MAX = 1024 * 1024;
export const TIMEOUT_MS = 8000;
const MAX_REDIRECTS = 5;
const AGENT = "brand-look-extractor demo (+https://github.com/zdzislawbela/brand-look-extractor)";

/** A request we refuse or a site that refuses us. `status` is what our API answers with. */
export class FetchError extends Error {
  /** @param {string} message @param {number} status */
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

const blocked = new BlockList();
for (const [net, prefix] of /** @type {const} */ ([
  ["0.0.0.0", 8], // "this network"
  ["10.0.0.0", 8], // private
  ["100.64.0.0", 10], // carrier-grade NAT
  ["127.0.0.0", 8], // loopback
  ["169.254.0.0", 16], // link-local, cloud metadata
  ["172.16.0.0", 12], // private
  ["192.0.0.0", 24], // IETF protocol assignments
  ["192.0.2.0", 24], // documentation
  ["192.88.99.0", 24], // 6to4 relay
  ["192.168.0.0", 16], // private
  ["198.18.0.0", 15], // benchmarking
  ["198.51.100.0", 24], // documentation
  ["203.0.113.0", 24], // documentation
  ["224.0.0.0", 4], // multicast
  ["240.0.0.0", 4], // reserved, broadcast
])) blocked.addSubnet(net, prefix, "ipv4");
for (const [net, prefix] of /** @type {const} */ ([
  ["::", 128], // unspecified
  ["::1", 128], // loopback
  ["100::", 64], // discard
  ["2001:db8::", 32], // documentation
  ["fc00::", 7], // unique local
  ["fe80::", 10], // link-local
  ["fec0::", 10], // old site-local
  ["ff00::", 8], // multicast
])) blocked.addSubnet(net, prefix, "ipv6");

/** An IPv4 address hidden in an IPv6 one (::ffff:a.b.c.d, NAT64 64:ff9b::/96, 6to4 2002::/16), else null. */
/** @param {string} ip */
function embeddedIpv4(ip) {
  const dotted = ip.match(/^(?:::ffff:|64:ff9b::)(\d+\.\d+\.\d+\.\d+)$/i);
  if (dotted) return dotted[1];
  const hex = ip.toLowerCase().match(/^(?:::ffff:|64:ff9b::)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  const sixToFour = ip.toLowerCase().match(/^2002:([0-9a-f]{1,4}):([0-9a-f]{1,4}):/);
  const parts = hex ?? sixToFour;
  if (!parts) return null;
  const a = parseInt(parts[1], 16);
  const b = parseInt(parts[2], 16);
  return `${a >> 8}.${a & 255}.${b >> 8}.${b & 255}`;
}

/** True for an address our server must never connect to on a visitor's behalf. */
/** @param {string} ip @returns {boolean} */
export function isBlockedAddress(ip) {
  const family = isIP(ip);
  if (family === 4) return blocked.check(ip, "ipv4");
  if (family !== 6) return true;
  const v4 = embeddedIpv4(ip);
  if (v4) return isBlockedAddress(v4);
  return blocked.check(ip, "ipv6");
}

/**
 * The visitor's input as a URL we may fetch, or a FetchError. A bare host gets https://.
 * @param {string} input
 * @param {{ ports?: string[] }} [opts]
 */
export function checkUrl(input, opts = {}) {
  const t = String(input ?? "").trim();
  if (!t) throw new FetchError("Enter a web address.", 400);
  const withScheme = /^[a-z][a-z\d+.-]*:/i.test(t) && !/^[\w.-]+:\d+(\/|$)/.test(t) ? t : `https://${t}`;
  let u;
  try {
    u = new URL(withScheme);
  } catch {
    throw new FetchError("That is not a web address.", 400);
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new FetchError("Only http and https addresses can be read.", 400);
  if (u.username || u.password) throw new FetchError("Addresses with a user name or password are not read.", 400);
  if (u.port && !(opts.ports ?? []).includes(u.port)) throw new FetchError("Only the standard web ports (80 and 443) can be read.", 400);
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) && isBlockedAddress(host)) throw new FetchError("That address is inside a private network.", 403);
  if (/^localhost$|\.localhost$|\.local$|\.internal$/i.test(host)) throw new FetchError("That address is inside a private network.", 403);
  u.hash = "";
  return u;
}

/**
 * @typedef {object} FetchOptions
 * @property {number} max bytes kept from the (decoded) body; the rest is cut off
 * @property {number} [timeoutMs]
 * @property {(ip: string) => boolean} [isBlocked] tests only: which resolved addresses to refuse
 * @property {typeof dnsLookup} [lookup] tests only: the DNS resolver
 * @property {string[]} [ports] tests only: extra ports allowed besides the scheme's default
 * @property {string} [accept]
 */

/**
 * GET a URL as text, following redirects, with every hop checked. Resolves with the final URL and the body cut
 * at `max` bytes; rejects with a FetchError that says in plain words what went wrong.
 * @param {string} input
 * @param {FetchOptions} opts
 * @returns {Promise<{ url: string, text: string, type: string }>}
 */
export async function safeFetch(input, opts) {
  const deadline = Date.now() + (opts.timeoutMs ?? TIMEOUT_MS);
  let url = checkUrl(input, opts);
  for (let hop = 0; ; hop++) {
    const res = await request(url, opts, deadline);
    if (res.redirect) {
      if (hop >= MAX_REDIRECTS) throw new FetchError("The site redirects too many times.", 502);
      let next;
      try {
        next = new URL(res.redirect, url);
      } catch {
        throw new FetchError("The site redirects to a broken address.", 502);
      }
      url = checkUrl(next.href, opts);
      continue;
    }
    return { url: url.href, text: res.text, type: res.type };
  }
}

/**
 * One request, no redirects followed.
 * @param {URL} url @param {FetchOptions} opts @param {number} deadline
 * @returns {Promise<{ redirect?: string, text: string, type: string }>}
 */
function request(url, opts, deadline) {
  const isBlocked = opts.isBlocked ?? isBlockedAddress;
  const resolve = opts.lookup ?? dnsLookup;
  /** Runs inside the socket's connect: the address checked here is the one connected to. */
  const guardedLookup = (/** @type {string} */ host, /** @type {any} */ options, /** @type {Function} */ cb) => {
    resolve(host, { ...options, all: true }, (/** @type {any} */ err, /** @type {any} */ addresses) => {
      if (err) return cb(new FetchError("That site's name does not resolve.", 502));
      const list = Array.isArray(addresses) ? addresses : [{ address: addresses, family: isIP(addresses) }];
      if (!list.length || list.some((/** @type {{address: string}} */ a) => isBlocked(a.address))) return cb(new FetchError("That address is inside a private network.", 403));
      if (options?.all) return cb(null, list);
      cb(null, list[0].address, list[0].family);
    });
  };
  const lib = url.protocol === "https:" ? https : http;
  const left = deadline - Date.now();
  if (left <= 0) return Promise.reject(new FetchError("The site took too long to answer.", 504));

  return new Promise((done, fail) => {
    let settled = false;
    const finish = (/** @type {(v: any) => void} */ fn, /** @type {any} */ v) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn(v);
    };
    const req = lib.get(url, {
      lookup: guardedLookup,
      agent: false,
      headers: { "user-agent": AGENT, accept: opts.accept ?? "text/html,text/css,*/*;q=0.5", "accept-encoding": "gzip, deflate, br" },
    });
    const timer = setTimeout(() => {
      req.destroy();
      finish(fail, new FetchError("The site took too long to answer.", 504));
    }, left);
    req.on("error", (err) => finish(fail, err instanceof FetchError ? err : new FetchError("The site could not be reached.", 502)));
    req.on("response", (res) => {
      const status = res.statusCode ?? 0;
      if (status >= 300 && status < 400 && res.headers.location) {
        res.resume();
        req.destroy();
        return finish(done, { redirect: res.headers.location, text: "", type: "" });
      }
      if (status === 401 || status === 403) return finish(fail, refused(req, "The site refuses to be read by other servers."));
      if (status === 429) return finish(fail, refused(req, "The site asks us to slow down. Try again later."));
      if (status < 200 || status >= 300) return finish(fail, refused(req, `The site answered with an error (${status}).`));
      const type = String(res.headers["content-type"] ?? "");
      if (/^(image|audio|video|font)\/|application\/(pdf|zip|octet-stream)/i.test(type)) return finish(fail, refused(req, "That address is not a web page."));

      const enc = String(res.headers["content-encoding"] ?? "").toLowerCase();
      /** @type {NodeJS.ReadableStream} */
      let body = res;
      if (enc === "gzip" || enc === "x-gzip") body = res.pipe(zlib.createGunzip());
      else if (enc === "deflate") body = res.pipe(zlib.createInflate());
      else if (enc === "br") body = res.pipe(zlib.createBrotliDecompress());
      /** @type {Buffer[]} */
      const chunks = [];
      let size = 0;
      const end = () => finish(done, { text: Buffer.concat(chunks).subarray(0, opts.max).toString("utf8"), type });
      body.on("data", (/** @type {Buffer} */ chunk) => {
        chunks.push(chunk);
        size += chunk.length;
        if (size >= opts.max) {
          end();
          req.destroy();
        }
      });
      body.on("end", end);
      body.on("error", () => finish(fail, new FetchError("The site sent a broken answer.", 502)));
      res.on("error", () => (size > 0 ? end() : finish(fail, new FetchError("The site closed the connection.", 502))));
    });
  });
}

/** @param {import("node:http").ClientRequest} req @param {string} message */
function refused(req, message) {
  req.destroy();
  return new FetchError(message, 502);
}

/** A fixed window per visitor: enough to try a handful of sites, too few to use the demo as a proxy. */
export function rateLimiter(limit = 20, windowMs = 60_000) {
  /** @type {Map<string, { count: number, reset: number }>} */
  const hits = new Map();
  /** @param {string} key @param {number} [now] */
  return (key, now = Date.now()) => {
    if (hits.size > 10_000) for (const [k, v] of hits) if (v.reset <= now) hits.delete(k);
    const h = hits.get(key);
    if (!h || h.reset <= now) {
      hits.set(key, { count: 1, reset: now + windowMs });
      return true;
    }
    h.count++;
    return h.count <= limit;
  };
}
