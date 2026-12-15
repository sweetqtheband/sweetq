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
