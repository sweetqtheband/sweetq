import { randomBytes } from "node:crypto";
import { MongoServerError, type Collection, type Db, type Document } from "mongodb";
import { UAParser } from "ua-parser-js";
import { z } from "zod";
import type { EmailRecord } from "./email/lifecycle";
import { getTrackedLink } from "./email/tracking";
import { isTrackableLink } from "./email/preparation";
import { documentFileUrl } from "@/app/models/documents";

const generatedSlug = /^[es][A-Za-z0-9_-]{16}$/;
const slug = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const customSlug = slug.refine((value) => !generatedSlug.test(value), "Reserved slug.");
const destination = z.string().url().max(2048).superRefine((value, context) => {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    context.addIssue({ code: "custom", message: "URL is invalid." });
    return;
  }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
    context.addIssue({ code: "custom", message: "URL must be HTTP(S) without credentials." });
  }
});

export const ShortLinkCreateInput = z.object({ url: destination, slug: customSlug.optional() }).strict();
export const ShortLinkUpdateInput = z.object({
  slug,
  newSlug: customSlug.optional(),
  url: destination.optional(),
  active: z.boolean().optional(),
}).strict()
  .refine((value) => value.url !== undefined || value.active !== undefined || value.newSlug !== undefined, "Supply a change.")
  .refine((value) => value.newSlug === undefined || (value.url === undefined && value.active === undefined), "Change the slug separately.");
export const ShortLinkGetInput = z.object({ slug }).strict();
export const ShortLinkSlug = slug;
export const ShortLinkListInput = z.object({
  limit: z.number().int().min(1).max(100).default(25),
  cursor: slug.optional(),
}).strict();

export type ShortLink = {
  slug: string;
  url: string;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
};

type Collections = {
  links: Collection<ShortLink>;
  aliases: Collection<{ slug: string; target: string }>;
  documents: Collection<Document>;
  emails: Collection<EmailRecord>;
  events: Collection<Document>;
  emailEvents: Collection<Document>;
};

export function shortLinkCollections(db: Db): Collections {
  return {
    links: db.collection<ShortLink>("shortLinks"),
    aliases: db.collection("shortLinkAliases"),
    documents: db.collection<Document>("documents"),
    emails: db.collection<EmailRecord>("emails"),
    events: db.collection<Document>("shortLinkEvents"),
    emailEvents: db.collection<Document>("emailEvents"),
  };
}

export class ShortLinkError extends Error {}

export function shortLinkBaseUrl() {
  const value = process.env.EMAIL_TRACKING_BASE_URL || process.env.NEXT_PUBLIC_URL;
  if (!value) throw new ShortLinkError("Public HTTPS origin is not configured.");
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new ShortLinkError("Public URL must be an HTTPS origin.");
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.pathname !== "/" || parsed.search || parsed.hash) {
    throw new ShortLinkError("Public URL must be an HTTPS origin.");
  }
  return parsed.origin;
}

function validateDestination(value: string) {
  destination.parse(value);
  const url = new URL(value);
  const base = new URL(shortLinkBaseUrl());
  if (url.origin === base.origin) {
    let path = url.pathname;
    try {
      for (let i = 0; i < 2; i++) path = decodeURIComponent(path);
    } catch {
      throw new ShortLinkError("Destination URL contains invalid encoding.");
    }
    if (/^\/+(?:s|api\/+email\/+tracking)(?:\/|$)/.test(path)) {
      throw new ShortLinkError("Short and tracking URLs cannot be used as destinations.");
    }
  }
  return url.href;
}

export async function ensureShortLinkIndexes(c: Collections) {
  await Promise.all([
    c.links.createIndex({ slug: 1 }, { unique: true }),
    c.aliases.createIndex({ slug: 1 }, { unique: true }),
    c.aliases.createIndex({ target: 1 }, { unique: true }),
    c.events.createIndex({ slug: 1, occurredAt: -1 }),
  ]);
}

