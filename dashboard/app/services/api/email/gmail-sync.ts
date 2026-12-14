import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from "node:crypto";
import { MongoServerError, type Collection, type Document } from "mongodb";
import { z } from "zod";
import { confirmSent, type EmailRecord } from "./lifecycle";
import { decryptGmailToken, gmailAuthConfig, type GmailAuthDocument } from "./gmail-auth";

const gmailAccount = "sweetqtheband@gmail.com";
const taskKey = "gmail_email_sync";
const leaseMs = 180000;
const pageLimit = 100;
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type SyncState = GmailAuthDocument;

type GmailHeader = { name?: string; value?: string };
type GmailPart = {
  mimeType?: string;
  headers?: GmailHeader[];
  body?: { data?: string };
  parts?: GmailPart[];
};
type GmailMessage = {
  id: string;
  threadId: string;
  internalDate?: string;
  labelIds?: string[];
  payload?: GmailPart;
};
type GmailHistory = { messagesAdded?: Array<{ message?: { id?: string } }> };

export class GmailSyncError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

export const GmailSyncInput = z.object({}).strict();
export const GmailSyncStatusInput = z.object({}).strict();

export function gmailHeader(headers: GmailHeader[] = [], name: string): string {
  return headers.find((header) => header.name?.toLowerCase() === name.toLowerCase())?.value?.trim() ?? "";
}

export function decodeGmailBody(data?: string): string {
  if (!data) return "";
  try {
    return Buffer.from(data, "base64url").toString("utf8").slice(0, 1024 * 1024);
  } catch {
    return "";
  }
}

function collectParts(part?: GmailPart): GmailPart[] {
  if (!part) return [];
  return [part, ...(part.parts ?? []).flatMap(collectParts)];
}

function bodyText(payload?: GmailPart): string {
  let result = "";
  for (const part of collectParts(payload)) {
    if (result.length >= 1024 * 1024) break;
    result += `${decodeGmailBody(part.body?.data).slice(0, 1024 * 1024 - result.length)}\n`;
  }
  return result;
}

function normalizeSubject(value: string) {
  return value.replace(/^(?:(?:re|fw|fwd|automatic reply|auto-reply|delivery status notification)(?:\s*\[[^\]]+\])?:\s*)+/i, "")
    .replace(/\s+/g, " ").trim().toLowerCase();
}

