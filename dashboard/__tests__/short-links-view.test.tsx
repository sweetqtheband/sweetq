import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import React, { act } from "react";
import { createRoot } from "react-dom/client";

register("./fixtures/style-loader.mjs", import.meta.url);

test("short-link dashboard shows details and deactivates the selected link", async (t) => {
  const dom = new JSDOM("<div id='root'></div>", { url: "https://example.test/" });
  Object.defineProperty(dom.window, "matchMedia", {
    value: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  });
  const keys = ["window", "document", "navigator", "Element", "HTMLElement", "Node", "getComputedStyle", "localStorage", "IS_REACT_ACT_ENVIRONMENT", "React"] as const;
  const old = keys.map((key) => Object.getOwnPropertyDescriptor(globalThis, key));
  for (const key of ["window", "document", "navigator", "Element", "HTMLElement", "Node", "getComputedStyle", "localStorage"] as const) {
    Object.defineProperty(globalThis, key, { value: key === "window" ? dom.window : dom.window[key], configurable: true });
  }
  Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { value: true, configurable: true });
  Object.defineProperty(globalThis, "React", { value: React, configurable: true });
  const root = createRoot(dom.window.document.getElementById("root")!);
  const link = { slug: "sabcdefghijklmnop", url: "https://example.org/", shortUrl: "https://tracking.example.org/s/sabcdefghijklmnop", active: true, source: "standalone" };
  const updates: Array<{ slug: string; active: boolean }> = [];
  try {
    const { Auth } = await import("../app/services/auth");
    const { default: ShortLinksView } = await import("../app/(pages)/admin/short-links/view");
    t.mock.method(Auth, "isAuth", async () => true);
    t.mock.method(globalThis, "fetch", async (input, init) => {
      if (init?.method === "PATCH") {
        const update = JSON.parse(String(init.body));
        updates.push(update);
        link.active = update.active;
        return Response.json(link);
      }
      if (String(input).includes("?slug=")) {
        return Response.json({
          link, clicks: 3, firstClick: null, lastClick: null,
          devices: [{ _id: "mobile", count: 3 }], referrers: [{ _id: "example.net", count: 3 }],
          referrersTruncated: false, days: [{ _id: "2026-01-01", count: 3 }],
        });
      }
      return Response.json({ items: [link], has_more: false, next_cursor: null });
    });
    const translations = { title: "Short links", details: "Details", disable: "Disable", enable: "Enable", mobile: "Mobile" };
    await act(async () => root.render(<ShortLinksView translations={translations} />));
    const button = () => [...dom.window.document.querySelectorAll("button")].find((item) => item.textContent === "Details")!;
    await act(async () => button().click());
    assert.match(dom.window.document.body.textContent!, /Mobile: 3/);
    assert.match(dom.window.document.body.textContent!, /example.net: 3/);
    assert.match(dom.window.document.body.textContent!, /2026-01-01: 3/);
    await act(async () => [...dom.window.document.querySelectorAll("button")].find((item) => item.textContent === "Disable")!.click());
    assert.deepEqual(updates, [{ slug: link.slug, active: false }]);
    assert.ok([...dom.window.document.querySelectorAll("button")].some((item) => item.textContent === "Enable"));
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
    keys.forEach((key, index) => {
      if (old[index]) Object.defineProperty(globalThis, key, old[index]!);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
});
