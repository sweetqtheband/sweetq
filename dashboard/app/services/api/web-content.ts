import { ObjectId, type Db, type Document } from "mongodb";
import { z } from "zod";
import { Model as GigModel } from "@/app/models/gigs";
import { Model as NewsModel, normalizeNewsType, validateNews } from "@/app/models/news";
import { Model as LinkModel, linkIcons } from "@/app/models/linkPage";
import { localizedText } from "@/app/services/content-localization";
import { validateLinkPageShortLink } from "./linkPageShortLinks";
import { reorderLinkPage } from "./linkPage";
import { shortLinkCollections } from "./short-links";

const id = z.string().regex(/^[a-f\d]{24}$/i);
const localized = z.union([z.string().max(20000), z.record(z.string().min(2).max(10), z.string().max(20000))]);
const httpUrl = z.string().url().max(2048).refine((value) => {
  const parsed = new URL(value);
  return ["http:", "https:"].includes(parsed.protocol) && !parsed.username && !parsed.password;
}, "Expected an HTTP(S) URL without credentials.");
const calendarDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, "Invalid calendar date.");
const band = z.union([
  z.object({ id }).strict(),
  z.object({ name: z.string().trim().min(1).max(150) }).strict(),
]);
const gigFields = z.object({
  date: calendarDate,
  country: z.number().int(),
  state: z.number().int(),
  city: z.number().int(),
  cityDisplay: z.string().trim().max(200).optional(),
  title: z.string().trim().min(1).max(300),
  venue: z.string().trim().min(1).max(300),
  bands: z.array(band).max(30).default([]),
  hour: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  map: httpUrl.optional(),
  event: httpUrl.optional(),
  tickets: z.union([httpUrl, z.literal("free")]).optional(),
}).strict();
const newsFields = z.object({
  title: localized,
  subtitle: localized.optional(),
  type: z.enum(["news", "release", "gig", "video", "contest"]),
  text: localized,
  image: z.string().regex(/^[a-zA-Z0-9._-]{1,200}$/).optional(),
  button: z.boolean().optional(),
  buttonText: localized.optional(),
  link: httpUrl.optional(),
  linkType: z.enum(["link", "youtube", "spotify"]).optional(),
}).strict();
const linkFields = z.object({
  title: localized,
  url: httpUrl.optional(),
  shortLinkCode: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/).optional(),
  icon: z.enum(linkIcons).optional(),
  button: z.enum(["primary", "secondary"]).optional(),
  ordering: z.number().finite().optional(),
}).strict();
const entity = z.enum(["gigs", "news", "links"]);
const listEntity = z.enum(["gigs", "news", "links", "bands"]);
const listInput = z.object({
  entity: listEntity,
  query: z.string().trim().min(1).max(200).optional(),
  limit: z.number().int().min(1).max(100).default(25),
  cursor: id.optional(),
}).strict();
const getInput = z.object({ entity: listEntity, id }).strict();
const publicationInput = z.object({
  entity,
  id,
  published: z.boolean(),
  publishAt: z.string().datetime({ offset: true }).optional(),
  confirmed: z.literal(true),
}).strict().refine((value) => value.entity === "news" || !value.publishAt,
  "Scheduling is only available for news.");
const deleteInput = z.object({ entity, id, confirmed: z.literal(true) }).strict();
const reorderInput = z.object({ original: z.array(id).min(2).max(100),
  reordered: z.array(id).min(2).max(100), confirmed: z.literal(true) }).strict();
