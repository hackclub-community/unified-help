import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    remotePatterns: [
      new URL("https://cdn.hackclub.com/**"),
      new URL("https://slack-files.com/**"),
    ],
  },
  async redirects() {
    return [
      {
        source: "/programs/:programId/ticket/:ticketId",
        destination: "/dashboard/programs/:programId/tickets/:ticketId",
        permanent: true,
      },
      {
        source: "/leaderboard",
        destination: "/dashboard/programs/all/leaderboard",
        permanent: true,
      },
      {
        source: "/search",
        destination: "/dashboard/search",
        permanent: true,
      },
      {
        source: "/profile/:profileId",
        destination: "/dashboard/profile/:profileId",
        permanent: true,
      },
      {
        source: "/profile/:profileId/program/:programId",
        destination: "/dashboard/profile/:profileId/program/:programId",
        permanent: true,
      },
      {
        source: "/programs/:path*",
        destination: "/dashboard/programs/:path*",
        permanent: true,
      },
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          {
            key: "X-Frame-Options",
            value: "DENY",
          },
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          {
            key: "Permissions-Policy",
            value:
              "camera=(), microphone=(), geolocation=(), browsing-topics=()",
          },
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains; preload",
          },
        ],
      },
    ];
  },
};
export default nextConfig;