export async function createShortLink(c: Collections, raw: unknown) {
  const input = ShortLinkCreateInput.parse(raw);
  const url = validateDestination(input.url);
  await ensureShortLinkIndexes(c);
  for (let attempt = 0; attempt < 5; attempt++) {
    const now = new Date();
    const link = { slug: `s${randomBytes(12).toString("base64url")}`, url, active: true, createdAt: now, updatedAt: now };
    try {
      await c.links.insertOne(link);
      if (input.slug) {
        try {
          await c.aliases.insertOne({ slug: input.slug, target: link.slug });
        } catch (error) {
          await c.links.deleteOne({ slug: link.slug });
          if (error instanceof MongoServerError && error.code === 11000) throw new ShortLinkError("Slug is already in use.");
          throw error;
        }
      }
      const publicSlug = input.slug ?? link.slug;
      return { ...link, slug: publicSlug, shortUrl: `${shortLinkBaseUrl()}/s/${publicSlug}` };
    } catch (error) {
      if (!(error instanceof MongoServerError && error.code === 11000)) throw error;
    }
  }
  throw new ShortLinkError("Unable to allocate a unique short link.");
}

async function findStoredLink(c: Collections, value: string) {
  const code = slug.parse(value);
  const alias = generatedSlug.test(code)
    ? await c.aliases.findOne({ target: code })
    : await c.aliases.findOne({ slug: code });
  if (generatedSlug.test(code) && alias) return null;
  const target = generatedSlug.test(code) ? code : alias?.target;
  if (!target) return null;
  if (target.startsWith("s")) {
    const link = await c.links.findOne({ slug: target }, { projection: { _id: 0 } });
    if (!link) return null;
    const document = await c.documents.findOne({ shortLinkCode: target }, { projection: { file: 1 } });
    if (document && (typeof document.file !== "string" || !document.file)) {
      throw new ShortLinkError("Document file is missing.");
    }
    return { ...link, url: document ? documentFileUrl(document.file) : link.url, source: "standalone" as const };
  }
  const email = await c.emails.findOne({ "trackingLinks.shortSlug": target });
  const link = email?.trackingLinks?.find((item) => item.shortSlug === target);
  if (!email || !link) return null;
  return {
    slug: target, url: link.url, active: link.shortActive !== false,
    createdAt: email.preparedAt, updatedAt: email.updatedAt, source: "email" as const,
    emailId: email._id.toHexString(), subject: email.subject, sendStatus: email.sendStatus,
  };
}

export async function findShortLink(c: Collections, value: string) {
  const link = await findStoredLink(c, value);
  return link ? { ...link, slug: value } : null;
}

export async function updateShortLink(c: Collections, raw: unknown) {
  const input = ShortLinkUpdateInput.parse(raw);
  const existing = await findStoredLink(c, input.slug);
  if (!existing) throw new ShortLinkError("Short link not found.");
  if (input.url !== undefined && await c.documents.findOne({ shortLinkCode: existing.slug }, { projection: { _id: 1 } })) {
    throw new ShortLinkError("Document destinations are managed from Documents.");
  }
  if (input.newSlug !== undefined) {
    if (existing.source === "email" && existing.sendStatus !== "sent") {
      throw new ShortLinkError("Only sent email links can be renamed or deleted.");
    }
    if (input.newSlug === input.slug) return findShortLink(c, input.slug);
    await ensureShortLinkIndexes(c);
    try {
      const result = await c.aliases.updateOne(
        generatedSlug.test(input.slug)
          ? { target: existing.slug, slug: { $exists: false } }
          : { target: existing.slug, slug: input.slug },
        { $set: { slug: input.newSlug }, $setOnInsert: { target: existing.slug } },
        { upsert: generatedSlug.test(input.slug) }
      );
      if (!result.matchedCount && !result.upsertedCount) throw new ShortLinkError("Short link changed. Refresh and try again.");
    } catch (error) {
      if (error instanceof MongoServerError && error.code === 11000) throw new ShortLinkError("Slug is already in use or the link changed.");
      throw error;
    }
    return findShortLink(c, input.newSlug);
  }
  const url = input.url !== undefined ? validateDestination(input.url) : undefined;
  const now = new Date();
  if (existing.source === "standalone") {
    const result = await c.links.updateOne({ slug: existing.slug }, {
      $set: { ...(url !== undefined ? { url } : {}), ...(input.active !== undefined ? { active: input.active } : {}), updatedAt: now },
    });
    if (!result.matchedCount) throw new ShortLinkError("Short link not found.");
  } else {
    if (url && !isTrackableLink(url, [url], shortLinkBaseUrl())) {
      throw new ShortLinkError("Email tracking destinations cannot contain sensitive data, queries or fragments.");
    }
    const result = await c.emails.updateOne(
      { "trackingLinks.shortSlug": existing.slug },
      { $set: {
        ...(url !== undefined ? { "trackingLinks.$.url": url } : {}),
        ...(input.active !== undefined ? { "trackingLinks.$.shortActive": input.active } : {}),
        updatedAt: now,
      } }
    );
    if (!result.matchedCount) throw new ShortLinkError("Short link not found.");
  }
  return findShortLink(c, input.slug);
}

