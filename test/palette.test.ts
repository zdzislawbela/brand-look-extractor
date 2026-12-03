import test from "node:test";
import assert from "node:assert/strict";
import { colorDistance, extractPalette } from "../src/palette.ts";

/** A synthetic image: [color, share] stripes of `size` pixels, with a little noise like a real screenshot. */
function image(parts: [string, number][], size = 96 * 96): Uint8ClampedArray {
  const px = new Uint8ClampedArray(size * 4);
  let i = 0;
  for (const [hex, share] of parts) {
    const n = parseInt(hex.slice(1), 16);
    const rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    for (let k = 0; k < Math.round(size * share) && i < size; k++, i++) {
      const jitter = (k % 7) - 3;
      px.set([rgb[0] + jitter, rgb[1] + jitter, rgb[2] + jitter, 255], i * 4);
    }
  }
  return px;
}

const hexes = (px: Uint8ClampedArray) => extractPalette(px).map((p) => p.hex);
const close = (got: string[], want: string) => got.some((c) => colorDistance(c, want) < 20);

test("a logo on white: its colors, the paper offered as plain", () => {
  const all = extractPalette(image([["#ffffff", 0.6], ["#e63946", 0.2], ["#1d3557", 0.12], ["#2a9d8f", 0.08]]));
  const got = all.filter((p) => !p.plain).map((p) => p.hex);
  assert.equal(got.length, 3);
  assert.ok(close(got, "#e63946") && close(got, "#1d3557") && close(got, "#2a9d8f"), got.join());
  assert.equal(all.filter((p) => p.plain).length, 1, "the white, as plain");
  assert.ok(colorDistance(got[0], "#e63946") < 20, "most used first");
});

test("a little white (under 30%) is not offered", () => {
  assert.ok(!close(hexes(image([["#ffffff", 0.2], ["#e63946", 0.8]])), "#ffffff"));
});

test("a dark moodboard keeps its black, a speck of black does not count", () => {
  assert.ok(close(hexes(image([["#0a0a0a", 0.7], ["#f4a261", 0.3]])), "#0a0a0a"));
  const speck = hexes(image([["#f4a261", 0.9], ["#000000", 0.05], ["#264653", 0.05]]));
  assert.ok(!close(speck, "#000000"));
  assert.ok(close(speck, "#264653"));
});

test("at most 8, each distinct; shades of one color are one", () => {
  const many = ["#e63946", "#f1faee", "#a8dadc", "#457b9d", "#1d3557", "#2a9d8f", "#e9c46a", "#f4a261", "#264653", "#6a4c93"];
  const got = hexes(image(many.map((c) => [c, 0.1])));
  assert.equal(got.length, 8);
  for (const a of got) for (const b of got) if (a !== b) assert.ok(colorDistance(a, b) >= 60, `${a} ${b}`);
  assert.equal(extractPalette(image([["#1d3557", 0.5], ["#203a5c", 0.5]])).length, 1);
});

test("noise and transparent pixels are left out", () => {
  assert.equal(extractPalette(image([["#e63946", 0.995], ["#00ff00", 0.005]])).length, 1);
  assert.deepEqual(extractPalette(new Uint8ClampedArray(400)), []);
});
