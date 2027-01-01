import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { mainUrl } from "@/lib/config";
import { Geist, Geist_Mono } from "next/font/google";
import "maplibre-gl/dist/maplibre-gl.css";
import "./globals.css";
import { AuthProvider } from "@/lib/auth";
import { QueryProvider } from "@/lib/query";
import { ToastProvider } from "@/components/ui/Toast";
import { BRAND, PARENT, TAGLINE } from "@/lib/brand";
import { LanguageProvider } from "@/lib/i18n";
import CartSync from "@/components/CartSync";
import CartSavePrompt from "@/components/CartSavePrompt";
import Telemetry from "@/components/Telemetry";

// Geist for everything; Geist Mono for figures that must line up (money in tables and charts).
const geist = Geist({ variable: "--font-geist", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: `${BRAND} — ${TAGLINE}`, template: `%s · ${BRAND}` },
  description: "Shop from stores online and on the map: see what's in stock, compare prices, order or visit.",
  applicationName: BRAND,
  authors: [{ name: PARENT }],
  creator: PARENT,
  publisher: PARENT,
  // Makes preview image links absolute (WhatsApp and others need full URLs).
  metadataBase: new URL(mainUrl("/")),
  // Link previews: opengraph-image.png beside this file, unless a page has its own (stores, products).
  openGraph: { type: "website", siteName: "Afia", locale: "en_NG" },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = {
  themeColor: "#0f6647",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${geist.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full bg-canvas font-sans text-ink">
        <LanguageProvider>
          <QueryProvider>
            <AuthProvider>
              <ToastProvider>
                {children}
                <CartSync />
                {/* Reads the page address too (it closes when the buyer moves on). */}
                <Suspense fallback={null}>
                  <CartSavePrompt />
                </Suspense>
                {/* Reads the page address, so it streams in after the page instead of holding it up. */}
                <Suspense fallback={null}>
                  <Telemetry />
                </Suspense>
              </ToastProvider>
            </AuthProvider>
          </QueryProvider>
        </LanguageProvider>
      </body>
    </html>
  );
}