function addressSet(value: string): string[] {
  return [...new Set((value.match(/[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) ?? [])
    .map((address) => address.toLowerCase()))];
}

export function classifyInboundMessage(message: GmailMessage):
  | { kind: "reply" | "auto_reply"; sender: string; occurredAt: Date }
  | { kind: "hard_bounce" | "soft_bounce" | "delivery_delayed"; recipients: string[]; occurredAt: Date }
  | null {
  const headers = message.payload?.headers ?? [];
  const dateValue = Number(message.internalDate);
  const occurredAt = Number.isFinite(dateValue) && dateValue > 0 ? new Date(dateValue) : new Date();
  const parts = collectParts(message.payload);
  const contentTypes = parts.map((part) => part.mimeType?.toLowerCase() ?? "");
  const body = bodyText(message.payload);
  const action = body.match(/(?:^|\r?\n)\s*Action:\s*(failed|delayed)\s*(?:\r?\n|$)/im)?.[1]?.toLowerCase();
  const status = body.match(/(?:^|\r?\n)\s*Status:\s*([245]\.\d{1,3}\.\d{1,3})\s*(?:\r?\n|$)/im)?.[1];
  const finalRecipients = addressSet(body.match(/(?:^|\r?\n)\s*Final-Recipient:\s*rfc822;\s*([^\r\n]+)/im)?.[1] ?? "");
  const hasDeliveryReport = contentTypes.some((type) => type.includes("multipart/report") || type.includes("message/delivery-status")) ||
    /Content-Type:\s*message\/delivery-status/i.test(body);
  if (hasDeliveryReport && (action || status)) {
    if (action === "delayed") return { kind: "delivery_delayed", recipients: finalRecipients, occurredAt };
    if (action === "failed" && status?.startsWith("4.")) {
      return { kind: "soft_bounce", recipients: finalRecipients, occurredAt };
    }
    if (action === "failed" || status?.startsWith("5.")) {
      return { kind: "hard_bounce", recipients: finalRecipients, occurredAt };
    }
    if (status?.startsWith("4.")) return { kind: "delivery_delayed", recipients: finalRecipients, occurredAt };
  }

  if ((message.labelIds ?? []).includes("SENT")) return null;
  const sender = addressSet(gmailHeader(headers, "From"))[0];
  if (!sender || sender === gmailAccount) return null;
  const autoSubmitted = gmailHeader(headers, "Auto-Submitted").toLowerCase();
  const precedence = gmailHeader(headers, "Precedence").toLowerCase();
  const subject = gmailHeader(headers, "Subject");
  const automatic = (autoSubmitted && autoSubmitted !== "no") ||
    ["bulk", "junk", "list"].includes(precedence) ||
    /^(?:automatic reply|auto(?:matic)?-?reply|out of office|vacation reply)\b/i.test(subject);
  return {
    kind: automatic ? "auto_reply" : "reply",
    sender,
    occurredAt,
  };
}

async function gmailRequest<T>(
  accessToken: string,
  path: string,
  query: Record<string, string | undefined> = {},
  fetcher: typeof fetch = fetch
): Promise<T> {
  const url = new URL(`https://gmail.googleapis.com/gmail/v1/users/me/${path}`);
  for (const [key, value] of Object.entries(query)) if (value) url.searchParams.set(key, value);
  let response: Response;
  try {
    response = await fetcher(url, {
      headers: { authorization: `Bearer ${accessToken}` },
      redirect: "error",
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    throw new GmailSyncError("Gmail API is unavailable");
  }
  if (!response.ok) throw new GmailSyncError(`Gmail API request failed (HTTP ${response.status})`, response.status);
  try {
    return await response.json() as T;
  } catch {
    throw new GmailSyncError("Gmail API returned invalid data");
  }
}

async function accessToken(
  stateCollection: Collection<GmailAuthDocument>,
  state: SyncState,
  fetcher: typeof fetch
): Promise<string> {
  const config = gmailAuthConfig();
  const connection = state.connection;
  if (!connection) throw new GmailSyncError("Gmail is not connected");
  let response: Response;
  try {
    response = await fetcher("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        refresh_token: decryptGmailToken(connection.token, config.key),
        grant_type: "refresh_token",
      }),
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new GmailSyncError("Google OAuth is unavailable");
  }
  if (!response.ok) throw new GmailSyncError(`Google OAuth refresh failed (HTTP ${response.status})`, response.status);
  const value = z.object({ access_token: z.string().min(1), expires_in: z.number().int().positive() })
    .safeParse(await response.json().catch(() => null));
  if (!value.success) throw new GmailSyncError("Google OAuth returned invalid access token data");
  const expiresAt = new Date(Date.now() + value.data.expires_in * 1000);
  const tokenCipher = await encryptAccessToken(value.data.access_token, config.key);
  await stateCollection.updateOne(
    { _id: "gmail", "connection.token.ciphertext": connection.token.ciphertext },
    { $set: { "connection.accessToken": tokenCipher, "connection.accessTokenExpiresAt": expiresAt } }
  );
  return value.data.access_token;
}

function encryptAccessToken(value: string, key: Buffer) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from("sweetq:gmail-oauth:access:v1"));
  const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return { iv: iv.toString("base64url"), tag: cipher.getAuthTag().toString("base64url"), ciphertext: ciphertext.toString("base64url") };
}

function decryptAccessToken(value: { iv: string; tag: string; ciphertext: string }, key: Buffer) {
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(value.iv, "base64url"));
  decipher.setAAD(Buffer.from("sweetq:gmail-oauth:access:v1"));
  decipher.setAuthTag(Buffer.from(value.tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(value.ciphertext, "base64url")), decipher.final()]).toString("utf8");
}

async function getValidAccessToken(stateCollection: Collection<GmailAuthDocument>, state: SyncState, fetcher: typeof fetch) {
  const config = gmailAuthConfig();
  const connection = state.connection;
  if (connection?.accessToken && connection.accessTokenExpiresAt && connection.accessTokenExpiresAt.getTime() > Date.now() + 60000) {
    return decryptAccessToken(connection.accessToken, config.key);
  }
  return accessToken(stateCollection, state, fetcher);
}

