import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { MongoClient } from "mongodb";
import { linkIcons, Model } from "../app/models/linkPage";
import {
  createShortLink, deleteShortLink, shortLinkCollections, updateShortLink,
} from "../app/services/api/short-links";
import { linkPageShortLinkOptions, validateLinkPageShortLink } from "../app/services/api/linkPageShortLinks";

test("the icon selector covers the original Links icon stylesheet", async () => {
  const css = await readFile(new URL("../../www/src/assets/css/icons.css", import.meta.url), "utf8");
  const icons = new Set([...css.matchAll(/\.icon-([\w-]+):before/g)].map((match) => match[1]));
  assert.deepEqual(new Set(linkIcons.filter((icon) => icon !== "none")), icons);
});

test("link entries require a valid destination and support every original icon", () => {
  for (const icon of linkIcons) {
    assert.equal(Model({ title: { es: "Prueba" }, url: "https://example.test", icon }).icon, icon);
  }
  assert.throws(() => Model({ title: { es: "Prueba" }, url: "javascript:alert(1)" }), /válida/);
  assert.throws(() => Model({ title: { es: "Prueba" }, shortLinkCode: "none" }), /URL/);
  assert.throws(() => Model({ title: { es: "" }, url: "https://example.test" }), /título/);
  assert.equal(Model({ title: { es: "Prueba" }, shortLinkCode: "s0123456789abcdef" }).shortLinkCode,
    "s0123456789abcdef");
});

test("published links follow short-link renames and hide disabled or deleted destinations", {
  skip: !process.env.EMAIL_TEST_MONGO_URI,
}, async () => {
  const uri = process.env.EMAIL_TEST_MONGO_URI!;
  const dbName = `link_page_test_${randomUUID().replaceAll("-", "")}`;
  process.env.NODE_ENV = "development";
  process.env.MONGODB_URI_DEV = uri;
  process.env.MONGODB_DATABASE = dbName;
  process.env.NEXT_PUBLIC_URL = "https://example.test";
  delete process.env.DB_PROD;
  const client = new MongoClient(uri);
  const db = client.db(dbName);
  try {
    const collections = shortLinkCollections(db);
    await createShortLink(collections, { url: "https://destination.test/", slug: "first" });
    const alias = await collections.aliases.findOne({ slug: "first" });
    assert.ok(alias);
    const code = alias.target;
    await validateLinkPageShortLink(db, code);
    assert.ok((await linkPageShortLinkOptions(db)).some((item) => item.id === code));
    await db.collection("link_page").insertMany([
      { title: { es: "Segundo" }, url: "https://second.test/", icon: "gigs", button: "secondary", ordering: 2, published: true },
      { title: { es: "Primero" }, shortLinkCode: code, icon: "spotify", button: "primary", ordering: 1, published: true },
      { title: { es: "Borrador" }, url: "https://draft.test/", icon: "none", button: "primary", ordering: 0, published: false },
    ]);
    const { getLinksContent } = await import("../app/links/data");
    let items = await getLinksContent("es");
    assert.deepEqual(items.map((item) => item.title), ["Primero", "Segundo"]);
    assert.equal(items[0].url, "/s/first");
    const collection = db.collection("link_page");
    const ordered = await collection.find().sort({ ordering: 1, _id: 1 }).toArray();
    const ids = ordered.map((item) => String(item._id));
    const { reorderLinkPage } = await import("../app/services/api/linkPage");
    await reorderLinkPage(collection, ids.slice(1), [ids[2], ids[1]]);
    assert.deepEqual((await getLinksContent("es")).map((item) => item.title), ["Segundo", "Primero"]);
    assert.deepEqual((await collection.find().sort({ ordering: 1 }).toArray()).map((item) => String(item._id)),
      [ids[0], ids[2], ids[1]]);
    await assert.rejects(() => reorderLinkPage(collection, ids.slice(1), [ids[2], ids[1]]), /ha cambiado/);
    await assert.rejects(() => reorderLinkPage(collection, [ids[0], ids[0]], [ids[0], ids[0]]), /no es válido/);
    await reorderLinkPage(collection, [ids[2], ids[1]], ids.slice(1));
    await updateShortLink(collections, { slug: "first", newSlug: "renamed" });
    items = await getLinksContent("es");
    assert.equal(items[0].url, "/s/renamed");
    assert.ok((await linkPageShortLinkOptions(db)).some((item) => item.id === code && item.value.startsWith("renamed")));
    await updateShortLink(collections, { slug: "renamed", active: false });
    assert.deepEqual((await getLinksContent("es")).map((item) => item.title), ["Segundo"]);
    await deleteShortLink(collections, "renamed");
    await assert.rejects(() => validateLinkPageShortLink(db, code), /ya no existe/);
    assert.deepEqual((await getLinksContent("es")).map((item) => item.title), ["Segundo"]);
    await db.collection("config").insertMany([
      { name: "Default", default: true, description: { es: "Por defecto", en: "Default" },
        linksTitle: { es: "Sweet Q", en: "Sweet Q" }, linksSubtitle: { es: "Base", en: "Base" } },
      { name: "Programada global", from: new Date(0), linksTitle: { es: "No global" } },
      { name: "Links", linksTitle: { es: "Especial" }, description: { es: "Especial" } },
    ]);
    const specific = await db.collection("config").findOne({ name: "Links" });
    assert.ok(specific);
    await db.collection("routes").insertOne({ path: "/links", configId: String(specific._id) });
    const { validateRouteRequest } = await import("../app/services/api/route-validation");
    const routeRequest = (path: string, configId: string) => {
      const body = new FormData();
      body.set("path", path);
      body.set("configId", configId);
      return new Request("https://example.test/api/routes", { method: "POST", body });
    };
    await assert.rejects(() => validateRouteRequest(routeRequest("/links/", "none")), /Ya existe/);
    await assert.rejects(() => validateRouteRequest(routeRequest("/other", "config:000000000000000000000000")), /ya no existe/);
    await validateRouteRequest(routeRequest("/other", `config:${specific._id}`));
    const { getPublicConfig } = await import("../app/(pages)/home/data");
    const routeConfig = await getPublicConfig("/links");
    assert.deepEqual(routeConfig.linksTitle, { es: "Especial", en: "Sweet Q" });
    assert.deepEqual(routeConfig.description, { es: "Especial", en: "Default" });
    assert.deepEqual((await getPublicConfig("/other")).linksTitle, { es: "Sweet Q", en: "Sweet Q" });
    await db.collection("config").updateOne({ _id: specific._id }, { $set: { "linksTitle.es": "En caliente" } });
    assert.equal((await getPublicConfig("/links")).linksTitle?.es, "En caliente");
    await db.collection("config").updateOne({ _id: specific._id }, { $set: { from: new Date(Date.now() + 60_000) } });
    assert.equal((await getPublicConfig("/links")).linksTitle?.es, "Sweet Q");
  } finally {
    await db.dropDatabase();
    await client.close();
    const { getDb } = await import("../app/services/api/_db");
    await (await getDb()).client.close();
  }
});
