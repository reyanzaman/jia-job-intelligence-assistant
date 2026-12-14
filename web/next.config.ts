// Keep usage telemetry off: this demo sends nothing to third parties.
process.env.COPILOTKIT_TELEMETRY_DISABLED ??= "true";

import type { NextConfig } from "next";

const API = process.env.JIA_API ?? "http://localhost:8000";

const nextConfig: NextConfig = {
  // The browser only talks to :3000; everything Python lives behind these rewrites (one tunnel URL is enough).
  async rewrites() {
    return [
      { source: "/api/v2/:path*", destination: `${API}/api/v2/:path*` },
      { source: "/api/session", destination: `${API}/api/session` },
      { source: "/api/tts", destination: `${API}/api/tts` },
      { source: "/api/info", destination: `${API}/api/info` },
      { source: "/files/:path*", destination: `${API}/files/:path*` },
      { source: "/demo/:path*", destination: `${API}/demo/:path*` },
    ];
  },
};

export default nextConfig;