export async function deleteShortLink(c: Collections, value: string) {
  const link = await findStoredLink(c, value);
  if (!link) throw new ShortLinkError("Short link not found.");
  if (await c.documents.findOne({ shortLinkCode: link.slug }, { projection: { _id: 1 } })) {
    throw new ShortLinkError("Document links must be deleted from Documents.");
  }
  if (link.source === "email" && link.sendStatus !== "sent") {
    throw new ShortLinkError("Only sent email links can be renamed or deleted.");
  }
  if (link.source === "standalone") {
    const result = await c.links.deleteOne({ slug: link.slug });
    if (!result.deletedCount) throw new ShortLinkError("Short link not found.");
  } else {
    const result = await c.emails.updateOne(
      { "trackingLinks.shortSlug": link.slug, sendStatus: "sent" },
      { $unset: { "trackingLinks.$.shortSlug": "", "trackingLinks.$.shortActive": "" }, $set: { updatedAt: new Date() } }
    );
    if (!result.matchedCount) throw new ShortLinkError("Short link not found.");
  }
  await c.aliases.deleteOne({ target: link.slug });
  await c.events.deleteMany({ slug: link.slug });
}

export async function listShortLinks(c: Collections, raw: unknown) {
  const input = ShortLinkListInput.parse(raw);
  const after = input.cursor ? { $gt: input.cursor } : { $exists: true };
  const [standalone, emailLinks] = await Promise.all([
    c.links.find({ slug: after }, { projection: { _id: 0 } }).sort({ slug: 1 }).limit(input.limit + 1).toArray(),
    c.emails.aggregate<{ slug: string; url: string; active: boolean; createdAt: Date; updatedAt: Date; emailId: string; subject: string }>([
      { $match: { "trackingLinks.shortSlug": after } },
      { $unwind: "$trackingLinks" },
      { $match: { "trackingLinks.shortSlug": after } },
      { $project: {
        _id: 0, slug: "$trackingLinks.shortSlug", url: "$trackingLinks.url",
        active: { $ne: ["$trackingLinks.shortActive", false] },
        createdAt: "$preparedAt", updatedAt: 1, emailId: { $toString: "$_id" }, subject: 1,
      } },
      { $sort: { slug: 1 } }, { $limit: input.limit + 1 },
    ]).toArray(),
  ]);
  const all = [
    ...standalone.map((item) => ({ ...item, source: "standalone" as const })),
    ...emailLinks.map((item) => ({ ...item, source: "email" as const })),
  ].sort((a, b) => a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0);
  const selected = all.slice(0, input.limit);
  const aliases = await c.aliases.find({ target: { $in: selected.map((item) => item.slug) } }).toArray();
  const aliasByTarget = new Map(aliases.map((item) => [item.target, item.slug]));
  const documents = await c.documents.find({ shortLinkCode: { $in: selected.map((item) => item.slug) } }).toArray();
  const documentsByCode = new Map(documents.map((item) => [item.shortLinkCode, item]));
  const items = selected.map((item) => {
    const publicSlug = aliasByTarget.get(item.slug) ?? item.slug;
    const document = documentsByCode.get(item.slug);
    if (document && (typeof document.file !== "string" || !document.file)) throw new ShortLinkError("Document file is missing.");
    return { ...item, ...(document ? { url: documentFileUrl(document.file) } : {}),
      slug: publicSlug, shortUrl: `${shortLinkBaseUrl()}/s/${publicSlug}` };
  });
  return { items, has_more: all.length > input.limit, next_cursor: all.length > input.limit ? selected[selected.length - 1].slug : null };
}

