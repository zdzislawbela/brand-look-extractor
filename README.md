# brand-look-extractor

Read a website's brand look from its HTML and CSS: the main **colors with their share**, the **fonts** it chose,
its **logo**, and its **name and tagline**. Plain heuristics, no AI, no headless browser.

**Try it: [brand-look-extractor.vercel.app](https://brand-look-extractor.vercel.app)**: paste a web address and see its look.

![The demo reading a sample site: name, tagline, colors by share, fonts](docs/demo.png)

```sh
npx brand-look example.com
npx brand-look ./saved-page.html
npx brand-look mine.example rival-a.example rival-b.example --compare
```

## Why heuristics, not AI

Ask a model "what are this site's brand colors?" and it reads the page the way a person skims it: it is slow, it
costs money per call, it answers differently each time, and it happily reports the blue of the cookie banner. The
signal is already in the stylesheet, and the hard part is the noise around it. This tool removes that noise on
purpose:

- **Preset palettes are ignored.** WordPress defines a dozen `--wp--preset--color--*` hues on every site and
  Bootstrap ships `success`, `info`, `warning` and `danger`. A color that is only *defined* says nothing; a color
  counts when a rule *paints* with it (`color`, `background`, `border`, `fill`, `box-shadow`…).
- **Other people's widgets are ignored.** Sliders (Swiper, Slick), lightboxes, date pickers, maps, reCAPTCHA and
  cookie banners (CookieYes, Complianz, OneTrust…) paint in their vendor's colors, so their rules are skipped.
- **Icon fonts and system stacks are not choices.** Font Awesome, Material Symbols and dashicons are glyphs, and
  `-apple-system, Segoe UI, Roboto` is the device's font, not the brand's.
- **Near colors merge.** `#045aa3` and `#055ba4` are one blue rounded two ways; they add up instead of competing.
- **Colors are weighted by share.** `theme-color` and the fills of an SVG logo speak for the brand most, a variable
  named `--primary` or `--brand-color` next, and every painting declaration adds one. Greys, white and black are
  set aside (every site has them) unless the site has nothing else.
- **Names are read the way people read them.** Next.js `__Inter_d65c78` is Inter, `fraunces-bold` and
  `fraunces-regular` are one family, and the page title's part that spells the host is the name.

The result is fast, free, deterministic and easy to test. It is a good first read; a person (or a model, given
this JSON instead of the raw page) can take it from there.

## Usage

Requires Node.js 22.18 or newer. From a clone:

```sh
npm install      # also builds dist/
npm link         # puts brand-look on your PATH
```

```sh
npx brand-look <url|file.html> [more...] [--compare]
```

- A bare host (`example.com`) gets `https://`.
- A local `.html` file reads the stylesheets it links from disk, relative to the file.
- With several targets you get an array. With `--compare`, the first target is yours: the output adds which hue
  groups the others hold, which hue groups are free, which fonts they use, and where your colors meet theirs.
- The exit code is 1 when a page cannot be read.

As a library:

```ts
import { loadLook, readLook, report } from "brand-look-extractor";

const look = await loadLook("https://example.com/"); // fetches HTML, up to 6 stylesheets and an SVG logo
const json = report(look); // adds hue groups and readable text colors

const offline = readLook(html, [css1, css2], "https://example.com/"); // pure: bring your own HTML and CSS
```

`extractPalette(rgbaPixels)` does the same job for an image you have already decoded (a logo, a screenshot, a
moodboard): up to 8 main colors, most used first, with near white and near black flagged as `plain`.

## Demo

Live at [brand-look-extractor.vercel.app](https://brand-look-extractor.vercel.app). A page in `demo/` runs the same code in the browser: paste a web address, pick one of the sample sites, or paste
your own HTML and CSS, and see the swatches with their share, the fonts, the logo, the name and tagline, and the
raw JSON.

Browsers can't read other sites (CORS), so a web address goes through one small server function,
`api/fetch.js`: `GET /api/fetch?url=…` answers `{ url, html, css: [] }` with the page and up to 10 of its
stylesheets as text. The extraction still runs in the browser. Since visitors choose the address, the function
guards it (`api/_guard.js`, tested in `test/guard.test.ts`):

- only `http` and `https` on ports 80 and 443, no user name or password in the address;
- the host name is resolved and every address checked inside the socket's own lookup, so the address checked is
  the one connected to: loopback, private networks, link-local and cloud metadata, carrier NAT, multicast and
  reserved ranges are refused, also when wrapped in IPv6 (`::ffff:10.0.0.1`, NAT64, 6to4);
- redirects are followed by hand, at most 5, and every hop is checked again;
- 8 seconds per request, the HTML cut at 2 MB and each stylesheet at 1 MB (after decompression), the whole answer
  kept under Vercel's response limit;
- 20 reads a minute per visitor, counted in memory per function instance.

```sh
npm run demo     # builds and serves it on http://localhost:5173, /api/fetch included
```

The demo is hosted on Vercel as one project: `vercel.json` builds the static page into `demo/` and deploys
`api/fetch.js` next to it. `.github/workflows/pages.yml` can still put the static page on GitHub Pages by hand;
there the web address tab says it needs the server function, and samples and pasting work as before.

<img src="docs/demo-phone.png" alt="The demo on a phone" width="300">

## Example output

For the WordPress cafe fixture in `test/fixtures/harbor-coffee` (a made-up brand):

```json
{
  "url": "https://harborcoffee.example/",
  "name": "Harbor Coffee Roasters",
  "tagline": "Small batch coffee roasted by the sea, delivered to your door every week.",
  "logo": "https://harborcoffee.example/wp-content/uploads/harbor-logo.png",
  "colors": [
    { "hex": "#b5452b", "share": 71, "hue": "red", "textOn": "#ffffff", "contrast": 5.5 },
    { "hex": "#1f6f78", "share": 26, "hue": "cyan", "textOn": "#ffffff", "contrast": 5.8 }
  ],
  "fonts": ["Work Sans", "Lora"]
}
```

The same page also defines WordPress presets, a Swiper slider blue, a lightbox, a cookie banner, Bootstrap alerts
and Font Awesome. None of them appear.

`share` is the color's percentage of the colored weight. `hue` is one of twelve groups named the way people name
colors (red, orange, yellow, lime, green, teal, cyan, azure, blue, violet, purple, pink) or `neutral`. `textOn` is
black or white, whichever has more WCAG contrast on that color, and `contrast` is that ratio.

## How it works

```mermaid
flowchart LR
  in["web address<br>or .html file"] --> load["load.ts<br>HTML, up to 6 stylesheets,<br>SVG logo"]
  demo["browser demo"] --> api["api/fetch.js<br>guarded fetch"] --> read
  load --> read["readLook()<br>pure, no network"]
  read --> css["extract.ts<br>flatten CSS,<br>resolve var()"]
  css --> colors["color.ts<br>weigh, drop noise,<br>merge near colors"]
  css --> fonts["fonts<br>first real family"]
  read --> who["logo, name,<br>tagline"]
  colors --> report["report.ts<br>hue groups,<br>text color, contrast"]
  fonts --> report
  who --> report
  report --> out["JSON"]
```

`readLook()` takes text in and gives a look out, so the same code runs in the CLI, in tests and in the browser
demo; only the loading differs.

1. **Fetch** (`src/load.ts`): the HTML, the first 6 stylesheets it links (`rel="stylesheet"` or a style preload),
   and the logo when it is an SVG. Plain `fetch`, size caps and a timeout; JavaScript is never run.
2. **Flatten CSS** (`src/extract.ts`): every innermost `selector { … }` block becomes declarations, with `@media`
   and `@supports` unwrapped, comments and `!important` dropped. Inline `<style>` and `style=""` count too.
3. **Resolve variables**: `var(--x, fallback)` is followed a few levels deep.
4. **Collect colors** (`src/color.ts`): hex, `rgb()`, `hsl()` in comma and space syntax; mostly transparent tints
   are skipped. Each color gets a weight as described above, then near colors merge.
5. **Pick the main colors**: chromatic colors with at least 4% of the colored weight, at most 5. A site in greys
   only shows its two main greys.
6. **Fonts**: the first real family of each `font-family` stack, plus families linked from Google Fonts or Bunny
   Fonts (counted higher, since linking one is a choice). Weights and layers fold into one family; top 3.
7. **Logo**: an `<img>` that calls itself a logo (by `src`, `class`, `id` or `alt`), skipping review and payment
   badges; else the touch icon; else the favicon.
8. **Name and tagline**: `og:site_name`, else the title part that spells the host, else the title's last part.
   The tagline is the meta description, cut at a word to 140 characters.

`src/compare.ts` sets several looks side by side, and `src/palette.ts` clusters image pixels into a palette
(4 bits per channel boxes, then a perceptual "redmean" distance).

## Tests

```sh
npm test        # node:test, TypeScript run directly by Node
npm run typecheck
```

The fixtures in `test/fixtures` are synthetic pages written for these tests: a WordPress cafe full of plugin
colors, a Next.js studio with hashed font names and an SVG logo, and a Bootstrap workshop that loads one
`@font-face` per weight. They use `.example` hosts and made-up brands. CI runs the suite on Node 22 and 24.

## Design decisions

- **Read the CSS, don't render the page.** No headless browser keeps a read under a second, free and the same
  every time. The price: colors a script adds after load are missed. For a brand look that is rare, because a
  brand's colors live in its stylesheet.
- **A pure core.** Loading and reading are separate, so every rule is tested on fixed HTML and CSS without the
  network, and the browser demo reuses the core as it is.
- **Count what paints, not what is defined.** Theme and framework presets define many colors they never use,
  so only declarations that paint count, weighted by where they come from (see above).
- **A guarded fetch for the demo.** Visitors type the address, so the one server function checks every address
  it connects to and every redirect, to keep it from reaching private networks.
- **Synthetic fixtures only.** The test sites are written for the tests, with made-up brands on `.example`
  hosts, so no real company's page sits in the repository.
- **No runtime dependencies.** Node 22.18 runs the TypeScript directly; `tsc` only checks types and builds.

## How it was built

The code, the tests and this README were written by Claude Code agents, not typed by hand. They ran in
[Tuned Team](https://github.com/zdzislawbela/tunedteam), a director agent and specialist agents in tmux. The
owner set the goal and the rules (heuristics, no AI, synthetic test sites, MIT) and fed back what real sites
did wrong; each change was made on its own branch and merged once the type check and the tests passed. Reading
brand looks started as a step in a SaaS product; this repository is a standalone copy of that step, with nothing else from the product.

## License

MIT, see [LICENSE](LICENSE).
