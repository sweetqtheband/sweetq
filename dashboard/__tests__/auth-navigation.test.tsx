import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import React, { act } from "react";
import { createRoot } from "react-dom/client";

register("./fixtures/style-loader.mjs", import.meta.url);

test("login and unauthenticated access navigate through the router", async (t) => {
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
  try {
    const { AppRouterContext } = await import("next/dist/shared/lib/app-router-context.shared-runtime.js");
    const { PathnameContext } = await import("next/dist/shared/lib/hooks-client-context.shared-runtime.js");
    const { Auth } = await import("../app/services/auth");
    const { default: Login } = await import("../app/(pages)/admin/login/view");
    const { default: Main } = await import("../app/(pages)/admin/main");
    const navigations: string[] = [];
    const router = {
      push: (path: string) => navigations.push(path),
      refresh: () => navigations.push("refresh"),
      replace() {}, prefetch() {}, back() {}, forward() {},
    };
    const login = t.mock.method(Auth, "login", async () => ({ data: {} } as Awaited<ReturnType<typeof Auth.login>>));
    const isAuth = t.mock.method(Auth, "isAuth", async () => false);
    const logout = t.mock.method(Auth, "logout", async () => {});
    const wrap = (path: string, child: React.ReactNode) => (
      <AppRouterContext.Provider value={router}>
        <PathnameContext.Provider value={path}>{child}</PathnameContext.Provider>
      </AppRouterContext.Provider>
    );

    await act(async () => root.render(wrap("/admin/login", <Login translations={{ login: "Login" }} />)));
    await act(async () => {
      Array.from(dom.window.document.querySelectorAll("button"))
        .find((button) => button.textContent === "Login")!.click();
    });
    assert.equal(login.mock.callCount(), 1);
    assert.deepEqual(navigations, ["/admin/dashboard", "refresh"]);

    navigations.length = 0;
    await act(async () => root.render(wrap("/admin/dashboard", <Main translations={{}}>Protected</Main>)));
    assert.equal(isAuth.mock.callCount(), 1);
    assert.equal(dom.window.document.body.textContent?.includes("Protected"), false);
    assert.deepEqual(navigations, ["/admin/login", "refresh"]);

    isAuth.mock.mockImplementation(async () => true);
    await act(async () => root.render(wrap("/admin/gigs", <Main translations={{}}>Protected</Main>)));
    assert.equal(dom.window.document.body.textContent?.includes("Protected"), true);
    navigations.length = 0;
    await act(async () => dom.window.document.querySelector<HTMLButtonElement>(".cds--header__global .cds--header__action")!.click());
    assert.equal(logout.mock.callCount(), 1);
    assert.deepEqual(navigations, ["/admin/login", "refresh"]);
    await act(async () => root.render(wrap("/admin/login", <Main translations={{}}>Login page</Main>)));
    let finishAuth!: (authenticated: boolean) => void;
    isAuth.mock.mockImplementation(() => new Promise((resolve) => { finishAuth = resolve; }));
    await act(async () => root.render(wrap("/admin/gigs", <Main translations={{}}>Protected</Main>)));
    assert.equal(dom.window.document.body.textContent?.includes("Protected"), false);
    navigations.length = 0;
    await act(async () => finishAuth(false));
    assert.deepEqual(navigations, ["/admin/login", "refresh"]);
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
    keys.forEach((key, index) => {
      if (old[index]) Object.defineProperty(globalThis, key, old[index]!);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
});

test("logout clears credentials and authentication state", async () => {
  const dom = new JSDOM("", { url: "https://example.test/" });
  const oldDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { value: dom.window.document, configurable: true });
  const { Auth } = await import("../app/services/auth");
  const { Storage } = await import("../app/services/storage");
  const { default: db } = await import("../app/services/_db");
  const { STORAGE } = await import("../app/constants");
  const previous = { authenticated: Auth._isAuth, user: Auth.user, token: Auth.token };
  try {
    Auth._isAuth = true;
    Auth.token = "token";
    db.cache.set("authenticated-response", { data: "private" });
    Storage.setValue("user", "user", STORAGE.COOKIES);
    Storage.setValue("auth-token", Auth.token, STORAGE.COOKIES);
    await Auth.logout();
    assert.equal(Auth._isAuth, false);
    assert.equal(Auth.user, null);
    assert.equal(Auth.token, "");
    assert.equal(db.cache.size, 0);
    assert.equal(Storage.getValue("user", STORAGE.COOKIES), "");
    assert.equal(Storage.getValue("auth-token", STORAGE.COOKIES), "");
  } finally {
    Auth._isAuth = previous.authenticated;
    Auth.user = previous.user;
    Auth.token = previous.token;
    dom.window.close();
    if (oldDocument) Object.defineProperty(globalThis, "document", oldDocument);
    else Reflect.deleteProperty(globalThis, "document");
  }
});
