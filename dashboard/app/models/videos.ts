import { safeUrl, youtubeEmbed } from "@/app/(pages)/home/links";
import { publicationFields } from "@/app/services/content-publication";
import { localizedText, type LocalizedText } from "@/app/services/content-localization";

type Model = {
  _id?: string;
  title: LocalizedText;
  url?: string;
  video?: string;
  image?: string;
  coverUrl?: string;
  ordering: number;
  published: boolean;
  publishAt?: Date;
  homeLegacyKey?: string;
};

export const Model = (data: Record<string, unknown>): Model => {
  const title = localizedText(data.title ?? "", "título");
  const url = typeof data.url === "string" ? data.url.trim() : "";
  const uploaded = data.video instanceof File ? data.video : undefined;
  const video = uploaded ? uploaded.name : typeof data.video === "string" ? data.video.trim() : "";
  if (!Object.values(title).some((value) => value.trim())) throw new Error("El título del vídeo es obligatorio");
  if (url && !youtubeEmbed(url)) throw new Error("Indica una URL válida de YouTube");
  if (!url && !video) throw new Error("Indica una URL de YouTube o sube un vídeo MP4");
  if (uploaded && uploaded.type !== "video/mp4" && (uploaded.type || !/\.mp4$/i.test(uploaded.name))) {
    throw new Error("El archivo de vídeo debe ser MP4");
  }
  if (data.coverUrl && !safeUrl(String(data.coverUrl))) throw new Error("Indica una URL de portada válida");
  const ordering = data.ordering === undefined || data.ordering === null || data.ordering === ""
    ? 0 : Number(data.ordering);
  if (!Number.isFinite(ordering)) throw new Error("El orden del vídeo no es válido");
  return {
    ...(data._id ? { _id: String(data._id) } : {}),
    title,
    ...(url ? { url } : {}),
    ...(video ? { video } : {}),
    ...(data.image ? { image: String(data.image) } : {}),
    ...(data.coverUrl ? { coverUrl: String(data.coverUrl) } : {}),
    ...(data.homeLegacyKey ? { homeLegacyKey: String(data.homeLegacyKey) } : {}),
    ordering,
    ...publicationFields(data),
  };
};
