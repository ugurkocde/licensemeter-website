import type { Metadata } from "next";

export const previewMetadata: Metadata = {
  robots: { index: false, follow: false },
  alternates: { canonical: null },
};

export const variants = {
  current: {
    label: "Current",
    title: "Current homepage",
    detail: "The live navigation and orbit hero.",
    references: [],
  },
  a: {
    label: "A",
    title: "Product-first split",
    detail: "Grouped dropdowns and a wide ledger of monthly license waste.",
    references: [
      ["Interfere", "interfere-c20f84"],
      ["Linear", "linear-445982"],
    ],
  },
  b: {
    label: "B",
    title: "Centred floating pill",
    detail:
      "An expanding pill menu, connector logos and an interactive sample.",
    references: [["Visitors", "visitors-1ee7d8"]],
  },
  c: {
    label: "C",
    title: "Editorial split, stacked CTAs",
    detail: "An airy header, a full-width menu sheet and a dashboard preview.",
    references: [["Agentwork", "agentwork-80aedd"]],
  },
  d: {
    label: "D",
    title: "Ledger figure, dark ruled grid",
    detail: "A dark split layout led by the sample tenant’s monthly cost.",
    references: [["GKC Architecture & Design", "gkc-sw9fak"]],
  },
  hybrid: {
    label: "Hybrid",
    title: "Hybrid",
    detail:
      "Variant A's nav and split hero with B's connector strip and D's sample savings figure, all light",
    references: [
      ["Interfere (A)", "interfere-c20f84"],
      ["Linear (A)", "linear-445982"],
      ["Visitors (B)", "visitors-1ee7d8"],
      ["GKC split panel (D)", "gkc-sw9fak"],
    ],
  },
} as const;

export type Variant = keyof typeof variants;
export const variantIds = Object.keys(variants) as Variant[];
