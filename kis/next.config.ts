import type { NextConfig } from "next";
const config: NextConfig = {
  poweredByHeader: false, reactStrictMode: true, outputFileTracingRoot: import.meta.dirname, turbopack: { root: import.meta.dirname },
  serverExternalPackages: ["@electric-sql/pglite", "pg", "web-push"],
  // כתובת נוספת לפיתוח ברשת הביתית, למשל 192.168.1.20
  allowedDevOrigins: process.env.KIS_DEV_HOST ? [process.env.KIS_DEV_HOST] : [],
  headers: async () => [{ source: "/:path*", headers: [
    { key: "X-Content-Type-Options", value: "nosniff" }, { key: "Referrer-Policy", value: "no-referrer" }, { key: "X-Frame-Options", value: "DENY" }, { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), publickey-credentials-get=(self), publickey-credentials-create=(self)" }, { key: "Strict-Transport-Security", value: "max-age=31536000" }, { key: "X-Robots-Tag", value: "noindex, nofollow" },
  ] }, { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }] }],
};
export default config;
