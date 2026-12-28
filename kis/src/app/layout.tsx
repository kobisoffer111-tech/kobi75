import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import "./globals.css";
export const metadata: Metadata = {
  title: "כיס", description: "ניהול כסף אישי", manifest: "/manifest.webmanifest", robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: "כיס", statusBarStyle: "black-translucent" }, formatDetection: { telephone: false, date: false, address: false, email: false },
  icons: { icon: [{ url: "/icon.svg", type: "image/svg+xml" }], apple: "/apple-touch-icon.png" },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#080b1a" };
export default async function Layout({ children }: { children: React.ReactNode }) {
  const theme = (await cookies()).get("kis_theme")?.value === "light" ? "light" : "dark";
  return <html lang="he" dir="rtl" data-theme={theme} suppressHydrationWarning><body>{children}</body></html>;
}
