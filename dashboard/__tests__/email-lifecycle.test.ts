import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { MongoClient } from "mongodb";
import {
  confirmSent,
  registerPrepared,
  reportSendFailure,
  type EmailRecord,
} from "../app/services/api/email/lifecycle";

const uri = process.env.EMAIL_TEST_MONGO_URI;

test(
  "email lifecycle is idempotent and safe under concurrent confirmations",
  { skip: !uri },
  async () => {
    const client = new MongoClient(uri!);
    const db = client.db(`email_lifecycle_${randomUUID().replaceAll("-", "")}`);
    const collection = db.collection<EmailRecord>("emails");
    const input = {
      idempotencyKey: "test-key",
      fingerprint: "a".repeat(64),
      to: ["listener@example.org"],
      cc: [],
      bcc: [],
      subject: "Hello",
    };
    try {
      const records = await Promise.all(
        Array.from({ length: 12 }, () => registerPrepared(collection, input))
      );
      assert.equal(new Set(records.map((record) => String(record._id))).size, 1);
      assert.equal(await collection.countDocuments(), 1);
      assert.equal(records[0].sendStatus, "prepared");
      assert.equal(records[0].deliveryStatus, "unknown");
      await assert.rejects(
        registerPrepared(collection, { ...input, subject: "Changed" }),
        /Idempotency/
      );
      await assert.rejects(
        registerPrepared(collection, { ...input, to: ["other@example.org"] }),
        /Idempotency/
      );
      await assert.rejects(
        registerPrepared(collection, { ...input, fingerprint: "b".repeat(64) }),
        /Idempotency/
      );
      await assert.rejects(
        registerPrepared(collection, { ...input, idempotencyKey: "invalid", to: ["not-an-email"] })
      );

      const emailId = String(records[0]._id);
      assert.equal(
        (await reportSendFailure(collection, { emailId, status: "unknown" })).sendStatus,
        "unknown"
      );
      const confirmation = {
        emailId,
        gmailMessageId: "gmail-message-1",
        gmailThreadId: "thread-1",
      };
      const results = await Promise.all(
        Array.from({ length: 12 }, () => confirmSent(collection, confirmation))
      );
      assert.ok(results.every((record) => record.sendStatus === "sent"));
      assert.equal(new Set(results.map((record) => record.confirmedAt?.getTime())).size, 1);
      assert.equal(results[0].deliveryStatus, "unknown");
      await assert.rejects(
        confirmSent(collection, { ...confirmation, gmailMessageId: "other" }),
        /cannot be confirmed/
      );
      await assert.rejects(
        reportSendFailure(collection, { emailId, status: "failed" }),
        /confirmed/
      );
      await assert.rejects(
        reportSendFailure(collection, { emailId: "invalid", status: "unknown" })
      );

      const second = await registerPrepared(collection, { ...input, idempotencyKey: "second" });
      await assert.rejects(
        confirmSent(collection, { ...confirmation, emailId: String(second._id) })
      );
      assert.equal((await collection.findOne({ _id: second._id }))?.sendStatus, "prepared");

      const threaded = await registerPrepared(collection, {
        ...input,
        idempotencyKey: "threaded",
        gmailThreadId: "original-thread",
      });
      await assert.rejects(
        confirmSent(collection, {
          emailId: String(threaded._id),
          gmailMessageId: "gmail-message-2",
          gmailThreadId: "wrong-thread",
        }),
        /cannot be confirmed/
      );
      assert.equal(
        (
          await confirmSent(collection, {
            emailId: String(threaded._id),
            gmailMessageId: "gmail-message-2",
            gmailThreadId: "original-thread",
          })
        ).sendStatus,
        "sent"
      );
    } finally {
      await db.dropDatabase();
      await client.close();
    }
  }
);
