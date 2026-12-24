import type { Metadata } from "next";
import "@fontsource/carlito/400.css";
import "@fontsource/carlito/700.css";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "CTaDel NEXUS", template: "%s | CTaDel NEXUS" },
  description: "Training & Vendor Operations",
  robots: { index: false, follow: false },
};

// Every page depends on the signed-in user and a per-request CSP nonce.
export const dynamic = "force-dynamic";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
