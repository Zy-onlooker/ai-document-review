import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  allowedDevOrigins: ["xqd-ai-assistant.kun.contact", "xqd-ai.kun.contact"],
  headers: async () => {
    return [
      {
        source: "/:path*",
        headers: [
          {
            key: "X-Frame-Options",
            value: ""
          }, {
            key: "Content-Security-Policy",
            value: "frame-ancestors 'self' https://wiki.dachensky.com"
          }
        ]
      }
    ]
  }
};

export default nextConfig;