import { getDb } from "@/app/services/api/_db";
import { localizeContent } from "@/app/services/content-localization";
import { linkPageShortLinkPaths } from "@/app/services/api/linkPageShortLinks";
import { linkIcons, type LinkIcon } from "@/app/models/linkPage";
import { safeUrl } from "@/app/(pages)/home/links";

export type PublicLink = {
  id: string;
  title: string;
  url: string;
  button: "primary" | "secondary";
  icon: LinkIcon;
};

export async function getLinksContent(locale: string): Promise<PublicLink[]> {
  if (process.env.NEXT_PHASE === "phase-production-build") return [];
  const db = await getDb();
  const items = await db.collection("link_page").find({ published: true }).sort({ ordering: 1, _id: 1 }).toArray();
  const codes = [...new Set(items.flatMap((item) => typeof item.shortLinkCode === "string" ? [item.shortLinkCode] : []))];
  const paths = codes.length ? await linkPageShortLinkPaths(db, codes) : new Map<string, string>();
  return items.flatMap((item) => {
    const url = item.shortLinkCode ? paths.get(item.shortLinkCode) : safeUrl(item.url);
    if (!url) {
      console.error("Enlace de la página Links sin destino disponible:", String(item._id));
      return [];
    }
    const icon = linkIcons.find((value) => value === item.icon) ?? "none";
    return [{
      id: String(item._id),
      title: localizeContent(item.title, locale),
      url,
      icon,
      button: item.button === "primary" ? "primary" : "secondary",
    }];
  });
}
