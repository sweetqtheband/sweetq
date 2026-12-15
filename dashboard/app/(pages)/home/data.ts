import { cache } from "react";
import { ObjectId, type Document } from "mongodb";
import { getCollection, getDb } from "@/app/services/api/_db";
import { s3File } from "@/app/utils";
import { legacyVideos, type HomeVideo } from "./video-config";
import { normalizeGigDate } from "./helpers";
import { publicContentQuery } from "@/app/services/content-publication";
import { localizeContent } from "@/app/services/content-localization";
import { normalizeNewsType } from "@/app/models/news";
import { youtubeThumbnail } from "./links";
import { DOCUMENT_PATH, documentFileUrl, validateDocumentName } from "@/app/models/documents";
import { getDocumentShortLink } from "@/app/services/api/document-short-links";
import { getS3FileSize } from "@/app/services/api/upload";
import { inheritConfig, matchRoute } from "@/app/services/route-config";

export type { HomeVideo };
export type HomeBand = { id: string; name: string; link?: string };
export type HomeGig = {
  id: string;
  date: string;
  city?: string;
  title?: string;
  venue?: string;
  hour?: string;
  map?: string;
  event?: string;
  tickets?: string;
  bands: HomeBand[];
};
export type HomeNews = {
  id: string;
  type: string;
  title: string;
  subtitle?: string;
  text: string;
  image?: string;
  link?: string;
  linkType?: string;
  buttonText?: string;
  showButton: boolean;
};
export type HomeSocial = { id: string; name: string; link: string; logo?: string; placement?: string };
export type HomeConfig = {
  id?: string;
  homeVideos?: string;
  logo?: string;
  headerImage?: string;
  headerImageMobile?: string;
  headerVideo?: string;
  headerVideoMobile?: string;
  spotifyId?: string;
  pressKitUrl?: string;
  pressKitSize?: number;
  contactEmail?: string;
  description?: Record<string, string>;
  keywords?: Record<string, string>;
  robots?: string;
  linksTitle?: Record<string, string>;
  linksSubtitle?: Record<string, string>;
  linksImage?: string;
};

const file = (value: unknown, path: string) =>
  typeof value === "string" && value ? s3File(`${path}/${value}`) : undefined;

export const getPublicConfig = cache(async (pathname = "/"): Promise<HomeConfig> => {
  if (process.env.NEXT_PHASE === "phase-production-build") return {};
  const collection = await getCollection("config");
  const configs = await collection.find({}).toArray();
  const routes = await getCollection("routes");
  const routeItems = await routes.find({}).toArray();
  const base = configs.find((item) => item.default === true);
  if (!base) throw new Error("No hay una configuración web activa ni una configuración por defecto");
  const route = matchRoute(pathname, routeItems);
  let active: Document = base;
  let legacyVideoConfigId = String(base._id);
  if (route?.configId) {
    const specific = configs.find((item) => String(item._id) === String(route.configId));
    if (specific) {
      const from = specific.from ? new Date(specific.from) : null;
      if (from && Number.isNaN(from.getTime())) {
        console.error("La fecha de la configuración de la ruta no es válida:", String(specific._id));
      } else if (!from || from <= new Date()) {
        active = inheritConfig(base, specific);
        if (specific.homeVideos) legacyVideoConfigId = String(specific._id);
      }
    }
    else console.error("La configuración de la ruta no existe:", String(route._id));
  }
  let pressKitUrl = active.pressKitDocument === undefined ? active.pressKitUrl : undefined;
  let pressKitSize: number | undefined;
  if (active.pressKitDocument) {
    if (!ObjectId.isValid(active.pressKitDocument)) {
      console.error("Documento de prensa configurado inválido:", active.pressKitDocument);
    } else {
      const document = await (await getCollection("documents")).findOne({ _id: new ObjectId(active.pressKitDocument) });
      if (document?.file && document.shortLinkCode) {
        const link = await getDocumentShortLink(await getDb(), document.shortLinkCode);
        if (link?.active) pressKitUrl = `/s/${link.slug}`;
        else console.error("El enlace corto del kit de prensa no existe o está desactivado:", active.pressKitDocument);
      } else if (document?.file) {
        pressKitUrl = documentFileUrl(document.file);
      } else console.error("No se encuentra el documento de prensa configurado:", active.pressKitDocument);
      if (pressKitUrl && document?.file) {
        try {
          pressKitSize = await getS3FileSize(`${DOCUMENT_PATH}/${validateDocumentName(document.file)}`);
        } catch (error) {
          console.error("No se ha podido obtener el tamaño del kit de prensa:", error);
        }
      }
    }
  }
  return {
    id: legacyVideoConfigId,
    homeVideos: active.homeVideos,
    logo: file(active.logo, "/imgs/logos"),
    headerImage: file(active.headerImage, "/imgs/header"),
    headerImageMobile: file(active.headerImageMobile, "/imgs/header"),
    headerVideo: file(active.headerVideo, "/video/header"),
    headerVideoMobile: file(active.headerVideoMobile, "/video/header"),
    spotifyId: active.spotifyId
      ? `https://open.spotify.com/embed/${active.spotifyId}?utm_source=generator&theme=0`
      : undefined,
    pressKitUrl,
    pressKitSize,
    contactEmail: active.contactEmail,
    description: active.description,
    keywords: active.keywords,
    robots: active.robots,
    linksTitle: active.linksTitle,
    linksSubtitle: active.linksSubtitle,
    linksImage: file(active.linksImage, "/imgs/links"),
  };
});

