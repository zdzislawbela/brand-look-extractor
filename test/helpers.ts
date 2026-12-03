import { readFile } from "node:fs/promises";

/** A reader that serves a fixture folder as if it were the site at any https host: "/" is index.html. */
export const fixtureReader = (site: string) => {
  const root = new URL(`./fixtures/${site}/`, import.meta.url);
  return async (url: string): Promise<string | null> => {
    const path = new URL(url).pathname.replace(/^\//, "") || "index.html";
    try {
      return await readFile(new URL(path, root), "utf8");
    } catch {
      return null;
    }
  };
};
