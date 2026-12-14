import assert from "node:assert/strict";
import { test } from "node:test";
import {
  isTrackableLink,
  prepareEmailHtml,
  sanitizeEmailHtml,
} from "../app/services/api/email/preparation";

const recipient = "listener@example.org";
const settings = {
  trackingBaseUrl: "https://tracking.example.org",
};
const input = {
  html: '<p>Hello <a href="https://example.org/music">music</a></p><p>Sweet Q <a href="https://sweetq.es/">sweetq.es</a></p>',
  recipients: [recipient],
  settings,
  requested: { opens: true, clicks: true, links: ["https://example.org/music"] },
};

test("preparation preserves the ChatGPT-provided signature and tracks selected links", () => {
  const result = prepareEmailHtml(input);
  assert.deepEqual(result.tracking, { opens: true, clicks: true });
  assert.equal(result.links.length, 1);
  assert.match(result.html, new RegExp(`/click/${result.links[0].token}`));
  assert.match(result.html, new RegExp(`/open/${result.openToken}`));
  assert.match(result.html, /Sweet Q <a href="https:\/\/sweetq\.es\/">/);
  assert.equal((result.html.match(/Sweet Q/g) ?? []).length, 1);
  assert.equal(result.text, "Hello musicSweet Q sweetq.es");
  assert.notEqual(result.openToken, result.links[0].token);
  assert.notEqual(prepareEmailHtml(input).openToken, result.openToken);
});

test("sensitive, unlisted, non-web and already tracked URLs are not rewritten", () => {
  const base = "https://tracking.example.org";
  for (const url of [
    "mailto:test@example.org",
    "tel:123",
    "javascript:alert(1)",
    "https://example.org/unsubscribe",
    "https://example.org/%6cogin",
    "https://example.org/music?token=secret",
    "https://example.org/music#secret",
    "https://tracking.example.org/api/email/tracking/click/abc",
    "https://user:password@example.org/music",
  ]) {
    assert.equal(isTrackableLink(url, [url], base), false, url);
  }
  assert.equal(isTrackableLink("https://example.org/music", [], base), false);
  assert.equal(isTrackableLink("https://example.org/music", ["https://example.org/music"], base), true);
});

test("rejects insecure tracking origins", () => {
  assert.throws(() =>
    prepareEmailHtml({ ...input, settings: { ...settings, trackingBaseUrl: "http://example.org" } })
  );
});

test("sanitizes executable markup, unsafe URL schemes, and external CSS while preserving safe formatting", () => {
  const html = sanitizeEmailHtml(
    '<p onclick="alert(1)" style="color:#123456;background-image:url(https://evil.example/x)">Hello <script>alert(1)</script><a href="javascript:alert(1)">bad</a><img src="data:image/png;base64,AAAA"><img src="https://sweetq.es/logo.png" alt="Logo"></p>'
  );
  assert.doesNotMatch(html, /onclick|<script|javascript:|data:image|background-image|evil\.example/i);
  assert.match(html, /style="color:#123456"/i);
  assert.match(html, /src="https:\/\/sweetq\.es\/logo\.png"/i);
});

test("ChatGPT-provided signature links are rewritten only when selected", () => {
  const result = prepareEmailHtml({
    ...input,
    requested: { ...input.requested, links: [...input.requested.links, "https://sweetq.es/"] },
  });
  assert.equal(result.links.length, 2);
  assert.match(result.html, new RegExp(`/click/${result.links[1].token}`));
});

test("rejects selected links that are unsafe or absent from the message", () => {
  for (const link of ["https://example.org/unsubscribe", "https://example.org/other"]) {
    assert.throws(() => prepareEmailHtml({ ...input, requested: { ...input.requested, links: [link] } }));
  }
});

test("rewrites selected plain-text URLs without changing longer URLs", () => {
  const result = prepareEmailHtml({
    ...input,
    text: "https://example.org/music and https://example.org/music/other",
  });
  assert.equal(result.text, `https://tracking.example.org/api/email/tracking/click/${result.links[0].token} and https://example.org/music/other`);
});

test("full documents retain their structure and add a pixel without duplicating signature content", () => {
  const result = prepareEmailHtml({
    ...input,
    html: "<!doctype html><html><head><title>Title</title></head><body><p>Hello</p><p>Sweet Q</p></body></html>",
    requested: { opens: true, clicks: false, links: [] },
  });
  assert.match(result.html, /^<!DOCTYPE html><html>/i);
  assert.equal((result.html.match(/Sweet Q/g) ?? []).length, 1);
  assert.match(result.html, /\/open\/[^"]+"[^>]*><\/body><\/html>$/);
});
