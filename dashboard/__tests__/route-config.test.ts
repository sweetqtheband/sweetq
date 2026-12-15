import assert from "node:assert/strict";
import { test } from "node:test";
import { inheritConfig, matchRoute, normalizeRoutePattern } from "../app/services/route-config";
import { Model } from "../app/models/routes";

test("exact routes take priority over the most specific wildcard", () => {
  const routes = [
    { _id: "1", path: "/*" },
    { _id: "2", path: "/news/*" },
    { _id: "3", path: "/news/tour/*" },
    { _id: "4", path: "/news/tour/current" },
  ];
  assert.equal(matchRoute("/news/tour/current/", routes)?._id, "4");
  assert.equal(matchRoute("/news/tour/2027", routes)?._id, "3");
  assert.equal(matchRoute("/news/tour", routes)?._id, "3");
  assert.equal(matchRoute("/newsletter", routes)?._id, "1");
  assert.equal(matchRoute("/", routes)?._id, "1");
});

test("route patterns accept only a trailing prefix wildcard", () => {
  assert.equal(normalizeRoutePattern("/links/"), "/links");
  assert.equal(normalizeRoutePattern("/*"), "/*");
  for (const invalid of ["links", "/new*", "/news/*/other", "/news?x=1", "/a//b"]) {
    assert.throws(() => normalizeRoutePattern(invalid));
  }
  assert.throws(() => Model({ name: { es: "Links" }, path: "/links", configId: "bad" }));
});

test("route configuration inherits empty and missing fields, including languages", () => {
  const base = { _id: "base", description: { es: "Base", en: "Default" }, logo: "logo.png", published: true };
  const specific = { _id: "route", description: { es: "Ruta", en: "" }, logo: "", published: false };
  assert.deepEqual(inheritConfig(base, specific), {
    _id: "base", description: { es: "Ruta", en: "Default" }, logo: "logo.png", published: false,
  });
  assert.equal(base.description.es, "Base");
});
