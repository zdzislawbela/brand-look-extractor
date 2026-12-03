/** The CLI's JSON: the look with each color's hue group and the text color that reads on it. Pure. */
import { hueOf, type Hue } from "./color.ts";
import { textOn } from "./contrast.ts";
import type { Look } from "./load.ts";

export type Report = {
  url: string;
  name: string | null;
  tagline: string | null;
  logo: string | null;
  colors: { hex: string; share: number; hue: Hue | "neutral"; textOn: string; contrast: number }[];
  fonts: string[];
};

export function report(look: Look): Report {
  return {
    url: look.url,
    name: look.name,
    tagline: look.tagline,
    logo: look.logo,
    colors: look.colors.map((c) => {
      const t = textOn(c.hex);
      return { hex: c.hex, share: c.share, hue: c.neutral ? "neutral" : hueOf(c.hex), textOn: t.text, contrast: Math.round(t.ratio * 10) / 10 };
    }),
    fonts: look.fonts,
  };
}
