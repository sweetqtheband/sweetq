import { dateFormat } from "../utils";

export function publicationDateRenders(translations: Record<string, any>) {
  return {
    publishAt: (_field: string, value: string) => {
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) return value;
      return `${dateFormat(date, "short.date", null, translations)} ${dateFormat(date, "%H:%i", null, translations)}`;
    },
  };
}
