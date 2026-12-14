import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { MongoClient } from "mongodb";
import {
  createShortLink, deleteShortLink, getShortLinkStats, listShortLinks, resolveShortLink, shortLinkBaseUrl, shortLinkCollections, updateShortLink,
} from "../app/services/api/short-links";
import { confirmEmailSent, prepareEmail, revokeEmailTracking } from "../app/services/api/email/workflow";
import { createDocumentShortLink, deleteDocumentShortLink, documentSlug, getDocumentShortLink, renameDocumentShortLink } from "../app/services/api/document-short-links";

const uri = process.env.EMAIL_TEST_MONGO_URI;

test("document identifiers are generated from the document name", () => {
  assert.equal(documentSlug("Rider Exteriores"), "sweetq-rider-exteriores");
  assert.equal(documentSlug("Dóssier"), "sweetq-dossier");
  assert.equal(documentSlug("!!!"), "sweetq-documento");
  assert.ok(documentSlug("a".repeat(100)).length <= 64);
});

test("document links follow replacement files and retain statistics until the document is deleted", { skip: !uri }, async () => {
  const bucket = process.env.NEXT_PUBLIC_AWS_BUCKET_NAME;
  const region = process.env.NEXT_PUBLIC_AWS_REGION;
  process.env.NEXT_PUBLIC_AWS_BUCKET_NAME = "example-test";
  process.env.NEXT_PUBLIC_AWS_REGION = "eu-west-1";
  try {
    await withDatabase(async (c, db) => {
      const first = await createDocumentShortLink(db, "Dossier", "first.pdf");
      assert.equal(first.slug, "sweetq-dossier");
      await c.documents.insertOne({ shortLinkCode: first.code, name: "Dossier", file: "first.pdf" });
      assert.equal((await resolveShortLink(c, first.slug, new Headers()))?.pathname, "//documents/first.pdf");
      const second = await createDocumentShortLink(db, "Dossier", "second.pdf");
      assert.equal(second.slug, "sweetq-dossier-2");
      await assert.rejects(createDocumentShortLink(db, "Other", "other.pdf", first.slug), /slugTaken/);
      await c.documents.updateOne({ shortLinkCode: first.code }, { $set: { file: "Dóssier #1?.pdf" } });
      assert.equal((await resolveShortLink(c, first.slug, new Headers()))?.pathname, "//documents/D%C3%B3ssier%20%231%3F.pdf");
      assert.equal((await listShortLinks(c, {})).items.find((item) => item.slug === first.slug)?.url.endsWith("/documents/D%C3%B3ssier%20%231%3F.pdf"), true);
      await assert.rejects(updateShortLink(c, { slug: first.slug, url: "https://example.org/other" }), /managed from Documents/);
      await assert.rejects(deleteShortLink(c, first.slug), /deleted from Documents/);
      await renameDocumentShortLink(db, first.code, "sweetq-dossier-nuevo");
      assert.equal((await getDocumentShortLink(db, first.code))?.slug, "sweetq-dossier-nuevo");
      assert.equal((await getShortLinkStats(c, "sweetq-dossier-nuevo")).clicks, 2);
      await c.documents.deleteOne({ shortLinkCode: first.code });
      await deleteDocumentShortLink(db, first.code);
      assert.equal(await resolveShortLink(c, "sweetq-dossier-nuevo", new Headers()), null);
      assert.equal(await c.events.countDocuments({ slug: first.code }), 0);
    });
  } finally {
    if (bucket === undefined) delete process.env.NEXT_PUBLIC_AWS_BUCKET_NAME;
    else process.env.NEXT_PUBLIC_AWS_BUCKET_NAME = bucket;
    if (region === undefined) delete process.env.NEXT_PUBLIC_AWS_REGION;
    else process.env.NEXT_PUBLIC_AWS_REGION = region;
  }
});

test("short links fall back to the public URL when the tracking origin is empty", () => {
  const previousTracking = process.env.EMAIL_TRACKING_BASE_URL;
  const previousPublic = process.env.NEXT_PUBLIC_URL;
  process.env.EMAIL_TRACKING_BASE_URL = "";
  process.env.NEXT_PUBLIC_URL = "https://dashboard.example.org";
  try {
    assert.equal(shortLinkBaseUrl(), "https://dashboard.example.org");
  } finally {
    if (previousTracking === undefined) delete process.env.EMAIL_TRACKING_BASE_URL;
    else process.env.EMAIL_TRACKING_BASE_URL = previousTracking;
    if (previousPublic === undefined) delete process.env.NEXT_PUBLIC_URL;
    else process.env.NEXT_PUBLIC_URL = previousPublic;
  }
});

