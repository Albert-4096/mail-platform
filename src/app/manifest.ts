import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/mail",
    name: "Mail",
    short_name: "Mail",
    description: "Your mailbox.",
    start_url: "/mail",
    scope: "/",
    display: "standalone",
    background_color: "#0d2523",
    theme_color: "#0d2523",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
