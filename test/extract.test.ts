import test from "node:test";
import assert from "node:assert/strict";
import { declarations, fontName, linkedFonts, logoUrl, nameAndTagline, readLook, stylesheetUrls } from "../src/extract.ts";

const hexes = (l: { colors: { hex: string }[] }) => l.colors.map((c) => c.hex);

test("declarations: nested @media unwrapped, comments and !important dropped", () => {
  const d = declarations("/* x{color:red} */ @media (min-width: 1px) { a { color: #c00 !important; } } b{margin:0}");
  assert.deepEqual(d, [
    { selector: "a", prop: "color", value: "#c00" },
    { selector: "b", prop: "margin", value: "0" },
  ]);
});

test("font names as a person reads them", () => {
  assert.equal(fontName("'Playfair Display'"), "Playfair Display");
  assert.equal(fontName("__Inter_d65c78"), "Inter");
  assert.equal(fontName("__Inter_Fallback_d65c78"), null);
  assert.equal(fontName("fraunces-bold"), "Fraunces");
  assert.equal(fontName("Lato Light"), "Lato");
  assert.equal(fontName("sans-serif"), null);
  assert.equal(fontName("Font Awesome 6 Free"), null);
  assert.equal(fontName("dashicons"), null);
  assert.deepEqual(linkedFonts('<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;700&amp;family=DM+Serif+Display&display=swap">'), ["Inter", "DM Serif Display"]);
  assert.deepEqual(linkedFonts('<link href="https://fonts.googleapis.com/css?family=Open+Sans:400,700|Crete+Round">'), ["Open Sans", "Crete Round"]);
});

test("a system font stack is no choice; preset palettes, sliders and alerts are not the brand's", () => {
  const html = "<html><head><title>Home | Studio Example</title></head><body></body></html>";
  const css = [
    ":root{--wp--preset--color--vivid-red:#cf2e2e;--swiper-theme-color:#007aff;--brand-color:#2a9d8f}",
    "body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#222}",
    ".has-vivid-red-color{color:var(--wp--preset--color--vivid-red)}",
    ".swiper-button-next{color:var(--swiper-theme-color)}",
    ".alert-danger{color:#a94442;background:#f2dede}",
    "h1{font-family:'Fraunces',serif;color:var(--brand-color)}",
  ];
  const l = readLook(html, css, "https://studio.example/");
  assert.deepEqual(hexes(l), ["#2a9d8f"]);
  assert.deepEqual(l.fonts, ["Fraunces"]);
  assert.equal(l.name, "Studio Example");
});

test("a page in greys only shows its two main greys, marked neutral", () => {
  const l = readLook("<title>Mono</title>", ["body{color:#222;background:#fafafa} a{color:#222} h1{color:#222}"], "https://mono.example/");
  assert.deepEqual(hexes(l), ["#222222", "#fafafa"]);
  assert.ok(l.colors.every((c) => c.neutral));
});

test("stylesheets, logo, name and tagline from the HTML", () => {
  const html = `<link rel="stylesheet" href="/a.css"><link rel="preload" as="style" href="b.css"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter">
    <link rel="icon" href="/favicon.png"><img src="/hero.jpg" alt="Mugs"><img class="site-logo" src="/img/logo.svg#x" alt="">`;
  assert.deepEqual(stylesheetUrls(html, "https://shop.example/about/"), ["https://shop.example/a.css", "https://shop.example/about/b.css"]);
  assert.equal(logoUrl(html, "https://shop.example/"), "https://shop.example/img/logo.svg");
  assert.equal(logoUrl('<link rel="apple-touch-icon" href="/t.png"><link rel="icon" href="/i.png">', "https://shop.example/"), "https://shop.example/t.png");
  assert.deepEqual(nameAndTagline("<title>Courses &#8211; Clay Corner</title>", "https://claycorner.example/"), { name: "Clay Corner", tagline: "Courses" });
  assert.deepEqual(nameAndTagline("<title>Clay Corner | Courses</title>", "https://claycorner.example/"), { name: "Clay Corner", tagline: "Courses" }, "the part that spells the host wins, wherever it stands");
  assert.equal(nameAndTagline('<meta property="og:site_name" content="Clay Corner"><title>Start</title>', "https://www.claycorner.example/").name, "Clay Corner");
});

test("logo: a review or payment badge is not the brand's logo", () => {
  const html = '<img src="/uploads/google-logo.webp" alt="Google"><img class="site-logo" src="/img/mark.svg">';
  assert.equal(logoUrl(html, "https://bistro.example/"), "https://bistro.example/img/mark.svg");
  assert.equal(logoUrl('<img src="/visa-logo.png"><link rel="icon" href="/fav.png">', "https://bistro.example/"), "https://bistro.example/fav.png");
});

test("an SVG logo's fills weigh more than a single CSS use", () => {
  const css = [".a{color:#e63946}", ".b{color:#e63946}", ".c{color:#e63946}", ".d{color:#1d3557}"];
  const without = readLook("<title>X</title>", css, "https://x.example/");
  const withLogo = readLook("<title>X</title>", css, "https://x.example/", '<svg><path fill="#1d3557"/></svg>');
  assert.equal(without.colors[0].hex, "#e63946");
  assert.equal(withLogo.colors[0].hex, "#1d3557");
});

test("fonts: code stacks and one-glyph patch faces are not the brand's type", () => {
  const css = `@font-face{font-family:Noto Sans Backtick Fix;src:local(Arial);unicode-range:U+60}
@font-face{font-family:"Mona Sans";src:url(mona.woff2);unicode-range:U+0000-00FF}
@font-face{font-family:Cyrillic Only;src:url(c.woff2);unicode-range:U+0400-04FF}
body{font-family:"Noto Sans Backtick Fix","Mona Sans",sans-serif}
h1{font-family:"Noto Sans Backtick Fix","Mona Sans",sans-serif}
code,pre{font-family:SFMono-Regular,Consolas,"Liberation Mono",monospace}
kbd{font-family:"Source Code Pro",monospace}
.ru{font-family:"Cyrillic Only",serif}`;
  assert.deepEqual(readLook("<title>x</title>", [css], "https://x.example/").fonts, ["Mona Sans"]);
});

test("logo: a long alt that only mentions a logo is a photo, a short one names the logo", () => {
  const photo = `<img alt="Aerial view of a street where the crosswalks imitate the Acme logo." src="/street-photo.png">`;
  assert.equal(logoUrl(`${photo}<link rel="icon" href="/favicon.png">`, "https://acme.example/"), "https://acme.example/favicon.png");
  assert.equal(logoUrl(`${photo}<img alt="Acme logo" src="/a.png">`, "https://acme.example/"), "https://acme.example/a.png");
});
