import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import { createInstance } from "i18next";
import React, { act } from "react";
import { FIELD_TYPES } from "../app/constants";
import es from "../app/locales/es.json";
import en from "../app/locales/en.json";
import { SocialNetworks } from "../app/services/socialNetworks";
import { Documents } from "../app/services/documents";
import { Config } from "../app/services/config";
import { News } from "../app/services/news";
import { Videos } from "../app/services/videos";
import { AxiosHeaders } from "axios";

register("./fixtures/style-loader.mjs", import.meta.url);

test("news and video lists format dates, preserve edits and confirm deletion", async (t) => {
  const dom = new JSDOM("<div id='root'></div>", { url: "http://localhost/admin/news" });
  Object.defineProperty(dom.window, "matchMedia", {
    value: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  });
  const keys = ["window", "document", "navigator", "Element", "HTMLElement", "Node", "Event",
    "MutationObserver", "getComputedStyle", "IS_REACT_ACT_ENVIRONMENT", "React"] as const;
  const old = keys.map((key) => Object.getOwnPropertyDescriptor(globalThis, key));
  for (const key of ["window", "document", "navigator", "Element", "HTMLElement", "Node", "Event", "MutationObserver", "getComputedStyle"] as const) {
    Object.defineProperty(globalThis, key, { value: key === "window" ? dom.window : dom.window[key], configurable: true });
  }
  Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { value: true, configurable: true });
  Object.defineProperty(globalThis, "React", { value: React, configurable: true });
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(dom.window.document.getElementById("root")!);
  try {
    const { default: NewsView } = await import("../app/(pages)/admin/news/view");
    const { default: VideosView } = await import("../app/(pages)/admin/videos/view");
    const { ToastContext } = await import("../app/hooks/toast");
    const { SearchParamsContext, PathnameContext } = await import("next/dist/shared/lib/hooks-client-context.shared-runtime.js");
    const { AppRouterContext } = await import("next/dist/shared/lib/app-router-context.shared-runtime.js");
    const router = { replace() {}, push() {}, prefetch() {}, back() {}, forward() {}, refresh() {} };
    const toast = { toasts: [], addToast: () => "", updateToast() {} };
    const saved: Record<string, unknown>[] = [];
    const deleted: string[][] = [];
    for (const service of [News, Videos]) {
      t.mock.method(service, "getMethods", () => ({
        onSave: async (data: Record<string, unknown>) => {
          saved.push(data);
          return { data };
        },
        onDelete: async (ids: string[]) => { deleted.push(ids); return true; },
        onCopy: async () => true,
      }));
    }
    const publishAt = new Date(2030, 0, 2, 13, 5).toISOString();
    for (const [View, service, locale, expected] of [
      [NewsView, News, "es", "02/01/2030 13:05"],
      [VideosView, Videos, "en", "01/02/2030 13:05"],
    ] as const) {
      const i18n = createInstance();
      await i18n.init({ lng: locale, fallbackLng: "en", resources: { es: { translation: es }, en: { translation: en } } });
      const translations = {
        ...service.getTranslations({ i18n, t: i18n.t.bind(i18n) }, service),
        ...i18n.t("actions", { returnObjects: true }),
        save: "Save", close: "Close", delete: "Delete", cancel: "Cancel", uploader: "Upload",
      };
      await act(async () => root.render(
        <ToastContext.Provider value={toast}>
          <AppRouterContext.Provider value={router}>
            <PathnameContext.Provider value="/admin/news">
              <SearchParamsContext.Provider value={new URLSearchParams()}>
                <View fields={service.fields} translations={translations} pages={1} limit={10}
                  headers={[{ key: "title", header: "Title" }, { key: "publishAt", header: "Date" }]}
                  items={[
                    { _id: "1", title: { es: "Title", en: "Title" }, published: true, publishAt },
                    { _id: "2", title: { es: "Draft", en: "Draft" }, published: false },
                  ]} />
              </SearchParamsContext.Provider>
            </PathnameContext.Provider>
          </AppRouterContext.Provider>
        </ToastContext.Provider>
      ));
      const rows = dom.window.document.querySelectorAll("tbody tr");
      assert.equal(rows[0].querySelector(".cell-publishAt")?.textContent, expected);
      assert.equal(rows[1].querySelector(".cell-publishAt")?.textContent, "");
      await act(async () => rows[0].querySelector<HTMLElement>(".cell-title")!.click());
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 350)); });
      const hours = dom.window.document.querySelector<HTMLSelectElement>("#publishAt-hours")!;
      assert.equal(hours.value, "13");
      await act(async () => {
        hours.value = "14";
        hours.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
      });
      const save = [...dom.window.document.querySelectorAll("button")].find((button) => button.textContent === "Save")!;
      await act(async () => save.click());
      assert.equal(saved.at(-1)?.publishAt, new Date(2030, 0, 2, 14, 5).toISOString());
      assert.equal(dom.window.document.querySelector("tbody .cell-publishAt")?.textContent,
        expected.replace("13:05", "14:05"));
      await act(async () => dom.window.document.querySelector<HTMLInputElement>("tbody tr input[type=checkbox]")!.click());
      const deleteButton = [...dom.window.document.querySelectorAll("button")]
        .find((button) => button.textContent?.trim() === "Delete")!;
      assert.ok(deleteButton);
      await act(async () => deleteButton.click());
      const dialog = dom.window.document.querySelector<HTMLElement>('[role="dialog"]')!;
      assert.ok(dialog);
      assert.match(dialog.textContent!, /Title/);
      const confirm = dialog.querySelector<HTMLButtonElement>(".cds--btn--danger")!;
      assert.ok(confirm);
      await act(async () => confirm.click());
      assert.deepEqual(deleted.at(-1), ["1"]);
    }
  } finally {
    await act(async () => root.unmount());
    await new Promise((resolve) => setTimeout(resolve, 2200));
    dom.window.close();
    keys.forEach((key, index) => {
      if (old[index]) Object.defineProperty(globalThis, key, old[index]!);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
});

test("configuration panel saves the selected press kit document", async () => {
  const dom = new JSDOM("<div id='root'></div>", { url: "http://localhost/admin/config" });
  Object.defineProperty(dom.window, "matchMedia", {
    value: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  });
  const keys = ["window", "document", "navigator", "Element", "HTMLElement", "Node",
    "getComputedStyle", "IS_REACT_ACT_ENVIRONMENT", "React"] as const;
  const old = keys.map((key) => Object.getOwnPropertyDescriptor(globalThis, key));
  for (const key of ["window", "document", "navigator", "Element", "HTMLElement", "Node", "getComputedStyle"] as const) {
    Object.defineProperty(globalThis, key, { value: key === "window" ? dom.window : dom.window[key], configurable: true });
  }
  Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { value: true, configurable: true });
  Object.defineProperty(globalThis, "React", { value: React, configurable: true });
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(dom.window.document.getElementById("root")!);
  try {
    const { default: ListPanel } = await import("../app/components/layouts/list-panel");
    const { SearchParamsContext, PathnameContext } = await import("next/dist/shared/lib/hooks-client-context.shared-runtime.js");
    const { AppRouterContext } = await import("next/dist/shared/lib/app-router-context.shared-runtime.js");
    const router = { replace() {}, push() {}, prefetch() {}, back() {}, forward() {}, refresh() {} };
    const fields = {
      ...Config.fields,
      options: { ...Config.fields.options, pressKitDocument: { options: [
        { id: "none", value: "No document" }, { id: "doc1", value: "Press kit" }, { id: "doc2", value: "Dossier" },
      ] } },
    };
    const translations = {
      ...Config.getTranslations({ i18n: { languages: ["es"], language: "es" }, t: (key: string) => key }, { ...Config, fields }),
      save: "Save", close: "Close", uploader: "Upload",
    };
    let saved: Record<string, unknown> | undefined;
    await act(async () => root.render(
      <AppRouterContext.Provider value={router}>
        <PathnameContext.Provider value="/admin/config">
          <SearchParamsContext.Provider value={new URLSearchParams()}>
            <ListPanel id="" data={{ _id: "1", name: "Home", pressKitDocument: "doc1" }}
              fields={fields} translations={translations} onSave={async (data) => { saved = data; return true; }} />
          </SearchParamsContext.Provider>
        </PathnameContext.Provider>
      </AppRouterContext.Provider>
    ));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 350)); });
    const dropdown = dom.window.document.querySelector<HTMLElement>("#pressKitDocument")!;
    assert.ok(dropdown.textContent?.includes("Press kit"));
    const button = dropdown.querySelector<HTMLButtonElement>("button")!;
    await act(async () => button.click());
    const option = [...dom.window.document.querySelectorAll<HTMLElement>('[role="option"]')]
      .find((element) => element.textContent?.includes("Dossier"));
    assert.ok(option);
    await act(async () => option.click());
    const save = [...dom.window.document.querySelectorAll<HTMLButtonElement>("button")].find((item) => item.textContent === "Save")!;
    await act(async () => save.click());
    assert.equal(saved?.pressKitDocument, "doc2");
  } finally {
    await act(async () => root.unmount());
    await new Promise((resolve) => setTimeout(resolve, 2200));
    dom.window.close();
    keys.forEach((key, index) => {
      if (old[index]) Object.defineProperty(globalThis, key, old[index]!);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
});

test("documents report save and delete results through toasts", async (t) => {
    const dom = new JSDOM("<div id='root'></div>", { url: "http://localhost/admin/documents" });
    Object.defineProperty(dom.window, "matchMedia", {
      value: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    });

    const keys = ["window", "document", "navigator", "Element", "HTMLElement", "Node", "Event",
      "MutationObserver", "getComputedStyle", "IS_REACT_ACT_ENVIRONMENT", "React"] as const;
    const old = keys.map((key) => Object.getOwnPropertyDescriptor(globalThis, key));
    for (const key of ["window", "document", "navigator", "Element", "HTMLElement", "Node", "Event", "MutationObserver", "getComputedStyle"] as const) {
      Object.defineProperty(globalThis, key, { value: key === "window" ? dom.window : dom.window[key], configurable: true });
    }
    Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { value: true, configurable: true });
    Object.defineProperty(globalThis, "React", { value: React, configurable: true });
    const { createRoot } = await import("react-dom/client");
    const root = createRoot(dom.window.document.getElementById("root")!);
    try {
      const { default: DocumentsView } = await import("../app/(pages)/admin/documents/view");
      const { ToastProvider } = await import("../app/providers/toast");
      const { SearchParamsContext, PathnameContext } = await import("next/dist/shared/lib/hooks-client-context.shared-runtime.js");
      const { AppRouterContext } = await import("next/dist/shared/lib/app-router-context.shared-runtime.js");
      const router = { replace() {}, push() {}, prefetch() {}, back() {}, forward() {}, refresh() {} };
      let saveFails = true;
      t.mock.method(Documents, "getMethods", () => ({
        onSave: async (data: Record<string, unknown>) => saveFails ? false : ({ data }),
      }));
      t.mock.method(Documents, "deleteSelected", async () => ({
        data: {}, status: 200, statusText: "OK", headers: {}, config: { headers: new AxiosHeaders() },
      }));
      const i18n = createInstance();
      await i18n.init({ lng: "en", resources: { en: { translation: en } } });
      const translations = {
        ...Documents.getTranslations({ i18n, t: i18n.t.bind(i18n) }, Documents),
        ...i18n.t("actions", { returnObjects: true }),
        save: "Save", close: "Close", delete: "Delete", cancel: "Cancel",
        documentSaved: "Document saved", documentDeleted: "Documents deleted", documentSaveError: "Document save failed",
      };
      await act(async () => root.render(
        <ToastProvider><AppRouterContext.Provider value={router}>
          <PathnameContext.Provider value="/admin/documents">
            <SearchParamsContext.Provider value={new URLSearchParams()}>
              <DocumentsView fields={Documents.fields} translations={translations} pages={1} limit={10}
                headers={[{ key: "name", header: "Name" }]} items={[{ _id: "1", name: "Kit" }]} />
            </SearchParamsContext.Provider>
          </PathnameContext.Provider>
        </AppRouterContext.Provider></ToastProvider>
      ));
      await act(async () => dom.window.document.querySelector<HTMLElement>("tbody .cell-name")!.click());
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 350)); });
      await act(async () => [...dom.window.document.querySelectorAll("button")].find((button) => button.textContent === "Save")!.click());
      assert.match(dom.window.document.querySelector(".toast-container")!.textContent!, /Document save failed/);
      saveFails = false;
      await act(async () => [...dom.window.document.querySelectorAll("button")].find((button) => button.textContent === "Save")!.click());
      assert.match(dom.window.document.querySelector(".toast-container")!.textContent!, /Document saved/);
      await act(async () => dom.window.document.querySelector<HTMLInputElement>("tbody input[type=checkbox]")!.click());
      await act(async () => [...dom.window.document.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Delete")!.click());
      await act(async () => dom.window.document.querySelector<HTMLButtonElement>('[role="dialog"] .cds--btn--danger')!.click());
      assert.match(dom.window.document.querySelector(".toast-container")!.textContent!, /Documents deleted/);
    } finally {
      await act(async () => root.unmount());
      await new Promise((resolve) => setTimeout(resolve, 2200));
      dom.window.close();
      keys.forEach((key, index) => {
        if (old[index]) Object.defineProperty(globalThis, key, old[index]!);
        else Reflect.deleteProperty(globalThis, key);
      });
    }
  });

