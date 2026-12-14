import assert from "node:assert/strict";
import { createCipheriv, randomBytes, randomUUID } from "node:crypto";
import { test } from "node:test";
import { MongoClient } from "mongodb";
import { classifyInboundMessage, gmailSyncStatus, runGmailSync } from "../app/services/api/email/gmail-sync";
import type { GmailAuthDocument } from "../app/services/api/email/gmail-auth";
import { confirmSent, registerPrepared, type EmailRecord } from "../app/services/api/email/lifecycle";

const message = (
  headers: { name: string; value: string }[],
  options: {
    labelIds?: string[];
    mimeType?: string;
    parts?: Array<{ mimeType: string; body: { data: string } }>;
  } = {}
) => ({
  id: "gmail-message",
  threadId: "gmail-thread",
  internalDate: "1760000000000",
  ...(options.labelIds ? { labelIds: options.labelIds } : {}),
  payload: {
    headers,
    ...(options.mimeType ? { mimeType: options.mimeType } : {}),
    ...(options.parts ? { parts: options.parts } : {}),
  },
});

test("classifies human and automatic replies but ignores sent mail", () => {
  assert.equal(classifyInboundMessage(message([
    { name: "From", value: "Person <person@example.com>" },
    { name: "Subject", value: "Re: Hello" },
  ]))?.kind, "reply");
  assert.equal(classifyInboundMessage(message([
    { name: "From", value: "robot@example.com" },
    { name: "Auto-Submitted", value: "auto-replied" },
  ]))?.kind, "auto_reply");
  assert.equal(classifyInboundMessage(message([
    { name: "From", value: "sweetqtheband@gmail.com" },
  ], { labelIds: ["SENT"] })), null);
});

test("classifies delivery reports only when the report has an SMTP action or status", () => {
  const report = (body: string) => message([], {
    mimeType: "multipart/report",
    parts: [{ mimeType: "message/delivery-status", body: { data: Buffer.from(body).toString("base64url") } }],
  });
  assert.deepEqual(classifyInboundMessage(report([
    "Action: failed",
    "Status: 5.1.1",
    "Final-Recipient: rfc822; missing@example.com",
  ].join("\r\n"))), {
    kind: "hard_bounce",
    recipients: ["missing@example.com"],
    occurredAt: new Date(1760000000000),
  });
  assert.equal(classifyInboundMessage(report("Action: failed\r\nStatus: 4.2.2"))?.kind, "soft_bounce");
  assert.equal(classifyInboundMessage(report("Action: delayed\r\nStatus: 4.2.2"))?.kind, "delivery_delayed");
  assert.equal(classifyInboundMessage(report("Final-Recipient: rfc822; missing@example.com")), null);
});

const mongoUri = process.env.EMAIL_TEST_MONGO_URI;

test("syncs a reply from Gmail history after establishing its initial cursor", { skip: !mongoUri }, async () => {
  const key = randomBytes(32);
  const encryptedKey = key.toString("base64url");
  const refreshToken = "test-refresh-token";
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from("sweetq:gmail-oauth:v1"));
  const ciphertext = Buffer.concat([cipher.update(refreshToken), cipher.final()]);
  const client = new MongoClient(mongoUri!);
  const db = client.db(`gmail_sync_${randomUUID().replaceAll("-", "")}`);
  const state = db.collection<GmailAuthDocument>("emailSyncState");
  const emails = db.collection<EmailRecord>("emails");
  const events = db.collection("emailEvents");
  const locks = db.collection("scheduled_tasks");
  const originalEnvironment = {
    GMAIL_OAUTH_CLIENT_ID: process.env.GMAIL_OAUTH_CLIENT_ID,
    GMAIL_OAUTH_CLIENT_SECRET: process.env.GMAIL_OAUTH_CLIENT_SECRET,
    GMAIL_OAUTH_ENCRYPTION_KEY: process.env.GMAIL_OAUTH_ENCRYPTION_KEY,
    MCP_OAUTH_ISSUER: process.env.MCP_OAUTH_ISSUER,
  };
  Object.assign(process.env, {
    GMAIL_OAUTH_CLIENT_ID: "test-client",
    GMAIL_OAUTH_CLIENT_SECRET: "test-secret",
    GMAIL_OAUTH_ENCRYPTION_KEY: encryptedKey,
    MCP_OAUTH_ISSUER: "https://example.test",
  });
  try {
    await state.insertOne({
      _id: "gmail",
      connection: {
        token: {
          iv: iv.toString("base64url"),
          tag: cipher.getAuthTag().toString("base64url"),
          ciphertext: ciphertext.toString("base64url"),
        },
        account: "sweetqtheband@gmail.com",
        scope: "https://mail.google.com/",
        connectedAt: new Date(),
      },
    });
    const prepared = await registerPrepared(emails, {
      idempotencyKey: "test-sync",
      fingerprint: "a".repeat(64),
      to: ["person@example.com"],
      cc: [],
      bcc: [],
      subject: "Hello",
    });
    await confirmSent(emails, {
      emailId: String(prepared._id),
      gmailMessageId: "sent-message",
      gmailThreadId: "thread-1",
    });

    const mockFetch: typeof fetch = async (input) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
      if (url.hostname === "oauth2.googleapis.com") {
        return Response.json({ access_token: "access-token", expires_in: 3600 });
      }
      if (url.pathname.endsWith("/profile")) return Response.json({ historyId: "100" });
      if (url.pathname.endsWith("/history")) {
        return Response.json({
          history: [{ messagesAdded: [{ message: { id: "reply-message" } }] }],
          historyId: "101",
        });
      }
      if (url.pathname.endsWith("/messages/reply-message")) {
        return Response.json({
          id: "reply-message",
          threadId: "thread-1",
          internalDate: String(Date.now()),
          payload: { headers: [{ name: "From", value: "Person <person@example.com>" }] },
        });
      }
      throw new Error(`Unexpected mocked Gmail request: ${url.pathname}`);
    };

    assert.equal((await runGmailSync({ state, emails, events, locks }, { fetcher: mockFetch })).status, "initialized");
    const result = await runGmailSync({ state, emails, events, locks }, { fetcher: mockFetch });
    assert.equal(result.status, "ready");
    assert.equal(result.processed, 1);
    assert.ok((await emails.findOne({ _id: prepared._id }))?.repliedAt);
    assert.equal(await events.countDocuments({ sourceMessageId: "reply-message", type: "reply" }), 1);
    assert.equal((await gmailSyncStatus(state)).connected, true);
  } finally {
    for (const [name, value] of Object.entries(originalEnvironment)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    await db.dropDatabase();
    await client.close();
  }
});
