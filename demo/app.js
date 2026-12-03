// The demo runs the library's pure code (readLook, report) in the browser. Sample sites are served as if they
// lived at their own *.example host: a reader maps each address to the sample's folder.
import { readLook, stylesheetUrls } from "./lib/extract.js";
import { report } from "./lib/report.js";

const SAMPLES = [
  { id: "harbor-coffee", name: "Harbor Coffee", note: "WordPress, plugins, cookie banner" },
  { id: "northwind-studio", name: "Northwind Studio", note: "Next.js, SVG logo" },
  { id: "pine-and-clay", name: "Pine & Clay", note: "Bootstrap, font weights" },
];
const CSS_FILES = 6;

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids.filter((k) => k !== null && k !== undefined));
  return n;
};

const hostOf = (id) => `https://${id.replace(/-/g, "")}.example/`;
/** A sample's address on its fake host, as a path in this demo. */
const local = (id, url) => {
  const u = new URL(url);
  if (u.origin !== new URL(hostOf(id)).origin) return null;
  return `samples/${id}/${u.pathname.replace(/^\//, "") || "index.html"}`;
};
const text = async (path) => {
  if (!path) return null;
  const res = await fetch(path);
  return res.ok ? res.text() : null;
};

async function readSample(id) {
  const base = hostOf(id);
  const html = await text(local(id, base));
  if (html === null) throw new Error(`Sample ${id} is missing. Run npm run demo.`);
  const css = (await Promise.all(stylesheetUrls(html, base).slice(0, CSS_FILES).map((u) => text(local(id, u))))).filter((c) => c !== null);
  const first = readLook(html, css, base);
  const svg = first.logo && /\.svg(\?|$)/i.test(first.logo) ? await text(local(id, first.logo)) : null;
  const look = { url: base, ...(svg ? readLook(html, css, base, svg) : first) };
  return { look, logoSrc: look.logo ? local(id, look.logo) : null };
}

/** Each read takes a ticket; only the latest one may draw, so a slow sample can't cover a newer result. */
let ticket = 0;
const draw = (n, fn) => n === ticket && fn();

function render({ look, logoSrc }) {
  const r = report(look);
  const out = $("result");
  out.replaceChildren();

  const initials = (r.name ?? "?").split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
  const logo = el("div", { className: "logo", title: r.logo ?? "No logo found" }, initials);
  if (logoSrc) {
    const img = el("img", { src: logoSrc, alt: `${r.name ?? "Site"} logo` });
    img.onerror = () => img.remove();
    img.onload = () => logo.replaceChildren(img);
  }
  out.append(el("div", { className: "brand" }, logo, el("div", {}, el("h2", { textContent: r.name ?? "No name found" }), el("p", { textContent: r.tagline ?? "No tagline found" }))));

  out.append(el("h3", { textContent: "Colors by share" }));
  if (r.colors.length) {
    out.append(el("div", { className: "bar", role: "img", ariaLabel: r.colors.map((c) => `${c.hex} ${c.share}%`).join(", ") }, ...r.colors.map((c) => el("span", { style: `flex:${c.share};background:${c.hex}` }))));
    out.append(
      el("div", { className: "swatches" }, ...r.colors.map((c) =>
        el("div", { className: "swatch", style: `background:${c.hex};color:${c.textOn}` },
          el("strong", { textContent: `${c.share}%` }),
          el("div", {}, el("code", { textContent: c.hex }), el("br"), el("small", { textContent: `${c.hue} · text ${c.contrast}:1` }))
        )
      ))
    );
  } else out.append(el("p", { className: "empty", textContent: "No colors found." }));

  out.append(el("h3", { textContent: "Fonts" }));
  out.append(
    r.fonts.length
      ? el("div", { className: "fonts" }, ...r.fonts.map((f) => el("div", { className: "font" }, el("div", { className: "sample", style: `font-family:"${f.replace(/"/g, "")}", system-ui, sans-serif`, textContent: f }), el("small", { textContent: "Shown in this font when your device has it" }))))
      : el("p", { className: "empty", textContent: "No font chosen: the system stack." })
  );

  $("json").textContent = JSON.stringify(r, null, 2);
}

function showError(e) {
  $("result").replaceChildren(el("p", { className: "empty", textContent: e.message }));
  $("json").textContent = "";
}

async function pick(id) {
  for (const b of $("samples").children) b.setAttribute("aria-pressed", String(b.dataset.id === id));
  const n = ++ticket;
  try {
    const look = await readSample(id);
    draw(n, () => render(look));
  } catch (e) {
    draw(n, () => showError(e));
  }
}

for (const s of SAMPLES) {
  $("samples").append(el("button", { type: "button", onclick: () => pick(s.id) }, el("b", { textContent: s.name }), el("span", { textContent: s.note })));
  $("samples").lastChild.dataset.id = s.id;
}

const TABS = [["tab-url", "pane-url"], ["tab-sample", "pane-sample"], ["tab-paste", "pane-paste"]];
for (const [tab, pane] of TABS) {
  $(tab).onclick = () => {
    for (const [t, p] of TABS) {
      $(t).setAttribute("aria-selected", String(t === tab));
      $(p).hidden = p !== pane;
    }
  };
}

/** The page and its stylesheets through the demo's server function (api/fetch.js), then read here. */
async function readUrl(address) {
  let res;
  try {
    res = await fetch(`api/fetch?url=${encodeURIComponent(address)}`);
  } catch {
    throw new Error("The demo's server could not be reached. Check your connection and try again.");
  }
  const body = res.headers.get("content-type")?.includes("application/json") ? await res.json() : null;
  if (!body) throw new Error("Reading a web address needs the demo's server function, and this copy of the demo has none. Paste the HTML and CSS instead.");
  if (!res.ok) throw new Error(body.error ?? "That site could not be read.");
  const look = { url: body.url, ...readLook(body.html, body.css, body.url) };
  return { look, logoSrc: look.logo };
}

$("pane-url").onsubmit = async (e) => {
  e.preventDefault();
  const address = $("url").value.trim();
  if (!address) return;
  $("go").disabled = true;
  const n = ++ticket;
  $("result").replaceChildren(el("p", { className: "empty", textContent: "Reading the page and its stylesheets…" }));
  try {
    const look = await readUrl(address);
    draw(n, () => render(look));
  } catch (err) {
    draw(n, () => showError(err));
  } finally {
    $("go").disabled = false;
  }
};

$("html").value = `<title>Home | Red Door Bakery</title>
<meta name="description" content="Sourdough and cinnamon buns, baked every morning.">
<meta name="theme-color" content="#c0392b">`;
$("css").value = `:root { --brand-color: #c0392b; --wp--preset--color--vivid-cyan-blue: #0693e3; }
body { font-family: "Nunito", sans-serif; color: #222; }
h1 { font-family: "Playfair Display", serif; color: var(--brand-color); }
.button { background: var(--brand-color); color: #fff; }
.tag { background: #f2c14e; }
.swiper-button-next { color: #007aff; }`;
$("read").onclick = () => {
  ++ticket;
  try {
    render({ look: { url: "https://pasted.example/", ...readLook($("html").value, [$("css").value], "https://pasted.example/") }, logoSrc: null });
  } catch (e) {
    showError(e);
  }
};

pick(SAMPLES[0].id);
