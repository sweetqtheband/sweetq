export function normalizeGigDate(value: unknown): string {
  const raw = value instanceof Date && !Number.isNaN(value.getTime())
    ? value.toISOString() : String(value ?? "");
  const iso = /^\d{4}-\d{2}-\d{2}/.test(raw) ? raw.slice(0, 10) : undefined;
  const parsed = new Date(iso ? `${iso}T12:00:00Z` : raw);
  if (!Number.isNaN(parsed.getTime()) && (!iso || parsed.toISOString().startsWith(iso))) {
    // Older date pickers stored midnight in the editor's Madrid timezone as UTC.
    if (/^\d{4}-\d{2}-\d{2}T(?:22|23):00:00(?:\.000)?Z$/.test(raw)) {
      const parts = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit",
        hour: "2-digit", minute: "2-digit", hourCycle: "h23",
      }).formatToParts(new Date(raw));
      const part = (type: string) => parts.find((item) => item.type === type)?.value;
      if (part("hour") === "00" && part("minute") === "00") {
        return `${part("year")}-${part("month")}-${part("day")}`;
      }
    }
    return parsed.toISOString().slice(0, 10);
  }
  console.warn("Concierto con fecha inválida:", raw);
  return "";
}

export function gigDateToLocalDate(value: unknown): Date | undefined {
  const date = normalizeGigDate(value);
  if (!date) return undefined;
  const [year, month, day] = date.split("-").map(Number);
  return new Date(year, month - 1, day);
}

export function localDateToGigDate(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
