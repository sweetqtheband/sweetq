import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { test } from "node:test";
import { MongoClient } from "mongodb";
import {
  beginGmailAuthorization,
  completeGmailAuthorization,
  decryptGmailToken,
  gmailAuthorizationStatus,
  type GmailAuthDocument,
} from "../app/services/api/email/gmail-auth";

const uri = process.env.EMAIL_TEST_MONGO_URI;
const scope = "https://mail.google.com/";
const config = {
  clientId: "test-client",
  clientSecret: "test-secret",
  key: randomBytes(32),
  redirectUri: "https://example.test/api/email/gmail/oauth/callback",
};

test("Gmail authorization uses one-time state and stores only an encrypted verified token", { skip: !uri }, async () => {
  const client = new MongoClient(uri!);
  const db = client.db(`gmail_auth_${randomUUID().replaceAll("-", "")}`);
  const collection = db.collection<GmailAuthDocument>("emailSyncState");
  const stateOf = (url: string) => new URL(url).searchParams.get("state")!;
  try {
    const begun = await beginGmailAuthorization(collection, config);
    const authorization = new URL(begun.authorizationUrl);
    const state = stateOf(begun.authorizationUrl);
    assert.equal(authorization.origin, "https://accounts.google.com");
    assert.equal(authorization.searchParams.get("scope"), scope);
    assert.equal(authorization.searchParams.get("access_type"), "offline");
    assert.equal(authorization.searchParams.get("login_hint"), "sweetqtheband@gmail.com");
    assert.equal(authorization.searchParams.get("code_challenge_method"), "S256");
    assert.equal((await gmailAuthorizationStatus(collection)).pending, true);
    assert.equal((await gmailAuthorizationStatus(collection)).connected, false);
    await assert.rejects(beginGmailAuthorization(collection, config), /pendiente/);
    await assert.rejects(completeGmailAuthorization(collection, randomBytes(32).toString("base64url"), "code", config), /expired or was already used/);

    let exchanges = 0;
    const fetcher: typeof fetch = async (input, options) => {
      if (String(input) === "https://oauth2.googleapis.com/token") {
        exchanges++;
        const body = options?.body as URLSearchParams;
        const verifier = body.get("code_verifier")!;
        assert.equal(createHash("sha256").update(verifier).digest("base64url"), authorization.searchParams.get("code_challenge"));
        assert.equal(body.get("redirect_uri"), config.redirectUri);
        assert.equal(options?.redirect, "error");
        return Response.json({ access_token: "example-access", refresh_token: "example-refresh", scope });
      }
      assert.equal(String(input), "https://gmail.googleapis.com/gmail/v1/users/me/profile");
      assert.equal(new Headers(options?.headers).get("authorization"), "Bearer example-access");
      return Response.json({ emailAddress: "sweetqtheband@gmail.com" });
    };
    const results = await Promise.allSettled([
      completeGmailAuthorization(collection, state, "code", config, fetcher),
      completeGmailAuthorization(collection, state, "code", config, fetcher),
    ]);
    assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
    assert.equal(exchanges, 1);
    const saved = await collection.findOne({ _id: "gmail" });
    assert.ok(saved?.connection);
    assert.equal(saved.pending, undefined);
    assert.equal(JSON.stringify(saved).includes("example-refresh"), false);
    assert.equal(JSON.stringify(saved).includes("example-access"), false);
    assert.equal(decryptGmailToken(saved.connection.token, config.key), "example-refresh");
    assert.throws(() => decryptGmailToken(saved.connection!.token, randomBytes(32)));
    assert.deepEqual(await gmailAuthorizationStatus(collection), {
      connected: true, account: "sweetqtheband@gmail.com", scope,
      connectedAt: saved.connection.connectedAt, pending: false, synchronizationImplemented: false,
    });
    await assert.rejects(completeGmailAuthorization(collection, state, "code", config, fetcher), /expired or was already used/);

    const second = await beginGmailAuthorization(collection, config);
    const wrongAccount: typeof fetch = async (input) =>
      String(input).includes("/token")
        ? Response.json({ access_token: "access", refresh_token: "new-refresh", scope })
        : Response.json({ emailAddress: "other@example.test" });
    await assert.rejects(completeGmailAuthorization(collection, stateOf(second.authorizationUrl), "code", config, wrongAccount), /Unexpected Gmail account/);
    const afterFailure = await collection.findOne({ _id: "gmail" });
    assert.equal(afterFailure?.pending, undefined);
    assert.equal(decryptGmailToken(afterFailure!.connection!.token, config.key), "example-refresh");

    const third = await beginGmailAuthorization(collection, config);
    const wrongScope: typeof fetch = async () => Response.json({
      access_token: "access", refresh_token: "refresh", scope: "https://www.googleapis.com/auth/gmail.readonly",
    });
    await assert.rejects(completeGmailAuthorization(collection, stateOf(third.authorizationUrl), "code", config, wrongScope), /Unexpected Gmail permissions/);
    const fourth = await beginGmailAuthorization(collection, config);
    await assert.rejects(completeGmailAuthorization(collection, stateOf(fourth.authorizationUrl), null, config, fetcher), /denied/);

    const expired = await beginGmailAuthorization(collection, config);
    await collection.updateOne({ _id: "gmail" }, { $set: { "pending.expiresAt": new Date(0) } });
    await assert.rejects(completeGmailAuthorization(collection, stateOf(expired.authorizationUrl), "code", config, fetcher), /expired/);
    await beginGmailAuthorization(collection, config);
  } finally {
    await db.dropDatabase();
    await client.close();
  }
});

