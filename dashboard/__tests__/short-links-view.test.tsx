import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import React, { act } from "react";

register("./fixtures/style-loader.mjs", import.meta.url);

test("short-link dashboard creates, edits and deletes links in the shared panel", async (t) => {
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
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(dom.window.document.getElementById("root")!);
  const link = { slug: "sabcdefghijklmnop", url: "https://example.org/", shortUrl: "https://tracking.example.org/s/sabcdefghijklmnop", active: true, source: "standalone" };
  const updates: Array<{ slug: string; active?: boolean; newSlug?: string }> = [];
  const creates: Array<{ url: string; slug?: string }> = [];
  const deletions: string[] = [];
  try {
    const { Auth } = await import("../app/services/auth");
    const { default: ShortLinksView } = await import("../app/(pages)/admin/short-links/view");
    t.mock.method(Auth, "isAuth", async () => true);
    t.mock.method(globalThis, "fetch", async (input, init) => {
      if (init?.method === "POST") {
        creates.push(JSON.parse(String(init.body)));
        return Response.json(link);
      }
      if (init?.method === "PATCH") {
        const update = JSON.parse(String(init.body));
        updates.push(update);
        if (update.active !== undefined) link.active = update.active;
        if (update.newSlug) {
          link.slug = update.newSlug;
          link.shortUrl = `https://tracking.example.org/s/${update.newSlug}`;
        }
        return Response.json(link);
      }
      if (init?.method === "DELETE") {
        deletions.push(JSON.parse(String(init.body)).slug);
        return Response.json({ deleted: true });
      }
      if (String(input).includes("?slug=")) {
        return Response.json({
          link, clicks: 3, firstClick: null, lastClick: null,
          devices: [{ _id: "mobile", count: 3 }], referrers: [{ _id: "example.net", count: 3 }],
          referrersTruncated: false, days: [{ _id: "2026-01-01", count: 3 }],
        });
      }
      return Response.json({ items: deletions.length ? [] : [link], has_more: false, next_cursor: null });
    });
    const translations = {
      title: "Short links", details: "Details", disable: "Disable", enable: "Enable", mobile: "Mobile",
      close: "Close", create: "Create", saveSlug: "Save slug", delete: "Delete",
      deleteConfirm: "Confirm delete", deleteWarning: "Permanently delete", cancel: "Cancel",
    };
    await act(async () => root.render(<ShortLinksView translations={translations} />));
    const setInput = async (id: string, value: string) => {
      const input = dom.window.document.getElementById(id) as HTMLInputElement;
      await act(async () => {
        Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value")!.set!.call(input, value);
        input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
      });
    };
    await setInput("short-link-url", "https://example.org/new");
    await setInput("short-link-slug", "custom");
    await act(async () => [...dom.window.document.querySelectorAll("button")].find((item) => item.textContent === "Create")!.click());
    assert.deepEqual(creates, [{ url: "https://example.org/new", slug: "custom" }]);
    const button = () => [...dom.window.document.querySelectorAll("button")].find((item) => item.textContent === "Details")!;
    await act(async () => button().click());
    const panel = dom.window.document.querySelector(".panel")!;
    assert.ok(panel.classList.contains("open"));
    assert.ok(panel.querySelector(".close svg"));
    assert.match(dom.window.document.body.textContent!, /Mobile: 3/);
    assert.match(dom.window.document.body.textContent!, /example.net: 3/);
    assert.match(dom.window.document.body.textContent!, /2026-01-01: 3/);
    await act(async () => panel.querySelector<HTMLElement>(".close")!.click());
    assert.equal(panel.classList.contains("open"), false);
    await act(async () => panel.dispatchEvent(new dom.window.Event("transitionend")));
    await act(async () => button().click());
    assert.ok(panel.classList.contains("open"));
    await act(async () => [...dom.window.document.querySelectorAll("button")].find((item) => item.textContent === "Disable")!.click());
    assert.deepEqual(updates, [{ slug: link.slug, active: false }]);
    assert.ok([...dom.window.document.querySelectorAll("button")].some((item) => item.textContent === "Enable"));
    await setInput("short-link-edit-slug", "new-name");
    await act(async () => [...dom.window.document.querySelectorAll("button")].find((item) => item.textContent === "Save slug")!.click());
    assert.deepEqual(updates[1], { slug: "sabcdefghijklmnop", newSlug: "new-name" });
    assert.match(panel.textContent!, /tracking\.example\.org\/s\/new-name/);
    const deleteButton = [...panel.querySelectorAll("button")].find((item) => item.textContent?.endsWith("Delete"));
    assert.ok(deleteButton, JSON.stringify([...panel.querySelectorAll("button")].map((item) => item.textContent)));
    await act(async () => deleteButton.click());
    assert.match(panel.textContent!, /Permanently delete/);
    assert.deepEqual(deletions, []);
    await act(async () => [...panel.querySelectorAll("button")].find((item) => item.textContent?.endsWith("Confirm delete"))!.click());
    assert.deepEqual(deletions, ["new-name"]);
    assert.equal(panel.classList.contains("open"), false);
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
    keys.forEach((key, index) => {
      if (old[index]) Object.defineProperty(globalThis, key, old[index]!);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
});
