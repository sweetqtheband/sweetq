import { MongoServerError, ObjectId, type Collection } from "mongodb";
import { z } from "zod";

const address = z
  .email()
  .max(254)
  .transform((value) => value.toLowerCase());
const preparedInput = z
  .object({
    idempotencyKey: z.string().trim().min(1).max(200),
    fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
    to: z.array(address).min(1).max(100),
    cc: z.array(address).max(100),
    bcc: z.array(address).max(100),
    subject: z
      .string()
      .max(998)
      .refine((value) => !/[\r\n]/.test(value)),
    gmailThreadId: z.string().trim().min(1).max(256).optional(),
  })
  .strict();

export const EmailConfirmationInput = z
  .object({
    emailId: z.string().regex(/^[a-f0-9]{24}$/i),
    gmailMessageId: z.string().trim().min(1).max(256),
    gmailThreadId: z.string().trim().min(1).max(256),
  })
  .strict();

export const EmailSendFailureInput = z
  .object({
    emailId: z.string().regex(/^[a-f0-9]{24}$/i),
    status: z.enum(["failed", "unknown"]),
  })
  .strict();

export type EmailRecord = {
  _id: ObjectId;
  idempotencyKey: string;
  fingerprint: string;
  from: "hola@sweetq.es";
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  source: "mcp";
  sendStatus: "prepared" | "sent" | "failed" | "unknown";
  deliveryStatus: "unknown" | "delayed" | "soft_bounce" | "hard_bounce";
  preparedAt: Date;
  updatedAt: Date;
  createdAt: Date;
  trackingEnabled?: boolean;
  openTrackingEnabled?: boolean;
  clickTrackingEnabled?: boolean;
  trackingReady?: boolean;
  trackingRevoked?: boolean;
  openToken?: string;
  trackingLinks?: Array<{ token: string; url: string; shortSlug?: string; shortActive?: boolean }>;
  openCount?: number;
  clickCount?: number;
  firstOpenedAt?: Date;
  lastOpenedAt?: Date;
  firstClickedAt?: Date;
  lastClickedAt?: Date;
  sendAuthorizedAt?: Date;
  confirmedAt?: Date;
  gmailMessageId?: string;
  gmailThreadId?: string;
  preparedThreadId?: string;
  repliedAt?: Date | null;
  autoRepliedAt?: Date | null;
  bouncedAt?: Date;
  replyGmailMessageId?: string;
  gmailEventKeys?: string[];
};

export async function ensureEmailIndexes(collection: Collection<EmailRecord>) {
  await Promise.all([
    collection.createIndex({ idempotencyKey: 1 }, { unique: true }),
    collection.createIndex(
      { gmailMessageId: 1 },
      { unique: true, partialFilterExpression: { gmailMessageId: { $type: "string" } } }
    ),
    collection.createIndex({ sendStatus: 1, preparedAt: -1, _id: -1 }),
    collection.createIndex({ gmailThreadId: 1 }),
    collection.createIndex(
      { openToken: 1 },
      { unique: true, partialFilterExpression: { openToken: { $type: "string" } } }
    ),
    collection.createIndex(
      { "trackingLinks.token": 1 },
      { unique: true, partialFilterExpression: { "trackingLinks.token": { $type: "string" } } }
    ),
    collection.createIndex(
      { "trackingLinks.shortSlug": 1 },
      { unique: true, partialFilterExpression: { "trackingLinks.shortSlug": { $type: "string" } } }
    ),
  ]);
}

export async function registerPrepared(
  collection: Collection<EmailRecord>,
  value: z.input<typeof preparedInput>
): Promise<EmailRecord> {
  const input = preparedInput.parse(value);
  const now = new Date();
  await ensureEmailIndexes(collection);
  const { gmailThreadId, ...metadata } = input;
  try {
    await collection.updateOne(
      { idempotencyKey: input.idempotencyKey },
      {
        $setOnInsert: {
          ...metadata,
          ...(gmailThreadId ? { gmailThreadId, preparedThreadId: gmailThreadId } : {}),
          from: "hola@sweetq.es",
          source: "mcp",
          sendStatus: "prepared",
          deliveryStatus: "unknown",
          openCount: 0,
          clickCount: 0,
          trackingEnabled: false,
          openTrackingEnabled: false,
          clickTrackingEnabled: false,
          trackingReady: false,
          trackingRevoked: false,
          createdAt: now,
          preparedAt: now,
          updatedAt: now,
        },
      },
      { upsert: true }
    );
  } catch (error) {
    if (!(error instanceof MongoServerError) || error.code !== 11000) throw error;
    if (!(await collection.findOne({ idempotencyKey: input.idempotencyKey }))) throw error;
  }
  const record = await collection.findOne({ idempotencyKey: input.idempotencyKey });
  if (!record) throw new Error("Prepared email could not be loaded");
  if (
    record.fingerprint !== input.fingerprint ||
    record.subject !== input.subject ||
    record.preparedThreadId !== input.gmailThreadId ||
    JSON.stringify([record.to, record.cc, record.bcc]) !==
      JSON.stringify([input.to, input.cc, input.bcc])
  ) {
    throw new Error("Idempotency key already used for a different email");
  }
  return record;
}

export async function confirmSent(
  collection: Collection<EmailRecord>,
  value: z.input<typeof EmailConfirmationInput>
): Promise<EmailRecord> {
  const input = EmailConfirmationInput.parse(value);
  const id = new ObjectId(input.emailId);
  const now = new Date();
  await ensureEmailIndexes(collection);
  const result = await collection.findOneAndUpdate(
    {
      _id: id,
      sendStatus: { $in: ["prepared", "failed", "unknown"] },
      $or: [{ gmailThreadId: { $exists: false } }, { gmailThreadId: input.gmailThreadId }],
    },
    {
      $set: {
        sendStatus: "sent",
        gmailMessageId: input.gmailMessageId,
        gmailThreadId: input.gmailThreadId,
        confirmedAt: now,
        updatedAt: now,
      },
    },
    { returnDocument: "after" }
  );
  if (result) return result;
  const current = await collection.findOne({ _id: id });
  if (!current) throw new Error("Email not found");
  if (
    current.sendStatus === "sent" &&
    current.gmailMessageId === input.gmailMessageId &&
    current.gmailThreadId === input.gmailThreadId
  )
    return current;
  throw new Error("Email cannot be confirmed with these Gmail identifiers");
}

export async function reportSendFailure(
  collection: Collection<EmailRecord>,
  value: z.input<typeof EmailSendFailureInput>
): Promise<EmailRecord> {
  const input = EmailSendFailureInput.parse(value);
  const id = new ObjectId(input.emailId);
  const now = new Date();
  const result = await collection.findOneAndUpdate(
    { _id: id, sendStatus: { $in: ["prepared", "unknown", "failed"] } },
    { $set: { sendStatus: input.status, updatedAt: now } },
    { returnDocument: "after" }
  );
  if (result) return result;
  const current = await collection.findOne({ _id: id });
  if (!current) throw new Error("Email not found");
  throw new Error("A confirmed email cannot be marked as failed or unknown");
}
