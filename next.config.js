/**
 * Run `build` or `dev` with `SKIP_ENV_VALIDATION` to skip env validation. This is especially useful
 * for Docker builds.
 */
import "./src/env.js";

// Two 5 MiB CSV exports plus multipart framing and the workspace name.
const csvRequestLimit = "11mb";

/** @type {import("next").NextConfig} */
const config = {
  reactStrictMode: true,
  poweredByHeader: false,
  output: "standalone",
  serverExternalPackages: ["@electric-sql/pglite", "pdfkit"],
  // pdfkit loads its standard fonts and other assets with dynamic requires that
  // Next's bundler cannot follow, so a serverless build shipped without them and
  // every PDF render (waste report, DPA) failed at runtime with
  // "Cannot find module '/var/task/node_modules/pdfkit/js/standard-fonts/...'".
  // Marking pdfkit external plus tracing its files keeps them in the output.
  outputFileTracingIncludes: {
    "/api/export/report": ["./node_modules/pdfkit/**/*"],
    "/api/export/dpa": ["./node_modules/pdfkit/**/*"],
    "/api/export/dpa-signed": ["./node_modules/pdfkit/**/*"],
    "/api/cron/report": ["./node_modules/pdfkit/**/*"],
    "/api/cron/exec-report": ["./node_modules/pdfkit/**/*"],
    "/api/cron/savings-report": ["./node_modules/pdfkit/**/*"],
    // These jobs share scheduledEmails with the PDF report job.
    "/api/cron/digest": ["./node_modules/pdfkit/**/*"],
    "/api/cron/renewal-alerts": ["./node_modules/pdfkit/**/*"],
    "/api/cron/trial-emails": ["./node_modules/pdfkit/**/*"],
    "/api/reports/executive/pdf": ["./node_modules/pdfkit/**/*"],
    "/api/reports/savings/pdf": ["./node_modules/pdfkit/**/*"],
    "/api/reports/public/[token]/pdf": ["./node_modules/pdfkit/**/*"],
    "/app/reports/savings": ["./node_modules/pdfkit/**/*"],
    // The collector is generated from this template at request time.
    "/api/metering/collector": [
      "./src/server/metering/Collect-LicenseMeterUsage.template.ps1",
    ],
  },
  experimental: {
    middlewareClientMaxBodySize: csvRequestLimit,
    serverActions: {
      bodySizeLimit: csvRequestLimit,
    },
  },
  // The floating dev badge sits exactly over the sidebar's sign-out button.
  devIndicators: false,
  async redirects() {
    return [
      {
        source:
          "/app/settings/:provider(microsoft|adobe|zoom|atlassian|salesforce|openai|anthropic|chatgpt|claude)",
        destination: "/app/connectors/:provider",
        permanent: false,
      },
    ];
  },
  // Serve the status page at status.licensemeter.com/ once the subdomain is
  // pointed at this project. Other paths on the subdomain fall through to the
  // normal app; the subdomain is only meant as an entry point to /status.
  async rewrites() {
    return {
      beforeFiles: [
        {
          source: "/",
          has: [{ type: "host", value: "status.licensemeter.com" }],
          destination: "/status",
        },
      ],
    };
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          {
            key: "Content-Security-Policy",
            value:
              "default-src 'self'; script-src 'self' 'unsafe-inline' https://va.vercel-scripts.com https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self' data:; connect-src 'self' https://changelog.ugurlabs.com https://va.vercel-scripts.com https://vitals.vercel-insights.com https://challenges.cloudflare.com; media-src 'self'; frame-src https://challenges.cloudflare.com https://cal.com; worker-src 'self' blob:; frame-ancestors 'none'; base-uri 'self'; form-action 'self' https://login.microsoftonline.com; object-src 'none'",
          },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Strict-Transport-Security",
            value: "max-age=31536000; includeSubDomains; preload",
          },
          {
            key: "Permissions-Policy",
            value: "geolocation=(), microphone=(), camera=()",
          },
        ],
      },
      {
        source: "/connect/approve/:path*",
        headers: [
          // Keep Origin on same-origin form POSTs and send no referrer to Microsoft.
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "Cache-Control", value: "private, no-store" },
        ],
      },
      {
        source: "/api/connect/approve",
        headers: [{ key: "Referrer-Policy", value: "no-referrer" }],
      },
      // Public executive report share links: the token is the whole
      // authorization, so it must never leave in a Referer, sit in a shared
      // cache, or be indexed. The page and its PDF set the same headers
      // themselves as well.
      {
        source: "/r/:path*",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "Cache-Control", value: "private, no-store" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
      {
        source: "/api/reports/public/:path*",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "Cache-Control", value: "private, no-store" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
    ];
  },
};

export default config;
