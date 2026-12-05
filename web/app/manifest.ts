import type { MetadataRoute } from "next";

/** Web app manifest: lets students install Lexify on their phone or desktop. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Lexify",
    short_name: "Lexify",
    description: "IELTS Academic preparation: lessons, practice tests and a free diagnostic.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#faf7f1",
    theme_color: "#0f1b3d",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }],
  };
}
