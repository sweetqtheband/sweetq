import { createHash, randomBytes } from "node:crypto";
import { MongoServerError, ObjectId, type Collection, type Document } from "mongodb";
import { z } from "zod";
import {
  prepareEmailHtml,
  sanitizeEmailHtml,
} from "./preparation";
import {
  confirmSent,
  reportSendFailure,
  registerPrepared,
  type EmailRecord,
} from "./lifecycle";

const address = z.email().max(254).transform((value) => value.trim().toLowerCase());

export const EmailPrepareInput = z.object({
  idempotencyKey: z.string().trim().min(1).max(200),
  to: z.array(address).min(1).max(100),
  cc: z.array(address).max(100).default([]),
  bcc: z.array(address).max(100).default([]),
  subject: z.string().max(998).refine((value) => !/[\r\n]/.test(value)),
  html: z.string().min(1).max(1_000_000)
    .describe("Complete email HTML, including the corporate signature prepared by ChatGPT. The server will not append a signature."),
  text: z.string().max(1_000_000).optional()
    .describe("Complete plain-text email, including the signature. If omitted, the server derives it from the HTML."),
  gmailThreadId: z.string().trim().min(1).max(256).optional(),
  tracking: z.object({
    opens: z.boolean().default(true),
    clicks: z.boolean().default(false),
    links: z.array(z.string().url().max(2048)).max(100).default([])
      .describe("Exact URLs in the email HTML to track; exclude sensitive and signature links unless explicitly selected."),
  }).strict().default({ opens: true, clicks: false, links: [] })
    .refine((value) => value.clicks === (value.links.length > 0), {
      message: "Enable clicks exactly when one or more tracking links are supplied.",
      path: ["links"],
    }).describe("Open tracking defaults to on. Specify clicks and exact links to track selected URLs."),
  sendAuthorized: z.literal(true),
}).strict().superRefine((value, context) => {
  const recipients = [...value.to, ...value.cc, ...value.bcc];
  if (new Set(recipients).size !== recipients.length) {
    context.addIssue({ code: "custom", message: "Duplicate recipients are not allowed", path: ["to"] });
  }
  if (recipients.length > 100) {
    context.addIssue({ code: "custom", message: "At most 100 total recipients are allowed", path: ["to"] });
  }
});

export class EmailWorkflowError extends Error {}

function fingerprint(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function newToken(): string {
  return randomBytes(32).toString("base64url");
}

async function insertEmailEvent(events: Collection<Document>, value: Document) {
  try {
    await events.createIndex(
      { idempotencyKey: 1 },
      { unique: true, partialFilterExpression: { idempotencyKey: { $type: "string" } } }
    );
    await events.updateOne(
      { idempotencyKey: value.idempotencyKey },
      { $setOnInsert: value },
      { upsert: true }
    );
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) return;
    throw error;
  }
}

function assertRetryable(record: EmailRecord | null) {
  if (!record) return;
  if (record.sendStatus === "sent") {
    throw new EmailWorkflowError("This email is already confirmed as sent; do not send it again.");
  }
  if (record.sendStatus === "unknown") {
    throw new EmailWorkflowError("The send result is uncertain; reconcile it with Gmail before retrying.");
  }
  if (record.sendStatus === "failed") {
    throw new EmailWorkflowError("This preparation is marked failed; create a new one only after verifying Gmail did not accept it.");
  }
}

