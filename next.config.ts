import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Lets e2e tests run a second dev server without clashing with the one you're using.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  poweredByHeader: false,
  reactStrictMode: true,
  // Gallery media is pre-generated and served via signed URLs (ADR-0004).
  // The image optimizer is never used, so private images never enter its cache.
  images: { unoptimized: true },
  serverExternalPackages: ["sharp", "@node-rs/argon2", "@electric-sql/pglite"],
};

export default nextConfig;
