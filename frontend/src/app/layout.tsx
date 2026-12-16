import type { Metadata, Viewport } from "next";
import { mainUrl } from "@/lib/config";
import { Bricolage_Grotesque, Plus_Jakarta_Sans } from "next/font/google";
import "maplibre-gl/dist/maplibre-gl.css";
import "./globals.css";
import { AuthProvider } from "@/lib/auth";
import { ToastProvider } from "@/components/ui/Toast";
import { BRAND, TAGLINE } from "@/lib/brand";
import { LanguageProvider } from "@/lib/i18n";
import CartSync from "@/components/CartSync";
import CartSavePrompt from "@/components/CartSavePrompt";

const jakarta = Plus_Jakarta_Sans({ variable: "--font-jakarta", subsets: ["latin"] });
// Width and optical size too: the home page sets its big line narrow, like a painted market signboard.
const bricolage = Bricolage_Grotesque({ variable: "--font-bricolage", subsets: ["latin"], axes: ["opsz", "wdth"] });

export const metadata: Metadata = {
  title: { default: `${BRAND} — ${TAGLINE}`, template: `%s · ${BRAND}` },
  description: "Shop from stores online and on the map: see what's in stock, compare prices, order or visit.",
  applicationName: BRAND,
  // Makes preview image links absolute (WhatsApp and others need full URLs).
  metadataBase: new URL(mainUrl("/")),
};

export const viewport: Viewport = {
  themeColor: "#0f6647",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${jakarta.variable} ${bricolage.variable} h-full antialiased`}>
      <body className="min-h-full bg-canvas font-sans text-ink">
        <LanguageProvider>
          <AuthProvider>
            <ToastProvider>
              {children}
              <CartSync />
              <CartSavePrompt />
            </ToastProvider>
          </AuthProvider>
        </LanguageProvider>
      </body>
    </html>
  );
}