const gigCreateInput = z.object({ data: gigFields }).strict();
const gigUpdateInput = z.object({ id, data: gigFields.partial().extend({
  cityDisplay: gigFields.shape.cityDisplay.nullable(),
  hour: gigFields.shape.hour.nullable(),
  map: gigFields.shape.map.nullable(),
  event: gigFields.shape.event.nullable(),
  tickets: gigFields.shape.tickets.nullable(),
}), confirmed: z.boolean().optional() }).strict();
const newsCreateInput = z.object({ data: newsFields }).strict();
const newsUpdateInput = z.object({ id, data: newsFields.partial().extend({
  subtitle: newsFields.shape.subtitle.nullable(),
  image: newsFields.shape.image.nullable(),
  buttonText: newsFields.shape.buttonText.nullable(),
  link: newsFields.shape.link.nullable(),
  linkType: newsFields.shape.linkType.nullable(),
}), confirmed: z.boolean().optional() }).strict();
const linkCreateInput = z.object({ data: linkFields }).strict();
const linkUpdateInput = z.object({ id, data: linkFields.partial().extend({
  url: linkFields.shape.url.nullable(),
  shortLinkCode: linkFields.shape.shortLinkCode.nullable(),
}), confirmed: z.boolean().optional() }).strict();

export const webContentTools = [
  { name: "web_list", description: "List gigs, news, link-page buttons or bands. Use instagram_search_filter_options for country, state and city IDs.", schema: listInput, readOnly: true },
  { name: "web_get", description: "Get one gig, news item, link-page button or band by ID, including draft and publication state.", schema: getInput, readOnly: true },
  { name: "web_create_gig", description: "Create a draft gig. Band entries can use IDs or names; missing named bands are created. Dates are calendar dates YYYY-MM-DD.", schema: gigCreateInput, readOnly: false },
  { name: "web_update_gig", description: "Update specified gig fields, preserving other fields. Ask for explicit confirmation before modifying a published gig and set confirmed=true.", schema: gigUpdateInput, readOnly: false },
  { name: "web_create_news", description: "Create a draft news item with Spanish and/or English text. Upload an image first when needed.", schema: newsCreateInput, readOnly: false },
  { name: "web_update_news", description: "Update specified news fields and preserve other languages. Ask for explicit confirmation before modifying published or scheduled news and set confirmed=true.", schema: newsUpdateInput, readOnly: false },
  { name: "web_create_link", description: "Create a draft button for the public /links page.", schema: linkCreateInput, readOnly: false },
  { name: "web_update_link", description: "Update a /links button. Ask for explicit confirmation before modifying a published button and set confirmed=true.", schema: linkUpdateInput, readOnly: false },
  { name: "web_set_publication", description: "Publish or unpublish a gig, news item or /links button. News may be scheduled with an ISO 8601 timestamp including timezone. Ask the user for explicit confirmation before setting confirmed=true.", schema: publicationInput, readOnly: false },
  { name: "web_delete", description: "Permanently delete a gig, news item or /links button. Ask for explicit user confirmation before setting confirmed=true.", schema: deleteInput, readOnly: false, destructive: true },
  { name: "web_reorder_links", description: "Reorder a contiguous set of /links buttons using the existing and desired order of IDs. Ask for explicit confirmation before setting confirmed=true.", schema: reorderInput, readOnly: false },
] as const;

export class WebContentError extends Error {}

const collections = { gigs: "gigs", news: "news", links: "link_page", bands: "bands" } as const;
const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

async function findItem(db: Db, type: keyof typeof collections, value: string) {
  const item = await db.collection(collections[type]).findOne({ _id: new ObjectId(value) });
  if (!item) throw new WebContentError("Record not found.");
  return item;
}

function isPublic(type: "gigs" | "news" | "links", item: Document) {
  if (type === "links") return item.published === true;
  return item.published !== false && item.status !== "unpublished";
}

async function validateLocation(db: Db, data: { country: number; state: number; city: number }) {
  const [country, state, city] = await Promise.all([
    db.collection("countries").findOne({ id: { $in: [String(data.country), data.country] } }),
    db.collection("states").findOne({ id: { $in: [String(data.state), data.state] } }),
    db.collection("cities").findOne({ id: { $in: [String(data.city), data.city] } }),
  ]);
  if (!country || !state || !city || String(state.country_id) !== String(data.country) ||
      String(city.state_id) !== String(data.state)) {
    throw new WebContentError("Country, state and city must exist and belong to each other.");
  }
}

