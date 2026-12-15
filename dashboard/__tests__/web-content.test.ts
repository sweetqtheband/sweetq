import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { MongoClient } from "mongodb";
import sharp from "sharp";

process.env.NEXT_PUBLIC_AWS_REGION ||= "eu-west-1";

test("web MCP management preserves drafts, validates references and confirms publication", {
  skip: !process.env.WEB_TEST_MONGO_URI,
}, async () => {
  const { executeWebContentTool } = await import("../app/services/api/web-content");
  const client = new MongoClient(process.env.WEB_TEST_MONGO_URI!);
  const db = client.db(`web_mcp_test_${randomUUID().replaceAll("-", "")}`);
  try {
    await client.connect();
    await db.collection("countries").insertOne({ id: "205", name: { es: "España" } });
    await db.collection("states").insertOne({ id: "10", country_id: "205", name: { es: "Madrid" } });
    await db.collection("cities").insertOne({ id: "11", state_id: "10", name: { es: "Madrid" } });
    const data = {
      date: "2027-06-12", country: 205, state: 10, city: 11,
      title: "Concierto", venue: "Sala", bands: [{ name: "Example Band" }],
    };
    await assert.rejects(executeWebContentTool(db, "web_create_gig", { data: { ...data, date: "2027-02-30" } }));
    await assert.rejects(executeWebContentTool(db, "web_create_gig", { data: { ...data, city: 12 } }), /belong/);
    await assert.rejects(executeWebContentTool(db, "web_create_gig", {
      data: { ...data, bands: [{ name: "New band" }, { id: "000000000000000000000000" }] },
    }), /not found/);
    assert.equal(await db.collection("bands").countDocuments(), 0);
    await executeWebContentTool(db, "web_create_gig", { data });
    await executeWebContentTool(db, "web_create_gig", { data: { ...data, bands: [{ name: "example band" }] } });
    assert.equal(await db.collection("bands").countDocuments(), 1);
    const gig = await db.collection("gigs").findOne({ title: "Concierto" });
    assert.ok(gig);
    assert.equal(gig.published, false);
    assert.equal(gig.date, "2027-06-12");
    assert.deepEqual(gig.bands, [String((await db.collection("bands").findOne({}))!._id)]);
    const gigId = String(gig._id);
    await assert.rejects(executeWebContentTool(db, "web_set_publication", { entity: "gigs", id: gigId, published: true }));
    await executeWebContentTool(db, "web_set_publication", { entity: "gigs", id: gigId, published: true, confirmed: true });
    await assert.rejects(executeWebContentTool(db, "web_update_gig", { id: gigId, data: { title: "Cambio" } }), /confirmation/);
    await executeWebContentTool(db, "web_update_gig", { id: gigId, data: { title: "Cambio" }, confirmed: true });
    assert.equal((await db.collection("gigs").findOne({ _id: gig._id }))?.date, "2027-06-12");
    await executeWebContentTool(db, "web_update_gig", { id: gigId, data: { map: "https://example.org/map" }, confirmed: true });
    await executeWebContentTool(db, "web_update_gig", { id: gigId, data: { map: null }, confirmed: true });
    assert.equal((await db.collection("gigs").findOne({ _id: gig._id }))?.map, undefined);
    await assert.rejects(executeWebContentTool(db, "web_delete", { entity: "gigs", id: gigId, confirmed: false }));
    await executeWebContentTool(db, "web_delete", { entity: "gigs", id: gigId, confirmed: true });
    assert.equal(await db.collection("gigs").findOne({ _id: gig._id }), null);

    await executeWebContentTool(db, "web_create_news", {
      data: { type: "news", title: { es: "Título", en: "Title" }, text: { es: "Contenido", en: "Body" } },
    });
    const news = await db.collection("news").findOne({});
    assert.ok(news);
    assert.equal(news.published, false);
    const newsId = String(news._id);
    await executeWebContentTool(db, "web_update_news", { id: newsId, data: { title: { es: "Nuevo" } } });
    assert.deepEqual((await db.collection("news").findOne({ _id: news._id }))?.title, { es: "Nuevo", en: "Title" });
    await executeWebContentTool(db, "web_set_publication", {
      entity: "news", id: newsId, published: true, publishAt: "2030-07-12T14:30:00+02:00", confirmed: true,
    });
    assert.equal((await db.collection("news").findOne({ _id: news._id }))?.publishAt.toISOString(), "2030-07-12T12:30:00.000Z");
    await assert.rejects(executeWebContentTool(db, "web_update_news", { id: newsId, data: { type: "video" } }), /confirmation/);

    await executeWebContentTool(db, "web_create_link", { data: { title: { es: "Música" }, url: "https://example.org" } });
    const link = await db.collection("link_page").findOne({});
    assert.ok(link);
    assert.equal(link.published, false);
    const linkId = String(link._id);
    await assert.rejects(executeWebContentTool(db, "web_create_link", {
      data: { title: "Invalid", shortLinkCode: "sabcdefghijklmnop" },
    }), /ya no existe/);
    await executeWebContentTool(db, "web_set_publication", { entity: "links", id: linkId, published: true, confirmed: true });
    await assert.rejects(executeWebContentTool(db, "web_update_link", { id: linkId, data: { url: "https://example.org/new" } }), /confirmation/);
    await executeWebContentTool(db, "web_update_link", { id: linkId, data: { url: "https://example.org/new" }, confirmed: true });
    await db.collection("shortLinks").insertOne({ slug: "sabcdefghijklmnop", url: "https://example.org", active: true });
    await db.collection("shortLinkAliases").insertOne({ slug: "music", target: "sabcdefghijklmnop" });
    await executeWebContentTool(db, "web_create_link", { data: { title: "Music", shortLinkCode: "music" } });
    const aliasLink = await db.collection("link_page").findOne({ shortLinkCode: "sabcdefghijklmnop" });
    assert.ok(aliasLink);
    await executeWebContentTool(db, "web_update_link", {
      id: String(aliasLink._id), data: { shortLinkCode: null, url: "https://example.org/music" },
    });
    assert.equal((await db.collection("link_page").findOne({ _id: aliasLink._id }))?.shortLinkCode, undefined);
    await assert.rejects(executeWebContentTool(db, "web_update_link", {
      id: String(aliasLink._id), data: { url: null },
    }), /URL/);
    const page = await executeWebContentTool(db, "web_list", { entity: "links", limit: 1 }) as {
      items: Array<{ _id: unknown }>; has_more: boolean; next_cursor: string;
    };
    assert.equal(page.has_more, true);
    assert.equal(page.next_cursor, String(page.items[0]._id));
    const next = await executeWebContentTool(db, "web_list", { entity: "links", limit: 1, cursor: page.next_cursor }) as {
      items: Array<{ _id: unknown }>; has_more: boolean;
    };
    assert.equal(next.has_more, false);
    assert.notEqual(String(next.items[0]._id), String(page.items[0]._id));
    await assert.rejects(executeWebContentTool(db, "web_reorder_links", {
      original: [linkId, String(aliasLink._id)], reordered: [String(aliasLink._id), linkId],
    }));
    await executeWebContentTool(db, "web_reorder_links", {
      original: [linkId, String(aliasLink._id)], reordered: [String(aliasLink._id), linkId], confirmed: true,
    });
    assert.equal((await db.collection("link_page").findOne({ _id: aliasLink._id }))?.ordering, 0);
  } finally {
    await db.dropDatabase();
    await client.close();
  }
});

