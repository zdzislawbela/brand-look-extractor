import test from "node:test";
import assert from "node:assert/strict";
import { colorsIn, hueOf, hueSample, HUES, isNeutral, mergeNear, parseColor } from "../src/color.ts";

test("CSS colors in every syntax real stylesheets use", () => {
  assert.equal(parseColor("#C00"), "#cc0000");
  assert.equal(parseColor("#045aa3"), "#045aa3");
  assert.equal(parseColor("#045aa3ff"), "#045aa3");
  assert.equal(parseColor("#045aa320"), null, "a faint tint is not a brand color");
  assert.equal(parseColor("rgb(255, 205, 0)"), "#ffcd00");
  assert.equal(parseColor("rgb(255 205 0 / 80%)"), "#ffcd00");
  assert.equal(parseColor("rgba(0,0,0,.1)"), null);
  assert.equal(parseColor("hsl(0, 100%, 50%)"), "#ff0000");
  assert.equal(parseColor("hsl(210 50% 40%)"), "#336699");
  assert.equal(parseColor("red"), null, "named colors are skipped");
  assert.equal(parseColor("rgb(var(--r), 0, 0)"), null);
  assert.equal(parseColor("#12345"), null);
  assert.deepEqual(colorsIn("1px solid #c00, linear-gradient(#fff, rgb(0 0 0))"), ["#cc0000", "#ffffff", "#000000"]);
});

test("hue groups and neutrals", () => {
  assert.equal(hueOf("#ff0000"), "red");
  assert.equal(hueOf("#ff0a40"), "red", "red wraps around 0 degrees");
  assert.equal(hueOf("#ffcd00"), "yellow");
  assert.equal(hueOf("#045aa3"), "azure");
  assert.equal(hueOf("#662d91"), "violet");
  assert.equal(hueOf("#4e7ffd"), "blue");
  assert.equal(hueOf("#f7941e"), "orange");
  assert.ok(isNeutral("#ffffff") && isNeutral("#111111") && isNeutral("#777777") && isNeutral("#f5f6f7"));
  assert.ok(!isNeutral("#b4dddb"), "a pale mint is still a color");
  for (const hue of HUES) assert.equal(hueOf(hueSample(hue)), hue, `${hue}'s sample sits in its own group`);
});

test("near colors merge, the heaviest names the group", () => {
  const m = mergeNear(new Map([["#045aa3", 5], ["#055ba4", 3], ["#ffcd00", 4]]));
  assert.deepEqual(m, [{ hex: "#045aa3", weight: 8 }, { hex: "#ffcd00", weight: 4 }]);
});