async function withDatabase(run: (c: ReturnType<typeof shortLinkCollections>, db: ReturnType<MongoClient["db"]>) => Promise<void>) {
  const client = new MongoClient(uri!);
  const db = client.db(`short_links_${randomUUID().replaceAll("-", "")}`);
  const previous = process.env.EMAIL_TRACKING_BASE_URL;
  process.env.EMAIL_TRACKING_BASE_URL = "https://tracking.example.org";
  try {
    await run(shortLinkCollections(db), db);
  } finally {
    if (previous === undefined) delete process.env.EMAIL_TRACKING_BASE_URL;
    else process.env.EMAIL_TRACKING_BASE_URL = previous;
    await db.dropDatabase();
    await client.close();
  }
}

test("standalone links redirect, aggregate private analytics, update and deactivate", { skip: !uri }, async () => {
  await withDatabase(async (c) => {
    const link = await createShortLink(c, { url: "https://example.org/music?campaign=test#video" });
    const headers = new Headers({
      "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148",
      referer: "https://news.example.org/article?personal=secret",
      "x-forwarded-for": "192.0.2.1",
    });
    assert.equal((await resolveShortLink(c, link.slug, headers))?.href, "https://example.org/music?campaign=test#video");
    const stats = await getShortLinkStats(c, link.slug);
    assert.equal(stats.clicks, 1);
    assert.equal(stats.referrers[0]._id, "news.example.org");
    assert.equal(stats.devices[0]._id, "mobile");
    assert.equal(stats.days.length, 1);
    assert.equal(stats.days[0].count, 1);
    const event = await c.events.findOne({ slug: link.slug });
    assert.ok(event);
    assert.deepEqual(Object.keys(event).sort(), ["_id", "device", "occurredAt", "referrer", "slug"]);
    assert.equal((await listShortLinks(c, {})).items.length, 1);
    const other = await createShortLink(c, { url: "https://example.org/another" });
    const firstPage = await listShortLinks(c, { limit: 1 });
    assert.equal(firstPage.has_more, true);
    assert.notEqual((await listShortLinks(c, { limit: 1, cursor: firstPage.next_cursor })).items[0].slug, firstPage.items[0].slug);
    assert.ok(other.slug);
    await assert.rejects(updateShortLink(c, { slug: link.slug, url: link.shortUrl }), /cannot be used/);
    await assert.rejects(updateShortLink(c, { slug: link.slug, url: `https://tracking.example.org/%73/${link.slug}` }), /cannot be used/);
    await updateShortLink(c, { slug: link.slug, url: "https://example.org/new", active: false });
    assert.equal(await resolveShortLink(c, link.slug, headers), null);
    await updateShortLink(c, { slug: link.slug, active: true });
    assert.equal((await resolveShortLink(c, link.slug, headers))?.href, "https://example.org/new");
    assert.equal((await getShortLinkStats(c, link.slug)).clicks, 2);
  });
});

test("custom slugs can be renamed and deleted without losing their click history", { skip: !uri }, async () => {
  await withDatabase(async (c) => {
    const link = await createShortLink(c, { url: "https://example.org/music", slug: "music-2026" });
    assert.equal(link.shortUrl, "https://tracking.example.org/s/music-2026");
    const headers = new Headers();
    assert.equal((await resolveShortLink(c, "music-2026", headers))?.href, "https://example.org/music");
    await assert.rejects(createShortLink(c, { url: "https://example.org/other", slug: "music-2026" }), /already in use/);
    await assert.rejects(createShortLink(c, { url: "https://example.org/other", slug: "eabcdefghijklmnop" }));
    await assert.rejects(createShortLink(c, { url: "https://example.org/other", slug: "not/valid" }));
    await updateShortLink(c, { slug: "music-2026", newSlug: "new-name" });
    assert.equal(await resolveShortLink(c, "music-2026", headers), null);
    assert.equal((await resolveShortLink(c, "new-name", headers))?.href, "https://example.org/music");
    assert.equal((await getShortLinkStats(c, "new-name")).clicks, 2);
    assert.equal((await listShortLinks(c, {})).items[0].slug, "new-name");
    await updateShortLink(c, { slug: "new-name", url: "https://example.org/new" });
    assert.equal((await resolveShortLink(c, "new-name", headers))?.href, "https://example.org/new");
    const original = await c.links.findOne({ url: "https://example.org/new" });
    assert.ok(original);
    await deleteShortLink(c, "new-name");
    assert.equal(await resolveShortLink(c, "new-name", headers), null);
    assert.equal(await c.events.countDocuments({ slug: original.slug }), 0);
    assert.equal((await listShortLinks(c, {})).items.length, 0);
  });
});