function extractMessageIds(history: GmailHistory[] = []) {
  return [...new Set(history.flatMap((entry) => (entry.messagesAdded ?? [])
    .map((item) => item.message?.id).filter((id): id is string => !!id)))];
}

function messageFrom(message: GmailMessage) {
  return addressSet(gmailHeader(message.payload?.headers, "From"))[0] ?? "";
}

async function ensureSyncIndexes(emails: Collection<EmailRecord>, events: Collection<Document>) {
  await Promise.all([
    emails.createIndex({ gmailThreadId: 1, sendStatus: 1, preparedAt: -1 }),
    events.createIndex({ source: 1, sourceMessageId: 1, type: 1 }, { unique: true, partialFilterExpression: { source: "gmail" } }),
  ]);
}

async function insertEvent(events: Collection<Document>, value: Document): Promise<void> {
  try {
    await events.updateOne(
      { source: "gmail", sourceMessageId: value.sourceMessageId, type: value.type },
      { $setOnInsert: value },
      { upsert: true }
    );
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) return;
    throw error;
  }
}

async function updateReply(
  emails: Collection<EmailRecord>,
  events: Collection<Document>,
  email: EmailRecord,
  message: GmailMessage,
  kind: "reply" | "auto_reply",
  sender: string,
  occurredAt: Date
) {
  const eventKey = `gmail:${message.id}:${kind}`;
  await insertEvent(events, {
    emailId: email._id, source: "gmail", sourceMessageId: message.id,
    type: kind, occurredAt, reliability: "high", sender,
  });
  const result = await emails.updateOne(
    { _id: email._id, ...(kind === "reply" ? { repliedAt: null } : { autoRepliedAt: null }) },
    {
      $set: kind === "reply"
        ? { repliedAt: occurredAt, replyGmailMessageId: message.id }
        : { autoRepliedAt: occurredAt },
      $addToSet: { gmailEventKeys: eventKey },
    }
  );
  if (result.modifiedCount !== 1) {
    await emails.updateOne({ _id: email._id }, { $addToSet: { gmailEventKeys: eventKey } });
  }
  return true;
}

async function updateBounce(
  emails: Collection<EmailRecord>,
  events: Collection<Document>,
  email: EmailRecord,
  message: GmailMessage,
  kind: "hard_bounce" | "soft_bounce" | "delivery_delayed",
  recipients: string[],
  occurredAt: Date
) {
  const eventType = kind === "hard_bounce" ? "bounce" : kind;
  await insertEvent(events, {
    emailId: email._id, source: "gmail", sourceMessageId: message.id,
    type: eventType, occurredAt, reliability: "high",
    ...(recipients.length === 1 ? { recipient: recipients[0] } : {}),
    bounceType: kind,
  });
  const set: Partial<EmailRecord> = kind === "delivery_delayed"
    ? { deliveryStatus: "delayed" }
    : { deliveryStatus: kind, bouncedAt: occurredAt };
  await emails.updateOne({ _id: email._id }, {
    $set: set,
    $addToSet: { gmailEventKeys: `gmail:${message.id}:${kind}` },
  });
  return true;
}

async function matchReply(emails: Collection<EmailRecord>, message: GmailMessage, sender: string) {
  const candidates = await emails.find({
    sendStatus: "sent",
    gmailThreadId: message.threadId,
    $or: [{ to: sender }, { cc: sender }, { bcc: sender }],
  }).sort({ preparedAt: -1 }).limit(2).toArray();
  return candidates.length === 1 ? candidates[0] : null;
}

async function matchBounce(emails: Collection<EmailRecord>, message: GmailMessage, recipients: string[]) {
  if (recipients.length !== 1) return null;
  const date = Number(message.internalDate);
  if (!Number.isFinite(date)) return null;
  const recipient = recipients[0];
  const windowStart = new Date(date - 7 * 86400000);
  const candidates = await emails.find({
    sendStatus: "sent",
    preparedAt: { $gte: windowStart, $lte: new Date(date + 5 * 60000) },
    $or: [{ to: recipient }, { cc: recipient }, { bcc: recipient }],
    deliveryStatus: { $nin: ["hard_bounce", "soft_bounce"] },
  }).sort({ preparedAt: -1 }).limit(2).toArray();
  return candidates.length === 1 ? candidates[0] : null;
}

