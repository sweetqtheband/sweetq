import { safeUrl } from "@/app/(pages)/home/links";
import { localizedText, type LocalizedText } from "@/app/services/content-localization";

export const linkIcons = [
  "none", "bandzaai", "gigs", "amazon", "apple-music", "facebook", "google-play",
  "instagram", "mail", "play", "soundcloud", "spotify", "twitter", "youtube",
  "youtube-music", "amazon-music", "x", "tiktok", "fib", "vackstage", "whatsapp",
] as const;
export type LinkIcon = typeof linkIcons[number];

export type LinkPageItem = {
  _id?: string;
  title: LocalizedText;
  url?: string;
  shortLinkCode?: string;
  icon: LinkIcon;
  button: "primary" | "secondary";
  ordering: number;
  published: boolean;
  legacyKey?: string;
};

export function Model(data: Record<string, unknown>): LinkPageItem {
  const title = localizedText(data.title ?? "", "título");
  if (!Object.values(title).some((value) => value.trim())) throw new Error("El título es obligatorio");
  const url = typeof data.url === "string" ? data.url.trim() : "";
  const shortLinkCode = typeof data.shortLinkCode === "string" && data.shortLinkCode !== "none"
    ? data.shortLinkCode : "";
  if (url && !safeUrl(url)) throw new Error("Indica una URL HTTP o HTTPS válida");
  if (shortLinkCode && !/^[es][A-Za-z0-9_-]{16}$/.test(shortLinkCode)) {
    throw new Error("El enlace corto seleccionado no es válido");
  }
  if (!url && !shortLinkCode) throw new Error("Indica una URL o selecciona un enlace corto");
  const icon = String(data.icon || "none");
  if (!linkIcons.some((item) => item === icon)) throw new Error("El icono no es válido");
  const button = data.button || "secondary";
  if (button !== "primary" && button !== "secondary") throw new Error("El tipo de botón no es válido");
  const ordering = data.ordering == null || data.ordering === "" ? 0 : Number(data.ordering);
  if (!Number.isFinite(ordering)) throw new Error("El orden no es válido");
  return {
    ...(data._id ? { _id: String(data._id) } : {}),
    title,
    ...(url ? { url } : {}),
    ...(shortLinkCode ? { shortLinkCode } : {}),
    icon: icon as LinkIcon,
    button,
    ordering,
    published: data.published === true,
    ...(data.legacyKey ? { legacyKey: String(data.legacyKey) } : {}),
  };
}