test("email links are short, retain per-email tracking and stop analytics after revocation", { skip: !uri }, async () => {
  await withDatabase(async (c) => {
    const input = {
      idempotencyKey: "email-short", to: ["listener@example.org"], subject: "Music",
      html: '<a href="https://example.org/music">Music</a>',
      text: "https://example.org/music",
      tracking: { opens: true, clicks: true, links: ["https://example.org/music"] },
      sendAuthorized: true,
    };
    const emailCollections = { emails: c.emails, events: c.emailEvents };
    const prepared = await prepareEmail(emailCollections, input);
    const saved = await c.emails.findOne({ idempotencyKey: input.idempotencyKey });
    assert.ok(saved?.trackingLinks?.[0].shortSlug);
    const code = saved.trackingLinks[0].shortSlug!;
    assert.match(prepared.html, new RegExp(`/s/${code}`));
    assert.equal(prepared.text, `https://tracking.example.org/s/${code}`);
    assert.doesNotMatch(prepared.html, new RegExp(saved.trackingLinks[0].token));
    assert.equal((await prepareEmail(emailCollections, input)).html, prepared.html);
    assert.equal(await resolveShortLink(c, code, new Headers()), null);
    await confirmEmailSent(emailCollections, { emailId: prepared.emailId, gmailMessageId: "message", gmailThreadId: "thread" });
    assert.equal((await resolveShortLink(c, code, new Headers()))?.href, "https://example.org/music");
    assert.equal((await getShortLinkStats(c, code)).clicks, 1);
    await createShortLink(c, { url: "https://example.org/standalone" });
    const firstPage = await listShortLinks(c, { limit: 1 });
    const secondPage = await listShortLinks(c, { limit: 1, cursor: firstPage.next_cursor });
    assert.deepEqual([firstPage.items[0].source, secondPage.items[0].source], ["email", "standalone"]);
    assert.equal((await c.emails.findOne({ _id: saved._id }))?.clickCount, 1);
    await updateShortLink(c, { slug: code, url: "https://example.org/other" });
    assert.equal((await resolveShortLink(c, code, new Headers()))?.href, "https://example.org/other");
    await assert.rejects(updateShortLink(c, { slug: code, url: "https://example.org/other?secret=value" }), /cannot contain/);
    await revokeEmailTracking(emailCollections, prepared.emailId);
    assert.equal((await resolveShortLink(c, code, new Headers()))?.href, "https://example.org/other");
    assert.equal((await getShortLinkStats(c, code)).clicks, 2);
    await updateShortLink(c, { slug: code, active: false });
    assert.equal(await resolveShortLink(c, code, new Headers()), null);
  });
});

test("renaming and deleting sent email links preserves email tracking records", { skip: !uri }, async () => {
  await withDatabase(async (c) => {
    const emailCollections = { emails: c.emails, events: c.emailEvents };
    const prepared = await prepareEmail(emailCollections, {
      idempotencyKey: "email-custom", to: ["listener@example.org"], subject: "Music",
      html: '<a href="https://example.org/music">Music</a>',
      tracking: { opens: false, clicks: true, links: ["https://example.org/music"] },
      sendAuthorized: true,
    });
    const saved = await c.emails.findOne({ idempotencyKey: "email-custom" });
    assert.ok(saved?.trackingLinks?.[0].shortSlug);
    const original = saved.trackingLinks[0].shortSlug;
    await assert.rejects(updateShortLink(c, { slug: original, newSlug: "email-music" }), /Only sent/);
    await assert.rejects(deleteShortLink(c, original), /Only sent/);
    await confirmEmailSent(emailCollections, { emailId: prepared.emailId, gmailMessageId: "custom-message", gmailThreadId: "thread" });
    await resolveShortLink(c, original, new Headers());
    await updateShortLink(c, { slug: original, newSlug: "email-music" });
    assert.equal(await resolveShortLink(c, original, new Headers()), null);
    assert.equal((await getShortLinkStats(c, "email-music")).clicks, 1);
    assert.equal((await resolveShortLink(c, "email-music", new Headers()))?.href, "https://example.org/music");
    await deleteShortLink(c, "email-music");
    assert.equal(await resolveShortLink(c, "email-music", new Headers()), null);
    assert.equal(await c.events.countDocuments({ slug: original }), 0);
    const after = await c.emails.findOne({ _id: saved._id });
    assert.equal(after?.trackingLinks?.[0].token, saved.trackingLinks[0].token);
    assert.equal(after?.trackingLinks?.[0].shortSlug, undefined);
  });
});

test("retrying a legacy prepared email keeps its original tracking URL", { skip: !uri }, async () => {
  await withDatabase(async (c) => {
    const input = {
      idempotencyKey: "legacy-email", to: ["listener@example.org"], subject: "Music",
      html: '<a href="https://example.org/music">Music</a>',
      tracking: { opens: true, clicks: true, links: ["https://example.org/music"] },
      sendAuthorized: true,
    };
    const emailCollections = { emails: c.emails, events: c.emailEvents };
    await prepareEmail(emailCollections, input);
    const saved = await c.emails.findOne({ idempotencyKey: input.idempotencyKey });
    assert.ok(saved?.trackingLinks?.[0].token);
    await c.emails.updateOne({ _id: saved._id }, { $unset: { "trackingLinks.$[].shortSlug": "" } });
    const retry = await prepareEmail(emailCollections, input);
    assert.match(retry.html, new RegExp(`/api/email/tracking/click/${saved.trackingLinks[0].token}`));
  });
});
