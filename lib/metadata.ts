import type { Metadata } from "next";
import { SITE_DESCRIPTION, SITE_NAME, SITE_TITLE, SITE_URL } from "./constants";

type PageMeta = {
  title: string;
  description?: string;
  path: string;
  ogImage?: string;
  /** Set true on routes that have a colocated opengraph-image.tsx so Next.js injects the hashed route URL. */
  useRouteOgImage?: boolean;
};

export function createPageMetadata({
  title,
  description = SITE_DESCRIPTION,
  path,
  ogImage,
  useRouteOgImage = false,
}: PageMeta): Metadata {
  const isHome = path === "/";
  const pageTitle = isHome ? SITE_TITLE : title;
  const url = `${SITE_URL}${path === "/" ? "" : path}`;
  const resolvedImage = useRouteOgImage ? undefined : (ogImage ?? "/opengraph-image");

  return {
    title: isHome ? { absolute: SITE_TITLE } : title,
    description,
    alternates: {
      canonical: path,
    },
    openGraph: {
      title: pageTitle,
      description,
      url,
      siteName: SITE_NAME,
      locale: "en_GB",
      type: "website",
      ...(resolvedImage
        ? { images: [{ url: resolvedImage, width: 1200, height: 630 }] }
        : {}),
    },
    twitter: {
      card: "summary_large_image",
      title: pageTitle,
      description,
      ...(resolvedImage ? { images: [resolvedImage] } : {}),
    },
  };
}

export const rootMetadata: Metadata = {
  title: {
    default: SITE_TITLE,
    template: "%s | RDev Studio",
  },
  description: SITE_DESCRIPTION,
  metadataBase: new URL(SITE_URL),
  alternates: {
    canonical: "/",
  },
  openGraph: {
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    url: SITE_URL,
    siteName: SITE_NAME,
    locale: "en_GB",
    type: "website",
    images: [{ url: "/opengraph-image", width: 1200, height: 630 }],
  },
  twitter: {
    card: "summary_large_image",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    images: ["/opengraph-image"],
  },
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/favicon.ico", sizes: "32x32" },
    ],
    apple: [{ url: "/apple-icon.png", sizes: "180x180" }],
  },
};
