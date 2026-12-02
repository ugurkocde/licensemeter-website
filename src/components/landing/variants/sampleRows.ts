import { DEMO_FIGURES } from "~/lib/demoFigures";

const category = DEMO_FIGURES.byCategory;
export const sampleRows = [
  {
    title: "Former employees",
    tab: "Leavers",
    description: "Paid seats still assigned to disabled accounts.",
    cents: category.leavers,
  },
  {
    title: "Unassigned licenses",
    tab: "Unassigned",
    description: "Purchased seats with nobody assigned.",
    cents: category.shelfware,
  },
  {
    title: "Inactive seats",
    tab: "Inactive",
    description: "Paid seats with no recent activity.",
    cents: category.idle,
  },
  {
    title: "Unused Copilot seats",
    tab: "Copilot",
    description: "Copilot licenses without recorded use.",
    cents: category.copilotUnused,
  },
  {
    title: "Unmatched SaaS accounts",
    tab: "Unmatched",
    description: "App seats without a matching directory account.",
    cents: category.orphaned,
  },
  {
    title: "Guest licenses",
    tab: "Guests",
    description: "Paid licenses assigned to guest accounts.",
    cents: category.guests,
  },
];
