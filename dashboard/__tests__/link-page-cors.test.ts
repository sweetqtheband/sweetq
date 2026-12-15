import assert from "node:assert/strict";
import { test } from "node:test";
import { NextRequest } from "next/server";

test("content API preflights permit configured origins and reject others", async (t) => {
  process.env.ALLOWED_ORIGINS = "https://allowed.example";
  process.env.NEXT_PUBLIC_AWS_REGION = "eu-west-1";
  const routes = await Promise.all([
    import("../app/(pages)/api/config/route"),
    import("../app/(pages)/api/config/[id]/route"),
    import("../app/(pages)/api/documents/route"),
    import("../app/(pages)/api/documents/[id]/route"),
    import("../app/(pages)/api/link-page/route"),
    import("../app/(pages)/api/link-page/[id]/route"),
    import("../app/(pages)/api/link-page/order/route"),
    import("../app/(pages)/api/news/route"),
    import("../app/(pages)/api/news/[id]/route"),
    import("../app/(pages)/api/routes/route"),
    import("../app/(pages)/api/routes/[id]/route"),
    import("../app/(pages)/api/routes/[id]/routes/route"),
    import("../app/(pages)/api/social-networks/route"),
    import("../app/(pages)/api/social-networks/[id]/route"),
    import("../app/(pages)/api/videos/route"),
    import("../app/(pages)/api/videos/[id]/route"),
  ]);
  const request = (origin: string) => new NextRequest("https://api.example/api/link-page/123", {
    method: "OPTIONS",
    headers: { origin, "access-control-request-method": "DELETE" },
  });

  t.mock.method(console, "log", () => {});
  for (const route of routes) {
    const allowed = await route.OPTIONS(request("https://allowed.example"));
    assert.equal(allowed.status, 200);
    assert.equal(allowed.headers.get("access-control-allow-origin"), "https://allowed.example");
    assert.match(allowed.headers.get("access-control-allow-methods")!, /\bDELETE\b/);
    const rejected = await route.OPTIONS(request("https://untrusted.example"));
    assert.equal(rejected.status, 403);
    assert.equal(rejected.headers.get("access-control-allow-origin"), null);
  }
});

test("modified write endpoints reject unapproved origins", async (t) => {
  t.mock.method(console, "log", () => {});
  const config = await import("../app/(pages)/api/config/route");
  const configItem = await import("../app/(pages)/api/config/[id]/route");
  const newsItem = await import("../app/(pages)/api/news/[id]/route");
  const request = (method: string) => new NextRequest("https://api.example/api/items/123", {
    method,
    headers: { origin: "https://untrusted.example" },
  });
  const params = { params: Promise.resolve({ id: "123" }) };
  for (const response of [
    await config.POST(request("POST")),
    await configItem.DELETE(request("DELETE"), params),
    await newsItem.DELETE(request("DELETE"), params),
  ]) {
    assert.equal(response.status, 403);
    assert.equal(response.headers.get("access-control-allow-origin"), null);
  }

  const form = new FormData();
  form.set("pressKitDocument", "invalid");
  const invalid = await config.POST(new NextRequest("https://api.example/api/config", {
    method: "POST",
    headers: { origin: "https://allowed.example" },
    body: form,
  }));
  assert.equal(invalid.status, 400);
  assert.equal(invalid.headers.get("access-control-allow-origin"), "https://allowed.example");
});
