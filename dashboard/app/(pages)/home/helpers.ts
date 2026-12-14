import type { Document } from "mongodb";

export function selectActiveConfig(items: Document[], now: Date): Document | undefined {
  const scheduled = items
    .filter((item) => {
      if (!item.from) return false;
      const date = new Date(item.from);
      return !Number.isNaN(date.getTime()) && date <= now;
    })
    .sort((a, b) => new Date(b.from).getTime() - new Date(a.from).getTime());
  return scheduled[0] ?? items.find((item) => item.default === true);
}

export function normalizeGigDate(value: unknown): string {
  const raw = value instanceof Date && !Number.isNaN(value.getTime())
    ? value.toISOString() : String(value ?? "");
  const iso = /^\d{4}-\d{2}-\d{2}/.test(raw) ? raw.slice(0, 10) : undefined;
  const parsed = new Date(iso ? `${iso}T12:00:00Z` : raw);
  if (!Number.isNaN(parsed.getTime()) && (!iso || parsed.toISOString().startsWith(iso))) {
    return parsed.toISOString().slice(0, 10);
  }
  console.warn("Concierto con fecha inválida:", raw);
  return "";
}
