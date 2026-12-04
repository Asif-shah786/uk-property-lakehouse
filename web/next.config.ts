import type { NextConfig } from "next";

// Fully static site: every page is rendered at build time from the Databricks export
// (see scripts/fetch-data.mjs and scripts/build-data.mjs). No server at request time.
const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: true,
  images: { unoptimized: true },
};

export default nextConfig;