async function reconcileSent(
  emails: Collection<EmailRecord>,
  events: Collection<Document>,
  message: GmailMessage
) {
  if (!(message.labelIds ?? []).includes("SENT")) return false;
  const headers = message.payload?.headers ?? [];
  const subject = gmailHeader(headers, "Subject");
  const recipients = [
    ...addressSet(gmailHeader(headers, "To")),
    ...addressSet(gmailHeader(headers, "Cc")),
    ...addressSet(gmailHeader(headers, "Bcc")),
  ];
  const date = Number(message.internalDate);
  if (!subject || !recipients.length || !Number.isFinite(date)) return false;
  const candidates = await emails.find({
    sendStatus: { $in: ["prepared", "unknown"] },
    subject,
    preparedAt: { $gte: new Date(date - 30 * 60000), $lte: new Date(date + 5 * 60000) },
    $and: recipients.map((recipient) => ({
      $or: [{ to: recipient }, { cc: recipient }, { bcc: recipient }],
    })),
  }).limit(2).toArray();
  if (candidates.length !== 1) return false;
  const email = candidates[0];
  if ([...email.to, ...email.cc, ...email.bcc].sort().join("|") !== [...recipients].sort().join("|")) return false;
  await insertEvent(events, {
    emailId: email._id, source: "gmail", sourceMessageId: message.id,
    type: "sent", occurredAt: new Date(date), reliability: "high",
  });
  await confirmSent(emails, {
    emailId: String(email._id),
    gmailMessageId: message.id,
    gmailThreadId: message.threadId,
  });
  return true;
}

export async function processGmailMessage(
  emails: Collection<EmailRecord>,
  events: Collection<Document>,
  message: GmailMessage
) {
  const sent = await reconcileSent(emails, events, message);
  if (sent) return "sent";
  const classification = classifyInboundMessage(message);
  if (!classification) return "ignored";
  if ("sender" in classification) {
    const email = await matchReply(emails, message, classification.sender);
    if (!email) return "unmatched";
    await updateReply(emails, events, email, message, classification.kind, classification.sender, classification.occurredAt);
    return classification.kind;
  }
  const email = await matchBounce(emails, message, classification.recipients);
  if (!email) return "unmatched";
  await updateBounce(emails, events, email, message, classification.kind, classification.recipients, classification.occurredAt);
  return classification.kind;
}

async function syncHistory(
  access: string,
  startHistoryId: string,
  emails: Collection<EmailRecord>,
  events: Collection<Document>,
  renewLease: () => Promise<void>,
  fetcher: typeof fetch
) {
  let pageToken: string | undefined;
  let finalHistoryId = startHistoryId;
  let processed = 0;
  const seenPages = new Set<string>();
  do {
    await renewLease();
    const query = await gmailRequest<{
      history?: GmailHistory[];
      historyId?: string;
      nextPageToken?: string;
    }>(access, "history", {
      startHistoryId,
      historyTypes: "messageAdded",
      maxResults: "500",
      pageToken,
    }, fetcher);
    if (query.historyId) finalHistoryId = query.historyId;
    for (const id of extractMessageIds(query.history)) {
      await renewLease();
      const message = await gmailRequest<GmailMessage>(access, `messages/${encodeURIComponent(id)}`, { format: "full" }, fetcher);
      if (message.id !== id || !message.threadId) throw new GmailSyncError("Gmail returned an invalid message");
      await processGmailMessage(emails, events, message);
      processed++;
    }
    if (query.nextPageToken && seenPages.has(query.nextPageToken)) throw new GmailSyncError("Gmail history pagination repeated a page");
    pageToken = query.nextPageToken;
    if (pageToken) seenPages.add(pageToken);
  } while (pageToken);
  return { historyId: finalHistoryId, processed };
}

