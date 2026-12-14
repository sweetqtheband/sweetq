import { safeUrl, youtubeEmbed } from "./links";

export type HomeVideo = { title: string; url: string; cover?: string; source?: "youtube" | "file" };

export function parseVideos(value: unknown): HomeVideo[] {
  if (!value) return [];
  let items: unknown;
  try {
    items = typeof value === "string" ? JSON.parse(value) : value;
  } catch {
    throw new Error("La configuración homeVideos no contiene JSON válido");
  }

  if (!Array.isArray(items)) throw new Error("homeVideos debe ser una lista");
  return items.map((item, index) => {
    if (!item || typeof item !== "object" || !("title" in item) || !("url" in item) ||
      typeof item.title !== "string" || !item.title.trim() ||
      typeof item.url !== "string" || !youtubeEmbed(item.url) ||
      ("cover" in item && item.cover != null && (typeof item.cover !== "string" || !safeUrl(item.cover)))) {
      throw new Error(`Vídeo ${index + 1}: se requieren título y URL de YouTube válidos; cover debe ser una URL válida`);
    }
    return {
      title: item.title,
      url: item.url,
      cover: "cover" in item && typeof item.cover === "string" ? item.cover : undefined,
    };
  });
}

export function legacyVideos(value: unknown, configId: string, managedKeys: Set<string>) {
  return parseVideos(value).flatMap((video, ordering) =>
    managedKeys.has(`config-${configId}-${ordering}`) ? [] : [{ video, ordering }]
  );
}
