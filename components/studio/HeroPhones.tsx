import Image from "next/image";

/**
 * Homepage hero picture: three recent builds as they look on a phone,
 * standing on the ochre field and cut off by its bottom edge.
 * Captures are of the public sites at 375px wide, taken January 2027.
 */
const PHONES = [
  {
    src: "/images/work/rvs-coldbrew-phone-2027-01.jpg",
    alt: "RV's Cold Brew on a phone, headed Smooth cold brew. Premium matcha. Born in Belfast.",
    className: "mb-phone mb-phone-left",
  },
  {
    src: "/images/work/shelterlink-phone-2027-01.jpg",
    alt: "ShelterLink on a phone, headed Volunteer at Assisi Animal Sanctuary",
    className: "mb-phone mb-phone-right",
  },
  {
    src: "/images/work/rondo-phone-2027-01.jpg",
    alt: "Rondo on a phone, headed Train with whoever turns up",
    className: "mb-phone mb-phone-front",
  },
] as const;

export function HeroPhones() {
  return (
    <div className="mb-hero-field">
      <div className="mb-phones">
        {PHONES.map((phone) => (
          <div key={phone.src} className={phone.className}>
            <Image
              src={phone.src}
              alt={phone.alt}
              width={686}
              height={1040}
              sizes="(max-width: 1023px) 45vw, 300px"
              priority
              className="block w-full"
            />
          </div>
        ))}
      </div>
    </div>
  );
}
