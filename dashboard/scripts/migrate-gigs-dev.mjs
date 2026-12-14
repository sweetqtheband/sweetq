import { readFile } from "node:fs/promises";
import { MongoClient, ObjectId } from "mongodb";
import sanitizeHtml from "sanitize-html";

const dev = process.env.MONGODB_URI_DEV;
const prod = process.env.MONGODB_URI;
if (process.env.NODE_ENV !== "development" || process.env.DB_PROD || !dev || !prod ||
    !process.env.MONGODB_DATABASE || new URL(dev).host === new URL(prod).host) {
  throw new Error("Se requiere una base de desarrollo en un host distinto al de producción");
}

const readLegacy = async (name) =>
  JSON.parse(await readFile(new URL(`../../www/src/assets/json/${name}.json`, import.meta.url), "utf8"));
const [gigs, legacyBands] = await Promise.all([readLegacy("gigs"), readLegacy("bands")]);
const provinces = {
  Valencia: "Valencia", Málaga: "Málaga", Madrid: "Madrid", Logroño: "La Rioja",
  "Berceo (La Rioja)": "La Rioja", "Leganés (Madrid)": "Madrid",
  "Caleruega (Burgos)": "Burgos", "Benavente (Zamora)": "Zamora",
  Zaragoza: "Zaragoza", Murcia: "Murcia", Granada: "Granada", Sevilla: "Sevilla",
};
const normalize = (value) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const plain = (value) => sanitizeHtml(value, { allowedTags: [], allowedAttributes: {} }).trim();
const client = new MongoClient(dev);
try {
  await client.connect();
  const db = client.db(process.env.MONGODB_DATABASE);
  const [existingGigs, existingBands, states, cities] = await Promise.all([
    db.collection("gigs").find().toArray(),
    db.collection("bands").find().toArray(),
    db.collection("states").find({ country_id: "205" }).toArray(),
    db.collection("cities").find().toArray(),
  ]);
  const bandsByLegacyId = new Map(legacyBands.map((band) => [band.id, band]));
  const newBands = [];
  const newCities = [];
  const newGigs = [];
  const mapsToAdd = [];
  let nextCityId = -1;
  const sourceKeys = new Set();

  for (const gig of gigs) {
    const date = gig.date?.slice(0, 10);
    const title = plain(gig.venue || "");
    const key = `${date}|${title}|${gig.address}`;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date || "") || !title || !gig.address || sourceKeys.has(key)) {
      throw new Error(`Concierto antiguo inválido o duplicado: ${key}`);
    }
    sourceKeys.add(key);
    const matches = existingGigs.filter((item) =>
      String(item.date).slice(0, 10) === date && item.title === title && item.venue === gig.address);
    if (matches.length > 1) throw new Error(`Hay varios conciertos coincidentes: ${key}`);
    if (matches.length) {
      if (!matches[0].map && gig.map) mapsToAdd.push({ id: matches[0]._id, map: gig.map });
      continue;
    }

    const province = provinces[gig.city];
    if (!province) throw new Error(`Provincia no identificada para ${gig.city}`);
    const stateMatches = states.filter((state) => normalize(state.name?.es || "") === normalize(province));
    if (stateMatches.length !== 1) throw new Error(`Provincia ambigua o inexistente: ${province}`);
    const state = stateMatches[0];
    const cityName = gig.city.replace(/ \([^)]+\)$/, "");
    let city = [...cities, ...newCities].find((item) =>
      String(item.state_id) === String(state.id) && normalize(item.name?.es || "") === normalize(cityName));
    if (!city) {
      while ([...cities, ...newCities].some((item) => String(item.id) === String(nextCityId))) nextCityId--;
      city = { _id: new ObjectId(), id: String(nextCityId--), state_id: String(state.id), name: { es: cityName, en: cityName } };
      newCities.push(city);
    }
    const bandIds = gig.bands.map((id) => {
      const source = bandsByLegacyId.get(id);
      if (!source) throw new Error(`Banda ${id} no encontrada en ${key}`);
      const matches = [...existingBands, ...newBands].filter((band) => normalize(band.name) === normalize(source.name));
      if (matches.length > 1) throw new Error(`Banda ambigua: ${source.name}`);
      let band = matches[0];
      if (!band) {
        band = { _id: new ObjectId(), name: source.name, ...(source.facebook && { facebook: source.facebook }),
          ...(source.instagram && { instagram: source.instagram }) };
        newBands.push(band);
      }
      return String(band._id);
    });
    newGigs.push({
      date, country: 205, state: Number(state.id), city: Number(city.id), cityDisplay: gig.city,
      title, venue: gig.address, bands: bandIds,
      ...(gig.hour && { hour: gig.hour }), ...(gig.map && { map: gig.map }),
      ...(gig.event && { event: gig.event }), ...(gig.tickets && { tickets: gig.tickets }),
    });
  }
  console.log(JSON.stringify({ mode: process.argv.includes("--apply") ? "apply" : "dry-run",
    sourceGigs: gigs.length, existingGigs: existingGigs.length, newGigs: newGigs.length,
    newBands: newBands.length, newCities: newCities.length, mapsToAdd: mapsToAdd.length }));
  if (process.argv.includes("--apply")) {
    if (newCities.length) await db.collection("cities").insertMany(newCities);
    if (newBands.length) await db.collection("bands").insertMany(newBands);
    if (newGigs.length) await db.collection("gigs").insertMany(newGigs);
    for (const item of mapsToAdd) {
      await db.collection("gigs").updateOne({ _id: item.id, map: { $in: [null, ""] } }, { $set: { map: item.map } });
    }
  }
} finally {
  await client.close();
}
