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
  const updates: Array<{ slug: string; active?: boolean; newSlug?: string; url?: string }> = [];
  const creates: Array<{ url: string; slug?: string }> = [];
  const deletions: string[] = [];
  let rejectCreate = true;
  let rejectDestination = false;
  try {
    const { Auth } = await import("../app/services/auth");
    const { default: ShortLinksView } = await import("../app/(pages)/admin/short-links/view");
    const { ToastProvider } = await import("../app/providers/toast");
    t.mock.method(Auth, "isAuth", async () => true);
    t.mock.method(globalThis, "fetch", async (input, init) => {
      if (init?.method === "POST") {
        creates.push(JSON.parse(String(init.body)));
        if (rejectCreate) return Response.json({ error: "slugTaken" }, { status: 409 });
        return Response.json(link);
      }
      if (init?.method === "PATCH") {
        const update = JSON.parse(String(init.body));
        updates.push(update);
        if (update.url && rejectDestination) return Response.json({ error: "invalidDestination" }, { status: 400 });
        if (update.active !== undefined) link.active = update.active;
        if (update.url) link.url = update.url;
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
      shortUrl: "Short URL", devices: "Devices", referrers: "Referrers", days: "Days",
      close: "Close", add: "Add", create: "Create", refresh: "Refresh", save: "Save", delete: "Delete", copy: "Copy",
      slugTaken: "Slug already taken", invalidDestination: "Invalid destination", partialSave: "Identifier saved; destination failed.",
      clicks: "Clicks", firstClick: "First", lastClick: "Last",
      deleteConfirm: "Confirm delete", deleteWarning: "Permanently delete", cancel: "Cancel",
      saved: "Saved", deleted: "Deleted", viewFile: "View file",
    };
    await act(async () => root.render(<ToastProvider><ShortLinksView translations={translations} /></ToastProvider>));
    assert.equal(dom.window.document.querySelector(".cds--data-table-header"), null);
    assert.equal(dom.window.document.getElementById("short-link-url"), null);
    assert.ok(dom.window.document.querySelector(".cds--table-toolbar"));
    await act(async () => [...dom.window.document.querySelectorAll("button")].find((item) => item.textContent === "Add")!.click());
    const panel = dom.window.document.querySelector(".panel")!;
    assert.ok(panel.classList.contains("open"));
    assert.equal(panel.querySelector("h3")?.textContent, "Add");
    assert.equal(panel.querySelector("footer button")?.textContent, "Create");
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
    assert.ok(panel.classList.contains("open"));
    assert.match(dom.window.document.querySelector(".toast-container")!.textContent!, /Slug already taken/);
    rejectCreate = false;
    await act(async () => [...dom.window.document.querySelectorAll("button")].find((item) => item.textContent === "Create")!.click());
    assert.deepEqual(creates, [
      { url: "https://example.org/new", slug: "custom" },
      { url: "https://example.org/new", slug: "custom" },
    ]);
    assert.equal(panel.classList.contains("open"), false);
    const row = dom.window.document.querySelector<HTMLTableRowElement>(".short-links__row")!;
    assert.equal(row.tabIndex, 0);
    const linkElement = row.querySelector("a")!;
    assert.equal(linkElement.getAttribute("href"), link.shortUrl);
    assert.equal(linkElement.getAttribute("target"), "_blank");
    assert.equal(linkElement.querySelector("button"), null);
    assert.equal(dom.window.document.getElementById(linkElement.getAttribute("aria-labelledby")!)?.textContent, "View file");
    linkElement.addEventListener("click", (event) => event.preventDefault());
    await act(async () => linkElement.click());
    assert.equal(panel.classList.contains("open"), false);
    await act(async () => row.cells[1].click());
    assert.ok(panel.classList.contains("open"));
    assert.equal(row.getAttribute("aria-expanded"), "true");
    assert.ok(dom.window.document.getElementById(row.getAttribute("aria-controls")!));
    assert.ok(panel.querySelector(".close svg"));
    const shortUrl = panel.querySelector<HTMLInputElement>("#short-link-current-url")!;
    assert.equal(shortUrl.value, link.shortUrl);
    assert.equal(shortUrl.readOnly, true);
    assert.equal(panel.querySelector('label[for="short-link-current-url"]')?.textContent, "Short URL");
    assert.ok(shortUrl.closest(".short-links__copy-row")?.querySelector("button")?.textContent?.includes("Copy"));
    assert.deepEqual([...panel.querySelectorAll(".short-links__stat h5")].map((heading) => heading.textContent),
      ["Clicks", "Devices", "Referrers", "Days"]);
    assert.equal(panel.querySelectorAll(".short-links__stat").length, 4);
    const footer = panel.querySelector<HTMLElement>("footer")!;
    const saveButton = () => [...panel.querySelectorAll("footer button")].find((item) => item.textContent === "Save")!;
    assert.equal(saveButton().disabled, true);
    const footerButtons = [...footer.querySelectorAll("button")];
    assert.equal(footerButtons[0].textContent, "Disable");
    assert.ok(footerButtons[1].textContent?.endsWith("Delete"));
    assert.equal(footerButtons[2].textContent, "Save");
    assert.ok(footerButtons.every((button) => button.classList.contains("cds--btn--md")));
    assert.match(dom.window.document.body.textContent!, /Mobile: 3/);
    assert.match(dom.window.document.body.textContent!, /example.net: 3/);
    assert.match(dom.window.document.body.textContent!, /2026-01-01: 3/);
    await act(async () => panel.querySelector<HTMLElement>(".close")!.click());
    assert.equal(panel.classList.contains("open"), false);
    await act(async () => panel.dispatchEvent(new dom.window.Event("transitionend")));
    await act(async () => row.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    assert.ok(panel.classList.contains("open"));
    await setInput("short-link-edit-slug", "new-name");
    await setInput("short-link-edit", "https://example.org/changed");
    await act(async () => [...dom.window.document.querySelectorAll("button")].find((item) => item.textContent === "Disable")!.click());
    assert.deepEqual(updates, [{ slug: "sabcdefghijklmnop", active: false }]);
    assert.ok([...dom.window.document.querySelectorAll("button")].some((item) => item.textContent === "Enable"));
    assert.equal(panel.querySelector<HTMLInputElement>("#short-link-edit")?.value, "https://example.org/changed");
    assert.equal(panel.querySelector<HTMLInputElement>("#short-link-edit-slug")?.value, "new-name");
    await act(async () => saveButton().click());
    assert.deepEqual(updates[1], { slug: "sabcdefghijklmnop", newSlug: "new-name" });
    assert.deepEqual(updates[2], { slug: "new-name", url: "https://example.org/changed" });
    assert.equal(panel.querySelector<HTMLInputElement>("#short-link-current-url")?.value,
      "https://tracking.example.org/s/new-name");
    assert.equal(saveButton().disabled, true);
    await setInput("short-link-edit-slug", "another-name");
    await setInput("short-link-edit", "https://example.org/retry");
    rejectDestination = true;
    await act(async () => saveButton().click());
    assert.deepEqual(updates.slice(3), [
      { slug: "new-name", newSlug: "another-name" },
      { slug: "another-name", url: "https://example.org/retry" },
    ]);
    assert.match(dom.window.document.querySelector(".toast-container")!.textContent!, /Identifier saved; destination failed\. Invalid destination/);
    assert.equal(panel.querySelector<HTMLInputElement>("#short-link-edit")?.value, "https://example.org/retry");
    assert.equal(panel.querySelector<HTMLInputElement>("#short-link-current-url")?.value,
      "https://tracking.example.org/s/another-name");
    rejectDestination = false;
    await act(async () => saveButton().click());
    assert.deepEqual(updates.at(-1), { slug: "another-name", url: "https://example.org/retry" });
    const updatedRow = dom.window.document.querySelector<HTMLTableRowElement>(".short-links__row")!;
    assert.equal(updatedRow.getAttribute("aria-expanded"), "true");
    const deleteButton = [...panel.querySelectorAll("button")].find((item) => item.textContent?.endsWith("Delete"));
    assert.ok(deleteButton, JSON.stringify([...panel.querySelectorAll("button")].map((item) => item.textContent)));
    await act(async () => deleteButton.click());
    assert.match(panel.textContent!, /Permanently delete/);
    assert.deepEqual(deletions, []);
    await act(async () => [...panel.querySelectorAll("button")].find((item) => item.textContent?.endsWith("Confirm delete"))!.click());
    assert.deepEqual(deletions, ["another-name"]);
    assert.equal(panel.classList.contains("open"), false);
    assert.match(dom.window.document.querySelector(".toast-container")!.textContent!, /Saved/);
    assert.match(dom.window.document.querySelector(".toast-container")!.textContent!, /Deleted/);
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
    keys.forEach((key, index) => {
      if (old[index]) Object.defineProperty(globalThis, key, old[index]!);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
});
