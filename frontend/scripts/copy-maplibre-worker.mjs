// MapLibre 6 loads its web worker from a file next to the bundled script. Next's bundler doesn't copy
// that file, so we serve it from public/ and point MapLibre at it (see lib/maplibre.ts).
import { copyFileSync, mkdirSync, readFileSync } from "node:fs";

const { version } = JSON.parse(readFileSync("node_modules/maplibre-gl/package.json", "utf8"));
mkdirSync("public/maplibre", { recursive: true });
copyFileSync("node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs", `public/maplibre/worker-${version}.mjs`);
console.log(`maplibre worker ${version} copied`);
