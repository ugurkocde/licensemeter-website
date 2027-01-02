import { createEnv } from "@t3-oss/env-nextjs";
import { z } from "zod";

import {
  canonicalHostedOrigin,
  resolvePublicSiteOrigin,
} from "./lib/publicSiteOrigin.js";

export const env = createEnv({
  /**
   * Server-side environment variables schema. The app fails the build on invalid env.
   */
  server: {
    NODE_ENV: z.enum(["development", "test", "production"]),
    SELF_HOSTED: z.enum(["true", "false"]).optional(),
    SUPPORT_TO_EMAIL: z.string().email().optional(),

    /**
     * Postgres connection string for production (Neon/Supabase EU etc.).
     * When unset, the app falls back to an embedded PGlite database under
     * .pglite/, development and demo only.
     */
    DATABASE_URL: z.string().url().optional(),

    /**
     * Session cookie signing secret. Generate with `openssl rand -base64 32`.
     * Production (incl. Vercel preview builds, which run NODE_ENV=production)
     * requires >=32 chars; local dev allows a shorter throwaway value.
     */
    AUTH_SECRET:
      process.env.NODE_ENV === "production"
        ? z.string().min(32)
        : z.string().min(10),

    /**
     * Key for encrypting stored connector credentials at rest (crypto.ts).
     * Required in production (Vercel preview builds included, which run with
     * NODE_ENV=production) and must differ from AUTH_SECRET, so a leak of the
     * session signing secret does not expose stored credentials. Local dev
     * may leave it unset and falls back to AUTH_SECRET.
     *
     * ENCRYPTION_LEGACY_FALLBACK=true relaxes this for the one-time migration
     * of ciphertext written under the earlier AUTH_SECRET-derived key: the key
     * becomes optional and the old key is accepted for decryption. Remove the
     * flag once the retention job (or scripts/reencrypt-connector-secrets.ts)
     * has re-encrypted them.
     */
    DATA_ENCRYPTION_KEY:
      process.env.NODE_ENV !== "production"
        ? z.string().min(10).optional()
        : process.env.ENCRYPTION_LEGACY_FALLBACK === "true"
          ? z.string().min(32).optional()
          : z
              .string()
              .min(32)
              .refine((v) => v !== process.env.AUTH_SECRET, {
                message: "DATA_ENCRYPTION_KEY must differ from AUTH_SECRET",
              }),
    ENCRYPTION_LEGACY_FALLBACK: z.enum(["true", "false"]).optional(),

    /**
     * Sign-in app registration (delegated, multi-tenant, openid/profile/email only).
     * Optional so the demo mode works without any Entra setup. For email-based
     * linking the registration should emit the optional ID token claims email
     * and xms_edov; without them every email reads as not proven.
     */
    AUTH_MICROSOFT_ENTRA_ID_ID: z.string().optional(),
    AUTH_MICROSOFT_ENTRA_ID_SECRET: z.string().optional(),

    /**
     * Connector app registration (application permissions, granted per customer
     * tenant via the admin-consent flow). Read-only Graph scopes only.
     */
    CONNECTOR_CLIENT_ID: z.string().optional(),
    CONNECTOR_CLIENT_SECRET: z.string().optional(),
    /** Optional, separate metering registration. Never reuse sign-in or core connector IDs. */
    METERING_CLIENT_ID: z.guid().optional(),
    METERING_CLIENT_SECRET: z.string().optional(),
    /**
     * Optional, separate reclaim registration holding only the license write
     * permission (LicenseAssignment.ReadWrite.All). Never reuse the sign-in,
     * core connector or metering IDs: the core connector stays read-only.
     */
    RECLAIM_CLIENT_ID: z.guid().optional(),
    RECLAIM_CLIENT_SECRET: z.string().optional(),

    /**
     * Gates the "bring your own app registration" Microsoft connector path.
     * On by default, next to the managed one-click admin-consent path. Set
     * MS_BYO_ENABLED=false to hide the BYO form and offer managed only.
     */
    MS_BYO_ENABLED: z.enum(["true", "false"]).optional(),
    /**
     * Paid hosted plans. Off by default, which gives every workspace the full
     * feature set (self-hosting). The hosted service sets BILLING_ENABLED=true
     * so workspaces without an entitlement row are on Free.
     */
    BILLING_ENABLED: z.enum(["true", "false"]).optional(),
    /**
     * Kill switch for the reverse trial (14 days of Pro without a card, one
     * per Microsoft Entra tenant). Off unless set to "true". Turning it off
     * stops new trials; running trials keep their end date.
     */
    REVERSE_TRIAL_ENABLED: z.enum(["true", "false"]).optional(),
    /** Polar (card payments, merchant of record). All optional; see polarEnabled(). */
    POLAR_ACCESS_TOKEN: z.string().optional(),
    POLAR_WEBHOOK_SECRET: z.string().optional(),
    POLAR_SERVER: z.enum(["sandbox", "production"]).optional(),
    POLAR_PRODUCT_PRO_MONTH: z.string().optional(),
    POLAR_PRODUCT_PRO_YEAR: z.string().optional(),
    POLAR_PRODUCT_MSP_MONTH: z.string().optional(),
    POLAR_PRODUCT_MSP_YEAR: z.string().optional(),
    POLAR_PRODUCT_ENTERPRISE_YEAR: z.string().optional(),
    /**
     * Microsoft Marketplace transactable SaaS offer. The Entra app registered in
     * Partner Center for the SaaS Fulfillment API; see marketplaceEnabled().
     */
    MARKETPLACE_TENANT_ID: z.string().optional(),
    MARKETPLACE_CLIENT_ID: z.string().optional(),
    MARKETPLACE_CLIENT_SECRET: z.string().optional(),
    /** Public listing URL the portal links to for "buy on your Microsoft invoice". */
    MARKETPLACE_OFFER_URL: z.string().url().optional(),
    /** Plan ids as defined in Partner Center. Default to "pro" and "msp". */
    MARKETPLACE_PLAN_PRO: z.string().optional(),
    MARKETPLACE_PLAN_MSP: z.string().optional(),

    /**
     * Shared secret protecting /api/cron/* routes (Vercel Cron sends it as a
     * Bearer token). Required on Vercel builds so a deploy cannot silently
     * ship an unscheduled (or unprotected) cron; the route also fails closed
     * (401) when unset.
     */
    CRON_SECRET: process.env.VERCEL
      ? z.string().min(16)
      : z.string().min(16).optional(),

    /** "true" enables the demo workspace (fixture tenant, credentials-free entry). */
    DEMO_MODE: z.enum(["true", "false"]).optional(),

    /**
     * Database role the app switches to inside withTenant() so tenant RLS
     * policies are enforced for wrapped queries. Set it (and run
     * scripts/db-tenant-rls.sql) after wiring the tenant scopes. Unset keeps
     * isolation application-level. Must be a plain identifier.
     */
    TENANT_DB_ROLE: z
      .string()
      .regex(/^[a-z_][a-z0-9_]*$/, "Must be a bare SQL identifier")
      .optional(),

    /**
     * Incoming-webhook URL (Teams/Slack compatible) for operational alerts:
     * failed syncs, cron errors. Optional; alerts log to console without it.
     */
    ALERT_WEBHOOK_URL: z.string().url().optional(),

    /** Ops alerts by email (requires RESEND_API_KEY + EMAIL_FROM). */
    ALERT_EMAIL: z.string().email().optional(),
    /** Email unhandled errors as well. Defaults to off. */
    OPS_ERROR_EMAIL_ENABLED: z.enum(["true", "false"]).optional(),
    /** Webhook for unhandled errors. */
    OPS_ERROR_WEBHOOK_URL: z.string().url().optional(),
    /** Optional secret for signing the webhook body. */
    OPS_ERROR_WEBHOOK_SECRET: z.string().optional(),

    /** Resend API key for the weekly digest. Optional; digest skips without it. */
    RESEND_API_KEY: z.string().optional(),
    /** From address for outgoing mail, e.g. "LicenseMeter <digest@licensemeter.com>". */
    EMAIL_FROM: z.string().optional(),
    /**
     * Signing secret of the Resend webhook ("whsec_..."). Optional: without it
     * /api/webhooks/resend answers 503 and delivery tracking stays off.
     */
    RESEND_WEBHOOK_SECRET: z.string().optional(),

    /**
     * App origin used to build the admin-consent redirect URI.
     * Required on Vercel builds: without it the consent flow would send a
     * relative redirect_uri, which Microsoft rejects.
     */
    APP_BASE_URL: process.env.VERCEL
      ? z.string().url()
      : z.string().url().optional(),
    /** Optional public origin for search metadata and discovery files. */
    PUBLIC_SITE_URL: z
      .string()
      .url()
      .regex(
        /^https?:\/\/[^/?#@\\\s]+\/?$/i,
        "Must be an HTTP(S) origin without a path, query, fragment, or credentials",
      )
      .optional(),
  },

  client: {},

  runtimeEnv: {
    NODE_ENV: process.env.NODE_ENV,
    SELF_HOSTED: process.env.SELF_HOSTED,
    SUPPORT_TO_EMAIL: process.env.SUPPORT_TO_EMAIL,
    DATABASE_URL: process.env.DATABASE_URL,
    AUTH_SECRET: process.env.AUTH_SECRET,
    DATA_ENCRYPTION_KEY: process.env.DATA_ENCRYPTION_KEY,
    ENCRYPTION_LEGACY_FALLBACK: process.env.ENCRYPTION_LEGACY_FALLBACK,
    AUTH_MICROSOFT_ENTRA_ID_ID: process.env.AUTH_MICROSOFT_ENTRA_ID_ID,
    AUTH_MICROSOFT_ENTRA_ID_SECRET: process.env.AUTH_MICROSOFT_ENTRA_ID_SECRET,
    CONNECTOR_CLIENT_ID: process.env.CONNECTOR_CLIENT_ID,
    CONNECTOR_CLIENT_SECRET: process.env.CONNECTOR_CLIENT_SECRET,
    METERING_CLIENT_ID: process.env.METERING_CLIENT_ID,
    METERING_CLIENT_SECRET: process.env.METERING_CLIENT_SECRET,
    RECLAIM_CLIENT_ID: process.env.RECLAIM_CLIENT_ID,
    RECLAIM_CLIENT_SECRET: process.env.RECLAIM_CLIENT_SECRET,
    MS_BYO_ENABLED: process.env.MS_BYO_ENABLED,
    BILLING_ENABLED: process.env.BILLING_ENABLED,
    REVERSE_TRIAL_ENABLED: process.env.REVERSE_TRIAL_ENABLED,
    POLAR_ACCESS_TOKEN: process.env.POLAR_ACCESS_TOKEN,
    POLAR_WEBHOOK_SECRET: process.env.POLAR_WEBHOOK_SECRET,
    POLAR_SERVER: process.env.POLAR_SERVER,
    POLAR_PRODUCT_PRO_MONTH: process.env.POLAR_PRODUCT_PRO_MONTH,
    POLAR_PRODUCT_PRO_YEAR: process.env.POLAR_PRODUCT_PRO_YEAR,
    POLAR_PRODUCT_MSP_MONTH: process.env.POLAR_PRODUCT_MSP_MONTH,
    POLAR_PRODUCT_MSP_YEAR: process.env.POLAR_PRODUCT_MSP_YEAR,
    POLAR_PRODUCT_ENTERPRISE_YEAR: process.env.POLAR_PRODUCT_ENTERPRISE_YEAR,
    MARKETPLACE_TENANT_ID: process.env.MARKETPLACE_TENANT_ID,
    MARKETPLACE_CLIENT_ID: process.env.MARKETPLACE_CLIENT_ID,
    MARKETPLACE_CLIENT_SECRET: process.env.MARKETPLACE_CLIENT_SECRET,
    MARKETPLACE_OFFER_URL: process.env.MARKETPLACE_OFFER_URL,
    MARKETPLACE_PLAN_PRO: process.env.MARKETPLACE_PLAN_PRO,
    MARKETPLACE_PLAN_MSP: process.env.MARKETPLACE_PLAN_MSP,
    CRON_SECRET: process.env.CRON_SECRET,
    DEMO_MODE: process.env.DEMO_MODE,
    TENANT_DB_ROLE: process.env.TENANT_DB_ROLE,
    APP_BASE_URL: process.env.APP_BASE_URL,
    PUBLIC_SITE_URL: process.env.PUBLIC_SITE_URL,
    ALERT_WEBHOOK_URL: process.env.ALERT_WEBHOOK_URL,
    ALERT_EMAIL: process.env.ALERT_EMAIL,
    OPS_ERROR_EMAIL_ENABLED: process.env.OPS_ERROR_EMAIL_ENABLED,
    OPS_ERROR_WEBHOOK_URL: process.env.OPS_ERROR_WEBHOOK_URL,
    OPS_ERROR_WEBHOOK_SECRET: process.env.OPS_ERROR_WEBHOOK_SECRET,
    RESEND_API_KEY: process.env.RESEND_API_KEY,
    EMAIL_FROM: process.env.EMAIL_FROM,
    RESEND_WEBHOOK_SECRET: process.env.RESEND_WEBHOOK_SECRET,
  },

  skipValidation: !!process.env.SKIP_ENV_VALIDATION,
  emptyStringAsUndefined: true,
});

export const isDemoMode = () => env.DEMO_MODE === "true";

/**
 * Whether sign-in is available, for wiring the marketing CTAs: the Entra
 * sign-in app registration is configured. Hides the sign-in button on a
 * deployment that has not set it up (demo-only installs).
 */
export const signInEnabled = () =>
  Boolean(env.AUTH_MICROSOFT_ENTRA_ID_ID && env.AUTH_MICROSOFT_ENTRA_ID_SECRET);

/** The sign-in page; its button starts the Microsoft flow at /api/auth/signin. */
export const signInPath = () => "/sign-in";

/**
 * Whether the bring-your-own Microsoft app-registration path is exposed. On by
 * default (the Advanced option on the Microsoft connector page); set
 * MS_BYO_ENABLED=false to hide it and offer managed one-click only.
 */
export const byoConnectorEnabled = () => env.MS_BYO_ENABLED !== "false";

/**
 * Whether paid hosted plans are in force. Off by default: a self-hosted install
 * gets every feature without an entitlement row.
 */
export const billingEnabled = () => env.BILLING_ENABLED === "true";

/** New reverse trials start only with billing on and the kill switch set. */
export const reverseTrialEnabled = () =>
  billingEnabled() && env.REVERSE_TRIAL_ENABLED === "true";

/** Card checkout through Polar is offered only when billing is on and Polar is configured. */
export const polarEnabled = () =>
  billingEnabled() &&
  Boolean(env.POLAR_ACCESS_TOKEN && env.POLAR_WEBHOOK_SECRET);

/** The Marketplace landing page and webhook work only with the fulfillment app configured. */
export const marketplaceEnabled = () =>
  billingEnabled() &&
  Boolean(
    env.MARKETPLACE_TENANT_ID &&
    env.MARKETPLACE_CLIENT_ID &&
    env.MARKETPLACE_CLIENT_SECRET,
  );

/** The published Marketplace listing, or null while nobody can buy there yet. */
export const marketplaceOfferUrl = () =>
  marketplaceEnabled() && env.MARKETPLACE_OFFER_URL
    ? env.MARKETPLACE_OFFER_URL
    : null;

/** App links for callers that also run without a configured app origin. */
export const siteUrl = () => env.APP_BASE_URL ?? "http://localhost:3000";

/** Public metadata uses the hosted origin, or the app origin on self-hosts. */
export const publicSiteUrl = () => resolvePublicSiteOrigin(env);

export const appBaseUrl = () => {
  if (env.APP_BASE_URL) return env.APP_BASE_URL;
  if (env.NODE_ENV === "production") {
    throw new Error("APP_BASE_URL must be set in production");
  }
  return "http://localhost:3000";
};

/**
 * Origin for the reclaim consent flow. Its app registration lists only the
 * www callback, so the hosted apex in APP_BASE_URL maps to www. The connector
 * consent keeps appBaseUrl(): its registration names the apex.
 */
export const reclaimOrigin = () => canonicalHostedOrigin(appBaseUrl());
