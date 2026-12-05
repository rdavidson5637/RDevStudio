import type { Metadata } from "next";
import { Suspense } from "react";
import { QrCodeGeneratorApp } from "@/components/qr-generator/QrCodeGeneratorApp";
import { createPageMetadata } from "@/lib/metadata";

// Noindex: kept live but out of search, the sitemap and the /toolkit index
// (indexed: false in lib/business-toolkit/catalog.ts).
export const metadata: Metadata = {
  ...createPageMetadata({
    title: "QR Code Generator",
    description: "Free QR code generator for URLs, Wi-Fi, and text.",
    path: "/toolkit/qr-code-generator",
    useRouteOgImage: true,
  }),
  robots: { index: false, follow: false },
};

export default function Page() {
  return (
    <div className="section-padding pt-28">
      <div className="container-wide px-6">
        <QrCodeGeneratorApp />
      </div>
    </div>
  );
}