async function resolveBands(db: Db, bands: z.infer<typeof band>[]) {
  const resolved: Array<{ id: string } | { name: string }> = [];
  for (const entry of bands) {
    if ("id" in entry) {
      await findItem(db, "bands", entry.id);
      resolved.push(entry);
      continue;
    }
    const matches = await db.collection("bands").find({ name: { $regex: `^${escapeRegex(entry.name)}$`, $options: "i" } })
      .limit(2).toArray();
    if (matches.length > 1) throw new WebContentError(`More than one band matches "${entry.name}"; supply its ID.`);
    resolved.push(matches[0] ? { id: String(matches[0]._id) } : entry);
  }
  const result: string[] = [];
  const created: string[] = [];
  try {
    for (const entry of resolved) {
      if ("id" in entry) {
        result.push(entry.id);
      } else {
        const match = await db.collection("bands").findOne({ name: { $regex: `^${escapeRegex(entry.name)}$`, $options: "i" } });
        const bandId = match?._id ?? (await db.collection("bands").insertOne({ name: entry.name })).insertedId;
        if (!match) created.push(entry.name);
        result.push(String(bandId));
      }
    }
  } catch (error) {
    if (created.length) throw new WebContentError(`Band creation failed after creating: ${created.join(", ")}. Verify before retrying.`, { cause: error });
    throw error;
  }
  return { ids: [...new Set(result)], created };
}

function mergeLocalized(existing: Document, changes: Document) {
  const result = { ...changes };
  for (const field of ["title", "subtitle", "text", "buttonText"]) {
    if (field in result && typeof result[field] === "object" && result[field] !== null) {
      result[field] = { ...(existing[field] ? localizedText(existing[field], field) : {}), ...result[field] };
    }
  }
  return result;
}

async function validateLink(db: Db, data: Document) {
  LinkModel(data);
  await validateLinkPageShortLink(db, data.shortLinkCode ?? null);
}

