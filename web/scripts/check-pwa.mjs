// Post-build guard for the PWA contract: the app shell is precached, nothing
// under /api is, and /api is routed NetworkOnly. Run by `pnpm run build`.
import { existsSync, readFileSync } from "node:fs";

const fail = (message) => {
  console.error(`check-pwa: ${message}`);
  process.exit(1);
};

const dist = new URL("../dist/", import.meta.url);
for (const file of ["index.html", "sw.js", "manifest.webmanifest"]) {
  if (!existsSync(new URL(file, dist))) fail(`dist/${file} is missing`);
}

const sw = readFileSync(new URL("sw.js", dist), "utf8");
const precached = [...sw.matchAll(/url:"([^"]+)"/g)].map((match) => match[1]);

if (!precached.includes("index.html")) fail("index.html is not precached");
if (!precached.some((url) => url.startsWith("assets/") && url.endsWith(".js"))) {
  fail("no JS chunk is precached");
}
const apiEntries = precached.filter((url) => url.includes("api"));
if (apiEntries.length > 0) fail(`/api entries are precached: ${apiEntries.join(", ")}`);
if (!sw.includes("NetworkOnly")) fail("no NetworkOnly route in sw.js");
if (!/denylist:\[\/\^\\\/api\\\/\/\]/.test(sw)) fail("navigation fallback does not deny /api/");

const manifest = JSON.parse(readFileSync(new URL("manifest.webmanifest", dist), "utf8"));
if (manifest.display !== "standalone") fail("manifest.display must be standalone");
if (!manifest.icons.some((icon) => icon.purpose === "maskable")) fail("no maskable icon");

console.log(`check-pwa: ok (${precached.length} precached files, /api is NetworkOnly)`);
