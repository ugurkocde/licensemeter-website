import { createHmac, hkdfSync, timingSafeEqual } from "node:crypto";

/**
 * Stateless unsubscribe tokens: HMAC over the normalized email with a key
 * derived from AUTH_SECRET (same HKDF pattern as crypto.ts, own context).
 * Nothing to store or expire: a link stays valid until AUTH_SECRET rotates.
 * The secret arrives as an argument so this module stays env-free for tests.
 */
const key = (secret: string): Buffer =>
  Buffer.from(hkdfSync("sha256", secret, "licensemeter-unsub", "token-v1", 32));

export const makeUnsubToken = (email: string, secret: string): string =>
  createHmac("sha256", key(secret))
    .update(email.trim().toLowerCase())
    .digest("base64url");

export const verifyUnsubToken = (
  email: string,
  token: string,
  secret: string,
): boolean => {
  const expected = Buffer.from(makeUnsubToken(email, secret));
  const given = Buffer.from(token);
  return expected.length === given.length && timingSafeEqual(expected, given);
};

/** Scheduled email a membership can opt out of. */
export type UnsubJob = "digest" | "report" | "renewal" | "trial";

export const isUnsubJob = (v: unknown): v is UnsubJob =>
  v === "digest" || v === "report" || v === "renewal" || v === "trial";

/**
 * Membership-scoped token for the digest and report emails: HMAC over
 * "membership:<id>:<job>" with the same derived key. The prefix keeps the
 * message space disjoint from the email tokens above (an email always
 * contains "@", a membership id never does), so neither kind can stand in
 * for the other, and the job is signed so a digest link cannot switch off
 * the report or the renewal reminders.
 */
export const makeMembershipUnsubToken = (
  membershipId: string,
  job: UnsubJob,
  secret: string,
): string =>
  createHmac("sha256", key(secret))
    .update(`membership:${membershipId.trim().toLowerCase()}:${job}`)
    .digest("base64url");

export const verifyMembershipUnsubToken = (
  membershipId: string,
  job: UnsubJob,
  token: string,
  secret: string,
): boolean => {
  const expected = Buffer.from(
    makeMembershipUnsubToken(membershipId, job, secret),
  );
  const given = Buffer.from(token);
  return expected.length === given.length && timingSafeEqual(expected, given);
};

/**
 * Tenant-scoped token for the workspace's shared notification address, which
 * has no membership to key a token on. Same derived key and same shape as the
 * membership token above, with a prefix of its own: "shared:" can be neither a
 * membership id (a uuid never contains a colon) nor an email (no "@"), so the
 * three message spaces stay disjoint and a shared link can only ever switch
 * off the shared address.
 */
export const makeSharedUnsubToken = (
  tenantId: string,
  job: UnsubJob,
  secret: string,
): string =>
  createHmac("sha256", key(secret))
    .update(`shared:${tenantId.trim().toLowerCase()}:${job}`)
    .digest("base64url");

export const verifySharedUnsubToken = (
  tenantId: string,
  job: UnsubJob,
  token: string,
  secret: string,
): boolean => {
  const expected = Buffer.from(makeSharedUnsubToken(tenantId, job, secret));
  const given = Buffer.from(token);
  return expected.length === given.length && timingSafeEqual(expected, given);
};

/**
 * Report recipients (people outside the workspace, such as finance) have no
 * membership and no shared-address row, so their links get a token domain of
 * their own: a separately derived key (its own HKDF context) over
 * "recipient:<id>:<kind>". A recipient link can therefore never verify as a
 * membership, shared-address or welcome-email link, and none of those can
 * stand in for a recipient link. The unsubscribe route only ever lets this
 * token set unsubscribed_at on that one report_recipients row.
 */
const recipientKey = (secret: string): Buffer =>
  Buffer.from(
    hkdfSync("sha256", secret, "licensemeter-unsub", "report-recipient-v1", 32),
  );

export type RecipientUnsubKind = "finance" | "client";

export const isRecipientUnsubKind = (v: unknown): v is RecipientUnsubKind =>
  v === "finance" || v === "client";

export const makeRecipientUnsubToken = (
  recipientId: string,
  kind: RecipientUnsubKind,
  secret: string,
): string =>
  createHmac("sha256", recipientKey(secret))
    .update(`recipient:${recipientId.trim().toLowerCase()}:${kind}`)
    .digest("base64url");

export const verifyRecipientUnsubToken = (
  recipientId: string,
  kind: RecipientUnsubKind,
  token: string,
  secret: string,
): boolean => {
  const expected = Buffer.from(
    makeRecipientUnsubToken(recipientId, kind, secret),
  );
  const given = Buffer.from(token);
  return expected.length === given.length && timingSafeEqual(expected, given);
};