test("document panel displays its saved file and accepts only one PDF or ZIP", async () => {
  const dom = new JSDOM("<div id='root'></div>", { url: "http://localhost/admin/documents" });
  Object.defineProperty(dom.window, "matchMedia", {
    value: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  });
  const keys = ["window", "document", "navigator", "Element", "HTMLElement", "Node",
    "getComputedStyle", "IS_REACT_ACT_ENVIRONMENT", "React"] as const;
  const old = keys.map((key) => Object.getOwnPropertyDescriptor(globalThis, key));
  for (const key of ["window", "document", "navigator", "Element", "HTMLElement", "Node", "getComputedStyle"] as const) {
    Object.defineProperty(globalThis, key, { value: key === "window" ? dom.window : dom.window[key], configurable: true });
  }
  Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { value: true, configurable: true });
  Object.defineProperty(globalThis, "React", { value: React, configurable: true });
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(dom.window.document.getElementById("root")!);
  try {
    const { default: ListPanel } = await import("../app/components/layouts/list-panel");
    const { SearchParamsContext, PathnameContext } = await import("next/dist/shared/lib/hooks-client-context.shared-runtime.js");
    const { AppRouterContext } = await import("next/dist/shared/lib/app-router-context.shared-runtime.js");
    const router = { replace() {}, push() {}, prefetch() {}, back() {}, forward() {}, refresh() {} };
    const translations = {
      ...Documents.getTranslations({ i18n: { languages: ["es"], language: "es" }, t: (key: string) => key }, Documents),
      save: "Save", close: "Close", uploader: "Upload",
    };
    const panel = (data: Record<string, unknown>, key: string) => (
      <AppRouterContext.Provider value={router}>
        <PathnameContext.Provider value="/admin/documents">
          <SearchParamsContext.Provider value={new URLSearchParams()}>
            <ListPanel key={key} id="" data={data} fields={Documents.fields} translations={translations} />
          </SearchParamsContext.Provider>
        </PathnameContext.Provider>
      </AppRouterContext.Provider>
    );
    await act(async () => root.render(panel({ _id: "1", name: "Kit", file: "kit.zip", shortSlug: "sweetq-presskit" }, "existing")));
    assert.ok(dom.window.document.body.textContent?.includes("kit.zip"));
    assert.equal(dom.window.document.querySelector<HTMLInputElement>("#shortSlug")?.value, "sweetq-presskit");
    await act(async () => root.render(panel({ name: "" }, "new")));
    const upload = dom.window.document.querySelector<HTMLInputElement>("input[type=file]");
    assert.ok(upload);
    assert.equal(upload.multiple, false);
    assert.match(upload.accept, /\.pdf/);
    assert.match(upload.accept, /\.zip/);
  } finally {
    await act(async () => root.unmount());
    await new Promise((resolve) => setTimeout(resolve, 2200));
    dom.window.close();
    keys.forEach((key, index) => {
      if (old[index]) Object.defineProperty(globalThis, key, old[index]!);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
});

test("social network panel opens an existing entry with placement options", async () => {
  const dom = new JSDOM("<div id='root'></div>", { url: "http://localhost/admin/social-networks" });
  Object.defineProperty(dom.window, "matchMedia", {
    value: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  });
  const keys = ["window", "document", "navigator", "Element", "HTMLElement", "Node",
    "getComputedStyle", "IS_REACT_ACT_ENVIRONMENT", "React"] as const;
  const old = keys.map((key) => Object.getOwnPropertyDescriptor(globalThis, key));
  for (const key of ["window", "document", "navigator", "Element", "HTMLElement", "Node", "getComputedStyle"] as const) {
    Object.defineProperty(globalThis, key, { value: key === "window" ? dom.window : dom.window[key], configurable: true });
  }
  Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { value: true, configurable: true });
  Object.defineProperty(globalThis, "React", { value: React, configurable: true });
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(dom.window.document.getElementById("root")!);
  try {
    const { default: ListPanel } = await import("../app/components/layouts/list-panel");
    const { SearchParamsContext, PathnameContext } = await import("next/dist/shared/lib/hooks-client-context.shared-runtime.js");
    const { AppRouterContext } = await import("next/dist/shared/lib/app-router-context.shared-runtime.js");
    const router = { replace() {}, push() {}, prefetch() {}, back() {}, forward() {}, refresh() {} };
    const renderPanel = (data: Record<string, unknown>, translations: Record<string, unknown>, key: string) => (
      <AppRouterContext.Provider value={router}>
        <PathnameContext.Provider value="/admin/social-networks">
          <SearchParamsContext.Provider value={new URLSearchParams()}>
            <ListPanel key={key} id="" data={data} fields={SocialNetworks.fields} translations={translations} />
          </SearchParamsContext.Provider>
        </PathnameContext.Provider>
      </AppRouterContext.Provider>
    );
    for (const [locale, labels] of [
      ["es", ["Cabecera", "Pie de página", "Ambos"]],
      ["en", ["Header", "Footer", "Both"]],
    ] as const) {
      const i18n = createInstance();
      await i18n.init({ lng: locale, fallbackLng: "en", resources: { es: { translation: es }, en: { translation: en } } });
      const translations = {
        ...SocialNetworks.getTranslations({ i18n, t: i18n.t.bind(i18n) }, SocialNetworks),
        save: "Save", close: "Close", uploader: "Upload",
      };
      for (const [index, placement] of ["platforms", "contact", "both"].entries()) {
        assert.equal(translations.options.placement[placement], labels[index]);
      }
      if (locale === "es") {
        await act(async () => root.render(renderPanel({ _id: "1", name: "Spotify", logo: "logo.svg", link: "https://example.com", placement: "platforms", published: true }, translations, locale)));
        assert.equal(dom.window.document.querySelector<HTMLInputElement>("#name")?.value, "Spotify");
        assert.ok(dom.window.document.querySelector('img[alt="logo.svg"]'));
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 350)); });
        assert.ok(dom.window.document.querySelector("#placement")?.textContent?.includes(labels[0]));
      }
    }
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
    keys.forEach((key, index) => {
      if (old[index]) Object.defineProperty(globalThis, key, old[index]!);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
});

