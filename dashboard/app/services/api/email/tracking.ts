import { createHash } from "node:crypto";
import { MongoServerError, type Collection, type Document } from "mongodb";
import type { EmailRecord } from "./lifecycle";

const eventWindowMs = 5 * 60 * 1000;

function eventBucket(at: Date) {
  return Math.floor(at.getTime() / eventWindowMs);
}

async function insertTrackingEvent(events: Collection<Document>, value: Document) {
  try {
    const result = await events.updateOne(
      { idempotencyKey: value.idempotencyKey },
      { $setOnInsert: value },
      { upsert: true }
    );
    return result.upsertedCount === 1;
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) return false;
    throw error;
  }
}

export async function recordOpen(
  emails: Collection<EmailRecord>,
  events: Collection<Document>,
  token: string,
  at = new Date()
) {
  const email = await emails.findOne({
    openToken: token,
    sendStatus: "sent",
    openTrackingEnabled: true,
    trackingRevoked: { $ne: true },
  });
  if (!email) return false;
  await events.createIndex(
    { idempotencyKey: 1 },
    { unique: true, partialFilterExpression: { idempotencyKey: { $type: "string" } } }
  );
  const inserted = await insertTrackingEvent(events, {
    idempotencyKey: `open:${email._id.toHexString()}:${eventBucket(at)}`,
    emailId: email._id,
    type: "open",
    occurredAt: at,
    reliability: "low",
    source: "tracking",
  });
  if (inserted) {
    await emails.updateOne(
      { _id: email._id, trackingRevoked: { $ne: true } },
      {
        $min: { firstOpenedAt: at },
        $max: { lastOpenedAt: at },
        $inc: { openCount: 1 },
      }
    );
  }
  return true;
}

export async function getTrackedLink(
  emails: Collection<EmailRecord>,
  token: string,
  events: Collection<Document>,
  at = new Date()
) {
  const email = await emails.findOne({
    trackingLinks: { $elemMatch: { token } },
    sendStatus: "sent",
  });
  const link = email?.trackingLinks?.find((item) => item.token === token);
  if (!email || !link) return null;

  let destination: URL;
  try {
    destination = new URL(link.url);
  } catch {
    throw new Error("Stored tracking URL is invalid");
  }
  if (
    !["http:", "https:"].includes(destination.protocol) ||
    destination.username ||
    destination.password ||
    destination.search ||
    destination.hash
  ) {
    throw new Error("Stored tracking URL is not allowed");
  }

  if (email.clickTrackingEnabled && !email.trackingRevoked) {
    await events.createIndex(
      { idempotencyKey: 1 },
      { unique: true, partialFilterExpression: { idempotencyKey: { $type: "string" } } }
    );
    const linkId = createHash("sha256").update(token).digest("hex").slice(0, 24);
    const inserted = await insertTrackingEvent(events, {
      idempotencyKey: `click:${email._id.toHexString()}:${linkId}:${eventBucket(at)}`,
      emailId: email._id,
      type: "click",
      occurredAt: at,
      reliability: "low",
      source: "tracking",
      linkId,
    });
    if (inserted) {
      await emails.updateOne(
        { _id: email._id, trackingRevoked: { $ne: true } },
        {
          $min: { firstClickedAt: at },
          $max: { lastClickedAt: at },
          $inc: { clickCount: 1 },
        }
      );
    }
  }
  return destination;
}