export async function runGmailSync(
  collections: {
    state: Collection<GmailAuthDocument>;
    emails: Collection<EmailRecord>;
    events: Collection<Document>;
    locks: Collection<Document>;
  },
  options: { fetcher?: typeof fetch; owner?: string; now?: () => Date; pause?: (ms: number) => Promise<void> } = {}
) {
  const fetcher = options.fetcher ?? fetch;
  const owner = options.owner ?? randomUUID();
  const now = options.now ?? (() => new Date());
  await ensureSyncIndexes(collections.emails, collections.events);
  await collections.locks.createIndex({ key: 1 }, { unique: true });
  const current = now();
  let lock;
  try {
    lock = await collections.locks.findOneAndUpdate(
      { key: taskKey, $or: [{ lease_until: { $lte: current } }, { owner }] },
      { $set: { owner, lease_until: new Date(current.getTime() + leaseMs) }, $setOnInsert: { key: taskKey } },
      { upsert: true, returnDocument: "after" }
    );
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) return { status: "locked" as const, processed: 0 };
    throw error;
  }
  if (!lock) return { status: "locked" as const, processed: 0 };

  const setState = async (value: Document) => {
    await collections.state.updateOne({ _id: "gmail" }, { $set: value });
  };
  const release = async () => {
    await collections.locks.updateOne({ key: taskKey, owner }, { $set: { lease_until: new Date(0) } });
  };
  const renewLease = async () => {
    const result = await collections.locks.updateOne(
      { key: taskKey, owner, lease_until: { $gt: now() } },
      { $set: { lease_until: new Date(now().getTime() + leaseMs) } }
    );
    if (result.matchedCount !== 1) throw new GmailSyncError("Gmail sync lease lost");
  };

  try {
    const state = await collections.state.findOne({ _id: "gmail" });
    if (!state?.connection) throw new GmailSyncError("Gmail is not connected");
    const access = await getValidAccessToken(collections.state, state, fetcher);
    const profile = await gmailRequest<{ historyId?: string }>(access, "profile", {}, fetcher);
    if (!profile.historyId) throw new GmailSyncError("Gmail profile did not include a history ID");
    if (!state.sync?.historyId) {
      const at = now();
      await setState({
        "sync.historyId": profile.historyId,
        "sync.lastSyncedAt": at,
        "sync.lastAttemptedAt": at,
        "sync.status": "ready",
        "sync.error": null,
      });
      await release();
      return { status: "initialized" as const, processed: 0, historyId: profile.historyId };
    }
    let result: { historyId: string; processed: number };
    try {
      result = await syncHistory(access, state.sync.historyId, collections.emails, collections.events, renewLease, fetcher);
    } catch (error) {
      if (!(error instanceof GmailSyncError) || error.status !== 404) throw error;
      const at = now();
      await setState({
        "sync.status": "history_expired",
        "sync.error": "Gmail history expired; automatic recovery requires review to avoid missing events.",
        "sync.lastAttemptedAt": at,
      });
      await release();
      return { status: "history_expired" as const, processed: 0 };
    }
    const completedAt = now();
    await setState({
      "sync.historyId": result.historyId,
      "sync.lastSyncedAt": completedAt,
      "sync.lastAttemptedAt": completedAt,
      "sync.status": "ready",
      "sync.error": null,
      "sync.lastMessageCount": result.processed,
    });
    await release();
    return { status: "ready" as const, processed: result.processed, historyId: result.historyId };
  } catch (error) {
    const safeError = error instanceof GmailSyncError
      ? error.status ? `Gmail HTTP ${error.status}` : error.message
      : error instanceof Error ? error.name : "UnknownError";
    await setState({ "sync.status": "error", "sync.error": safeError, "sync.lastAttemptedAt": now() });
    await release();
    throw error;
  }
}

export async function gmailSyncStatus(collection: Collection<GmailAuthDocument>) {
  const state = await collection.findOne({ _id: "gmail" }, {
    projection: {
      "connection.account": 1,
      "sync.historyId": 1,
      "sync.lastSyncedAt": 1,
      "sync.lastAttemptedAt": 1,
      "sync.status": 1,
      "sync.error": 1,
      "sync.lastMessageCount": 1,
    },
  });
  return {
    connected: !!state?.connection,
    status: state?.sync?.status ?? "not_started",
    lastSyncedAt: state?.sync?.lastSyncedAt ?? null,
    lastAttemptedAt: state?.sync?.lastAttemptedAt ?? null,
    lastMessageCount: state?.sync?.lastMessageCount ?? 0,
    error: state?.sync?.error ?? null,
  };
}
