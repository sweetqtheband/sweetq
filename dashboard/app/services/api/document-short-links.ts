import type { Db } from "mongodb";
import {
  ShortLinkCreateInput, ShortLinkError, createShortLink, deleteShortLink,
  shortLinkBaseUrl, shortLinkCollections, updateShortLink,
} from "./short-links";
import { documentFileUrl } from "@/app/models/documents";

export class DocumentShortLinkError extends Error {
  constructor(public readonly code: "invalidSlug" | "slugTaken" | "linkMissing" | "allocationFailed" | "linkChanged") {
    super(code);
  }
}

export function documentSlug(name: string) {
  const suffix = name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return `sweetq-${suffix || "documento"}`.slice(0, 64).replace(/-+$/g, "");
}

export async function getDocumentShortLink(db: Db, code: string) {
  const c = shortLinkCollections(db);
  const [link, alias] = await Promise.all([c.links.findOne({ slug: code }), c.aliases.findOne({ target: code })]);
  if (!link) return null;
  const slug = alias?.slug ?? link.slug;
  return { slug, shortUrl: `${shortLinkBaseUrl()}/s/${slug}`, active: link.active };
}

export async function createDocumentShortLink(db: Db, name: string, filename: string, requestedSlug?: string) {
  const c = shortLinkCollections(db);
  const base = documentSlug(name);
  const destination = documentFileUrl(filename);
  for (let attempt = 1; attempt <= (requestedSlug ? 1 : 100); attempt++) {
    const suffix = attempt === 1 ? "" : `-${attempt}`;
    const slug = requestedSlug || `${base.slice(0, 64 - suffix.length).replace(/-+$/g, "")}${suffix}`;
    if (!ShortLinkCreateInput.safeParse({ url: destination, slug }).success) {
      throw new DocumentShortLinkError("invalidSlug");
    }
    try {
      await createShortLink(c, { url: destination, slug });
      const alias = await c.aliases.findOne({ slug });
      if (!alias) throw new Error("No se encuentra el enlace corto recién creado");
      return { code: alias.target, slug };
    } catch (error) {
      if (error instanceof ShortLinkError && error.message === "Slug is already in use.") {
        if (requestedSlug) throw new DocumentShortLinkError("slugTaken");
        continue;
      }
      throw error;
    }
  }
  throw new DocumentShortLinkError("allocationFailed");
}

export async function renameDocumentShortLink(db: Db, code: string, slug: string) {
  const c = shortLinkCollections(db);
  const current = await getDocumentShortLink(db, code);
  if (!current) throw new DocumentShortLinkError("linkMissing");
  if (current.slug === slug) return;
  if (!ShortLinkCreateInput.safeParse({ url: `${shortLinkBaseUrl()}/`, slug }).success) {
    throw new DocumentShortLinkError("invalidSlug");
  }
  try {
    await updateShortLink(c, { slug: current.slug, newSlug: slug });
  } catch (error) {
    if (error instanceof ShortLinkError && error.message === "Slug is already in use or the link changed.") {
      throw new DocumentShortLinkError("linkChanged");
    }
    throw error;
  }
}

export async function deleteDocumentShortLink(db: Db, code: string) {
  const current = await getDocumentShortLink(db, code);
  if (current) await deleteShortLink(shortLinkCollections(db), current.slug);
}
