import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { MongoClient, ObjectId } from "mongodb";
import { ensureEmailQueryIndexes } from "../app/services/api/email/queries";
import { getTrackedLink, recordOpen } from "../app/services/api/email/tracking";
import type { EmailRecord } from "../app/services/api/email/lifecycle";

const uri = process.env.EMAIL_TEST_MONGO_URI;

test("email MCP queries share authentication, paginate and calculate sent-only rates", { skip: !uri }, async () => {
  process.env.NODE_ENV = "development";
  delete process.env.DB_PROD;
  process.env.MONGODB_URI_DEV = uri;
  process.env.MONGODB_DATABASE = `mcp_email_${randomUUID().replaceAll("-", "")}`;
  process.env.MCP_READ_TOKEN = "email-test-token";
  process.env.NEXT_PUBLIC_AWS_REGION = "eu-west-1";
  const client = new MongoClient(uri!);
  const db = client.db(process.env.MONGODB_DATABASE);
  const route = await import("../app/(pages)/api/mcp/route");
  const { getDb } = await import("../app/services/api/_db");
  const headers = { Authorization: "Bearer email-test-token", "Content-Type": "application/json", Accept: "application/json, text/event-stream" };
  const call = async (name: string, args: object = {}) => {
    const response = await route.POST(new Request("https://example.test/api/mcp", {
      method: "POST", headers,
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
    }));
    assert.equal(response.status, 200);
    const text = await response.text();
    const event = text.split("\n").find((line) => line.startsWith("data: "));
    return JSON.parse(event ? event.slice(6) : text).result;
  };
  const data = async (name: string, args: object = {}) => {
    const result = await call(name, args);
    assert.notEqual(result.isError, true, JSON.stringify(result));
    return JSON.parse(result.content[0].text);
  };
  const emails = db.collection("emails");
  const events = db.collection("emailEvents");
  const first = new ObjectId();
  const second = new ObjectId();
  const bounced = new ObjectId();
  const prepared = new ObjectId();
  const timestamp = new Date("2025-01-02T00:00:00.000Z");
  const common = {
    from: "hola@sweetq.es", to: ["person@example.org"], cc: [], bcc: [],
    subject: "Music", preparedAt: timestamp, deliveryStatus: "unknown",
  };
  try {
    await ensureEmailQueryIndexes(emails, events);
    await emails.insertMany([
      { ...common, _id: first, sendStatus: "sent", openTrackingEnabled: true, clickTrackingEnabled: true, openCount: 3, clickCount: 1, repliedAt: timestamp, fingerprint: "secret", idempotencyKey: "private" },
      { ...common, _id: second, idempotencyKey: "second", sendStatus: "sent", openTrackingEnabled: true, clickTrackingEnabled: false, openCount: 0, autoRepliedAt: timestamp },
      { ...common, _id: bounced, idempotencyKey: "bounced", sendStatus: "sent", deliveryStatus: "hard_bounce", cc: ["other@example.org"] },
      { ...common, _id: prepared, idempotencyKey: "prepared", sendStatus: "prepared", openTrackingEnabled: true, openCount: 9 },
    ]);
    await events.insertMany([
      { emailId: first, type: "open", occurredAt: timestamp, reliability: "unknown", token: "secret-token" },
      { emailId: first, type: "click", occurredAt: timestamp, reliability: "possibly_automated" },
    ]);

    const unauthorized = await route.POST(new Request("https://example.test/api/mcp", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", method: "tools/list", id: 1 }),
    }));
    assert.equal(unauthorized.status, 401);
    const discovery = await route.GET(new Request("https://example.test/api/mcp", { headers }));
    const names = (await discovery.json()).tools.map((tool: { name: string }) => tool.name);
    const listed = await route.POST(new Request("https://example.test/api/mcp", {
      method: "POST", headers,
      body: JSON.stringify({ jsonrpc: "2.0", method: "tools/list", id: 2 }),
    }));
    assert.equal(listed.status, 200);
    const listText = await listed.text();
    for (const name of ["email_list", "email_get", "email_get_events", "email_get_stats", "email_list_pending", "instagram_get_followers"]) {
      assert.ok(names.includes(name), name);
      assert.ok(listText.includes(name), name);
    }

    const one = await data("email_list", { limit: 1 });
    const two = await data("email_list", { limit: 1, cursor: one.next_cursor });
    assert.equal(one.has_more, true);
    assert.notEqual(one.items[0]._id, two.items[0]._id);
    assert.equal((await data("email_list", { recipient: "OTHER@example.org" })).items.length, 1);
    assert.equal((await data("email_list", { subject: ".*" })).items.length, 0);
    assert.equal((await data("email_list", { opened: true, status: "sent" })).items.length, 1);
    assert.equal((await data("email_list", { from: "2025-01-02T00:00:00Z", until: "2025-01-03T00:00:00Z" })).items.length, 4);
    const detail = await data("email_get", { emailId: first.toHexString() });
    assert.equal(detail.subject, "Music");
    assert.equal(detail.fingerprint, undefined);
    assert.equal(detail.idempotencyKey, undefined);
    const event1 = await data("email_get_events", { emailId: first.toHexString(), limit: 1 });
    const event2 = await data("email_get_events", { emailId: first.toHexString(), limit: 1, cursor: event1.next_cursor });
    assert.notEqual(event1.items[0]._id, event2.items[0]._id);
    assert.equal(event1.items[0].token, undefined);
    assert.equal(event2.items[0].token, undefined);
    assert.equal((await data("email_list_pending")).items.length, 1);
    assert.equal((await data("email_list_pending")).items[0]._id, second.toHexString());
    const stats = await data("email_get_stats");
    assert.deepEqual(
      [stats.sent, stats.openTracked, stats.clickTracked, stats.opened, stats.clicked, stats.replied, stats.bounced, stats.openEvents, stats.clickEvents],
      [3, 2, 1, 1, 1, 1, 1, 3, 1]
    );
    assert.equal(stats.openRate, 0.5);
    assert.equal(stats.clickRate, 1);
    assert.equal(stats.replyRate, 1 / 3);
    assert.equal((await data("email_get_stats", { recipient: "none@example.org" })).openRate, null);
    assert.equal((await call("email_list", { cursor: "bad" })).isError, true);
    assert.equal((await call("email_get", { emailId: "invalid" })).isError, true);
    assert.equal((await call("email_get_events", { emailId: new ObjectId().toHexString() })).isError, true);
    assert.equal((await call("email_list", { from: "2025-01-03T00:00:00Z", until: "2025-01-02T00:00:00Z" })).isError, true);

    process.env.EMAIL_TRACKING_BASE_URL = "https://tracking.example.org";
    const preparedEmail = await data("email_prepare", {
      idempotencyKey: "mcp-preparation-test",
      to: ["person@example.org"],
      subject: "Links",
      html: '<a href="https://sweetq.es/music">Music</a>',
      tracking: { clicks: true, links: ["https://sweetq.es/music"] },
      sendAuthorized: true,
    });
    assert.deepEqual(preparedEmail.tracking, { opens: true, clicks: true });
    assert.match(preparedEmail.html, /\/tracking\/open\//);
    assert.match(preparedEmail.html, /\/s\/e[A-Za-z0-9_-]{16}/);
    const stored = await emails.findOne({ _id: new ObjectId(preparedEmail.emailId) });
    assert.equal(stored?.trackingLinks[0].url, "https://sweetq.es/music");
    const trackedEmails = await data("email_list", { tracked: true });
    assert.deepEqual(trackedEmails.items.map((item: { _id: string }) => item._id), [preparedEmail.emailId]);
    await data("email_confirm_sent", { emailId: preparedEmail.emailId, gmailMessageId: "gmail-message", gmailThreadId: "gmail-thread" });
    const trackingEmails = db.collection<EmailRecord>("emails");
    const token = stored!.trackingLinks[0].token;
    await getTrackedLink(trackingEmails, token, events);
    assert.equal((await data("email_revoke_tracking", { emailId: preparedEmail.emailId })).trackingRevoked, true);
    assert.equal(await recordOpen(trackingEmails, events, stored!.openToken), false);
    assert.equal((await getTrackedLink(trackingEmails, token, events))?.href, "https://sweetq.es/music");
    assert.equal(await events.countDocuments({ emailId: stored!._id, type: "click" }), 1);
    const invalid = await call("email_prepare", {
      idempotencyKey: "invalid-link",
      to: ["person@example.org"],
      subject: "Links",
      html: '<a href="https://sweetq.es/login">Login</a>',
      tracking: { clicks: true, links: ["https://sweetq.es/login"] },
      sendAuthorized: true,
    });
    assert.equal(invalid.isError, true);
    assert.match(invalid.content[0].text, /Tracking URL is not allowed/);

    const short = await data("short_link_create", { url: "https://example.org/music?from=chat" });
    const publicRoute = await import("../app/(pages)/s/[slug]/route");
    const redirect = await publicRoute.GET(new Request(short.shortUrl, {
      headers: { referer: "https://example.net/page?private=value", "user-agent": "Mozilla/5.0" },
    }), { params: Promise.resolve({ slug: short.slug }) });
    assert.equal(redirect.status, 302);
    assert.equal(redirect.headers.get("location"), "https://example.org/music?from=chat");
    assert.equal((await data("short_link_get", { slug: short.slug })).clicks, 1);
    assert.equal((await data("short_link_list", {})).items.length, 2);
    await data("short_link_update", { slug: short.slug, active: false });
    assert.equal((await publicRoute.GET(new Request(short.shortUrl), { params: Promise.resolve({ slug: short.slug }) })).status, 404);
  } finally {
    await db.dropDatabase();
    await client.close();
    await (await getDb()).client.close();
  }
});
