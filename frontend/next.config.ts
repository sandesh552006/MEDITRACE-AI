import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  async rewrites() {
    // On Vercel Services (single project with FastAPI routed at /api), do not rewrite to localhost.
    // Only rewrite when an explicit external backend URL is provided or during local development.
    const explicitUrl = process.env.NEXT_PUBLIC_API_URL;
    if (explicitUrl) {
      return [
        {
          source: "/api/:path*",
          destination: `${explicitUrl.replace(/\/$/, "")}/api/:path*`,
        },
      ];
    }
    if (process.env.NODE_ENV === "development") {
      return [
        {
          source: "/api/:path*",
          destination: "http://127.0.0.1:8000/api/:path*",
        },
      ];
    }
    return [];
  },
};

export default nextConfig;
