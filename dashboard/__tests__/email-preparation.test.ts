import assert from "node:assert/strict";
import { test } from "node:test";
import {
  isTrackableLink,
  prepareEmailHtml,
  trackingAuthorized,
} from "../app/services/api/email/preparation";

const recipient = "listener@example.org";
const permission = { address: recipient, authorized: true, evidence: "record-1" };
const settings = {
  enabled: true,
  opens: true,
  clicks: true,
  trackingBaseUrl: "https://tracking.example.org",
  allowedLinks: ["https://example.org/music"],
  trackSignatureLinks: false,
};
const input = {
  html: '<p>Hello <a href="https://example.org/music">music</a></p>',
  signature: {
    html: '<p>Sweet Q <a href="https://example.org/music">music</a></p>',
    text: "Sweet Q",
  },
  recipients: [recipient],
  permissions: [permission],
  settings,
  requested: { opens: true, clicks: true },
};

test("tracking requires valid evidence for every recipient and respects withdrawal", () => {
  assert.equal(trackingAuthorized([recipient, "other@example.org"], [permission]), false);
  assert.equal(trackingAuthorized([recipient], [{ ...permission, withdrawn: true }]), false);
  assert.equal(trackingAuthorized([recipient], [{ ...permission, opposed: true }]), false);
  assert.equal(trackingAuthorized([recipient], [{ ...permission, evidence: " " }]), false);
  assert.equal(trackingAuthorized([recipient], [{ ...permission, expiresAt: new Date(0) }]), false);
  assert.equal(trackingAuthorized([recipient], [permission, permission]), false);
  assert.equal(
    trackingAuthorized([""], [{ address: "", authorized: true, evidence: "record" }]),
    false
  );
  assert.equal(trackingAuthorized(["LISTENER@example.org"], [permission]), true);
});

test("preparation applies only authorized tracking and leaves signature links alone by default", () => {
  const result = prepareEmailHtml(input);
  assert.deepEqual(result.tracking, { opens: true, clicks: true });
  assert.equal(result.links.length, 1);
  assert.match(result.html, new RegExp(`/click/${result.links[0].token}`));
  assert.match(result.html, new RegExp(`/open/${result.openToken}`));
  assert.match(result.html, /Sweet Q <a href="https:\/\/example.org\/music">/);
  assert.equal(result.text, "Hello music\n\nSweet Q");
  assert.notEqual(result.openToken, result.links[0].token);
  assert.notEqual(prepareEmailHtml(input).openToken, result.openToken);
});

test("no tracking identifiers are added without permission or when globally disabled", () => {
  for (const candidate of [
    { ...input, permissions: [] },
    { ...input, recipients: [recipient, "other@example.org"] },
    { ...input, settings: { ...settings, enabled: false } },
  ]) {
    const result = prepareEmailHtml(candidate);
    assert.deepEqual(result.tracking, { opens: false, clicks: false });
    assert.equal(result.openToken, undefined);
    assert.deepEqual(result.links, []);
    assert.doesNotMatch(result.html, /\/api\/email\/tracking\//);
  }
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
  assert.equal(isTrackableLink("https://example.org/music", settings.allowedLinks, base), true);
});

test("rejects insecure tracking origins and duplicate configured signatures", () => {
  assert.throws(() =>
    prepareEmailHtml({ ...input, settings: { ...settings, trackingBaseUrl: "http://example.org" } })
  );
  assert.throws(() => prepareEmailHtml({ ...input, html: input.html + input.signature.html }));
});

test("signature links are only rewritten when explicitly enabled", () => {
  const result = prepareEmailHtml({
    ...input,
    settings: { ...settings, trackSignatureLinks: true },
  });
  assert.equal(result.links.length, 2);
  assert.notEqual(result.links[0].token, result.links[1].token);
});

test("full documents retain their structure and add the signature and pixel inside the body", () => {
  const result = prepareEmailHtml({
    ...input,
    html: "<!doctype html><html><head><title>Title</title></head><body><p>Hello</p></body></html>",
  });
  assert.match(result.html, /^<!DOCTYPE html><html>/i);
  assert.match(result.html, /Sweet Q/);
  assert.match(result.html, /\/open\/[^"]+"[^>]*><\/body><\/html>$/);
});
