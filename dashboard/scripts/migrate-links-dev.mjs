import { readFile } from "node:fs/promises";
import { MongoClient } from "mongodb";

const dev = process.env.MONGODB_URI_DEV;
const prod = process.env.MONGODB_URI;
if (process.env.NODE_ENV !== "development" || process.env.DB_PROD || !dev || !prod ||
    !process.env.MONGODB_DATABASE || new URL(dev).host === new URL(prod).host) {
  throw new Error("Se requiere una base de desarrollo en un host distinto al de producción");
}
const readLegacy = async (path) =>
  JSON.parse(await readFile(new URL(`../../www/src/assets/${path}`, import.meta.url), "utf8"));
const [links, es, en] = await Promise.all([
  readLegacy("json/links.json"), readLegacy("i18n/es.json"), readLegacy("i18n/en.json"),
]);
const translate = (translations, key) => key.split(".").reduce((value, part) => value?.[part], translations);
const localized = (key) => {
  const spanish = translate(es, key);
  if (typeof spanish !== "string" || !spanish) throw new Error(`Falta la traducción ${key}`);
  const english = translate(en, key);
  return { es: spanish, en: typeof english === "string" && english ? english : spanish };
};
const items = links.map((link, ordering) => {
  if (!["primary", "secondary"].includes(link.button) || !link.icon?.startsWith("icon-")) {
    throw new Error(`Enlace antiguo inválido: ${ordering + 1}`);
  }
  const url = new URL(link.link);
  if (!["http:", "https:"].includes(url.protocol)) throw new Error(`URL inválida: ${ordering + 1}`);
  return { legacyKey: `angular-links-${ordering}`, title: localized(link.text), url: url.href,
    icon: link.icon.slice(5), button: link.button, ordering, published: true };
});

const client = new MongoClient(dev);
try {
  await client.connect();
  const db = client.db(process.env.MONGODB_DATABASE);
  const configs = db.collection("config");
  const config = await configs.findOne({ default: true });
  if (!config) throw new Error("No existe una configuración por defecto en desarrollo");
  const collection = db.collection("link_page");
  const migrations = db.collection("home_migrations");
  const key = "angular-links";
  const migrated = Boolean(await migrations.findOne({ key }));
  const routeMigrationKey = "angular-links-route";
  const routeMigrated = Boolean(await migrations.findOne({ key: routeMigrationKey }));
  const existingRoute = await db.collection("routes").findOne({ path: { $in: ["/links", "/links/"] } });
  const otherCount = await collection.countDocuments({ legacyKey: { $not: /^angular-links-\d+$/ } });
  if (!migrated && otherCount) throw new Error("Ya existen enlaces administrados; no se importará automáticamente");
  const pending = migrated ? [] : items.filter((item) => item.legacyKey);
  const existing = new Set((await collection.find({ legacyKey: { $in: pending.map((item) => item.legacyKey) } },
    { projection: { legacyKey: 1 } }).toArray()).map((item) => item.legacyKey));
  const missing = pending.filter((item) => !existing.has(item.legacyKey));
  const configUpdates = {};
  if (!migrated && config.linksTitle == null) configUpdates.linksTitle = localized("links.title");
  if (!migrated && config.linksSubtitle == null) configUpdates.linksSubtitle = localized("links.subtitle");
  console.log(JSON.stringify({ mode: process.argv.includes("--apply") ? "apply" : "dry-run",
    newLinks: missing.length, alreadyMigrated: migrated, createRoute: !routeMigrated && !existingRoute,
    configFields: Object.keys(configUpdates), s3Uploads: 0 }));
  if (process.argv.includes("--apply")) {
    for (const [field, value] of Object.entries(configUpdates)) {
      await configs.updateOne({ _id: config._id, [field]: null }, { $set: { [field]: value } });
    }
    for (const item of missing) {
      await collection.updateOne({ legacyKey: item.legacyKey }, { $setOnInsert: item }, { upsert: true });
    }
    if (!migrated) await migrations.updateOne({ key }, { $setOnInsert: { key, completedAt: new Date() } }, { upsert: true });
    if (!routeMigrated) {
      if (!existingRoute) await db.collection("routes").insertOne({
        path: "/links", name: { es: "Página de enlaces", en: "Links page" },
      });
      await migrations.updateOne({ key: routeMigrationKey }, { $setOnInsert: { key: routeMigrationKey, completedAt: new Date() } }, { upsert: true });
    }
  }
} finally {
  await client.close();
}