export async function getShortLinkStats(c: Collections, value: string) {
  const link = await findStoredLink(c, value);
  if (!link) throw new ShortLinkError("Short link not found.");
  await ensureShortLinkIndexes(c);
  const [stats] = await c.events.aggregate<{
    totals: Array<{ clicks: number; firstClick: Date; lastClick: Date }>;
    devices: Array<{ _id: string; count: number }>;
    referrers: Array<{ _id: string; count: number }>;
    days: Array<{ _id: string; count: number }>;
  }>([
    { $match: { slug: link.slug } },
    { $facet: {
      totals: [{ $group: { _id: null, clicks: { $sum: 1 }, firstClick: { $min: "$occurredAt" }, lastClick: { $max: "$occurredAt" } } }],
      devices: [{ $group: { _id: "$device", count: { $sum: 1 } } }, { $sort: { count: -1, _id: 1 } }],
      referrers: [{ $group: { _id: "$referrer", count: { $sum: 1 } } }, { $sort: { count: -1, _id: 1 } }, { $limit: 101 }],
      days: [{ $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$occurredAt", timezone: "UTC" } }, count: { $sum: 1 } } }, { $sort: { _id: -1 } }],
    } },
  ]).toArray();
  return {
    link: { ...link, slug: value, shortUrl: `${shortLinkBaseUrl()}/s/${value}` },
    clicks: stats?.totals[0]?.clicks ?? 0,
    firstClick: stats?.totals[0]?.firstClick ?? null,
    lastClick: stats?.totals[0]?.lastClick ?? null,
    devices: stats?.devices ?? [],
    referrers: (stats?.referrers ?? []).slice(0, 100),
    referrersTruncated: (stats?.referrers.length ?? 0) > 100,
    days: stats?.days ?? [],
  };
}

function clickMetadata(headers: Headers) {
  const parser = new UAParser((headers.get("user-agent") ?? "").slice(0, 1024));
  const deviceType = parser.getDevice().type;
  const device = deviceType === "mobile" || deviceType === "tablet" ? deviceType : deviceType ? "other" : "desktop_or_unknown";
  let referrer = "direct_or_unknown";
  const value = headers.get("referer");
  if (value && value.length <= 2048) {
    try {
      const url = new URL(value);
      if (["http:", "https:"].includes(url.protocol) && !url.username && !url.password) referrer = url.hostname;
    } catch {
      referrer = "direct_or_unknown";
    }
  }
  return { device, referrer };
}

export async function resolveShortLink(c: Collections, value: string, headers: Headers) {
  const linkRecord = await findStoredLink(c, value);
  if (!linkRecord) return null;
  const code = linkRecord.slug;
  const occurredAt = new Date();
  if (code.startsWith("s")) {
    const link = await c.links.findOne({ slug: code, active: true });
    if (!link) return null;
    const url = validateDestination(linkRecord.url);
    await c.events.insertOne({ slug: code, occurredAt, ...clickMetadata(headers) });
    return new URL(url);
  }
  const email = await c.emails.findOne({ "trackingLinks.shortSlug": code, sendStatus: "sent" });
  const link = email?.trackingLinks?.find((item) => item.shortSlug === code);
  if (!email || !link || link.shortActive === false) return null;
  const url = await getTrackedLink(c.emails, link.token, c.emailEvents, occurredAt);
  if (!url) return null;
  if (email.clickTrackingEnabled && !email.trackingRevoked) {
    await ensureShortLinkIndexes(c);
    const trackingActive = await c.emails.findOne({
      _id: email._id, sendStatus: "sent", clickTrackingEnabled: true, trackingRevoked: { $ne: true },
      trackingLinks: { $elemMatch: { token: link.token, shortSlug: code, shortActive: { $ne: false } } },
    }, { projection: { _id: 1 } });
    if (trackingActive) await c.events.insertOne({ slug: code, occurredAt, ...clickMetadata(headers) });
  }
  return url;
}