test("sortable social network rows distinguish a drag from a click", async () => {
  const dom = new JSDOM("<div id='root'></div>", { url: "http://localhost/admin/social-networks" });
  Object.defineProperty(dom.window, "matchMedia", {
    value: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  });
  const keys = ["window", "document", "navigator", "Element", "HTMLElement", "Node", "Event", "MutationObserver",
    "getComputedStyle", "IS_REACT_ACT_ENVIRONMENT", "React"] as const;
  const old = keys.map((key) => Object.getOwnPropertyDescriptor(globalThis, key));
  for (const key of ["window", "document", "navigator", "Element", "HTMLElement", "Node", "Event", "MutationObserver", "getComputedStyle"] as const) {
    Object.defineProperty(globalThis, key, { value: key === "window" ? dom.window : dom.window[key], configurable: true });
  }
  Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { value: true, configurable: true });
  Object.defineProperty(globalThis, "React", { value: React, configurable: true });
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(dom.window.document.getElementById("root")!);
  try {
    const { default: ListLayout } = await import("../app/components/layouts/list-layout");
    const { SearchParamsContext, PathnameContext } = await import("next/dist/shared/lib/hooks-client-context.shared-runtime.js");
    const { AppRouterContext } = await import("next/dist/shared/lib/app-router-context.shared-runtime.js");
    const router = { replace() {}, push() {}, prefetch() {}, back() {}, forward() {}, refresh() {} };
    const translations = {
      ...SocialNetworks.getTranslations({ i18n: { languages: ["es"], language: "es" }, t: (key: string) => key }, SocialNetworks),
      save: "Save", close: "Close", uploader: "Upload", add: "Add",
      selected: "Selected", selecteds: "Selected", selectedsShort: "Selected",
    };
    const sorts: string[][] = [];
    let rejectSort = false;
    await act(async () => root.render(
      <AppRouterContext.Provider value={router}>
        <PathnameContext.Provider value="/admin/social-networks">
          <SearchParamsContext.Provider value={new URLSearchParams()}>
            <ListLayout sortable fields={SocialNetworks.fields} translations={translations} pages={1} limit={10}
              headers={[{ key: "name", header: "Name", default: true }]}
              items={[
                { _id: "1", name: "Spotify", logo: "logo.svg", link: "https://example.com", placement: "platforms", published: true },
                { _id: "2", name: "Apple Music", link: "https://example.com", placement: "platforms", published: true },
              ]}
              onSort={async (items) => {
                sorts.push(items.map((item) => item._id));
                if (rejectSort) throw new Error("Unable to save order");
              }} />
          </SearchParamsContext.Provider>
        </PathnameContext.Provider>
      </AppRouterContext.Provider>
    ));
    const cell = dom.window.document.querySelector<HTMLElement>("tbody td.cell-name")!;
    const rows = dom.window.document.querySelectorAll<HTMLElement>("tbody tr");
    rows.forEach((row, index) => {
      row.getBoundingClientRect = () => new dom.window.DOMRect(0, index * 50, 200, 40);
    });
    const pointerDown = () => {
      const event = new dom.window.MouseEvent("pointerdown", { bubbles: true, button: 0, clientX: 20, clientY: 20 });
      Object.defineProperty(event, "isPrimary", { value: true });
      return event;
    };
    await act(async () => cell.dispatchEvent(pointerDown()));
    await act(async () => dom.window.document.dispatchEvent(new dom.window.MouseEvent("pointermove", {
      bubbles: true, button: 0, clientX: 20, clientY: 75,
    })));
    await act(async () => dom.window.document.dispatchEvent(new dom.window.MouseEvent("pointermove", {
      bubbles: true, button: 0, clientX: 20, clientY: 75,
    })));
    await act(async () => {
      cell.dispatchEvent(new dom.window.MouseEvent("pointerup", { bubbles: true, button: 0, clientX: 20, clientY: 75 }));
      cell.click();
    });
    assert.equal(dom.window.document.querySelector("#name"), null);
    assert.deepEqual(sorts, [["2", "1"]]);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 70)); });
    rejectSort = true;
    const reorderedRows = dom.window.document.querySelectorAll<HTMLElement>("tbody tr");
    reorderedRows.forEach((row, index) => {
      row.getBoundingClientRect = () => new dom.window.DOMRect(0, index * 50, 200, 40);
    });
    const firstCell = reorderedRows[0].querySelector<HTMLElement>("td.cell-name")!;
    const originalConsoleError = console.error;
    console.error = () => {};
    try {
      await act(async () => firstCell.dispatchEvent(pointerDown()));
      for (let i = 0; i < 2; i++) {
        await act(async () => dom.window.document.dispatchEvent(new dom.window.MouseEvent("pointermove", {
          bubbles: true, button: 0, clientX: 20, clientY: 75,
        })));
      }
      await act(async () => firstCell.dispatchEvent(new dom.window.MouseEvent("pointerup", {
        bubbles: true, button: 0, clientX: 20, clientY: 75,
      })));
    } finally {
      console.error = originalConsoleError;
    }
    assert.deepEqual(sorts, [["2", "1"], ["1", "2"]]);
    assert.deepEqual([...dom.window.document.querySelectorAll("tbody td.cell-name")].map((cell) => cell.textContent),
      ["Apple Music", "Spotify"]);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 70)); });
    const spotifyCell = [...dom.window.document.querySelectorAll<HTMLElement>("tbody td.cell-name")]
      .find((element) => element.textContent === "Spotify")!;
    await act(async () => {
      spotifyCell.dispatchEvent(pointerDown());
      spotifyCell.dispatchEvent(new dom.window.MouseEvent("pointerup", { bubbles: true, button: 0, clientX: 20, clientY: 20 }));
      spotifyCell.click();
    });
    assert.equal(dom.window.document.querySelector<HTMLInputElement>("#name")?.value, "Spotify");
    assert.ok(dom.window.document.querySelector(".panel")?.classList.contains("open"));
  } finally {
    await act(async () => root.unmount());
    await new Promise((resolve) => setTimeout(resolve, 2200));
    dom.window.close();
    keys.forEach((key, index) => {
      if (old[index]) Object.defineProperty(globalThis, key, old[index]!);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
});

test("publishing now saves the current form and a scheduled save keeps its date", async () => {
  const dom = new JSDOM("<div id='root'></div>", { url: "http://localhost/admin/videos" });
  Object.defineProperty(dom.window, "matchMedia", {
    value: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  });
  const keys = ["window", "document", "navigator", "Element", "HTMLElement", "Node",
    "getComputedStyle", "IS_REACT_ACT_ENVIRONMENT", "React"] as const;
  const old = keys.map((key) => Object.getOwnPropertyDescriptor(globalThis, key));
  for (const key of ["window", "document", "navigator", "Element", "HTMLElement", "Node", "getComputedStyle"] as const) {
    Object.defineProperty(globalThis, key, { value: key === "window" ? dom.window : dom.window[key], configurable: true });
  }
  Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { value: true, configurable: true });
  Object.defineProperty(globalThis, "React", { value: React, configurable: true });
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(dom.window.document.getElementById("root")!);
  try {
    const { default: ListPanel } = await import("../app/components/layouts/list-panel");
    const { SearchParamsContext, PathnameContext } = await import("next/dist/shared/lib/hooks-client-context.shared-runtime.js");
    const { AppRouterContext } = await import("next/dist/shared/lib/app-router-context.shared-runtime.js");
    const router = { replace() {}, push() {}, prefetch() {}, back() {}, forward() {}, refresh() {} };
    const calls: Array<Record<string, unknown>> = [];
    const future = "2030-07-12T14:37:00.000Z";
    await act(async () => root.render(
      <AppRouterContext.Provider value={router}>
        <PathnameContext.Provider value="/admin/videos">
          <SearchParamsContext.Provider value={new URLSearchParams()}>
            <ListPanel id="" data={{ _id: "1", title: { es: "Original", en: "Original EN" }, url: "Original URL", description: "Original description", published: true, publishAt: future }}
              fields={{ types: { title: FIELD_TYPES.TEXT, url: FIELD_TYPES.TEXT, description: FIELD_TYPES.TEXTAREA, published: FIELD_TYPES.BOOLEAN, publishAt: FIELD_TYPES.DATE_HOUR_LABEL }, options: { title: { language: true } } }}
              translations={{ fields: { title: "Title", url: "URL", description: "Description", published: "Published", publishAt: "Publication date" },
                availableLanguages: ["es", "en"], languages: { es: "Español", en: "English" },
                locale: "es", time: "Time", save: "Save", close: "Close", saveError: "Unable to save" }}
              publishNowLabel="Publish now"
              onSave={async (data) => { calls.push(data); return false; }} />
          </SearchParamsContext.Provider>
        </PathnameContext.Provider>
      </AppRouterContext.Provider>
    ));
    const title = dom.window.document.querySelector<HTMLInputElement>("#title")!;
    assert.equal(title.value, "Original");
    await act(async () => dom.window.document.querySelector<HTMLElement>('img[alt="English"]')!.click());
    assert.equal(title.value, "Original EN");
    const url = dom.window.document.querySelector<HTMLInputElement>("#url")!;
    const description = dom.window.document.querySelector<HTMLTextAreaElement>("#description")!;
    assert.equal(url.value, "Original URL");
    assert.equal(description.value, "Original description");
    for (const [element, prototype] of [
      [url, dom.window.HTMLInputElement.prototype],
      [description, dom.window.HTMLTextAreaElement.prototype],
      [title, dom.window.HTMLInputElement.prototype],
    ] as const) {
      await act(async () => {
        Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(element, "");
        element.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
      });
      assert.equal(element.value, "");
    }
    await act(async () => dom.window.document.querySelector<HTMLElement>('img[alt="Español"]')!.click());
    assert.equal(title.value, "Original");
    await act(async () => dom.window.document.querySelector<HTMLElement>('img[alt="English"]')!.click());
    assert.equal(title.value, "");
    await act(async () => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value")!.set!.call(title, "Unsaved translation");
      title.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    });
    const toggle = dom.window.document.querySelector<HTMLButtonElement>("#published")!;
    assert.equal(toggle.getAttribute("aria-checked"), "true");
    await act(async () => toggle.click());
    assert.equal(toggle.getAttribute("aria-checked"), "false");
    await act(async () => toggle.click());
    assert.equal(toggle.getAttribute("aria-checked"), "true");
    const hours = dom.window.document.querySelector<HTMLSelectElement>("#publishAt-hours")!;
    const scheduled = new Date(future);
    scheduled.setHours((scheduled.getHours() + 1) % 24);
    await act(async () => {
      hours.value = String(scheduled.getHours()).padStart(2, "0");
      hours.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
    });
    const buttons = [...dom.window.document.querySelectorAll("button")];
    await act(async () => buttons.find((button) => button.textContent === "Save")!.click());
    assert.equal(dom.window.document.querySelector('p[role="alert"]')?.textContent, "Unable to save");
    assert.equal(calls[0].published, "true");
    assert.equal(calls[0].publishAt, scheduled.toISOString());
    assert.equal(calls[0].url, "");
    assert.equal(calls[0].description, "");
    const before = Date.now();
    await act(async () => buttons.find((button) => button.textContent === "Publish now")!.click());
    assert.deepEqual(calls[1].title, { es: "Original", en: "Unsaved translation" });
    assert.equal(calls[1].published, true);
    const instant = new Date(String(calls[1].publishAt)).getTime();
    assert.ok(instant >= before && instant <= Date.now());
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
    keys.forEach((key, index) => {
      if (old[index]) Object.defineProperty(globalThis, key, old[index]!);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
});
