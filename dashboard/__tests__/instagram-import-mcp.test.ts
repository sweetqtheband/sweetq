import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { MongoClient } from "mongodb";

process.env.NEXT_PUBLIC_AWS_REGION ||= "eu-west-1";
const uri = process.env.MCP_TEST_MONGO_URI;

test("MCP previews and runs the existing import only after confirmation", { skip: !uri }, async () => {
  process.env.NODE_ENV = "development";
  delete process.env.DB_PROD;
  process.env.MONGODB_URI_DEV = uri;
  process.env.MONGODB_DATABASE = `instagram_import_${randomUUID().replaceAll("-", "")}`;
  const client = new MongoClient(uri!);
  const db = client.db(process.env.MONGODB_DATABASE);
  const { executeInstagramImportTool } = await import("../app/services/api/instagram/import-mcp");
  const { getDb } = await import("../app/services/api/_db");
  const bodies: Record<string, string> = {
    followers: '<a href="https://www.instagram.com/old/">old</a><a href="https://www.instagram.com/new/">new</a><a href="https://www.instagram.com/hidden/">hidden</a>',
    followers2: '<a href="https://www.instagram.com/new/">new</a>',
    following: "<h2>old</h2><h2>new_following</h2>",
  };
  const download = async (url: string) => Buffer.from(bodies[url.split("/").pop()!] ?? "");
  const input = {
    followers: [
      { file_id: "one", download_url: "https://example.test/followers" },
      { file_id: "two", download_url: "https://example.test/followers2" },
    ],
    following: [{ file_id: "three", download_url: "https://example.test/following" }],
  };
  try {
    await client.connect();
    await db.collection("followers").insertMany([
      { username: "old" }, { username: "lost" }, { username: "hidden", extracted: true, deleted: true },
    ]);
    await db.collection("followings").insertMany([{ username: "old" }, { username: "removed" }]);
    const preview = await executeInstagramImportTool(db, "instagram_preview_import", input, download);
    assert.ok("preview_hash" in preview);
    assert.deepEqual({ ...preview, preview_hash: undefined }, {
      preview_hash: undefined, followers_in_files: 3, following_in_files: 2,
      new_followers: 1, new_followings: 1, unfollowed_followers: 1, deleted_followings: 1,
    });
    await assert.rejects(executeInstagramImportTool(db, "instagram_start_import", {
      ...input, preview_hash: preview.preview_hash,
    }, download));
    await db.collection("followings").insertOne({ username: "changed" });
    await assert.rejects(executeInstagramImportTool(db, "instagram_start_import", {
      ...input, preview_hash: preview.preview_hash, confirmed: true,
    }, download), /changed since the preview/);
    await db.collection("followings").deleteOne({ username: "changed" });
    const result = await executeInstagramImportTool(db, "instagram_start_import", {
      ...input, preview_hash: preview.preview_hash, confirmed: true,
    }, download);
    assert.ok("import_id" in result);
    let status = await executeInstagramImportTool(db, "instagram_import_status", { import_id: result.import_id }, download);
    for (let i = 0; i < 100 && status.status === "running"; i++) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      status = await executeInstagramImportTool(db, "instagram_import_status", { import_id: result.import_id }, download);
    }
    assert.equal(status.status, "completed");
    assert.equal((await db.collection("followers").findOne({ username: "lost" }))?.unfollow, true);
    assert.equal((await db.collection("followers").findOne({ username: "hidden" }))?.unfollow, false);
    assert.equal((await db.collection("followers").findOne({ username: "new" }))?.extracted, false);
    assert.equal(await db.collection("followings").findOne({ username: "removed" }), null);
    assert.ok(await db.collection("followings").findOne({ username: "new_following" }));
    await assert.rejects(executeInstagramImportTool(db, "instagram_preview_import", input, async () => Buffer.from("<html>empty</html>")), /empty/);
    process.env.MCP_READ_TOKEN = "instagram-import-test";
    const { POST } = await import("../app/(pages)/api/mcp/route");
    const callBody = JSON.stringify({
      jsonrpc: "2.0", id: 1, method: "tools/call",
      params: { name: "instagram_import_status", arguments: { import_id: result.import_id } },
    });
    const unauthorized = await POST(new Request("https://example.test/api/mcp", {
      method: "POST", headers: { "content-type": "application/json" }, body: callBody,
    }));
    assert.equal(unauthorized.status, 401);
    const response = await POST(new Request("https://example.test/api/mcp", {
      method: "POST",
      headers: { authorization: "Bearer instagram-import-test", "content-type": "application/json" },
      body: callBody,
    }));
    const event = (await response.text()).split("\n").find((line) => line.startsWith("data: "));
    assert.ok(event);
    const mcpResult = JSON.parse(event.slice(6)).result;
    assert.equal(mcpResult.isError, undefined);
    assert.equal(JSON.parse(mcpResult.content[0].text).status, "completed");

    await db.collection("followers").createIndex({ extracted: 1 }, {
      unique: true, partialFilterExpression: { extracted: false },
    });
    bodies.followers += '<a href="https://www.instagram.com/another/">another</a>';
    const failingPreview = await executeInstagramImportTool(db, "instagram_preview_import", input, download);
    assert.ok("preview_hash" in failingPreview);
    const failingImport = await executeInstagramImportTool(db, "instagram_start_import", {
      ...input, preview_hash: failingPreview.preview_hash, confirmed: true,
    }, download);
    assert.ok("import_id" in failingImport);
    let failed = await executeInstagramImportTool(db, "instagram_import_status", { import_id: failingImport.import_id }, download);
    for (let i = 0; i < 100 && failed.status === "running"; i++) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      failed = await executeInstagramImportTool(db, "instagram_import_status", { import_id: failingImport.import_id }, download);
    }
    assert.equal(failed.status, "error");
    assert.match(failed.message ?? "", /partial changes/);
  } finally {
    await db.dropDatabase();
    await client.close();
    await (await getDb()).client.close();
  }
});

test("Instagram HTML parsing rejects incomplete and invalid files", async () => {
  const { parseInstagramImportHtml } = await import("../app/services/api/instagram/import-mcp");
  assert.deepEqual(parseInstagramImportHtml('<a href="https://www.instagram.com/a/">a</a><a href="https://example.org/">ignored</a>', "followers"), ["a"]);
  assert.throws(() => parseInstagramImportHtml('<a href="https://instagram.com/a/">not a username</a>', "followers"), /invalid/);
  assert.throws(() => parseInstagramImportHtml("<h2>Not a user!</h2>", "following"), /invalid/);
  assert.throws(() => parseInstagramImportHtml("<html></html>", "following"), /empty/);
});
