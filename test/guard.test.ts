import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { gzipSync } from "node:zlib";
import { checkUrl, FetchError, isBlockedAddress, rateLimiter, safeFetch } from "../api/_guard.js";

test("private, loopback, link-local and reserved addresses are blocked", () => {
  for (const ip of [
    "127.0.0.1", "127.1.2.3", "10.0.0.5", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254",
    "100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255", "198.18.0.1",
    "::1", "::", "fe80::1", "fc00::1", "fd12:3456::1", "ff02::1",
    "::ffff:127.0.0.1", "::ffff:7f00:1", "::ffff:a9fe:a9fe", "64:ff9b::10.0.0.1", "2002:c0a8:0101::1",
    "not-an-ip",
  ]) assert.equal(isBlockedAddress(ip), true, ip);
  for (const ip of ["93.184.215.14", "8.8.8.8", "172.32.0.1", "2606:4700::6810:84e5", "::ffff:8.8.8.8"]) assert.equal(isBlockedAddress(ip), false, ip);
});

const refuses = (input: string, status: number) => {
  assert.throws(() => checkUrl(input), (e: unknown) => e instanceof FetchError && e.status === status, input);
};

test("only http and https on standard ports, without credentials or private hosts", () => {
  for (const bad of ["file:///etc/passwd", "ftp://example.com/", "javascript:alert(1)", "data:text/html,hi", "gopher://x.example/", "", "http://", "https://user:pw@example.com/", "https://example.com:8080/", "example.com:22"]) refuses(bad, 400);
  for (const priv of ["http://127.0.0.1/", "http://[::1]/", "http://169.254.169.254/latest/meta-data/", "http://2130706433/", "http://0x7f.1/", "http://localhost/", "http://printer.local/", "http://10.1.2.3/"]) refuses(priv, 403);
  assert.equal(checkUrl("example.com").href, "https://example.com/");
  assert.equal(checkUrl("http://example.com/a#b").href, "http://example.com/a");
  assert.equal(checkUrl(" https://Example.com/x ").href, "https://example.com/x");
});

/** A server on 127.0.0.1 that the tests reach under made-up names. The guard is told only 127.0.0.1 is public. */
async function withServer(handler: Parameters<typeof createServer>[1], run: (port: string) => Promise<void>) {
  const server: Server = createServer(handler);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = String((server.address() as { port: number }).port);
  try {
    await run(port);
  } finally {
    server.closeAllConnections();
    server.close();
  }
}
const hosts: Record<string, string> = { "site.test": "127.0.0.1", "intranet.test": "10.0.0.7", "metadata.test": "169.254.169.254" };
const lookup = ((host: string, _o: unknown, cb: (e: Error | null, a?: { address: string; family: number }[]) => void) =>
  hosts[host] ? cb(null, [{ address: hosts[host], family: 4 }]) : cb(Object.assign(new Error("ENOTFOUND"), { code: "ENOTFOUND" }))) as never;
const opts = (port: string, extra = {}) => ({ max: 1024, lookup, ports: [port], isBlocked: (ip: string) => ip !== "127.0.0.1" && isBlockedAddress(ip), ...extra });
const rejects = (p: Promise<unknown>, status: number, re?: RegExp) =>
  assert.rejects(p, (e: unknown) => e instanceof FetchError && e.status === status && (!re || re.test(e.message)));

test("reads a page and follows a redirect to a public address", async () => {
  await withServer((req, res) => {
    if (req.url === "/old") res.writeHead(301, { location: "/new" }).end();
    else res.writeHead(200, { "content-type": "text/html" }).end("<title>Hi</title>");
  }, async (port) => {
    const r = await safeFetch(`http://site.test:${port}/old`, opts(port));
    assert.equal(r.text, "<title>Hi</title>");
    assert.equal(r.url, `http://site.test:${port}/new`);
  });
});

test("a name that resolves to a private address is refused before connecting", async () => {
  await rejects(safeFetch("http://intranet.test/", opts("80")), 403);
  await rejects(safeFetch("http://metadata.test/latest/meta-data/", opts("80")), 403);
  await rejects(safeFetch("http://nowhere.test/", opts("80")), 502, /resolve/);
});

test("redirects to private addresses, bad schemes or odd ports are refused", async () => {
  const targets: Record<string, string> = {
    "/to-ip": "http://127.0.0.1/admin",
    "/to-meta": "http://169.254.169.254/latest/meta-data/",
    "/to-name": "http://intranet.test/",
    "/to-file": "file:///etc/passwd",
    "/to-port": "http://site.test:6379/",
  };
  await withServer((req, res) => res.writeHead(302, { location: targets[req.url ?? ""] }).end(), async (port) => {
    await rejects(safeFetch(`http://site.test:${port}/to-ip`, opts(port)), 403);
    await rejects(safeFetch(`http://site.test:${port}/to-meta`, opts(port)), 403);
    await rejects(safeFetch(`http://site.test:${port}/to-name`, opts(port)), 403);
    await rejects(safeFetch(`http://site.test:${port}/to-file`, opts(port)), 400);
    await rejects(safeFetch(`http://site.test:${port}/to-port`, opts(port)), 400);
  });
});

test("an endless redirect loop stops", async () => {
  await withServer((_req, res) => res.writeHead(302, { location: "/again" }).end(), async (port) => {
    await rejects(safeFetch(`http://site.test:${port}/`, opts(port)), 502, /too many/);
  });
});

test("the body is cut at the size cap, also when compressed", async () => {
  const big = "a".repeat(5000);
  await withServer((req, res) => {
    if (req.url === "/gz") res.writeHead(200, { "content-type": "text/html", "content-encoding": "gzip" }).end(gzipSync(big));
    else res.writeHead(200, { "content-type": "text/html" }).end(big);
  }, async (port) => {
    assert.equal((await safeFetch(`http://site.test:${port}/`, opts(port))).text.length, 1024);
    assert.equal((await safeFetch(`http://site.test:${port}/gz`, opts(port))).text.length, 1024);
  });
});

test("a stream bigger than the cap is cut without reading it all", async () => {
  await withServer((_req, res) => {
    res.writeHead(200, { "content-type": "text/html" });
    const chunk = "b".repeat(64 * 1024);
    const send = () => { while (res.write(chunk)); res.once("drain", send); };
    send();
  }, async (port) => {
    const r = await safeFetch(`http://site.test:${port}/`, opts(port, { max: 200_000 }));
    assert.equal(r.text.length, 200_000);
  });
});

test("a slow site times out and a refusing site gets a clear message", async () => {
  await withServer((req, res) => {
    if (req.url === "/forbidden") res.writeHead(403).end();
    else if (req.url === "/image") res.writeHead(200, { "content-type": "image/png" }).end("x");
    else if (req.url === "/boom") res.writeHead(500).end();
    /* /slow never answers */
  }, async (port) => {
    await rejects(safeFetch(`http://site.test:${port}/slow`, opts(port, { timeoutMs: 150 })), 504, /too long/);
    await rejects(safeFetch(`http://site.test:${port}/forbidden`, opts(port)), 502, /refuses/);
    await rejects(safeFetch(`http://site.test:${port}/image`, opts(port)), 502, /not a web page/);
    await rejects(safeFetch(`http://site.test:${port}/boom`, opts(port)), 502, /500/);
  });
});

test("the rate limit counts per visitor in a fixed window", () => {
  const allow = rateLimiter(2, 1000);
  assert.deepEqual([allow("a", 0), allow("a", 1), allow("a", 2), allow("b", 2), allow("a", 1000)], [true, true, false, true, true]);
});
