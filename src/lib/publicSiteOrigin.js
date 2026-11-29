const HOSTED_ORIGIN = "https://www.licensemeter.com";
const HOSTED_HOSTS = new Set(["licensemeter.com", "www.licensemeter.com"]);

/**
 * Resolve the public origin in both the app and the edge middleware.
 * @param {{ PUBLIC_SITE_URL?: string, APP_BASE_URL?: string, SELF_HOSTED?: string }} config
 */
export function resolvePublicSiteOrigin({
  PUBLIC_SITE_URL,
  APP_BASE_URL,
  SELF_HOSTED,
}) {
  if (PUBLIC_SITE_URL) return new URL(PUBLIC_SITE_URL).origin;

  const appUrl = APP_BASE_URL ? new URL(APP_BASE_URL) : null;
  if (SELF_HOSTED === "true") return appUrl?.origin ?? "http://localhost:3000";
  if (appUrl && !HOSTED_HOSTS.has(appUrl.hostname)) return appUrl.origin;

  return HOSTED_ORIGIN;
}

/**
 * The hosted app is served on www; the apex only redirects there. App links
 * that must match a registered URI exactly (OAuth redirect URIs) use this
 * instead of APP_BASE_URL, which may name the apex. Any other origin, such as
 * a self-hosted install, is returned unchanged.
 * @param {string} appBaseUrl
 */
export function canonicalHostedOrigin(appBaseUrl) {
  let url;
  try {
    url = new URL(appBaseUrl);
  } catch {
    return appBaseUrl;
  }
  return HOSTED_HOSTS.has(url.hostname) ? HOSTED_ORIGIN : appBaseUrl;
}
