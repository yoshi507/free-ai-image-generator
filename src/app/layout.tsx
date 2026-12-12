import type { Metadata, Viewport } from "next";
import ServiceWorkerRegister from "./sw-register";
import { DM_Sans, Fraunces } from "next/font/google";
import "./globals.css";

const dmSans = DM_Sans({
  variable: "--font-dm-sans",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
});

const fraunces = Fraunces({
  variable: "--font-fraunces",
  subsets: ["latin"],
  weight: ["500", "600"],
});

export const metadata: Metadata = {
  title: "PixelForge — Free AI Image Generation API",
  description:
    "Generate stunning AI images for free. Unlimited use, batch generation and presets. Create API keys for your own projects.",
  applicationName: "PixelForge",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "PixelForge",
    statusBarStyle: "black-translucent",
  },
  icons: {
    icon: [
      { url: "/icons/192", sizes: "192x192", type: "image/png" },
      { url: "/icons/512", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/180", sizes: "180x180", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  themeColor: "#0a0a0b",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${dmSans.variable} ${fraunces.variable} antialiased h-full`}
    >
      <body className="min-h-full flex flex-col bg-bg text-fg">
        {children}
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
