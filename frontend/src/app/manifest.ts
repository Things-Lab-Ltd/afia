import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Afia",
    short_name: "Afia",
    description: "Find shops and products near you, in markets and online.",
    start_url: "/explore",
    display: "standalone",
    background_color: "#fafaf9",
    theme_color: "#0e513a",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      // Full-bleed version Android can crop to a circle or squircle.
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
