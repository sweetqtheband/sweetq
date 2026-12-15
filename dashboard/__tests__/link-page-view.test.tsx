import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import React, { act } from "react";
import { LinkPage } from "../app/services/linkPage";

register("./fixtures/style-loader.mjs", import.meta.url);

test("Links sorts rows and displays and saves the selected icon", async (t) => {
  const dom = new JSDOM("<div id='root'></div>", { url: "http://localhost/admin/link-page" });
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
    const { default: LinkPageView } = await import("../app/(pages)/admin/link-page/view");
    const { ToastContext } = await import("../app/hooks/toast");
    const { default: axios } = await import("axios");
    const { onDelete } = await import("../app/services/_methods");
    const { SearchParamsContext, PathnameContext } = await import("next/dist/shared/lib/hooks-client-context.shared-runtime.js");
    const { AppRouterContext } = await import("next/dist/shared/lib/app-router-context.shared-runtime.js");
    const requests: unknown[] = [];
    t.mock.method(axios, "post", async (_url, data) => { requests.push(data); return { data: { ok: true } }; });
    const replacements: string[] = [];
    const router = { replace(url: string) { replacements.push(url); }, push() {}, prefetch() {}, back() {}, forward() {}, refresh() {} };
    const saved: Record<string, unknown>[] = [];
    const deleted: string[] = [];
    let failDeletion = false;
    let waitForDeletion: Promise<void> | undefined;
    const deleteClient = axios.create({
      adapter: async (config) => {
        deleted.push(config.url!);
        if (failDeletion && config.url === items[1]._id) throw new Error("Delete failed");
        await waitForDeletion;
        return { config, data: { data: {} }, status: 200, statusText: "OK", headers: {} };
      },
    });
    const methods = LinkPage.getMethods(router);
    t.mock.method(LinkPage, "getMethods", () => ({
      ...methods,
      onSave: async (data: Record<string, unknown>) => { saved.push(data); return true; },
      onDelete: (ids: string[]) => onDelete(deleteClient, router, ids),
    }));
    const toast = { toasts: [], addToast: () => "", updateToast() {} };
    const translations = {
      ...LinkPage.getTranslations({ i18n: { languages: ["es"], language: "es" }, t: (key: string) => key }, LinkPage),
      save: "Save", close: "Close", add: "Add", delete: "Delete", cancel: "Cancel",
      deleteError: "Check the list before trying again",
      sortUnavailable: "Reset sorting", resetSort: "Reset list",
      selected: "Selected", selecteds: "Selected", selectedsShort: "Selected",
    };
    const items = [
      { _id: "000000000000000000000001", title: { es: "First" }, icon: "none", button: "primary", published: true },
      { _id: "000000000000000000000002", title: { es: "Second" }, icon: "spotify", button: "primary", published: true },
    ];
    const render = (search: string) => (
      <ToastContext.Provider value={toast}>
        <AppRouterContext.Provider value={router}>
          <PathnameContext.Provider value="/admin/link-page">
            <SearchParamsContext.Provider value={new URLSearchParams(search)}>
              <LinkPageView fields={LinkPage.fields} translations={translations} items={items} pages={1} limit={10}
                headers={[{ key: "title", header: "Title", default: true }]} />
            </SearchParamsContext.Provider>
          </PathnameContext.Provider>
        </AppRouterContext.Provider>
      </ToastContext.Provider>
    );
    await act(async () => root.render(render("")));
    assert.equal(dom.window.document.querySelector(".cds--data-table-header"), null);
    const rows = dom.window.document.querySelectorAll<HTMLElement>("tbody tr");
    rows.forEach((row, index) => {
      row.getBoundingClientRect = () => new dom.window.DOMRect(0, index * 50, 200, 40);
    });
    const cell = rows[0].querySelector<HTMLElement>("td.cell-title")!;
    const down = new dom.window.MouseEvent("pointerdown", { bubbles: true, button: 0, clientX: 20, clientY: 20 });
    Object.defineProperty(down, "isPrimary", { value: true });
    await act(async () => cell.dispatchEvent(down));
    for (let i = 0; i < 2; i++) {
      await act(async () => dom.window.document.dispatchEvent(new dom.window.MouseEvent("pointermove", {
        bubbles: true, button: 0, clientX: 20, clientY: 75,
      })));
    }
    await act(async () => cell.dispatchEvent(new dom.window.MouseEvent("pointerup", {
      bubbles: true, button: 0, clientX: 20, clientY: 75,
    })));
    assert.deepEqual([...dom.window.document.querySelectorAll("tbody td.cell-title")].map((cell) => cell.textContent),
      ["Second", "First"]);
    assert.deepEqual(requests, [{
      original: items.map((item) => item._id),
      reordered: items.map((item) => item._id).reverse(),
    }]);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 70)); });
    const second = [...dom.window.document.querySelectorAll<HTMLElement>("tbody td.cell-title")]
      .find((element) => element.textContent === "Second")!;
    await act(async () => second.click());
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 350)); });
    const dropdown = dom.window.document.querySelector<HTMLElement>("#icon")!;
    assert.ok(dropdown.querySelector(".icon-spotify"));
    const choose = async (id: string) => {
      await act(async () => dropdown.querySelector<HTMLButtonElement>("button")!.click());
      const option = dom.window.document.querySelector<HTMLElement>(`[role="option"] .icon-${id}`);
      assert.ok(option);
      await act(async () => option.click());
      assert.ok(dropdown.querySelector(`.icon-${id}`));
    };
    await choose("instagram");
    await choose("fib");
    await act(async () => dropdown.querySelector<HTMLButtonElement>("button")!.click());
    const none = [...dom.window.document.querySelectorAll<HTMLElement>('[role="option"]')]
      .find((option) => option.textContent?.includes("linkPage.icons.none"))!;
    assert.ok(none);
    await act(async () => none.click());
    assert.equal(dropdown.querySelector(".link-page-icon-option__icon")?.classList.length, 1);
    await choose("instagram");
    const save = [...dom.window.document.querySelectorAll("button")].find((button) => button.textContent === "Save")!;
    assert.ok(save);
    await act(async () => save.click());
    assert.equal(saved[0]?.icon, "instagram");
    failDeletion = true;
    for (const checkbox of dom.window.document.querySelectorAll<HTMLInputElement>("tbody tr input[type=checkbox]")) {
      await act(async () => checkbox.click());
    }
    let remove = [...dom.window.document.querySelectorAll("button")]
      .find((button) => button.textContent?.trim() === "Delete")!;
    await act(async () => remove.click());
    let dialog = dom.window.document.querySelector<HTMLElement>('[role="dialog"]')!;
    const consoleError = t.mock.method(console, "error", () => {});
    await act(async () => dialog.querySelector<HTMLButtonElement>(".cds--btn--danger")!.click());
    assert.deepEqual(deleted, items.map((item) => item._id));
    assert.match(dialog.textContent!, /Check the list before trying again/);
    assert.equal(dialog.querySelector<HTMLButtonElement>(".cds--btn--danger")!.disabled, true);
    assert.equal(dom.window.document.querySelectorAll("tbody tr").length, 2);
    consoleError.mock.restore();
    await act(async () => [...dialog.querySelectorAll("button")].find((button) => button.textContent === "Cancel")!.click());
    for (const checkbox of dom.window.document.querySelectorAll<HTMLInputElement>("tbody tr input[type=checkbox]")) {
      await act(async () => checkbox.click());
    }
    failDeletion = false;
    await act(async () => dom.window.document.querySelector<HTMLInputElement>("tbody tr input[type=checkbox]")!.click());
    remove = [...dom.window.document.querySelectorAll("button")]
      .find((button) => button.textContent?.trim() === "Delete")!;
    await act(async () => remove.click());
    dialog = dom.window.document.querySelector<HTMLElement>('[role="dialog"]')!;
    assert.match(dialog.textContent!, /First/);
    let finishDeletion!: () => void;
    waitForDeletion = new Promise((resolve) => { finishDeletion = resolve; });
    await act(async () => dialog.querySelector<HTMLButtonElement>(".cds--btn--danger")!.click());
    assert.equal(dialog.querySelector<HTMLButtonElement>(".cds--btn--danger")!.disabled, true);
    await act(async () => dialog.querySelector<HTMLButtonElement>(".cds--btn--danger")!.click());
    assert.equal(deleted.length, 3);
    await act(async () => finishDeletion());
    assert.equal(deleted.at(-1), items[0]._id);
    assert.equal(dom.window.document.querySelectorAll("tbody tr").length, 1);
    await act(async () => root.render(render("sort=title&sortDir=1&query=test")));
    assert.equal(dom.window.document.querySelector(".sortable-row"), null);
    const reset = [...dom.window.document.querySelectorAll("button")].find((button) => button.textContent === "Reset list")!;
    assert.ok(reset);
    assert.equal(reset.disabled, false);
    await act(async () => reset.click());
    assert.equal(replacements.at(-1), "/admin/link-page");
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
