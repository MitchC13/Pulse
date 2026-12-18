import type { NextConfig } from "next";

// PULSE HQ is a fully authenticated, per-user app: every page reads the session
// and permission-filtered data, so we render dynamically and skip Cache Components.
const nextConfig: NextConfig = {
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  poweredByHeader: false,
};

export default nextConfig;