export async function executeWebContentTool(db: Db, name: string, raw: unknown): Promise<unknown> {
  if (name === "web_list") {
    const input = listInput.parse(raw);
    const filter: Document = input.cursor ? { _id: { $gt: new ObjectId(input.cursor) } } : {};
    if (input.query) {
      const regex = { $regex: escapeRegex(input.query), $options: "i" };
      const fields = input.entity === "gigs" ? ["title", "venue", "cityDisplay"]
        : input.entity === "bands" ? ["name"] : ["title.es", "title.en", "title"];
      filter.$or = fields.map((field) => ({ [field]: regex }));
    }
    const items = await db.collection(collections[input.entity]).find(filter).sort({ _id: 1 }).limit(input.limit + 1).toArray();
    const page = items.slice(0, input.limit);
    return { items: page, has_more: items.length > input.limit,
      next_cursor: items.length > input.limit ? String(page[page.length - 1]._id) : null };
  }
  if (name === "web_get") {
    const input = getInput.parse(raw);
    return findItem(db, input.entity, input.id);
  }
  if (name === "web_reorder_links") {
    const input = reorderInput.parse(raw);
    await reorderLinkPage(db.collection("link_page"), input.original, input.reordered);
    return { reordered: true };
  }
  if (name === "web_set_publication") {
    const input = publicationInput.parse(raw);
    const current = await findItem(db, input.entity, input.id);
    const update: Document = { published: input.published };
    if (input.entity === "news") {
      if (input.published) update.publishAt = input.publishAt ? new Date(input.publishAt) : new Date();
      else if (input.publishAt) throw new WebContentError("A draft cannot be scheduled without publishing it.");
      validateNews({ ...current, ...update, type: normalizeNewsType(current.type) });
    } else if (input.entity === "links") {
      await validateLink(db, { ...current, ...update });
    }
    const result = await db.collection(collections[input.entity]).updateOne(
      { _id: current._id }, { $set: update, ...(input.entity === "gigs" ? { $unset: { status: "" } } : {}) },
    );
    if (!result.matchedCount) throw new WebContentError("Record not found.");
    return findItem(db, input.entity, input.id);
  }
  if (name === "web_delete") {
    const input = deleteInput.parse(raw);
    const result = await db.collection(collections[input.entity]).deleteOne({ _id: new ObjectId(input.id) });
    if (!result.deletedCount) throw new WebContentError("Record not found.");
    return { deleted: true, id: input.id };
  }

  const type = name.endsWith("_gig") ? "gigs" : name.endsWith("_news") ? "news"
    : name.endsWith("_link") ? "links" : undefined;
  if (!type || !["web_create", "web_update"].some((prefix) => name.startsWith(prefix))) {
    throw new WebContentError("Unknown web content tool.");
  }
  const creating = name.startsWith("web_create");
  const parsed = type === "gigs" ? (creating ? gigCreateInput.parse(raw) : gigUpdateInput.parse(raw))
    : type === "news" ? (creating ? newsCreateInput.parse(raw) : newsUpdateInput.parse(raw))
    : (creating ? linkCreateInput.parse(raw) : linkUpdateInput.parse(raw));
  const current = "id" in parsed ? await findItem(db, type, parsed.id) : undefined;
  if (current && isPublic(type, current) && !("confirmed" in parsed && parsed.confirmed)) {
    throw new WebContentError("Explicit confirmation is required to modify published content.");
  }
  let data: Document = { ...parsed.data };
  if (!Object.keys(data).length) throw new WebContentError("Supply at least one field to update.");
  const removed = Object.keys(data).filter((field) => data[field] === null);
  const existing: Document = { ...current };
  let createdBands: string[] = [];
  for (const field of removed) {
    delete data[field];
    delete existing[field];
  }
  if (type === "gigs") {
    const merged = { ...existing, ...data };
    await validateLocation(db, merged as { country: number; state: number; city: number });
    if (data.bands) {
      const bands = await resolveBands(db, data.bands);
      data.bands = bands.ids;
      createdBands = bands.created;
    }
    if (creating) data = { ...GigModel(data), published: false };
  } else if (type === "news") {
    data = mergeLocalized(existing, data);
    const merged: Document = { ...existing, ...data, ...(creating ? { published: false } : {}) };
    validateNews({ ...merged, type: normalizeNewsType(merged.type) });
    if (creating) data = NewsModel(merged);
  } else {
    data = mergeLocalized(existing, data);
    if (data.shortLinkCode) {
      const alias = await shortLinkCollections(db).aliases.findOne({ slug: data.shortLinkCode });
      if (alias) data.shortLinkCode = alias.target;
    }
    const merged = { ...existing, ...data, ...(creating ? { published: false } : {}) };
    await validateLink(db, merged);
    if (creating) data = LinkModel(merged);
  }
  const collection = db.collection(collections[type]);
  try {
    if (creating) {
      const result = await collection.insertOne(data);
      return await collection.findOne({ _id: result.insertedId });
    }
    if (!current) throw new WebContentError("Record not found.");
    const filter: Document = { _id: current._id };
    if (!isPublic(type, current)) {
      filter.published = "published" in current ? current.published : { $exists: false };
      if (type === "gigs") filter.status = "status" in current ? current.status : { $exists: false };
    }
    const result = await collection.updateOne(filter, {
      ...(Object.keys(data).length ? { $set: data } : {}),
      ...(removed.length ? { $unset: Object.fromEntries(removed.map((field) => [field, ""])) } : {}),
    });
    if (!result.matchedCount) throw new WebContentError("Record changed. Refresh and retry.");
    return await findItem(db, type, String(current._id));
  } catch (error) {
    if (createdBands.length) throw new WebContentError(`The gig operation failed after creating bands: ${createdBands.join(", ")}. Verify the gig and bands before retrying.`, { cause: error });
    throw error;
  }
}
