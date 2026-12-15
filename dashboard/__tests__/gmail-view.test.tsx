import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import React, { act } from "react";
import { createRoot } from "react-dom/client";

register("./fixtures/style-loader.mjs", import.meta.url);

test("email details use the shared panel and ignore late responses after closing", async (t) => {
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
  const details = {
    events: { items: [{ type: "click", occurredAt: "2026-01-01T10:00:00Z", reliability: "low" }], next_cursor: "page2" },
    links: [{ url: "https://example.org/music", clicks: 3, lastClickedAt: "2026-01-01T10:00:00Z" }],
  };
  let resolveFirst!: (response: Response) => void;
  let resolveSecond!: (response: Response) => void;
  let detailCalls = 0;
  let failList = false;
  let listCalls = 0;
  try {
    const { Auth } = await import("../app/services/auth");
    const { default: GmailView } = await import("../app/(pages)/admin/gmail/view");
    const { ToastProvider } = await import("../app/providers/toast");
    t.mock.method(Auth, "isAuth", async () => true);
    t.mock.method(globalThis, "fetch", async (input) => {
      if (String(input).includes("emailId=")) {
        if (String(input).includes("cursor=page2")) {
          return Response.json({ events: { items: [{ type: "open", occurredAt: "2026-01-01T09:00:00Z" }], next_cursor: null }, links: details.links });
        }
        detailCalls++;
        if (detailCalls === 1) return new Promise<Response>((resolve) => { resolveFirst = resolve; });
        if (detailCalls === 2) return new Promise<Response>((resolve) => { resolveSecond = resolve; });
        return Response.json(details);
      }
      listCalls++;
      if (failList) return Response.json({ error: "Could not load emails" }, { status: 500 });
      return Response.json({ emails: { items: [email], has_more: false, next_cursor: null }, stats: {} });
    });
    await act(async () => root.render(<ToastProvider><GmailView translations={{
      title: "Tracking", stats: "Summary", noEvents: "No events", loadMore: "Load more", refresh: "Refresh",
      event_click: "Clic", event_open: "Apertura", reliability_low: "Baja", trackedLinks: "Links", events: "Events",
    }} /></ToastProvider>));
    assert.doesNotMatch(dom.window.document.body.textContent!, /Summary/);
    assert.equal(dom.window.document.querySelector(".cds--data-table-header"), null);
    assert.ok(dom.window.document.querySelector(".cds--table-toolbar"));
    const row = dom.window.document.querySelector<HTMLTableRowElement>(".gmail-dashboard__email-row")!;
    await act(async () => row.cells[1].click());
    assert.ok(dom.window.document.getElementById("gmail-detail-email-1"));

    await act(async () => row.cells[1].click());
    assert.equal(dom.window.document.getElementById("gmail-detail-email-1"), null);
    await act(async () => resolveFirst(Response.json(details)));
    assert.equal(dom.window.document.getElementById("gmail-detail-email-1"), null);

    await act(async () => row.click());
    const panel = dom.window.document.querySelector<HTMLElement>(".panel")!;
    assert.ok(panel.classList.contains("open"));
    assert.ok(panel.querySelector(".close svg"));
    await act(async () => panel.querySelector<HTMLElement>(".close")!.click());
    assert.equal(panel.classList.contains("open"), false);
    await act(async () => resolveSecond(Response.json(details)));
    assert.equal(panel.classList.contains("open"), false);
    await act(async () => panel.dispatchEvent(new dom.window.Event("transitionend")));

    await act(async () => row.click());
    const detail = dom.window.document.getElementById("gmail-detail-email-1")!;
    assert.equal(detail.querySelector("h3")?.textContent, "Music");
    const cards = detail.querySelectorAll(".gmail-dashboard__statistics > .gmail-dashboard__stat");
    assert.deepEqual([...cards].map((card) => card.querySelector("h5")?.textContent), ["Links", "Events"]);
    assert.equal(cards[0].querySelectorAll("tbody tr").length, 1);
    assert.equal(cards[1].querySelectorAll("tbody tr").length, 1);
    assert.match(detail.textContent!, /example\.org\/music/);
    assert.match(detail.textContent!, /Clic/);
    assert.match(detail.textContent!, /Baja/);
    await act(async () => [...detail.querySelectorAll("button")].find((item) => item.textContent === "Load more")!.click());
    assert.match(detail.textContent!, /Apertura/);
    const callsBeforeRefresh = detailCalls;
    await act(async () => [...dom.window.document.querySelectorAll("button")].find((item) => item.textContent === "Refresh")!.click());
    assert.equal(detailCalls, callsBeforeRefresh + 1);
    assert.doesNotMatch(detail.textContent!, /Apertura/);
    await act(async () => panel.querySelector<HTMLElement>(".close")!.click());
    await act(async () => panel.dispatchEvent(new dom.window.Event("transitionend")));
    failList = true;
    await act(async () => [...dom.window.document.querySelectorAll("button")].find((item) => item.textContent === "Refresh")!.click());
    assert.match(dom.window.document.querySelector(".toast-container")!.textContent!, /Could not load emails/);
    assert.equal(listCalls, 3);
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
    keys.forEach((key, index) => {
      if (old[index]) Object.defineProperty(globalThis, key, old[index]!);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
});
