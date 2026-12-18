// Builds public/cards from Byron Knoll's public-domain Vector Playing Cards
// (github.com/notpeter/Vector-Playing-Cards; public domain, or WTFPL where that isn't recognised).
//
// - Number cards and aces: optimised SVG (a few KB each).
// - Jacks, queens and kings: the SVGs are huge (0.5–0.8 MB), so they're rendered once to WebP
//   with headless Chrome and cwebp (~40 KB each).
//
// Usage: npm run cards   (needs Google Chrome and cwebp: `brew install webp`)

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { optimize } from "svgo";

const ROOT = resolve(import.meta.dirname, "..");
const SRC = join(ROOT, "assets/cards-src");
const OUT = join(ROOT, "public/cards");
const TMP = join(ROOT, "assets/.render");
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const BASE = "https://raw.githubusercontent.com/notpeter/Vector-Playing-Cards/HEAD/cards-svg";

const RANKS = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"];
const SUITS = ["S", "H", "D", "C"];
const FACES = new Set(["J", "Q", "K"]);
const WIDTH = 360;

mkdirSync(SRC, { recursive: true });
mkdirSync(OUT, { recursive: true });
mkdirSync(TMP, { recursive: true });

let total = 0;
for (const suit of SUITS) {
  for (const rank of RANKS) {
    const code = rank + suit;
    const src = join(SRC, `${code}.svg`);
    if (!existsSync(src)) {
      const res = await fetch(`${BASE}/${code}.svg`);
      if (!res.ok) throw new Error(`Download failed for ${code}: ${res.status}`);
      writeFileSync(src, Buffer.from(await res.arrayBuffer()));
    }
    const svg = readFileSync(src, "utf8");
    // Downloaded files are untrusted: refuse anything that could run code or load other files.
    if (/<script|\son[a-z]+\s*=|javascript:|<foreignObject|xlink:href\s*=\s*["']https?:|href\s*=\s*["']https?:/i.test(svg)) {
      throw new Error(`${code}.svg contains active or external content`);
    }

    if (!FACES.has(rank)) {
      const { data } = optimize(svg, { multipass: true, path: src });
      writeFileSync(join(OUT, `${code}.svg`), data);
      total += data.length;
      continue;
    }

    // Render at the card's own aspect ratio so nothing is stretched.
    const [, , vw, vh] = (svg.match(/viewBox="([^"]+)"/)?.[1] ?? "0 0 167 243").split(/[\s,]+/).map(Number);
    const height = Math.round((WIDTH * vh) / vw);
    const html = join(TMP, `${code}.html`);
    const png = join(TMP, `${code}.png`);
    writeFileSync(html, `<style>html,body{margin:0;background:transparent}img{width:${WIDTH}px;height:${height}px;display:block}</style><img src="file://${src}">`);
    execFileSync(CHROME, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--allow-file-access-from-files",
      `--window-size=${WIDTH},${height}`, "--default-background-color=00000000", `--screenshot=${png}`, `file://${html}`], { stdio: "ignore" });
    const webp = join(OUT, `${code}.webp`);
    execFileSync("cwebp", ["-quiet", "-q", "82", "-alpha_q", "100", png, "-o", webp]);
    total += readFileSync(webp).length;
  }
}
rmSync(TMP, { recursive: true, force: true });
console.log(`52 cards written to public/cards (${(total / 1024).toFixed(0)} KB in all)`);
