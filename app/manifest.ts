import type { MetadataRoute } from "next";
export default function manifest(): MetadataRoute.Manifest {
  return { name: "aifusion MES", short_name: "MES 현장", start_url: "/shop", display: "standalone", background_color: "#eef3f1", theme_color: "#17302a", icons: [{ src: "/apple-icon.png", sizes: "180x180", type: "image/png" }, { src: "/icon.svg", sizes: "any", type: "image/svg+xml" }] };
}
