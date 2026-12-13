import { setWorkerUrl } from "maplibre-gl";
import { version } from "maplibre-gl/package.json";

// Import this before creating a map. MapLibre 6 looks for its worker next to the bundled script, which
// Next doesn't copy; scripts/copy-maplibre-worker.mjs puts a versioned copy in public/ instead.
if (typeof window !== "undefined") {
  setWorkerUrl(`${window.location.origin}/maplibre/worker-${version}.mjs`);
}
