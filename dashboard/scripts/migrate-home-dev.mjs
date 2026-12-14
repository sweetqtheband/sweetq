import { readFile } from "node:fs/promises";
import { MongoClient } from "mongodb";

const dev = process.env.MONGODB_URI_DEV;
const prod = process.env.MONGODB_URI;
if (
  process.env.NODE_ENV !== "development" ||
  process.env.DB_PROD ||
  !dev || !prod || !process.env.MONGODB_DATABASE ||
  new URL(dev).host === new URL(prod).host
) {
  throw new Error("Se requiere una base de desarrollo en un host distinto al de producción");
}

const readLegacy = async (path) =>
  JSON.parse(await readFile(new URL(`../../www/src/assets/${path}`, import.meta.url), "utf8"));
const [videos, news, translations] = await Promise.all([
  readLegacy("json/videos.json"),
  readLegacy("json/news.json"),
  readLegacy("i18n/es.json"),
]);
const translate = (key) => key?.split(".").reduce((value, part) => value?.[part], translations);
const homeVideos = videos.map((video) => {
  const id = new URL(video.url).pathname.split("/").pop();
  const title = translate(`videoLabel.${video.id}`);
  if (!title || !/^[\w-]{11}$/.test(id)) throw new Error(`Vídeo antiguo inválido: ${video.id}`);
  return { title, url: video.url, cover: `https://i.ytimg.com/vi/${id}/hqdefault.jpg` };
});

const socials = [
  { name: "YouTube Music", link: "https://music.youtube.com/channel/UC_O66d_uvnaMYUh-kDwY-EA", placement: "platforms" },
  { name: "Spotify", link: "https://open.spotify.com/intl-es/artist/74Vs2gSCwnlCiV4yjaFIMb", placement: "platforms" },
  { name: "Apple Music", link: "https://music.apple.com/es/artist/sweet-q/1092144349", placement: "platforms" },
  { name: "Amazon Music", link: "https://www.amazon.com/music/player/artists/B01CT0X85M/sweet-q", placement: "platforms" },
  { name: "Facebook", link: "https://www.facebook.com/sweetqtheband", placement: "contact" },
  { name: "X", link: "https://www.x.com/sweetqtheband", placement: "contact" },
  { name: "Instagram", link: "https://www.instagram.com/sweetqtheband", placement: "contact" },
  { name: "YouTube", link: "https://www.youtube.com/sweetqtheband", placement: "contact" },
  { name: "TikTok", link: "https://www.tiktok.com/@sweetqtheband", placement: "contact" },
];

