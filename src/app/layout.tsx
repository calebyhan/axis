import type { Metadata, Viewport } from "next";
import { Barlow_Semi_Condensed } from "next/font/google";
import "./globals.css";
import { getUserAccentColor } from "@/lib/queries/profile";
import { CrashReportSender } from "@/components/pwa/CrashReportSender";
import { ServiceWorkerRegistration } from "@/components/pwa/ServiceWorkerRegistration";
import { OfflineBanner } from "@/components/pwa/OfflineBanner";
import { SavedCopyNotice } from "@/components/pwa/SavedCopyNotice";
import { TimeZoneSync } from "@/components/TimeZoneSync";

// Figures only; words use the system font. See .figure in globals.css.
const figureFont = Barlow_Semi_Condensed({
  subsets: ["latin"],
  weight: ["500", "600"],
  variable: "--font-figure",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Axis",
  description: "Personal athletic dashboard",
  manifest: "/manifest.json",
  // iOS ignores SVG and manifest icons for the Home Screen.
  icons: { icon: "/icon.svg", apple: { url: "/icons/apple-touch-icon.png", sizes: "180x180" } },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Axis",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  themeColor: "#000000",
  viewportFit: "cover",
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const accent = await getUserAccentColor();

  return (
    <html lang="en" data-accent={accent} className={figureFont.variable}>
      <head>
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
      </head>
      <body className="bg-background text-white antialiased">
        <TimeZoneSync />
        <ServiceWorkerRegistration />
        <CrashReportSender />
        <OfflineBanner />
        <SavedCopyNotice />
        {children}
      </body>
    </html>
  );
}
