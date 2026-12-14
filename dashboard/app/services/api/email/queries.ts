import { createHash } from "node:crypto";
import { ObjectId, type Collection, type Document } from "mongodb";
import { z } from "zod";

const date = z.iso.datetime({ offset: true });
const id = z.string().regex(/^[a-f\d]{24}$/i);
const cursor = z.string().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/);
const filters = {
  recipient: z.email().max(254).transform((value) => value.toLowerCase()).optional(),
  subject: z.string().trim().min(1).max(150).optional(),
  from: date.optional(),
  until: date.optional(),
  status: z.enum(["prepared", "sent", "failed", "cancelled", "unknown", "expired"]).optional(),
  opened: z.boolean().optional(),
  clicked: z.boolean().optional(),
  replied: z.boolean().optional(),
  bounced: z.boolean().optional(),
  tracked: z.boolean().optional(),
};

function validInterval(value: { from?: string; until?: string }) {
  return !value.from || !value.until || new Date(value.from) < new Date(value.until);
}

export const EmailListInput = z.object({
  ...filters,
  limit: z.number().int().min(1).max(100).default(20),
  cursor: cursor.optional(),
}).strict().refine(validInterval, "from must precede until");

export const EmailStatsInput = z.object(filters).strict().refine(validInterval, "from must precede until");
export const EmailGetInput = z.object({ emailId: id }).strict();
export const EmailEventsInput = z.object({
  emailId: id,
  limit: z.number().int().min(1).max(100).default(20),
  cursor: cursor.optional(),
}).strict();
export const EmailPendingInput = z.object({
  limit: z.number().int().min(1).max(100).default(20),
  cursor: cursor.optional(),
}).strict();

type Filters = z.infer<typeof EmailStatsInput>;
type PageInput = { limit: number; cursor?: string };

const emailProjection = {
  _id: 1, from: 1, to: 1, cc: 1, bcc: 1, subject: 1, source: 1,
  sendStatus: 1, deliveryStatus: 1, preparedAt: 1, sentAt: 1, confirmedAt: 1,
  gmailMessageId: 1, gmailThreadId: 1, trackingEnabled: 1,
  openTrackingEnabled: 1, clickTrackingEnabled: 1, openCount: 1, clickCount: 1,
  firstOpenedAt: 1, lastOpenedAt: 1, firstClickedAt: 1, lastClickedAt: 1,
  repliedAt: 1, bouncedAt: 1, autoRepliedAt: 1,
};

const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function filterClauses(input: Filters): Document[] {
  const clauses: Document[] = [];
  if (input.recipient) clauses.push({ $or: [
    { to: input.recipient }, { cc: input.recipient }, { bcc: input.recipient },
  ] });
  if (input.subject) clauses.push({ subject: { $regex: escapeRegex(input.subject), $options: "i" } });
  if (input.from || input.until) clauses.push({
    preparedAt: {
      ...(input.from ? { $gte: new Date(input.from) } : {}),
      ...(input.until ? { $lt: new Date(input.until) } : {}),
    },
  });
  if (input.status) clauses.push({ sendStatus: input.status });
  if (input.opened !== undefined) clauses.push({ openCount: input.opened ? { $gt: 0 } : { $not: { $gt: 0 } } });
  if (input.clicked !== undefined) clauses.push({ clickCount: input.clicked ? { $gt: 0 } : { $not: { $gt: 0 } } });
  if (input.replied !== undefined) clauses.push({ repliedAt: input.replied ? { $ne: null } : null });
  if (input.bounced !== undefined) clauses.push({
    deliveryStatus: input.bounced ? { $in: ["soft_bounce", "hard_bounce"] } : { $nin: ["soft_bounce", "hard_bounce"] },
  });
  if (input.tracked !== undefined) {
    const tracked = { $or: [{ openToken: { $exists: true } }, { "trackingLinks.0": { $exists: true } }] };
    clauses.push(input.tracked ? tracked : { $nor: [tracked] });
  }
  return clauses;
}

function decodeCursor(value: string, field: string): Document {
  const decoded = Buffer.from(value, "base64url").toString("utf8");
  const parts = decoded.split("|");
  if (parts.length !== 2 || !id.safeParse(parts[1]).success || !date.safeParse(parts[0]).success) {
    throw new Error("Invalid pagination cursor");
  }
  const timestamp = new Date(parts[0]);
  return { $or: [
    { [field]: { $lt: timestamp } },
    { [field]: timestamp, _id: { $lt: new ObjectId(parts[1]) } },
  ] };
}

function makeCursor(item: Document, field: string): string {
  if (!(item[field] instanceof Date) || !(item._id instanceof ObjectId)) {
    throw new Error("Cannot paginate an email record without a valid timestamp and identifier");
  }
  return Buffer.from(`${item[field].toISOString()}|${item._id.toHexString()}`).toString("base64url");
}

async function page(
  collection: Collection<Document>,
  clauses: Document[],
  input: PageInput,
  field: string,
  projection: Document
) {
  if (input.cursor) clauses.push(decodeCursor(input.cursor, field));
  const items = await collection.find(clauses.length ? { $and: clauses } : {}, { projection })
    .sort({ [field]: -1, _id: -1 }).limit(input.limit + 1).toArray();
  const has_more = items.length > input.limit;
  const result = items.slice(0, input.limit);
  return {
    items: result,
    has_more,
    next_cursor: has_more ? makeCursor(result[result.length - 1], field) : null,
  };
}