export async function getHomeContent(locale = "es", pathname = "/") {
  const [gigsCollection, bandsCollection, citiesCollection, newsCollection, socialCollection, videosCollection] =
    await Promise.all(["gigs", "bands", "cities", "news", "social_networks", "videos"].map(getCollection));
  const config = await getPublicConfig(pathname);
  const now = new Date();
  const [gigs, news, socials, videos] = await Promise.all([
    gigsCollection.find({ published: { $ne: false }, status: { $ne: "unpublished" } }).toArray(),
    newsCollection.find(publicContentQuery(now)).sort({ publishAt: -1, _id: -1 }).toArray(),
    socialCollection.find({ published: true }).sort({ ordering: 1, _id: 1 }).toArray(),
    videosCollection.find(publicContentQuery(now)).sort({ ordering: 1, _id: 1 }).toArray(),
  ]);
  const bandIds = [...new Set(gigs.flatMap((gig) => Array.isArray(gig.bands) ? gig.bands.map(String) : []))]
    .filter(ObjectId.isValid)
    .map((id) => new ObjectId(id));
  const cityIds = [...new Set(gigs.map((gig) => String(gig.city ?? "")).filter(Boolean))];
  const [bands, cities] = await Promise.all([
    bandsCollection.find({ _id: { $in: bandIds } }).toArray(),
    citiesCollection.find({ id: { $in: cityIds } }).toArray(),
  ]);
  const bandById = new Map(bands.map((band) => [String(band._id), band]));
  const cityById = new Map(cities.map((city) => [String(city.id), city]));
  let legacy: ReturnType<typeof legacyVideos> = [];
  if (config.id && config.homeVideos) {
    const migrations = await getCollection("home_migrations");
    const migrated = await migrations.findOne({ key: `home-videos-${config.id}` });
    if (!migrated) {
      const managed = await videosCollection.find({ homeLegacyKey: { $exists: true } }, { projection: { homeLegacyKey: 1 } }).toArray();
      legacy = legacyVideos(config.homeVideos, config.id, new Set(managed.map((item) => String(item.homeLegacyKey))));
    }
  }

  return {
    videos: [
      ...legacy,
      ...videos.map((item) => ({
        ordering: typeof item.ordering === "number" ? item.ordering : 0,
        video: { title: localizeContent(item.title, locale), url: file(item.video, "/video/home") || item.url,
          source: item.video ? "file" : "youtube",
          cover: file(item.image, "/imgs/videos") || item.coverUrl || youtubeThumbnail(item.url) } satisfies HomeVideo,
      })),
    ].sort((a, b) => a.ordering - b.ordering).map(({ video }) => video),
    gigs: gigs.map((gig): HomeGig => ({
      id: String(gig._id),
      date: normalizeGigDate(gig.date),
      city: gig.cityDisplay || cityById.get(String(gig.city))?.name?.[locale] || cityById.get(String(gig.city))?.name?.es
        || (typeof gig.city === "string" && !/^\d+$/.test(gig.city) ? gig.city : undefined),
      title: gig.title,
      venue: gig.venue,
      hour: gig.hour,
      map: gig.map,
      event: gig.event,
      tickets: gig.tickets,
      bands: (Array.isArray(gig.bands) ? gig.bands : []).flatMap((id: unknown) => {
        const band = bandById.get(String(id));
        return band ? [{ id: String(band._id), name: String(band.name), link: band.facebook || band.instagram }] : [];
      }),
    })),
    news: news.map((item): HomeNews => ({
      id: String(item._id),
      type: normalizeNewsType(item.type),
      title: localizeContent(item.title, locale),
      subtitle: localizeContent(item.subtitle, locale),
      text: localizeContent(item.text, locale),
      image: file(item.image, "/imgs/news"),
      link: item.link || item.youtubeHref || item.spotifyHref || item.href,
      linkType: item.linkType || (item.youtubeHref ? "youtube" : item.spotifyHref ? "spotify" : "link"),
      buttonText: localizeContent(item.buttonText || (typeof item.button === "string" ? item.button : undefined), locale),
      showButton: item.button === true || (typeof item.button === "string" && item.button !== "false" && item.button !== ""),
    })),
    socials: socials.map((item): HomeSocial => ({
      id: String(item._id),
      name: item.name,
      link: item.link,
      logo: file(item.logo, "/imgs/logos"),
      placement: item.placement,
    })),
  };
}
