#!/usr/bin/env node
/** brand-look <url|file.html> [more...] [--compare]: prints the look as JSON. With --compare, the first target is
 * yours and the rest are the others: it adds which hues they hold, which are free and which fonts they use. */
import { compare } from "./compare.ts";
import { loadLook } from "./load.ts";
import { report } from "./report.ts";

const USAGE = `Usage: brand-look <url|file.html> [more...] [--compare]

  brand-look example.com              colors, fonts, logo, name and tagline as JSON
  brand-look ./page.html              a saved page; its linked CSS is read from disk
  brand-look mine.example a.example b.example --compare
                                      the first is yours: hues the others hold, free hues, their fonts`;

async function main(argv: string[]): Promise<number> {
  const args = argv.filter((a) => !a.startsWith("--"));
  const flags = new Set(argv.filter((a) => a.startsWith("--")));
  if (flags.has("--help") || args.length === 0) {
    console.log(USAGE);
    return args.length === 0 && !flags.has("--help") ? 1 : 0;
  }
  const looks = [];
  for (const target of args) {
    try {
      looks.push(await loadLook(target));
    } catch (e) {
      console.error((e as Error).message);
      return 1;
    }
  }
  const reports = looks.map(report);
  const out = flags.has("--compare") ? { sites: reports, comparison: compare(looks.map((l, i) => ({ ...l, own: i === 0 }))) } : reports.length === 1 ? reports[0] : reports;
  console.log(JSON.stringify(out, null, 2));
  return 0;
}

process.exitCode = await main(process.argv.slice(2));
