// Builds the demo (library modules and sample sites copied next to it) and, unless --build, serves it locally,
// with /api/fetch answered by the same function Vercel runs.
import { cpSync, mkdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";

const root = new URL("../", import.meta.url).pathname;
const demo = join(root, "demo");
rmSync(join(demo, "lib"), { recursive: true, force: true });
mkdirSync(join(demo, "lib"));
for (const f of ["color.js", "contrast.js", "extract.js", "report.js"]) cpSync(join(root, "dist", f), join(demo, "lib", f));
cpSync(join(root, "test", "fixtures"), join(demo, "samples"), { recursive: true });
if (process.argv.includes("--build")) process.exit(0);

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".json": "application/json" };
const port = Number(process.env.PORT ?? 5173);
const { GET } = await import("../api/fetch.js");
createServer(async (req, res) => {
  if (req.url.startsWith("/api/fetch")) {
    const answer = await GET(new Request(new URL(req.url, `http://localhost:${port}`), { headers: { "x-real-ip": req.socket.remoteAddress ?? "local" } }));
    res.writeHead(answer.status, Object.fromEntries(answer.headers)).end(await answer.text());
    return;
  }
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^(\.\.[/\\])+/, "");
  let file = join(demo, path);
  try {
    if (statSync(file).isDirectory()) file = join(file, "index.html");
    res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(readFileSync(file));
  } catch {
    res.writeHead(404).end("Not found");
  }
}).listen(port, "127.0.0.1", () => console.log(`Demo on http://localhost:${port}`));
