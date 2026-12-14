import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { NextRequest } from "next/server";

test("short-link administration rejects unauthenticated requests", { skip: !process.env.EMAIL_TEST_MONGO_URI }, async (t) => {
  process.env.NODE_ENV = "development";
  delete process.env.DB_PROD;
  process.env.MONGODB_URI_DEV = process.env.EMAIL_TEST_MONGO_URI;
  process.env.MONGODB_DATABASE = `short_link_admin_${randomUUID().replaceAll("-", "")}`;
  process.env.NEXT_PUBLIC_AWS_REGION = "eu-west-1";
  process.env.EMAIL_TRACKING_BASE_URL = "https://tracking.example.org";
  const { authSvc } = await import("../app/services/api/auth");
  const { GET, PATCH, POST, DELETE } = await import("../app/(pages)/api/short-links/admin/route");
  const { GET: redirect } = await import("../app/(pages)/s/[slug]/route");
  const { getDb } = await import("../app/services/api/_db");
  const { userSvc } = await import("../app/services/api/user");
  const { accessTokenSvc, adminTokenSvc } = await import("../app/services/api/token");
  const { USER_PROFILES } = await import("../app/constants");
  try {
    await Promise.all([userSvc.model, accessTokenSvc.tokenModel, adminTokenSvc.tokenModel]);
    const authenticated = t.mock.method(authSvc, "isAuth", async () => false);
    for (const [method, handler] of [["GET", GET], ["POST", POST], ["PATCH", PATCH], ["DELETE", DELETE]] as const) {
      const result = await handler(new NextRequest("https://example.test/api/short-links/admin", { method }));
      assert.equal(result.status, 403, method);
    }
    authenticated.mock.mockImplementation(async () => true);
    t.mock.method(authSvc, "getTokenByAuth", async () => ({ _uid: "0123456789abcdef01234567" }));
    t.mock.method(userSvc, "getById", async () => ({}));
    const profile = t.mock.method(userSvc, "parseUser", async () => ({ profile: "not_admin" }));
    assert.equal((await GET(new NextRequest("https://example.test/api/short-links/admin"))).status, 403);
    profile.mock.mockImplementation(async () => ({ profile: USER_PROFILES.ADMIN }));
    const invalid = await POST(new NextRequest("https://example.test/api/short-links/admin", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: "not-a-url" }),
    }));
    assert.equal(invalid.status, 400);
    assert.equal((await invalid.json()).error, "invalidInput");
    const created = await POST(new NextRequest("https://example.test/api/short-links/admin", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: "https://example.org/music", slug: "music" }),
    }));
    assert.equal(created.status, 200);
    const link = await created.json();
    assert.equal(link.shortUrl, "https://tracking.example.org/s/music");
    const visit = await redirect(new Request(link.shortUrl), { params: Promise.resolve({ slug: link.slug }) });
    assert.equal(visit.status, 302);
    assert.equal(visit.headers.get("location"), "https://example.org/music");
    const invalidSlug = await redirect(new Request("https://tracking.example.org/s/invalid"), { params: Promise.resolve({ slug: "bad/slug" }) });
    assert.equal(invalidSlug.status, 404);
    const duplicate = await POST(new NextRequest("https://example.test/api/short-links/admin", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: "https://example.org/other", slug: "music" }),
    }));
    assert.equal((await duplicate.json()).error, "slugTaken");
    const updated = await PATCH(new NextRequest("https://example.test/api/short-links/admin", {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slug: link.slug, active: false }),
    }));
    assert.equal(updated.status, 200);
    assert.equal((await updated.json()).active, false);
    const listed = await GET(new NextRequest("https://example.test/api/short-links/admin"));
    assert.equal((await listed.json()).items.length, 1);
    const deleted = await DELETE(new NextRequest("https://example.test/api/short-links/admin", {
      method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ slug: link.slug }),
    }));
    assert.equal((await deleted.json()).deleted, true);
    assert.equal((await redirect(new Request(link.shortUrl), { params: Promise.resolve({ slug: link.slug }) })).status, 404);
    assert.equal((await (await GET(new NextRequest("https://example.test/api/short-links/admin"))).json()).items.length, 0);
  } finally {
    const db = await getDb();
    await db.dropDatabase();
    await db.client.close();
  }
});
