import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import React, { act } from "react";
import { createRoot } from "react-dom/client";

register("./fixtures/style-loader.mjs", import.meta.url);

test("email rows open and close details without reopening after a late response", async (t) => {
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
  const email = {
    _id: "email-1", to: ["listener@example.org"], cc: [], bcc: [], subject: "Music",
    sendStatus: "sent", preparedAt: "2026-01-01T10:00:00Z", openCount: 0, clickCount: 0,
  };
  const details = { events: { items: [], next_cursor: null }, links: [] };
  let resolveFirst!: (response: Response) => void;
  let detailCalls = 0;
  try {
    const { Auth } = await import("../app/services/auth");
    const { default: GmailView } = await import("../app/(pages)/admin/gmail/view");
    t.mock.method(Auth, "isAuth", async () => true);
    t.mock.method(globalThis, "fetch", async (input) => {
      if (String(input).includes("emailId=")) {
        detailCalls++;
        if (detailCalls === 1) return new Promise<Response>((resolve) => { resolveFirst = resolve; });
        return Response.json(details);
      }
      return Response.json({ emails: { items: [email], has_more: false, next_cursor: null }, stats: {} });
    });
    await act(async () => root.render(<GmailView translations={{ title: "Tracking", noEvents: "No events" }} />));
    const row = dom.window.document.querySelector<HTMLTableRowElement>(".gmail-dashboard__email-row")!;
    const button = row.querySelector<HTMLButtonElement>("button")!;
    await act(async () => row.cells[1].click());
    assert.equal(button.getAttribute("aria-expanded"), "true");
    assert.ok(dom.window.document.getElementById("gmail-detail-email-1"));

    await act(async () => row.cells[1].click());
    assert.equal(button.getAttribute("aria-expanded"), "false");
    assert.equal(dom.window.document.getElementById("gmail-detail-email-1"), null);
    await act(async () => resolveFirst(Response.json(details)));
    assert.equal(dom.window.document.getElementById("gmail-detail-email-1"), null);

    await act(async () => button.click());
    assert.equal(button.getAttribute("aria-expanded"), "true");
    assert.match(dom.window.document.getElementById("gmail-detail-email-1")!.textContent!, /No events/);
    await act(async () => button.click());
    assert.equal(button.getAttribute("aria-expanded"), "false");
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
    keys.forEach((key, index) => {
      if (old[index]) Object.defineProperty(globalThis, key, old[index]!);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
});
