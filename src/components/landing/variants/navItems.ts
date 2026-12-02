import { SIGN_IN_PAGE } from "~/lib/signIn";
import { DEMO_BOOKING_URL } from "~/lib/support";

export const tour = {
  href: "/#product-tour",
  label: "Product tour",
  detail: "See how the scan finds unused licenses",
};
export const connectors = {
  href: "/connectors",
  label: "Connectors",
  detail: "Explore Microsoft 365, SaaS and AI integrations",
};
export const sample = {
  href: "/sample-report",
  label: "Sample report",
  detail: "See what each finding costs per month",
};
export const msp = {
  href: "/msp",
  label: "MSP",
  detail: "Review license waste across client tenants",
};
export const pricing = { href: "/pricing", label: "Pricing" };
export const docs = {
  href: "https://docs.licensemeter.com/",
  label: "Docs",
  detail: "Set up your first scan",
};
export const trust = {
  href: "/trust-center",
  label: "Trust Center",
  detail: "Review permissions and data handling",
};
export const blog = {
  href: "/blog",
  label: "Blog",
  detail: "Read product news and licensing guides",
};
export const support = {
  href: "/support",
  label: "Support",
  detail: "Get help connecting or scanning",
};
export const github = {
  href: "https://github.com/ugurkocde/licensemeter-website",
  label: "GitHub",
  detail: "Browse the MIT-licensed source",
};
export const book = { href: DEMO_BOOKING_URL, label: "Book a demo" };
export const signIn = { href: SIGN_IN_PAGE, label: "Sign in" };

export const productLinks = [tour, connectors, sample, msp];
export const resourceLinks = [docs, blog, trust, support, github];
