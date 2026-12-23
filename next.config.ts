import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Attachments travel base64-encoded inside the sendMessage action, whose own
  // limit is 40 MB. Next's defaults are 1 MB (actions) and 10 MB (middleware).
  experimental: {
    serverActions: { bodySizeLimit: "45mb" },
    proxyClientMaxBodySize: "45mb",
  },
};

export default nextConfig;
