import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { loadLook, toUrl } from "../src/load.ts";
import { report } from "../src/report.ts";
import { compare } from "../src/compare.ts";
import { readLook } from "../src/extract.ts";
import { fixtureReader } from "./helpers.ts";

// Three made-up brands, written for these tests: a WordPress cafe full of plugin colors, a Next.js studio with an
// SVG logo, and a Bootstrap workshop that loads one @font-face per weight.
const hexes = (l: { colors: { hex: string }[] }) => l.colors.map((c) => c.hex);

test("WordPress cafe: its rust and teal, not the presets, the slider, the lightbox or the cookie banner", async () => {
  const l = await loadLook("https://harborcoffee.example/", fixtureReader("harbor-coffee"));
  assert.deepEqual(hexes(l), ["#b5452b", "#1f6f78"]);
  assert.ok(l.colors[0].share >= 60, "theme-color, the brand variable and every use add up");
  for (const vendor of ["#0693e3", "#cf2e2e", "#fcb900", "#007aff", "#5a5aff", "#1863dc", "#00a99d", "#3c763d", "#a94442"]) assert.ok(!hexes(l).includes(vendor), vendor);
  assert.deepEqual(l.fonts, ["Work Sans", "Lora"], "linked Google Fonts, no icon font");
  assert.equal(l.name, "Harbor Coffee Roasters");
  assert.equal(l.tagline, "Small batch coffee roasted by the sea, delivered to your door every week.");
  assert.equal(l.logo, "https://harborcoffee.example/wp-content/uploads/harbor-logo.png", "the Tripadvisor badge is skipped");
});

test("Next.js studio: violet and amber from the SVG logo, Inter from its hashed name, name from the title", async () => {
  const l = await loadLook("https://northwindstudio.example/", fixtureReader("northwind-studio"));
  assert.deepEqual(hexes(l), ["#5b3cc4", "#ffb703"]);
  assert.deepEqual(l.fonts, ["Inter"], "the system stack, the fallback twin and the icon font are not choices");
  assert.equal(l.logo, "https://northwindstudio.example/brand/logo.svg");
  assert.equal(l.name, "Northwind Studio");
  assert.ok(l.tagline!.length <= 140 && l.tagline!.endsWith("…"), "a long description is cut at a word");
});

test("Bootstrap workshop: mint first, state colors left out, one family per set of weights", async () => {
  const l = await loadLook("https://pineandclay.example/", fixtureReader("pine-and-clay"));
  assert.equal(l.colors[0].hex, "#9fd8cb");
  for (const state of ["#3c763d", "#31708f", "#8a6d3b", "#a94442"]) assert.ok(!hexes(l).includes(state), state);
  assert.deepEqual(l.fonts, ["Fraunces", "BrushHand"]);
  assert.equal(l.logo, "https://pineandclay.example/touch-icon.png", "no logo image: the touch icon, not the Visa badge");
  assert.equal(l.name, "Pine & Clay");
});

test("a local file reads its linked CSS from disk", async () => {
  const path = new URL("./fixtures/pine-and-clay/index.html", import.meta.url).pathname;
  const l = await loadLook(path);
  assert.equal(l.colors[0].hex, "#9fd8cb");
  assert.deepEqual(l.fonts, ["Fraunces", "BrushHand"]);
});

test("targets: a bare host gets https, a path becomes a file URL, a page that can't be read throws", async () => {
  assert.equal(toUrl("shop.example"), "https://shop.example");
  assert.equal(toUrl("shop.example/about"), "https://shop.example/about");
  assert.equal(toUrl("http://shop.example/"), "http://shop.example/");
  assert.equal(toUrl("page.html", "/tmp/site"), "file:///tmp/site/page.html");
  await assert.rejects(loadLook("https://gone.example/", async () => null), /Could not read/);
});

test("report: each color with its hue and the text color that reads on it", async () => {
  const r = report(await loadLook("https://harborcoffee.example/", fixtureReader("harbor-coffee")));
  assert.deepEqual(r.colors[0], { hex: "#b5452b", share: r.colors[0].share, hue: "red", textOn: "#ffffff", contrast: 5.5 });
  assert.deepEqual(Object.keys(r), ["url", "name", "tagline", "logo", "colors", "fonts"]);
});

test("compare: hues the others hold, free hues, their fonts, where yours meets theirs", async () => {
  const site = async (name: string) => ({ ...(await loadLook(`https://${name.replace(/-/g, "")}.example/`, fixtureReader(name))), own: false });
  // Yours: a brick red close to the cafe's rust, and a violet nobody else uses... except the studio.
  const mine = { ...readLook("<title>Red Door Bakery</title>", [".a{color:#c0392b}", ".b{color:#c0392b}", ".c{color:#7d3cff}", "h1{font-family:'Lora'}"], "https://reddoor.example/"), url: "https://reddoor.example/", own: true };
  const c = compare([mine, await site("pine-and-clay"), await site("harbor-coffee"), await site("northwind-studio")]);
  const taken = Object.fromEntries(c.taken.map((t) => [t.hue, t.sites]));
  assert.deepEqual(taken.red, ["Harbor Coffee Roasters"]);
  assert.deepEqual(taken.violet, ["Northwind Studio"]);
  assert.deepEqual(taken.teal, ["Pine & Clay"]);
  assert.ok(!c.free.some((f) => ["red", "violet", "teal"].includes(f.hue)));
  assert.ok(c.free.some((f) => f.hue === "green" && /^#[0-9a-f]{6}$/.test(f.sample)));
  assert.deepEqual(c.otherFonts.find((f) => f.font === "Lora")?.sites, ["Harbor Coffee Roasters"]);
  assert.deepEqual(c.ownShared, [
    { hex: "#c0392b", hue: "red", sites: ["Harbor Coffee Roasters"] },
    { hex: "#7d3cff", hue: "violet", sites: ["Northwind Studio"] },
  ]);
});

test("CLI: prints JSON for a file, usage without arguments", async () => {
  const run = promisify(execFile);
  const cli = new URL("../src/cli.ts", import.meta.url).pathname;
  const page = new URL("./fixtures/harbor-coffee/index.html", import.meta.url).pathname;
  const { stdout } = await run(process.execPath, [cli, page]);
  const out = JSON.parse(stdout);
  assert.equal(out.name, "Harbor Coffee Roasters");
  assert.equal(out.colors[0].hex, "#b5452b");
  await assert.rejects(run(process.execPath, [cli]), (e: { code: number; stdout: string }) => e.code === 1 && e.stdout.includes("Usage"));
});
