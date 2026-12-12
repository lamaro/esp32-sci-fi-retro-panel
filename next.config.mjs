/** @type {import('next').NextConfig} */
const nextConfig = {
  // Self-contained server in .next/standalone (deployed to the Core Pi).
  output: "standalone",
  /* config options here */
  experimental: {
    agentUpgrade: "security",
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
