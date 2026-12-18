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

// Tag the script URL with a build stamp so a new index.html never runs an old
// cached panel.js. (The SDK must load straight away: Owlbear sends its "ready"
// message once, when the page loads, so the script can't wait for anything.)
// GitHub Pages lets browsers cache index.html for 10 minutes, so an update
// can take that long to show; the heading shows which version is running.
const stamp = Date.now().toString(36);
writeFileSync(
  "docs/index.html",
  readFileSync("src/index.html", "utf8")
    .replace('src="panel.js"', `src="panel.js?v=${stamp}"`)
    .replace('<span id="version" class="hint"></span>', `<span id="version" class="hint">v${pkg.version}</span>`),
);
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
