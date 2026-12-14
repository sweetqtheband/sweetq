import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { test } from "node:test";
import { MongoClient, ObjectId, type Collection, type Document } from "mongodb";
import type { EmailRecord } from "../app/services/api/email/lifecycle";
import { getTrackedLink, recordOpen } from "../app/services/api/email/tracking";
import { EmailListInput, getTrackedLinks, listEmails } from "../app/services/api/email/queries";

const mongoUri = process.env.EMAIL_TEST_MONGO_URI;

test("open and click endpoints record, bucketed events and preserve redirects after revocation", { skip: !mongoUri }, async () => {
  const client = new MongoClient(mongoUri!);
  const db = client.db(`email_tracking_${randomUUID().replaceAll("-", "")}`);
  const emails = db.collection<EmailRecord>("emails");
  const events = db.collection<Document>("emailEvents");
  const openToken = randomBytes(32).toString("base64url");
  const clickToken = randomBytes(32).toString("base64url");
  const emailId = new ObjectId();
  const start = new Date("2026-01-01T10:00:00.000Z");
  const target = "https://sweetq.es/music";
  try {
    await emails.insertOne({
      _id: emailId,
      idempotencyKey: "tracking-test",
      fingerprint: "a".repeat(64),
      from: "hola@sweetq.es",
      to: ["listener@example.org"],
      cc: [],
      bcc: [],
      subject: "Music",
      source: "mcp",
      sendStatus: "sent",
      deliveryStatus: "unknown",
      preparedAt: start,
      updatedAt: start,
      createdAt: start,
      trackingEnabled: true,
      openTrackingEnabled: true,
      clickTrackingEnabled: true,
      trackingReady: true,
      trackingRevoked: false,
      openToken,
      trackingLinks: [{ token: clickToken, url: target }],
      openCount: 0,
      clickCount: 0,
    });

    assert.equal(await recordOpen(emails, events, openToken, start), true);
    assert.equal(await recordOpen(emails, events, openToken, new Date(start.getTime() + 1000)), true);
    assert.equal((await emails.findOne({ _id: emailId }))?.openCount, 1);
    assert.equal(await events.countDocuments({ emailId, type: "open" }), 1);

    assert.equal((await getTrackedLink(emails, clickToken, events, start))?.href, target);
    assert.equal((await getTrackedLink(emails, clickToken, events, new Date(start.getTime() + 1000)))?.href, target);
    assert.equal((await emails.findOne({ _id: emailId }))?.clickCount, 1);
    assert.equal(await events.countDocuments({ emailId, type: "click" }), 1);
    assert.deepEqual(await getTrackedLinks(emails, events, emailId.toHexString()), [
      { url: target, clicks: 1, lastClickedAt: start },
    ]);
    assert.equal((await listEmails(emails, EmailListInput.parse({ tracked: true }))).items.length, 1);

    await emails.updateOne({ _id: emailId }, { $set: { trackingRevoked: true } });
    assert.equal((await getTrackedLink(emails, clickToken, events, new Date(start.getTime() + 6 * 60 * 1000)))?.href, target);
    assert.equal(await events.countDocuments({ emailId, type: "click" }), 1);
    assert.equal(await recordOpen(emails, events, openToken, new Date(start.getTime() + 6 * 60 * 1000)), false);
    assert.equal(await recordOpen(emails, events, randomBytes(32).toString("base64url"), start), false);
  } finally {
    await db.dropDatabase();
    await client.close();
  }
});
