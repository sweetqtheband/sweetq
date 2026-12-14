import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { MongoClient, ObjectId } from "mongodb";
import { ensureEmailQueryIndexes } from "../app/services/api/email/queries";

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
      { ...common, _id: second, sendStatus: "sent", openTrackingEnabled: true, clickTrackingEnabled: false, openCount: 0, autoRepliedAt: timestamp },
      { ...common, _id: bounced, sendStatus: "sent", deliveryStatus: "hard_bounce", cc: ["other@example.org"] },
      { ...common, _id: prepared, sendStatus: "prepared", openTrackingEnabled: true, openCount: 9 },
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
  } finally {
    await db.dropDatabase();
    await client.close();
    await (await getDb()).client.close();
  }
});
