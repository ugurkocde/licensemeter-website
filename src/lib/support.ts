export const SUPPORT_EMAIL = "support@ugurlabs.com";
export const SUPPORT_MAILTO = `mailto:${SUPPORT_EMAIL}`;

/** Where buyers ask for an invoice for their plan. */
export const BILLING_EMAIL = "support@licensemeter.com";
export const INVOICE_MAILTO = `mailto:${BILLING_EMAIL}?subject=${encodeURIComponent("LicenseMeter invoice request")}`;

/** Enterprise starts with a quote; the body asks for what a quote needs. */
export const ENTERPRISE_QUOTE_MAILTO = `mailto:${BILLING_EMAIL}?subject=${encodeURIComponent("LicenseMeter Enterprise quote")}&body=${encodeURIComponent("Company name and address:\nVAT ID:\nNumber of Microsoft 365 tenants:\nQuestions or requirements:\n")}`;

/** The 30-minute demo call, booked on Cal.com. */
export const DEMO_BOOKING_URL = "https://cal.com/ugur-koc/licensemeter-demo";
export const DEMO_EMBED_URL = `${DEMO_BOOKING_URL}?embed=true&layout=month_view&theme=light`;
