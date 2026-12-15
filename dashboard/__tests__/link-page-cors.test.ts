import assert from "node:assert/strict";
import { test } from "node:test";
import { NextRequest } from "next/server";

test("Links preflight permits configured origins and rejects others", async (t) => {
  process.env.ALLOWED_ORIGINS = "https://allowed.example";
  process.env.NEXT_PUBLIC_AWS_REGION = "eu-west-1";
  const { OPTIONS } = await import("../app/(pages)/api/link-page/[id]/route");
  const request = (origin: string) => new NextRequest("https://api.example/api/link-page/123", {
    method: "OPTIONS",
    headers: { origin, "access-control-request-method": "DELETE" },
  });

  const allowed = await OPTIONS(request("https://allowed.example"));
  assert.equal(allowed.status, 200);
  assert.equal(allowed.headers.get("access-control-allow-origin"), "https://allowed.example");
  assert.match(allowed.headers.get("access-control-allow-methods")!, /\bDELETE\b/);

  t.mock.method(console, "log", () => {});
  const rejected = await OPTIONS(request("https://untrusted.example"));
  assert.equal(rejected.status, 403);
  assert.equal(rejected.headers.get("access-control-allow-origin"), null);
});
