import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { MongoClient, type Document } from "mongodb";
import type { EmailRecord } from "../app/services/api/email/lifecycle";
import {
  prepareEmail,
  reportEmailSendFailure,
  EmailPrepareInput,
} from "../app/services/api/email/workflow";

const mongoUri = process.env.EMAIL_TEST_MONGO_URI;
const recipient = "listener@example.org";
const input = {
  idempotencyKey: "email-workflow-test",
  to: [recipient],
  subject: "A Sweet Q update",
  html: '<p>Hello <a href="https://sweetq.es/music">music</a></p><p>Sweet Q</p>',
  tracking: { opens: true, clicks: true, links: ["https://sweetq.es/music"] },
  sendAuthorized: true as const,
};

async function withEmailDatabase(run: (db: ReturnType<MongoClient["db"]>) => Promise<void>) {
  const client = new MongoClient(mongoUri!);
  const db = client.db(`email_workflow_${randomUUID().replaceAll("-", "")}`);
  const previousTrackingUrl = process.env.EMAIL_TRACKING_BASE_URL;
  process.env.EMAIL_TRACKING_BASE_URL = "https://tracking.example.org";
  try {
    await run(db);
  } finally {
    if (previousTrackingUrl === undefined) delete process.env.EMAIL_TRACKING_BASE_URL;
    else process.env.EMAIL_TRACKING_BASE_URL = previousTrackingUrl;
    await db.dropDatabase();
    await client.close();
  }
}

test(
    "preparation is idempotent and stores selected tracking links",
    { skip: !mongoUri },
    async () => withEmailDatabase(async (db) => {
      const emails = db.collection<EmailRecord>("emails");
      const events = db.collection<Document>("emailEvents");
      const prepared = await prepareEmail({ emails, events }, input);
      const duplicate = await prepareEmail({ emails, events }, input);
      assert.equal(prepared.emailId, duplicate.emailId);
      assert.equal(prepared.html, duplicate.html);
      assert.equal(prepared.sendStatus, "prepared");
      assert.match(prepared.html, /Sweet Q/);
      assert.equal((prepared.html.match(/Sweet Q/g) ?? []).length, 1);
      const record = await emails.findOne({ idempotencyKey: input.idempotencyKey });
      assert.ok(record);
      assert.equal(Object.hasOwn(record, "html"), false);
      assert.equal(Object.hasOwn(record, "text"), false);
      assert.equal(record.trackingEnabled, true);
      assert.equal(Boolean(record.openToken), true);
      assert.equal(record.trackingLinks?.length ?? 0, 1);
      assert.equal(await events.countDocuments({ type: "prepared" }), 1);
      assert.equal(prepared.tracking.opens, true);
      assert.equal(prepared.tracking.clicks, true);

        await reportEmailSendFailure({ emails, events }, {
          emailId: prepared.emailId,
          status: "unknown",
        });
        await assert.rejects(
          prepareEmail({ emails, events }, input),
          /uncertain/
        );
    })
  );

test("open tracking defaults to enabled and selected links require click tracking", () => {
  const { tracking: _tracking, ...withoutTracking } = input;
  assert.deepEqual(EmailPrepareInput.parse(withoutTracking).tracking, { opens: true, clicks: false, links: [] });
  assert.throws(() => EmailPrepareInput.parse({ ...input, tracking: { opens: true, clicks: true, links: [] } }));
  assert.throws(() => EmailPrepareInput.parse({ ...input, tracking: { opens: true, clicks: false, links: input.tracking.links } }));
});

test("preparation accepts a complete ChatGPT body without a server-side signature setting", { skip: !mongoUri }, async () => {
  await withEmailDatabase(async (db) => {
    const prepared = await prepareEmail({
      emails: db.collection<EmailRecord>("emails"),
      events: db.collection<Document>("emailEvents"),
    }, { ...input, tracking: { opens: false, clicks: false, links: [] } });
    assert.match(prepared.html, /Sweet Q/);
    assert.equal((prepared.html.match(/Sweet Q/g) ?? []).length, 1);
    assert.equal(prepared.tracking.opens, false);
  });
});

test("invalid selected URLs do not leave a prepared email behind", { skip: !mongoUri }, async () => {
  await withEmailDatabase(async (db) => {
    const emails = db.collection<EmailRecord>("emails");
    const events = db.collection<Document>("emailEvents");
    await assert.rejects(prepareEmail({ emails, events }, {
      ...input,
      tracking: { opens: true, clicks: true, links: ["https://sweetq.es/login"] },
    }), /not allowed/);
    assert.equal(await emails.countDocuments(), 0);
  });
});
