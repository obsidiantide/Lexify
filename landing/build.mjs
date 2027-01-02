// Builds the static landing page into dist/: node build.mjs
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { build } from "esbuild";
import { parseFragment } from "parse5";
import { h } from "preact";
import { render } from "preact-render-to-string";
import { Home } from "./src/home.js";

const SITE = process.env.SITE_URL || "https://lexify-home.vercel.app";

// HTML -> [tag, attributes, children], so the browser doesn't need a parser.
const compact = (nodes) =>
  nodes.flatMap((n) => {
    if (n.nodeName === "#text") return n.value.trim() || !n.value.includes("\n") ? [n.value] : [];
    if (n.nodeName === "#comment") return [];
    const attrs = Object.fromEntries(n.attrs.map((a) => [a.name === "onclick" ? "onClick" : a.name, a.value]));
    return [[n.tagName, attrs, compact(n.childNodes)]];
  });

const template = compact(parseFragment(readFileSync("src/page.html", "utf8")).childNodes);

rmSync("dist", { recursive: true, force: true });
mkdirSync("dist/fonts", { recursive: true });
cpSync("static", "dist", { recursive: true });

const FONTS = [
  ["Onest", "@fontsource-variable/onest/files/onest-", "-wght-normal", "100 900", ["latin", "latin-ext", "cyrillic"]],
  ["Instrument Serif", "@fontsource/instrument-serif/files/instrument-serif-", "-400-normal", "400", ["latin"]],
];
const RANGE = {
  latin: "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD",
  "latin-ext": "U+0100-0130,U+0132-0151,U+0154-02BA,U+1E00-1EFF,U+20A0-20AB,U+20AD-20C0",
  cyrillic: "U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116",
};
let faces = "";
for (const [family, prefix, suffix, weight, subsets] of FONTS)
  for (const subset of subsets) {
    const file = `${prefix.split("/").pop()}${subset}.woff2`;
    cpSync(`node_modules/${prefix}${subset}${suffix}.woff2`, `dist/fonts/${file}`);
    faces += `@font-face{font-family:"${family}";src:url(/fonts/${file}) format("woff2");font-weight:${weight};font-display:swap;unicode-range:${RANGE[subset]}}\n`;
  }

await build({
  entryPoints: ["src/client.js"],
  outfile: "dist/app.js",
  bundle: true,
  minify: true,
  target: "es2020",
  plugins: [
    {
      name: "template",
      setup(b) {
        b.onResolve({ filter: /^template$/ }, () => ({ path: "template", namespace: "template" }));
        b.onLoad({ filter: /.*/, namespace: "template" }, () => ({ contents: JSON.stringify(template), loader: "json" }));
      },
    },
  ],
});

const title = "Lexify: find your IELTS band, then close the gap";
const description =
  "IELTS Academic self-study with AI feedback. A free four-skill diagnostic shows where you stand; lessons and practice tests take you to the score you need.";
writeFileSync(
  "dist/index.html",
  `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${description}">
<meta name="theme-color" content="#F0EEEA">
<meta property="og:type" content="website">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:url" content="${SITE}/">
<meta property="og:image" content="${SITE}/og.png">
<meta name="twitter:card" content="summary_large_image">
<link rel="canonical" href="${SITE}/">
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<link rel="preload" href="/fonts/onest-latin.woff2" as="font" type="font/woff2" crossorigin>
<style>
${faces}${readFileSync("src/styles.css", "utf8")}</style>
</head>
<body>
<div id="root">${render(h(Home, { template }))}</div>
<script src="/app.js" defer></script>
</body>
</html>
`,
);
