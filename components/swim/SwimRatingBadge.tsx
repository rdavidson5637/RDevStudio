import { ratingLabel, type SwimRating } from "@/lib/swim/rating";

const BORDER: Record<SwimRating, string> = {
  red: "border-[var(--mb-accent)]",
  amber: "border-[var(--mb-ochre)]",
  green: "border-[var(--mb-ink)]",
  unknown: "border-dashed border-[var(--mb-line-strong)]",
};

interface SwimRatingBadgeProps {
  rating: SwimRating;
  size?: "sm" | "lg";
}

/** The rating word with a coloured left rule. The word always carries the meaning. */
export function SwimRatingBadge({ rating, size = "sm" }: SwimRatingBadgeProps) {
  return (
    <span
      className={`inline-block border-l-4 pl-3 font-bold text-[var(--mb-ink)] ${BORDER[rating]} ${
        size === "lg" ? "mb-h2" : ""
      }`}
    >
      {ratingLabel(rating)}
    </span>
  );
}
