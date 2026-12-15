import type { Db } from "mongodb";
import { listShortLinks, shortLinkCollections } from "./short-links";

export async function validateLinkPageShortLink(db: Db, code: FormDataEntryValue | null) {
  if (!code || code === "none") return;
  if (typeof code !== "string" || !/^[es][A-Za-z0-9_-]{16}$/.test(code)) {
    throw new Error("El enlace corto seleccionado no es válido");
  }
  const collections = shortLinkCollections(db);
  const found = code.startsWith("s")
    ? await collections.links.findOne({ slug: code }, { projection: { _id: 1 } })
    : await collections.emails.findOne({ "trackingLinks.shortSlug": code }, { projection: { _id: 1 } });
  if (!found) throw new Error("El enlace corto seleccionado ya no existe");
}

export async function linkPageShortLinkOptions(db: Db) {
  const collections = shortLinkCollections(db);
  const aliases = await collections.aliases.find({}).toArray();
  const targetByAlias = new Map(aliases.map((item) => [item.slug, item.target]));
  const options: Array<{ id: string; value: string }> = [];
  let cursor: string | undefined;
  do {
    const page = await listShortLinks(collections, { limit: 100, ...(cursor ? { cursor } : {}) });
    for (const link of page.items) {
      options.push({
        id: targetByAlias.get(link.slug) ?? link.slug,
        value: `${link.slug} — ${link.url}${link.active ? "" : " (inactivo)"}`,
      });
    }
    cursor = page.has_more ? page.next_cursor ?? undefined : undefined;
  } while (cursor);
  return options;
}

export async function linkPageShortLinkPaths(db: Db, codes: string[]) {
  const collections = shortLinkCollections(db);
  const [links, emails, aliases] = await Promise.all([
    collections.links.find({ slug: { $in: codes }, active: true }, { projection: { slug: 1 } }).toArray(),
    collections.emails.find({
      sendStatus: "sent", "trackingLinks.shortSlug": { $in: codes },
    }, { projection: { trackingLinks: 1 } }).toArray(),
    collections.aliases.find({ target: { $in: codes } }).toArray(),
  ]);
  const active = new Set(links.map((link) => link.slug));
  for (const email of emails) {
    for (const link of email.trackingLinks ?? []) {
      if (link.shortSlug && link.shortActive !== false && codes.includes(link.shortSlug)) active.add(link.shortSlug);
    }
  }
  const aliasByTarget = new Map(aliases.map((item) => [item.target, item.slug]));
  return new Map([...active].map((code) => [code, `/s/${encodeURIComponent(aliasByTarget.get(code) ?? code)}`]));
}
