import { publicationFields } from "@/app/services/content-publication";
import { localizedText, type LocalizedText } from "@/app/services/content-localization";

export function normalizeNewsType(value: string) {
  const types = ["news", "release", "gig", "video", "contest"];
  if (types.includes(value)) return value;
  const words = String(value || "").split(/\s+/);
  return words.includes("gig") ? "gig"
    : words.includes("video") ? "video"
    : words.includes("contest") ? "contest"
    : words.includes("cover") ? "release" : "news";
}

export function validateNews(data: Record<string, unknown>) {
  if (!Object.values(localizedText(data.title, "título")).some((value) => value.trim())) throw new Error("El título de la noticia es obligatorio");
  if (!Object.values(localizedText(data.text, "contenido")).some((value) => value.trim())) throw new Error("El contenido de la noticia es obligatorio");
  for (const field of ["subtitle", "buttonText"]) {
    if (data[field] != null && data[field] !== "") localizedText(data[field], field);
  }
  if (!["news", "release", "gig", "video", "contest"].includes(String(data.type))) {
    throw new Error("Selecciona un tipo de noticia válido");
  }
  publicationFields(data);
}

type Model = {
  _id: string;
  title: LocalizedText;
  subtitle?: LocalizedText;
  type: string;
  text: LocalizedText;
  image?: string;
  button?: boolean;
  buttonText?: LocalizedText;
  link?: string;
  linkType?: string;
  homeLegacyKey?: string;
  published: boolean;
  publishAt?: Date;
};
export const Model = (data: any): Model => {
  const obj = {
    title: localizedText(data.title ?? "", "título"),
    type: String(data.type),
    text: localizedText(data.text ?? "", "contenido"),
    ...publicationFields(data),
  } as Model;

  if (data._id) {
    obj._id = String(data._id);
  }

  if (data.subtitle) {
    obj.subtitle = localizedText(data.subtitle, "subtítulo");
  }

  if (data.image) {
    obj.image = String(data.image);
  }

  if (data.button !== undefined) {
    obj.button = data.button === true || data.button === "true";
  }

  if (data.buttonText) {
    obj.buttonText = localizedText(data.buttonText, "texto del botón");
  }

  if (data.link) {
    obj.link = String(data.link);
  }

  if (data.linkType) {
    obj.linkType = String(data.linkType);
  }

  if (data.homeLegacyKey) obj.homeLegacyKey = String(data.homeLegacyKey);

  return obj;
};
