// Builds the extension into docs/, the folder GitHub Pages serves.
// Run with: npm run build
import { build } from "esbuild";
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";

// Where GitHub Pages will serve docs/. Owlbear needs full URLs in the manifest.
const BASE_URL = process.env.BASE_URL || "https://lordofraab-tech.github.io/owlbear-panel/";

mkdirSync("docs", { recursive: true });

await build({
  entryPoints: ["src/panel.js"],
  bundle: true,
  format: "esm",
  target: "es2020",
  minify: true,
  sourcemap: true,
  outfile: "docs/panel.js",
});

copyFileSync("src/index.html", "docs/index.html");
copyFileSync("src/icon.svg", "docs/icon.svg");

const pkg = JSON.parse(await (await import("node:fs/promises")).readFile("package.json", "utf8"));
const manifest = {
  name: "Table Panel",
  version: pkg.version,
  manifest_version: 1,
  description: pkg.description,
  icon: BASE_URL + "icon.svg",
  action: {
    title: "Table Panel",
    icon: BASE_URL + "icon.svg",
    popover: BASE_URL + "index.html",
    width: 440,
    height: 640,
  },
};
writeFileSync("docs/manifest.json", JSON.stringify(manifest, null, 2) + "\n");

// Tell GitHub Pages to serve the files as they are (no Jekyll processing).
writeFileSync("docs/.nojekyll", "");

console.log("Built docs/ for " + BASE_URL);