test("MCP and public callback use the existing authentication and conceal secrets", { skip: !uri }, async () => {
  process.env.NODE_ENV = "development";
  delete process.env.DB_PROD;
  process.env.MONGODB_URI_DEV = uri;
  process.env.MONGODB_DATABASE = `gmail_mcp_${randomUUID().replaceAll("-", "")}`;
  process.env.MCP_READ_TOKEN = "test-mcp-secret";
  process.env.GMAIL_OAUTH_CLIENT_ID = config.clientId;
  process.env.GMAIL_OAUTH_CLIENT_SECRET = config.clientSecret;
  process.env.GMAIL_OAUTH_ENCRYPTION_KEY = config.key.toString("base64url");
  process.env.MCP_OAUTH_ISSUER = "https://example.test";
  process.env.NEXT_PUBLIC_AWS_REGION = "eu-west-1";
  const originalFetch = globalThis.fetch;
  const client = new MongoClient(uri!);
  const db = client.db(process.env.MONGODB_DATABASE);
  const route = await import("../app/(pages)/api/mcp/route");
  const callback = await import("../app/(pages)/api/email/gmail/oauth/callback/route");
  const { getDb } = await import("../app/services/api/_db");
  const call = async (name: string, token = "test-mcp-secret") => {
    const response = await route.POST(new Request("https://example.test/api/mcp", {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: {} } }),
    }));
    if (response.status !== 200) return { status: response.status };
    const text = await response.text();
    const line = text.split("\n").find((item) => item.startsWith("data: "));
    const result = JSON.parse(line ? line.slice(6) : text).result;
    assert.notEqual(result.isError, true);
    return { status: response.status, payload: JSON.parse(result.content[0].text) };
  };
  try {
    globalThis.fetch = async (input) => {
      if (String(input) === "https://oauth2.googleapis.com/token") {
        return Response.json({ access_token: "example-access", refresh_token: "example-refresh", scope });
      }
      assert.equal(String(input), "https://gmail.googleapis.com/gmail/v1/users/me/profile");
      return Response.json({ emailAddress: "sweetqtheband@gmail.com" });
    };
    assert.equal((await call("email_connect_gmail", "invalid")).status, 401);
    const started = await call("email_connect_gmail");
    const state = new URL(started.payload.authorizationUrl).searchParams.get("state")!;
    const invalid = await callback.GET(new Request("https://example.test/api/email/gmail/oauth/callback?state=bad&code=x"));
    assert.equal(invalid.status, 400);
    const response = await callback.GET(new Request(`https://example.test/api/email/gmail/oauth/callback?${new URLSearchParams({ state, code: "code" })}`));
    assert.equal(response.status, 303);
    assert.equal(response.headers.get("location"), "/api/email/gmail/oauth/complete");
    assert.equal(response.headers.get("cache-control"), "no-store");
    const status = await call("email_get_gmail_status");
    assert.equal(status.payload.connected, true);
    assert.equal(status.payload.synchronizationImplemented, false);
    assert.doesNotMatch(JSON.stringify(status.payload), /example-refresh|example-access|test-secret/);
    const replay = await callback.GET(new Request(`https://example.test/api/email/gmail/oauth/callback?${new URLSearchParams({ state, code: "code" })}`));
    assert.equal(replay.status, 400);
  } finally {
    globalThis.fetch = originalFetch;
    await db.dropDatabase();
    await client.close();
    await (await getDb()).client.close();
  }
});
