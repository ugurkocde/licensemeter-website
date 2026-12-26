/*
 * Plain text links from the homepage into the comparison pages, grouped by
 * what the reader is trying to decide. Every href is checked against the
 * compare registry in homeLinks.test.ts.
 */
export const HOME_COMPARE_GROUPS = [
  {
    title: "Microsoft 365 and open source roundups",
    links: [
      {
        href: "/compare/best-microsoft-365-license-management-tools",
        label: "Microsoft 365 license management tools, with prices",
      },
      {
        href: "/compare/best-open-source-license-management-tools",
        label: "Open source license management software",
      },
      {
        href: "/compare/unused-copilot-license-tools",
        label: "Tools for unused Copilot licenses",
      },
    ],
  },
  {
    title: "LicenseMeter vs. other tools",
    links: [
      { href: "/compare/cipp", label: "CIPP" },
      { href: "/compare/coreview", label: "CoreView" },
      { href: "/compare/admindroid", label: "AdminDroid" },
      { href: "/compare/avepoint-elements", label: "AvePoint Elements" },
      { href: "/compare/zylo", label: "Zylo" },
      {
        href: "/compare/excel-license-tracking",
        label: "Excel license tracking",
      },
    ],
  },
] as const;
