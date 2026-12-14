export function publicationFields(data: { published?: unknown; publishAt?: unknown }) {
  const published = data.published === true || data.published === "true";
  const value = data.publishAt;
  const publishAt = value ? new Date(value instanceof Date ? value.getTime() : String(value)) : undefined;
  if (publishAt && Number.isNaN(publishAt.getTime())) {
    throw new Error("La fecha de publicación no es válida");
  }
  if (published && !publishAt) {
    throw new Error("Indica una fecha de publicación o utiliza Publicar ahora");
  }
  return { published, ...(publishAt ? { publishAt } : {}) };
}

export function publicContentQuery(now: Date) {
  return {
    $or: [
      { published: true, publishAt: { $lte: now } },
      { published: { $ne: false }, publishAt: { $exists: false } },
    ],
  };
}

export function publicationStatus(data: { published?: boolean; publishAt?: Date | string }, now = new Date()) {
  if (data.published === false) return "unpublished";
  if (data.publishAt && new Date(data.publishAt).getTime() > now.getTime()) return "scheduled";
  return "published";
}
