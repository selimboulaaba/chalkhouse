import type { MetadataRoute } from "next";

/** What a phone or computer needs to install Chalkhouse as an app. Served at /manifest.webmanifest. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    // Names the installed app. Changing it makes browsers treat this as a different one.
    id: "/",
    name: "Chalkhouse",
    short_name: "Chalkhouse",
    description: "Play 8-ball, 9-ball and snooker with your friends.",
    // Straight to the player's home page; signed out, it asks them to sign in.
    start_url: "/home",
    scope: "/",
    display: "standalone",
    theme_color: "#141416",
    background_color: "#141416",
    categories: ["games"],
    icons: [
      { src: "/brand/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/brand/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/brand/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
