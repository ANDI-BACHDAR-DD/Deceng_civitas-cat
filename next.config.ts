import type { NextConfig } from "next";

const config: NextConfig = {
  poweredByHeader: false,
  // A scanned document of at most 1000 KB goes through a server action, with room for the form around it.
  experimental: { serverActions: { bodySizeLimit: "2mb" } },
  // The AI reads the example documents from disk, and only files listed here are sent along with a function.
  outputFileTracingIncludes: { "/api/ai/verify-documents": ["./public/contoh/**"] },
  headers: async () => [
    {
      source: "/:path*",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
      ],
    },
  ],
};

export default config;