export async function listEmails(collection: Collection<Document>, input: z.infer<typeof EmailListInput>) {
  return page(collection, filterClauses(input), input, "preparedAt", emailProjection);
}

export async function getEmail(collection: Collection<Document>, input: z.infer<typeof EmailGetInput>) {
  const email = await collection.findOne({ _id: new ObjectId(input.emailId) }, { projection: emailProjection });
  if (!email) throw new Error("Email not found");
  return email;
}

export async function listPending(collection: Collection<Document>, input: z.infer<typeof EmailPendingInput>) {
  return page(collection, [
    { sendStatus: "sent" },
    { repliedAt: null },
    { deliveryStatus: { $nin: ["soft_bounce", "hard_bounce"] } },
  ], input, "preparedAt", emailProjection);
}

export async function getEvents(
  emails: Collection<Document>,
  events: Collection<Document>,
  input: z.infer<typeof EmailEventsInput>,
  types?: Array<"open" | "click">
) {
  await getEmail(emails, input);
  return page(events, [
    { emailId: new ObjectId(input.emailId) },
    ...(types ? [{ type: { $in: types } }] : []),
  ], input, "occurredAt", {
    _id: 1, emailId: 1, type: 1, occurredAt: 1, linkId: 1, reliability: 1,
  });
}

export async function getTrackedLinks(
  emails: Collection<Document>,
  events: Collection<Document>,
  emailId: string
) {
  const email = await emails.findOne(
    { _id: new ObjectId(emailId) },
    { projection: { trackingLinks: 1 } }
  );
  if (!email) throw new Error("Email not found");
  const counts = await events.aggregate<{ _id: string; count: number; lastClickedAt: Date }>([
    { $match: { emailId: new ObjectId(emailId), type: "click" } },
    { $group: { _id: "$linkId", count: { $sum: 1 }, lastClickedAt: { $max: "$occurredAt" } } },
  ]).toArray();
  const byId = new Map(counts.map((count) => [count._id, count]));
  const byUrl = new Map<string, { url: string; clicks: number; lastClickedAt: Date | null }>();
  for (const link of email.trackingLinks ?? []) {
    const linkId = createHash("sha256").update(link.token).digest("hex").slice(0, 24);
    const count = byId.get(linkId);
    const entry = byUrl.get(link.url) ?? { url: link.url, clicks: 0, lastClickedAt: null };
    entry.clicks += count?.count ?? 0;
    if (count?.lastClickedAt && (!entry.lastClickedAt || count.lastClickedAt > entry.lastClickedAt)) {
      entry.lastClickedAt = count.lastClickedAt;
    }
    byUrl.set(link.url, entry);
  }
  return [...byUrl.values()];
}

export async function getStats(collection: Collection<Document>, input: z.infer<typeof EmailStatsInput>) {
  const clauses = filterClauses(input);
  clauses.push({ sendStatus: "sent" });
  const [result] = await collection.aggregate([
    { $match: { $and: clauses } },
    { $group: {
      _id: null,
      sent: { $sum: 1 },
      openTracked: { $sum: { $cond: [{ $eq: ["$openTrackingEnabled", true] }, 1, 0] } },
      clickTracked: { $sum: { $cond: [{ $eq: ["$clickTrackingEnabled", true] }, 1, 0] } },
      opened: { $sum: { $cond: [{ $and: [{ $eq: ["$openTrackingEnabled", true] }, { $gt: [{ $ifNull: ["$openCount", 0] }, 0] }] }, 1, 0] } },
      clicked: { $sum: { $cond: [{ $and: [{ $eq: ["$clickTrackingEnabled", true] }, { $gt: [{ $ifNull: ["$clickCount", 0] }, 0] }] }, 1, 0] } },
      replied: { $sum: { $cond: [{ $ne: [{ $ifNull: ["$repliedAt", null] }, null] }, 1, 0] } },
      bounced: { $sum: { $cond: [{ $in: ["$deliveryStatus", ["soft_bounce", "hard_bounce"]] }, 1, 0] } },
      openEvents: { $sum: { $ifNull: ["$openCount", 0] } },
      clickEvents: { $sum: { $ifNull: ["$clickCount", 0] } },
    } },
  ]).toArray();
  const sent = result?.sent ?? 0;
  const openTracked = result?.openTracked ?? 0;
  const clickTracked = result?.clickTracked ?? 0;
  const opened = result?.opened ?? 0;
  const clicked = result?.clicked ?? 0;
  const replied = result?.replied ?? 0;
  return {
    sent, openTracked, clickTracked, opened, clicked, replied,
    bounced: result?.bounced ?? 0,
    openEvents: result?.openEvents ?? 0,
    clickEvents: result?.clickEvents ?? 0,
    openRate: openTracked ? opened / openTracked : null,
    clickRate: clickTracked ? clicked / clickTracked : null,
    replyRate: sent ? replied / sent : null,
    note: "Dates filter preparation time, not exact send time. Opens and clicks are resource requests, not verified human interactions.",
  };
}

export async function ensureEmailQueryIndexes(emails: Collection<Document>, events: Collection<Document>) {
  await Promise.all([
    emails.createIndex({ preparedAt: -1, _id: -1 }),
    events.createIndex({ emailId: 1, occurredAt: -1, _id: -1 }),
  ]);
}
