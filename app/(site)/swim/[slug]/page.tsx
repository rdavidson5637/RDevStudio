import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SwimBeachDetailClient } from "@/components/swim/SwimBeachDetailClient";
import { SwimDataFooter } from "@/components/swim/SwimDataFooter";
import { createPageMetadata } from "@/lib/metadata";
import { getAllBeaches, getBeachBySlug } from "@/lib/swim/beaches";

export const dynamicParams = false;

export function generateStaticParams() {
  return getAllBeaches().map((beach) => ({ slug: beach.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const beach = getBeachBySlug(slug);
  if (!beach) {
    return {
      title: "Beach not found",
      robots: { index: false, follow: false },
    };
  }

  const base = createPageMetadata({
    title: `${beach.name}, Co. ${beach.county} - Sea Swim`,
    description: `Designated bathing water data for ${beach.name} in Co. ${beach.county} (${beach.authority}), including coordinates, facing bearing and per-source timestamps.`,
    path: `/swim/${beach.slug}`,
  });

  return {
    ...base,
    // Kept noindex until Ryan clears the SWIM-UI-01 thresholds gate.
    robots: {
      index: false,
      follow: false,
    },
  };
}

export default async function SwimBeachPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const beach = getBeachBySlug(slug);
  if (!beach) {
    notFound();
  }

  return (
    <>
      <SwimBeachDetailClient beach={beach} />
      <SwimDataFooter />
    </>
  );
}