test("image inputs reject private addresses and upload validated images to S3", async () => {
  const { isPublicFileAddress, uploadWebNewsImage } = await import("../app/services/api/web-image");
  for (const address of ["127.0.0.1", "10.0.0.1", "169.254.169.254", "::1", "::ffff:127.0.0.1", "fc00::1"]) {
    assert.equal(isPublicFileAddress(address), false, address);
  }
  assert.equal(isPublicFileAddress("8.8.8.8"), true);
  const bytes = await sharp({ create: { width: 2, height: 2, channels: 3, background: "#ffffff" } }).png().toBuffer();
  let uploaded: { file: File; path: string; onlyIfAbsent?: boolean } | undefined;
  const result = await uploadWebNewsImage({
    file: { download_url: "https://example.org/file", file_id: "file-1", mime_type: "image/png", file_name: "test.png" },
  }, {
    download: async () => bytes,
    upload: async (file: File, path: string, onlyIfAbsent?: boolean) => {
      uploaded = { file, path, onlyIfAbsent };
      return true;
    },
  });
  assert.match(result.image, /^[a-f\d-]+\.webp$/);
  assert.equal(uploaded?.path, "/imgs/news");
  assert.equal(uploaded?.file.name, result.image);
  assert.equal(uploaded?.file.type, "image/webp");
  assert.equal(uploaded?.onlyIfAbsent, true);
  await assert.rejects(uploadWebNewsImage({ file: { download_url: "http://127.0.0.1/file", file_id: "file-1" } }), /HTTPS/);
  await assert.rejects(uploadWebNewsImage({ file: { download_url: "https://example.org/file", file_id: "file-1" } }, {
    download: async () => Buffer.from("not an image"),
  }));
});

test("MCP discovery exposes web tools and ChatGPT file parameters", async () => {
  const previous = process.env.MCP_READ_TOKEN;
  process.env.MCP_READ_TOKEN = "test-web-content-token";
  try {
    const { POST } = await import("../app/(pages)/api/mcp/route");
    const response = await POST(new Request("https://example.test/api/mcp", {
      method: "POST",
      headers: { authorization: "Bearer test-web-content-token", "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", method: "tools/list", id: 1 }),
    }));
    assert.equal(response.status, 200);
    const text = await response.text();
    assert.match(text, /web_create_gig/);
    assert.match(text, /web_create_news/);
    assert.match(text, /web_create_link/);
    assert.match(text, /short_link_delete/);
    assert.match(text, /openai\/fileParams/);
    assert.match(text, /download_url/);
    assert.match(text, /file_id/);
    const data = text.split("\n").find((line) => line.startsWith("data: "));
    assert.ok(data);
    const tools = JSON.parse(data.slice(6)).result.tools as Array<{
      name: string; _meta?: Record<string, unknown>;
    }>;
    for (const name of ["instagram_preview_import", "instagram_start_import", "instagram_start_daily_import"]) {
      assert.deepEqual(tools.find((tool) => tool.name === name)?._meta?.["openai/fileParams"], ["followers", "following"]);
    }
  } finally {
    if (previous === undefined) delete process.env.MCP_READ_TOKEN;
    else process.env.MCP_READ_TOKEN = previous;
  }
});