const client = new MongoClient(dev);
try {
  await client.connect();
  const db = client.db(process.env.MONGODB_DATABASE);
  const configs = db.collection("config");
  const config = await configs.findOne({ default: true });
  if (!config) throw new Error("No existe una configuración por defecto en desarrollo");
  const socialCollection = db.collection("social_networks");
  const newsCollection = db.collection("news");
  const videosCollection = db.collection("videos");
  const migrations = db.collection("home_migrations");
  const migrationKey = `home-videos-${config._id}`;
  const videosMigrated = Boolean(await migrations.findOne({ key: migrationKey }));
  const addSocials = (await socialCollection.countDocuments()) === 0;
  const candidates = news.flatMap((item, index) => {
    const title = translate(item.title);
    const text = translate(item.text);
    if (!title || !text) {
      console.warn(`Se omite la noticia antigua ${index + 1}: faltan traducciones`);
      return [];
    }
    return [{
      homeLegacyKey: `angular-home-${index}`,
      title,
      subtitle: translate(item.subtitle),
      text,
      type: item.spotifyHref ? "release" : item.youtubeHref ? "video" : "news",
      link: item.href || item.youtubeHref || item.spotifyHref,
      linkType: item.youtubeHref ? "youtube" : item.spotifyHref ? "spotify" : "link",
      button: Boolean(item.button),
      buttonText: translate(item.button),
      published: true,
      publishAt: new Date(0),
    }];
  });
  const pendingNews = [];
  for (const item of candidates) {
    if (!await newsCollection.findOne({ $or: [{ homeLegacyKey: item.homeLegacyKey }, { title: item.title, link: item.link }] })) {
      pendingNews.push(item);
    }
  }
  const updates = {};
  if (config.homeVideos == null) updates.homeVideos = JSON.stringify(homeVideos, null, 2);
  if (config.contactEmail == null) updates.contactEmail = "hola@sweetq.es";
  const sourceVideos = config.homeVideos == null ? homeVideos
    : typeof config.homeVideos === "string" ? JSON.parse(config.homeVideos) : config.homeVideos;
  if (!Array.isArray(sourceVideos)) throw new Error("homeVideos debe ser una lista");
  const pendingVideos = [];
  for (const [ordering, item] of sourceVideos.entries()) {
    if (!item || typeof item.title !== "string" || !item.title.trim() || typeof item.url !== "string") {
      throw new Error(`Vídeo ${ordering + 1} sin título o URL`);
    }
    const url = new URL(item.url);
    const id = url.hostname === "youtu.be" ? url.pathname.slice(1)
      : ["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtube-nocookie.com", "www.youtube-nocookie.com"].includes(url.hostname)
        ? /^\/(embed|shorts|live)\//.test(url.pathname) ? url.pathname.split("/")[2] : url.searchParams.get("v")
        : null;
    if (!["http:", "https:"].includes(url.protocol) || !id || !/^[\w-]{11}$/.test(id)) {
      throw new Error(`Vídeo ${ordering + 1} con URL de YouTube inválida`);
    }
    if (item.cover) {
      const cover = new URL(item.cover);
      if (!["http:", "https:"].includes(cover.protocol)) throw new Error(`Portada inválida en vídeo ${ordering + 1}`);
    }
    const homeLegacyKey = `config-${config._id}-${ordering}`;
    if (!videosMigrated && !await videosCollection.findOne({ homeLegacyKey })) {
      pendingVideos.push({
        homeLegacyKey, title: item.title, url: item.url, ...(item.cover ? { coverUrl: item.cover } : {}),
        ordering, published: true, publishAt: new Date(0),
      });
    }
  }
  const legacyQuery = { published: { $ne: false }, publishAt: { $exists: false } };
  const missingPublishedQuery = { published: { $exists: false } };
  const [newsWithoutDate, videosWithoutDate] = await Promise.all([
    newsCollection.countDocuments(legacyQuery),
    videosCollection.countDocuments(legacyQuery),
  ]);
  const otherVideoConfigs = await configs.countDocuments({ _id: { $ne: config._id }, homeVideos: { $exists: true, $ne: config.homeVideos ?? null } });
  if (otherVideoConfigs) console.warn(`Hay ${otherVideoConfigs} configuraciones adicionales con vídeos distintos; revísalas manualmente`);
  console.log(JSON.stringify({
    mode: process.argv.includes("--apply") ? "apply" : "dry-run",
    configFields: Object.keys(updates),
    videos: pendingVideos.length,
    videosAlreadyMigrated: videosMigrated,
    socialNetworks: addSocials ? socials.length : 0,
    news: pendingNews.length,
    backfillPublicationDates: { news: newsWithoutDate, videos: videosWithoutDate },
    s3Uploads: 0,
  }));
  if (process.argv.includes("--apply")) {
    for (const [field, value] of Object.entries(updates)) {
      await configs.updateOne({ _id: config._id, [field]: null }, { $set: { [field]: value } });
    }
    if (addSocials) {
      await socialCollection.insertMany(socials.map((item, ordering) => ({ ...item, ordering, published: true })));
    }
    for (const item of pendingNews) {
      await newsCollection.updateOne({ homeLegacyKey: item.homeLegacyKey }, { $setOnInsert: item }, { upsert: true });
    }
    for (const item of pendingVideos) {
      await videosCollection.updateOne({ homeLegacyKey: item.homeLegacyKey }, { $setOnInsert: item }, { upsert: true });
    }
    if (!videosMigrated) {
      await migrations.updateOne({ key: migrationKey }, { $setOnInsert: { key: migrationKey, completedAt: new Date() } }, { upsert: true });
    }
    for (const collection of [newsCollection, videosCollection]) {
      await collection.updateMany(legacyQuery, { $set: { publishAt: new Date(0) } });
      await collection.updateMany(missingPublishedQuery, { $set: { published: true } });
    }
  }
} finally {
  await client.close();
}
