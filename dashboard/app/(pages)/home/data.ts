import { cache } from "react";
import { ObjectId, type Document } from "mongodb";
import { getCollection } from "@/app/services/api/_db";
import { s3File } from "@/app/utils";

export type HomeVideo = { title: string; url: string; cover?: string };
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
  title: string;
  subtitle?: string;
  text: string;
  image?: string;
  link?: string;
  linkType?: string;
  buttonText?: string;
};
export type HomeSocial = { id: string; name: string; link: string; logo?: string };
export type HomeConfig = {
  logo?: string;
  headerImage?: string;
  headerImageMobile?: string;
  headerVideo?: string;
  headerVideoMobile?: string;
  spotifyId?: string;
  pressKitUrl?: string;
  contactEmail?: string;
  homeVideos?: string;
  description?: Record<string, string>;
  keywords?: Record<string, string>;
  robots?: string;
};

const file = (value: unknown, path: string) =>
  typeof value === "string" && value ? s3File(`${path}/${value}`) : undefined;

export function selectActiveConfig(items: Document[], now: Date): Document | undefined {
  const scheduled = items
    .filter((item) => {
      if (!item.from) return false;
      const date = new Date(item.from);
      return !Number.isNaN(date.getTime()) && date <= now;
    })
    .sort((a, b) => new Date(b.from).getTime() - new Date(a.from).getTime());
  return scheduled[0] ?? items.find((item) => item.default === true);
}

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
    if (!item || typeof item.title !== "string" || typeof item.url !== "string") {
      throw new Error(`Vídeo ${index + 1}: se requieren title y url`);
    }
    return { title: item.title, url: item.url, cover: item.cover };
  });
}

export const getPublicConfig = cache(async (): Promise<HomeConfig> => {
  if (process.env.NEXT_PHASE === "phase-production-build") return {};
  const collection = await getCollection("config");
  const active = selectActiveConfig(await collection.find({}).toArray(), new Date());
  if (!active) throw new Error("No hay una configuración web activa ni una configuración por defecto");
  return {
    logo: file(active.logo, "/imgs/logos"),
    headerImage: file(active.headerImage, "/imgs/header"),
    headerImageMobile: file(active.headerImageMobile, "/imgs/header"),
    headerVideo: file(active.headerVideo, "/video/header"),
    headerVideoMobile: file(active.headerVideoMobile, "/video/header"),
    spotifyId: active.spotifyId
      ? `https://open.spotify.com/embed/${active.spotifyId}?utm_source=generator&theme=0`
      : undefined,
    pressKitUrl: active.pressKitUrl,
    contactEmail: active.contactEmail,
    homeVideos: active.homeVideos,
    description: active.description,
    keywords: active.keywords,
    robots: active.robots,
  };
});

export async function getHomeContent() {
  const [gigsCollection, bandsCollection, citiesCollection, newsCollection, socialCollection] =
    await Promise.all(["gigs", "bands", "cities", "news", "social_networks"].map(getCollection));
  const [gigs, news, socials] = await Promise.all([
    gigsCollection.find({ published: { $ne: false }, status: { $ne: "unpublished" } }).toArray(),
    newsCollection.find({ published: { $ne: false } }).toArray(),
    socialCollection.find({ published: true }).sort({ ordering: 1, _id: 1 }).toArray(),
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

  return {
    gigs: gigs.map((gig): HomeGig => ({
      id: String(gig._id),
      date: String(gig.date),
      city: cityById.get(String(gig.city))?.name?.es ?? (typeof gig.city === "string" && !/^\d+$/.test(gig.city) ? gig.city : undefined),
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
      title: item.title,
      subtitle: item.subtitle,
      text: item.text,
      image: file(item.image, "/imgs/news"),
      link: item.link || item.youtubeHref || item.spotifyHref || item.href,
      linkType: item.linkType || (item.youtubeHref ? "youtube" : item.spotifyHref ? "spotify" : "link"),
      buttonText: item.buttonText || (typeof item.button === "string" ? item.button : undefined),
    })),
    socials: socials.map((item): HomeSocial => ({
      id: String(item._id),
      name: item.name,
      link: item.link,
      logo: file(item.logo, "/imgs/logos"),
    })),
  };
}
