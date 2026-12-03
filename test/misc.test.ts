import test from "node:test";
import assert from "node:assert/strict";
import { contrast, luminance, textOn } from "../src/contrast.ts";
import { imageType } from "../src/imageType.ts";

test("WCAG contrast and the readable text color", () => {
  assert.equal(Math.round(contrast("#000000", "#ffffff") * 10) / 10, 21);
  assert.equal(contrast("#777777", "#777777"), 1);
  assert.equal(luminance("#ffffff"), 1);
  assert.equal(textOn("#ffcd00").text, "#000000");
  assert.equal(textOn("#1d3557").text, "#ffffff");
  assert.ok(textOn("#1d3557").ratio >= 4.5);
});

test("a logo file is a picture by its first bytes, not by its name", () => {
  assert.equal(imageType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d])), "image/png");
  assert.equal(imageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), "image/jpeg");
  assert.equal(imageType(new TextEncoder().encode('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"/>')), "image/svg+xml");
  assert.equal(imageType(new TextEncoder().encode("<html><body>not found</body></html>")), null);
});
