/**
 * Homepage FAQ. This one array drives both the visible FAQ section and the
 * FAQPage JSON-LD on the homepage, so the two can never drift apart.
 *
 * Every answer restates copy already on the site:
 * - cost: process section ("fixed quote in writing", "50% upfront, 50% at launch"). No prices.
 * - timeline: FAQ_ITEMS in lib/constants.ts ("about a week once I have your text...").
 * - ownership: the homepage "What you own at launch" list.
 * - care plan: the homepage handover list and the care plan entry in components/studio/content.ts.
 * - charities: the homepage #quote section. No page cap (not decided).
 * - existing site: the Assisi case study ("full rebuild of the public website") and the
 *   hosting answer in FAQ_ITEMS ("keep the one you have and I point it").
 */
export const HOME_FAQ = [
  {
    question: "How much does a website cost?",
    answer:
      "Every job gets a fixed quote in writing before I start, with the scope and timeline in it. You pay 50% up front and 50% at launch.",
  },
  {
    question: "How long does it take?",
    answer:
      "Most five-page sites go live in about a week once I have your text, photos and contact details. If those arrive late, the date moves.",
  },
  {
    question: "Who owns the site?",
    answer:
      "You do. At launch you own the domain, every word and photo on the site, and the code, which I hand over along with the site.",
  },
  {
    question: "Do I have to pay for a care plan?",
    answer:
      "No. The care plan is optional, for after launch, if you want me to keep the site updated. The site is yours either way, and there's nothing more to pay if you don't take it.",
  },
  {
    question: "Do charities pay?",
    answer:
      "Registered charities get their site free. Other rescues and community groups, get in touch and we'll work something out.",
  },
  {
    question: "Can you update a site I already have?",
    answer:
      "Yes. I've rebuilt the Assisi site from the one they had, and it's with them for sign-off. Send me a link to your current site and I'll come back with a fixed quote, and you can keep the domain you already have.",
  },
] as const;