export async function prepareEmail(
  collections: {
    emails: Collection<EmailRecord>;
    events: Collection<Document>;
  },
  rawInput: unknown
) {
  const input = EmailPrepareInput.parse(rawInput);
  const sanitizedHtml = sanitizeEmailHtml(input.html);
  if (!sanitizedHtml.trim()) throw new EmailWorkflowError("Email HTML is empty after sanitization.");

  const recipients = [...input.to, ...input.cc, ...input.bcc];
  const trackingSettings = {
    trackingBaseUrl: process.env.EMAIL_TRACKING_BASE_URL || process.env.NEXT_PUBLIC_URL,
  };
  const canonicalInput = {
    to: input.to,
    cc: input.cc,
    bcc: input.bcc,
    subject: input.subject,
    html: sanitizedHtml,
    text: input.text,
    gmailThreadId: input.gmailThreadId,
    trackingSettings,
    requestedTracking: input.tracking
  };
  const digest = fingerprint(canonicalInput);
  const existing = await collections.emails.findOne({ idempotencyKey: input.idempotencyKey });
  assertRetryable(existing);

  const render = (saved?: EmailRecord) => {
    const savedTokens = saved?.trackingReady
      ? [...(saved.trackingLinks ?? []).map((link) => link.token), ...(saved.openToken ? [saved.openToken] : [])]
      : [];
    let tokenIndex = 0;
    const output = prepareEmailHtml({
      html: sanitizedHtml,
      ...(input.text !== undefined ? { text: input.text } : {}),
      recipients,
      settings: trackingSettings,
      requested: input.tracking,
      shortenLinks: saved?.trackingReady
        ? (saved.trackingLinks ?? []).every((link) => Boolean(link.shortSlug))
        : true,
    }, () => savedTokens[tokenIndex++] ?? newToken());
    if (saved?.trackingReady && tokenIndex !== savedTokens.length) {
      throw new EmailWorkflowError("Stored tracking identifiers do not match this prepared email.");
    }
    return output;
  };

  let output = render();
  const email = await registerPrepared(collections.emails, {
    idempotencyKey: input.idempotencyKey,
    fingerprint: digest,
    to: input.to,
    cc: input.cc,
    bcc: input.bcc,
    subject: input.subject,
    ...(input.gmailThreadId ? { gmailThreadId: input.gmailThreadId } : {}),
  });
  if (email.trackingReady) output = render(email);
  if (!email.trackingReady) {
    const trackingFields = {
      trackingEnabled: output.tracking.opens || output.tracking.clicks,
      openTrackingEnabled: output.tracking.opens,
      clickTrackingEnabled: output.tracking.clicks,
      trackingReady: true,
      trackingRevoked: false,
      sendAuthorizedAt: new Date(),
      ...(output.openToken ? { openToken: output.openToken } : {}),
      trackingLinks: output.links,
    };
    const savedResult = await collections.emails.updateOne(
      { _id: email._id, sendStatus: "prepared", trackingReady: { $ne: true } },
      { $set: trackingFields, ...(!output.openToken ? { $unset: { openToken: "" } } : {}) }
    );
    const saved = await collections.emails.findOne({ _id: email._id });
    if (!saved) throw new EmailWorkflowError("Prepared email could not be loaded.");
    if (savedResult.modifiedCount !== 1) {
      if (!saved.trackingReady) {
        throw new EmailWorkflowError("Email preparation is still being finalized; retry with the same idempotency key.");
      }
      output = render(saved);
    }
  }

  await insertEmailEvent(collections.events, {
    idempotencyKey: `prepared:${email._id.toHexString()}`,
    emailId: email._id,
    type: "prepared",
    occurredAt: email.preparedAt,
    reliability: "high",
  });

  const current = await collections.emails.findOne({ _id: email._id });
  if (!current) throw new EmailWorkflowError("Prepared email could not be loaded.");
  assertRetryable(current);
  if (!current.trackingReady) {
    throw new EmailWorkflowError("Email preparation is still being finalized; retry with the same idempotency key.");
  }
  if (current.trackingRevoked) {
    throw new EmailWorkflowError("Tracking permission changed during preparation; prepare the email again.");
  }

  return {
    emailId: email._id.toHexString(),
    html: output.html,
    text: output.text,
    tracking: output.tracking,
    warnings: output.warnings,
    sendStatus: "prepared" as const,
  };
}

export async function confirmEmailSent(
  collections: { emails: Collection<EmailRecord>; events: Collection<Document> },
  input: { emailId: string; gmailMessageId: string; gmailThreadId: string }
) {
  const email = await confirmSent(collections.emails, input);
  await insertEmailEvent(collections.events, {
    idempotencyKey: `sent:${email._id.toHexString()}`,
    emailId: email._id,
    sourceMessageId: input.gmailMessageId,
    type: "sent",
    occurredAt: email.confirmedAt ?? new Date(),
    reliability: "high",
  });
  return { emailId: email._id.toHexString(), sendStatus: email.sendStatus };
}

export async function revokeEmailTracking(
  collections: { emails: Collection<EmailRecord>; events: Collection<Document> },
  emailId: string
) {
  const _id = new ObjectId(emailId);
  const canonicalId = _id.toHexString();
  const result = await collections.emails.updateOne(
    { _id },
    { $set: { trackingRevoked: true, trackingEnabled: false, openTrackingEnabled: false, clickTrackingEnabled: false, updatedAt: new Date() } }
  );
  if (!result.matchedCount) throw new EmailWorkflowError("Email not found.");
  await insertEmailEvent(collections.events, {
    idempotencyKey: `tracking-revoked:${canonicalId}`,
    emailId: _id,
    type: "tracking_revoked",
    occurredAt: new Date(),
    reliability: "high",
  });
  return { emailId: canonicalId, trackingRevoked: true };
}

export async function reportEmailSendFailure(
  collections: { emails: Collection<EmailRecord>; events: Collection<Document> },
  input: { emailId: string; status: "failed" | "unknown" }
) {
  const email = await reportSendFailure(collections.emails, input);
  await insertEmailEvent(collections.events, {
    idempotencyKey: `send-failure:${email._id.toHexString()}:${input.status}`,
    emailId: email._id,
    type: "send_failed",
    status: input.status,
    occurredAt: new Date(),
    reliability: input.status === "failed" ? "high" : "low",
  });
  return { emailId: email._id.toHexString(), sendStatus: email.sendStatus };
}
