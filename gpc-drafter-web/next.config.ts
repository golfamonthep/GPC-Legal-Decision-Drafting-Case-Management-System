import path from "path";
import type { NextConfig } from "next";

const isStandaloneBuild = process.env.GPC_STANDALONE_BUILD === "1";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  ...(isStandaloneBuild
    ? {
        output: "standalone",
        outputFileTracingRoot: path.join(__dirname),
      }
    : {}),
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
