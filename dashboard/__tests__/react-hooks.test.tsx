import assert from "node:assert/strict";
import { test } from "node:test";
import { register } from "node:module";
import { JSDOM } from "jsdom";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { useDeepMemo } from "../app/hooks/memo";
import { useEventBus } from "../app/hooks/event";

register("./fixtures/style-loader.mjs", import.meta.url);

test("past gigs start partially visible and expand and collapse", async () => {
  const dom = new JSDOM("<div id='root'></div>");
  const keys = ["window", "document", "navigator", "Element", "HTMLElement", "Node", "getComputedStyle", "IS_REACT_ACT_ENVIRONMENT", "React"] as const;
  const old = keys.map((key) => Object.getOwnPropertyDescriptor(globalThis, key));
  for (const key of ["window", "document", "navigator", "Element", "HTMLElement", "Node", "getComputedStyle"] as const) {
    Object.defineProperty(globalThis, key, { value: key === "window" ? dom.window : dom.window[key], configurable: true });
  }
  Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { value: true, configurable: true });
  Object.defineProperty(globalThis, "React", { value: React, configurable: true });
  const root = createRoot(dom.window.document.getElementById("root")!);
  try {
    const { default: Gigs } = await import("../app/(pages)/home/components/gigs/component");
    const labels = { title: "Gigs", next: "Next", past: "Past", show: "Show all", hide: "Hide", empty: "Empty", map: "Map", close: "Close", free: "Free", tickets: "Tickets", more: "More" };
    await act(async () => root.render(<Gigs today="2026-01-10" currentTime="12:00" labels={labels}
      gigs={[{ id: "past", date: "2025-01-01", title: "Old", bands: [] }]} />));
    const button = dom.window.document.querySelector<HTMLButtonElement>(".sq-gigs-toggle")!;
    const list = dom.window.document.getElementById(button.getAttribute("aria-controls")!)!;
    assert.equal(button.textContent, "Show all");
    assert.equal(button.getAttribute("aria-expanded"), "false");
    assert.ok(list.classList.contains("sq-gigs-list-collapsed"));
    await act(async () => button.click());
    assert.equal(button.textContent, "Hide");
    assert.equal(button.getAttribute("aria-expanded"), "true");
    assert.equal(list.classList.contains("sq-gigs-list-collapsed"), false);
    await act(async () => button.click());
    assert.equal(button.textContent, "Show all");
    assert.ok(list.classList.contains("sq-gigs-list-collapsed"));
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
    keys.forEach((key, index) => {
      if (old[index]) Object.defineProperty(globalThis, key, old[index]!);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
});

test("video cards play uploaded files and retain YouTube embeds", async () => {
  const dom = new JSDOM("<div id='root'></div>", { url: "https://example.test/" });
  const keys = ["window", "document", "navigator", "Element", "HTMLElement", "Node", "getComputedStyle", "IS_REACT_ACT_ENVIRONMENT", "React"] as const;
  const old = keys.map((key) => Object.getOwnPropertyDescriptor(globalThis, key));
  for (const key of ["window", "document", "navigator", "Element", "HTMLElement", "Node", "getComputedStyle"] as const) {
    Object.defineProperty(globalThis, key, { value: key === "window" ? dom.window : dom.window[key], configurable: true });
  }
  Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { value: true, configurable: true });
  Object.defineProperty(globalThis, "React", { value: React, configurable: true });
  dom.window.HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  dom.window.HTMLDialogElement.prototype.close = function () { this.dispatchEvent(new dom.window.Event("close")); };
  const root = createRoot(dom.window.document.getElementById("root")!);
  try {
    const { default: Videos } = await import("../app/(pages)/home/components/videos/component");
    await act(async () => root.render(<Videos title="Videos" close="Close" videos={[
      { title: "File", url: "https://example.test/video.mp4", source: "file" },
      { title: "YouTube", url: "https://youtu.be/_4V9ZS51sok" },
    ]} />));
    const buttons = dom.window.document.querySelectorAll<HTMLButtonElement>(".sq-media-trigger");
    await act(async () => buttons[0].click());
    const video = dom.window.document.querySelector<HTMLVideoElement>("dialog video")!;
    assert.equal(video.src, "https://example.test/video.mp4");
    assert.equal(video.controls, true);
    assert.ok(dom.window.document.querySelector("dialog")!.classList.contains("sq-dialog--video"));
    assert.equal(dom.window.document.activeElement, dom.window.document.querySelector(".sq-dialog-close"));
    await act(async () => dom.window.document.querySelector<HTMLButtonElement>(".sq-dialog-close")!.click());
    assert.equal(dom.window.document.querySelector("dialog"), null);
    await act(async () => buttons[1].click());
    assert.match(dom.window.document.querySelector<HTMLIFrameElement>("dialog iframe")!.src, /youtube-nocookie\.com\/embed\/_4V9ZS51sok/);
    await act(async () => dom.window.document.querySelector<HTMLDialogElement>("dialog")!.click());
    assert.equal(dom.window.document.querySelector("dialog"), null);

    const { default: MediaDialog } = await import("../app/(pages)/home/components/media-dialog");
    await act(async () => root.render(<MediaDialog src="https://example.test/map" title="Map" closeLabel="Close" variant="map">Map</MediaDialog>));
    await act(async () => dom.window.document.querySelector<HTMLButtonElement>(".sq-media-trigger")!.click());
    const mapDialog = dom.window.document.querySelector<HTMLDialogElement>("dialog")!;
    assert.equal(mapDialog.classList.contains("sq-dialog--video"), false);
    await act(async () => mapDialog.click());
    assert.ok(dom.window.document.querySelector("dialog"));
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
    keys.forEach((key, index) => {
      if (old[index]) Object.defineProperty(globalThis, key, old[index]!);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
});

test("deep memo keeps equivalent values and updates changed values", async () => {
  const dom = new JSDOM("<div id='root'></div>");
  const oldWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const oldDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
  const oldAct = Object.getOwnPropertyDescriptor(globalThis, "IS_REACT_ACT_ENVIRONMENT");
  Object.defineProperty(globalThis, "window", { value: dom.window, configurable: true });
  Object.defineProperty(globalThis, "document", { value: dom.window.document, configurable: true });
  Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { value: true, configurable: true });
  const root = createRoot(dom.window.document.getElementById("root")!);
  const seen: Array<{ value: number }> = [];
  function Probe({ value }: { value: { value: number } }) {
    seen.push(useDeepMemo(value));
    return null;
  }
  try {
    const first = { value: 1 };
    const equal = { value: 1 };
    const changed = { value: 2 };
    await act(async () => root.render(<Probe value={first} />));
    await act(async () => root.render(<Probe value={equal} />));
    assert.equal(seen.at(-1), first);
    await act(async () => root.render(<Probe value={changed} />));
    assert.equal(seen.at(-1), changed);
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
    for (const [key, descriptor] of [
      ["window", oldWindow], ["document", oldDocument], ["IS_REACT_ACT_ENVIRONMENT", oldAct],
    ] as const) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});

test("modal opens, closes on request, and reopens for new content", async () => {
  const dom = new JSDOM("<div id='root'></div>");
  const keys = ["window", "document", "IS_REACT_ACT_ENVIRONMENT", "React"] as const;
  const old = keys.map((key) => Object.getOwnPropertyDescriptor(globalThis, key));
  Object.defineProperty(globalThis, "window", { value: dom.window, configurable: true });
  Object.defineProperty(globalThis, "document", { value: dom.window.document, configurable: true });
  Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { value: true, configurable: true });
  Object.defineProperty(globalThis, "React", { value: React, configurable: true });
  const root = createRoot(dom.window.document.getElementById("root")!);
  try {
    const { default: Modal } = await import("../app/components/modal/index");
    const content = <span>First</span>;
    let closed = 0;
    const onClose = () => { closed++; };
    await act(async () => root.render(<Modal onClose={onClose}>{content}</Modal>));
    const panel = dom.window.document.querySelector(".panel")!;
    assert.ok(panel.classList.contains("open"));
    await act(async () => root.render(<Modal forceClose onClose={onClose}>{content}</Modal>));
    assert.equal(panel.classList.contains("open"), false);
    panel.dispatchEvent(new dom.window.Event("transitionend"));
    assert.equal(closed, 1);
    await act(async () => root.render(<Modal onClose={onClose}><span>Second</span></Modal>));
    assert.ok(panel.classList.contains("open"));
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
    keys.forEach((key, index) => {
      if (old[index]) Object.defineProperty(globalThis, key, old[index]!);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
});

test("panel closes after its transition and reopens for new content", async () => {
  const dom = new JSDOM("<div id='root'></div>");
  const keys = ["window", "document", "navigator", "Element", "HTMLElement", "Node", "getComputedStyle", "IS_REACT_ACT_ENVIRONMENT", "React"] as const;
  const old = keys.map((key) => Object.getOwnPropertyDescriptor(globalThis, key));
  Object.defineProperty(globalThis, "window", { value: dom.window, configurable: true });
  Object.defineProperty(globalThis, "document", { value: dom.window.document, configurable: true });
  Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true });
  Object.defineProperty(globalThis, "Element", { value: dom.window.Element, configurable: true });
  Object.defineProperty(globalThis, "HTMLElement", { value: dom.window.HTMLElement, configurable: true });
  Object.defineProperty(globalThis, "Node", { value: dom.window.Node, configurable: true });
  Object.defineProperty(globalThis, "getComputedStyle", { value: dom.window.getComputedStyle, configurable: true });
  Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { value: true, configurable: true });
  Object.defineProperty(globalThis, "React", { value: React, configurable: true });
  const root = createRoot(dom.window.document.getElementById("root")!);
  try {
    const { default: Panel } = await import("../app/components/panel/index");
    let closed = 0;
    const onClose = () => { closed++; };
    const first = <span>First</span>;
    await act(async () => root.render(<Panel forceClose={false} onClose={onClose}>{first}</Panel>));
    const panel = dom.window.document.querySelector(".panel")!;
    assert.equal(panel.classList.contains("open"), true);
    await act(async () => {
      dom.window.document.querySelector<HTMLElement>(".panel .close")!.click();
    });
    assert.equal(panel.classList.contains("open"), false);
    assert.equal(closed, 0);
    await act(async () => panel.dispatchEvent(new dom.window.Event("transitionend")));
    assert.equal(closed, 1);
    await act(async () => root.render(<Panel forceClose={false} onClose={onClose}><span>Second</span></Panel>));
    assert.equal(panel.classList.contains("open"), true);
    const second = <span>Third</span>;
    await act(async () => root.render(<Panel forceClose={false} onClose={onClose}>{second}</Panel>));
    await act(async () => root.render(<Panel forceClose={true} onClose={onClose}>{second}</Panel>));
    assert.equal(panel.classList.contains("open"), false);
    await act(async () => panel.dispatchEvent(new dom.window.Event("transitionend")));
    assert.equal(closed, 2);
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
    keys.forEach((key, index) => {
      if (old[index]) Object.defineProperty(globalThis, key, old[index]!);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
});

test("radio keeps local selection until its checked prop changes", async () => {
  const dom = new JSDOM("<div id='root'></div>");
  const keys = ["window", "document", "IS_REACT_ACT_ENVIRONMENT", "React"] as const;
  const old = keys.map((key) => Object.getOwnPropertyDescriptor(globalThis, key));
  Object.defineProperty(globalThis, "window", { value: dom.window, configurable: true });
  Object.defineProperty(globalThis, "document", { value: dom.window.document, configurable: true });
  Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { value: true, configurable: true });
  Object.defineProperty(globalThis, "React", { value: React, configurable: true });
  const root = createRoot(dom.window.document.getElementById("root")!);
  try {
    const { default: Radio } = await import("../app/components/radio/index");
    await act(async () => root.render(<Radio value="One" checked={false} />));
    const input = dom.window.document.querySelector("input")!;
    assert.equal(input.checked, false);
    await act(async () => input.click());
    assert.equal(input.checked, true);
    await act(async () => root.render(<Radio value="One" checked={true} />));
    assert.equal(input.checked, true);
    await act(async () => root.render(<Radio value="One" checked={false} />));
    assert.equal(input.checked, false);
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
    keys.forEach((key, index) => {
      if (old[index]) Object.defineProperty(globalThis, key, old[index]!);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
});

test("select updates from props and preserves a user selection until props change", async () => {
  const dom = new JSDOM("<div id='root'></div>", { url: "https://example.test/" });
  const keys = ["window", "document", "IS_REACT_ACT_ENVIRONMENT", "React"] as const;
  const old = keys.map((key) => Object.getOwnPropertyDescriptor(globalThis, key));
  Object.defineProperty(globalThis, "window", { value: dom.window, configurable: true });
  Object.defineProperty(globalThis, "document", { value: dom.window.document, configurable: true });
  Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { value: true, configurable: true });
  Object.defineProperty(globalThis, "React", { value: React, configurable: true });
  const root = createRoot(dom.window.document.getElementById("root")!);
  try {
    const { default: Select } = await import("../app/components/select/index");
    const { SearchParamsContext, PathnameContext } = await import("next/dist/shared/lib/hooks-client-context.shared-runtime.js");
    const { AppRouterContext } = await import("next/dist/shared/lib/app-router-context.shared-runtime.js");
    const router = {
      replace() {}, push() {}, prefetch() {}, back() {}, forward() {}, refresh() {},
    };
    const searchParams = new URLSearchParams();
    const items = [{ value: "one", text: "One" }, { value: "two", text: "Two" }];
    const render = (selected: string) => (
      <AppRouterContext.Provider value={router}>
        <PathnameContext.Provider value="/">
          <SearchParamsContext.Provider value={searchParams}>
            <Select items={items} selected={selected} />
          </SearchParamsContext.Provider>
        </PathnameContext.Provider>
      </AppRouterContext.Provider>
    );
    await act(async () => root.render(render("one")));
    assert.equal(dom.window.document.querySelector(".select--selected-text")?.textContent, "One");
    await act(async () => {
      dom.window.document.querySelector<HTMLElement>('[data-id="two"]')!.click();
    });
    assert.equal(dom.window.document.querySelector(".select--selected-text")?.textContent, "Two");
    await act(async () => root.render(render("one")));
    assert.equal(dom.window.document.querySelector(".select--selected-text")?.textContent, "Two");
    await act(async () => root.render(render("two")));
    assert.equal(dom.window.document.querySelector(".select--selected-text")?.textContent, "Two");
    await act(async () => root.render(render("one")));
    assert.equal(dom.window.document.querySelector(".select--selected-text")?.textContent, "One");
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
    keys.forEach((key, index) => {
      if (old[index]) Object.defineProperty(globalThis, key, old[index]!);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
});

test("event bus reconnects after errors and stops on unmount", async (t) => {
  const dom = new JSDOM("<div id='root'></div>");
  const keys = ["window", "document", "IS_REACT_ACT_ENVIRONMENT", "EventSource"] as const;
  const old = keys.map((key) => Object.getOwnPropertyDescriptor(globalThis, key));
  const sources: FakeEventSource[] = [];
  class FakeEventSource {
    onopen: (() => void) | null = null;
    onerror: ((event: object) => void) | null = null;
    onmessage: ((event: { data: string }) => void) | null = null;
    closed = false;
    constructor(public url: string) { sources.push(this); }
    close() { this.closed = true; }
  }
  Object.defineProperty(globalThis, "window", { value: dom.window, configurable: true });
  Object.defineProperty(globalThis, "document", { value: dom.window.document, configurable: true });
  Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { value: true, configurable: true });
  Object.defineProperty(globalThis, "EventSource", { value: FakeEventSource, configurable: true });
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const root = createRoot(dom.window.document.getElementById("root")!);
  let bus: ReturnType<typeof useEventBus> | undefined;
  function Probe() {
    bus = useEventBus("changed");
    return <span>{String(bus.isConnected)}</span>;
  }
  try {
    await act(async () => root.render(<Probe />));
    assert.equal(sources[0].url, "/api/events");
    await act(async () => sources[0].onopen?.());
    assert.equal(bus?.isConnected, true);
    const received: unknown[] = [];
    bus?.on((data) => received.push(data));
    sources[0].onmessage?.({ data: JSON.stringify({ eventType: "changed", data: 42 }) });
    assert.deepEqual(received, [42]);
    await act(async () => sources[0].onerror?.({}));
    assert.equal(bus?.isConnected, false);
    assert.equal(sources[0].closed, true);
    await act(async () => t.mock.timers.tick(3000));
    assert.equal(sources.length, 2);
    await act(async () => root.unmount());
    assert.equal(sources[1].closed, true);
    sources[1].onerror?.({});
    t.mock.timers.tick(3000);
    assert.equal(sources.length, 2);
  } finally {
    dom.window.close();
    keys.forEach((key, index) => {
      if (old[index]) Object.defineProperty(globalThis, key, old[index]!);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
});
