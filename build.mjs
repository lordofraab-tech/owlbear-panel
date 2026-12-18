// Builds the extension into docs/, the folder GitHub Pages serves.
// Run with: npm run build
import { build } from "esbuild";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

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

const pkg = JSON.parse(readFileSync("package.json", "utf8"));

// index.html reads version.json with caching off and loads panel.js?v=...,
// so browsers never run an old copy of the script after an update.
const stamp = Date.now().toString(36);
copyFileSync("src/index.html", "docs/index.html");
writeFileSync("docs/version.json", JSON.stringify({ v: `${pkg.version}-${stamp}` }) + "\n");
copyFileSync("src/icon.svg", "docs/icon.svg");

const manifest = {
  name: "Table Panel",
  version: pkg.version,
  manifest_version: 1,
  description: pkg.description,
  icon: BASE_URL + "icon.svg",
  action: {
    title: "Table Panel",
    icon: BASE_URL + "icon.svg",
    // The version tag makes browsers fetch the new page after an update.
    popover: BASE_URL + "index.html?v=" + stamp,
    width: 440,
    height: 640,
  },
};
writeFileSync("docs/manifest.json", JSON.stringify(manifest, null, 2) + "\n");

// Tell GitHub Pages to serve the files as they are (no Jekyll processing).
writeFileSync("docs/.nojekyll", "");

console.log("Built docs/ for " + BASE_URL);
