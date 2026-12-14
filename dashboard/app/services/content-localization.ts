export type LocalizedText = Record<string, string>;

export function localizedText(value: unknown, field: string): LocalizedText {
  if (typeof value === "string") return { es: value };
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const texts: LocalizedText = {};
    for (const [locale, text] of Object.entries(value)) {
      if (typeof text !== "string") throw new Error(`El campo ${field} debe contener textos por idioma`);
      texts[locale] = text;
    }
    return texts;
  }
  throw new Error(`El campo ${field} debe contener textos por idioma`);
}

export function localizeContent(value: unknown, locale: string): string {
  if (value == null) return "";
  const texts = localizedText(value, "contenido");
  return texts[locale] || texts.es || texts.en || Object.values(texts).find(Boolean) || "";
}
