import type { NextConfig } from "next";

// Static export so GitHub Pages can serve the `out/` folder directly.
const BASE_PATH = process.env.NEXT_PUBLIC_BUILD_TARGET === "app" ? "" : "/cards";

const nextConfig: NextConfig = {
  output: "export",
  // The website is served from https://sheshant.github.io/cards/ (a GitHub project site);
  // the Android and iOS apps will load the files from their own root.
  basePath: BASE_PATH || undefined,
  // Card images are plain files in public/, so the app needs the base path to find them.
  env: {
    NEXT_PUBLIC_BASE_PATH: BASE_PATH,
    // Fixed at build time so the local test sign-in is removed from real builds entirely.
    NEXT_PUBLIC_DEV_AUTH: process.env.NEXT_PUBLIC_DEV_AUTH === "1" ? "1" : "",
  },
  images: { unoptimized: true },
  devIndicators: false,
};

export default nextConfig;
