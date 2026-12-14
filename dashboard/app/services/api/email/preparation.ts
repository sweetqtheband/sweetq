import { randomBytes } from "node:crypto";
import { load } from "cheerio";

export type TrackingPermission = {
  address: string;
  authorized: boolean;
  evidence?: string;
  withdrawn?: boolean;
  opposed?: boolean;
  expiresAt?: Date;
};

type PreparationInput = {
  html: string;
  text?: string;
  signature?: { html: string; text: string };
  recipients: string[];
  permissions: TrackingPermission[];
  settings: {
    enabled: boolean;
    opens: boolean;
    clicks: boolean;
    trackingBaseUrl?: string;
    allowedLinks: string[];
    trackSignatureLinks: boolean;
  };
  requested: { opens: boolean; clicks: boolean };
};

type TrackedLink = { token: string; url: string };

const normalizeAddress = (address: string) => address.trim().toLowerCase();
const sensitivePart =
  /(?:unsubscribe|opt[-_]?out|privacy|privacidad|baja|cancelar|auth|login|log[-_]?in|sign[-_]?in|oauth|password|contrase(?:n|ñ)a|reset|verify|verification|confirm|token|secret|session|credential|invite|invitacion)/i;

export function trackingAuthorized(
  recipients: string[],
  permissions: TrackingPermission[],
  now = new Date()
): boolean {
  if (!recipients.length) return false;
  return recipients.every((address) => {
    const normalized = normalizeAddress(address);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) return false;
    const matches = permissions.filter((item) => normalizeAddress(item.address) === normalized);
    return (
      matches.length === 1 &&
      matches[0].authorized === true &&
      !!matches[0].evidence?.trim() &&
      !matches[0].withdrawn &&
      !matches[0].opposed &&
      (!matches[0].expiresAt || matches[0].expiresAt.getTime() > now.getTime())
    );
  });
}

export function isTrackableLink(raw: string, allowedLinks: string[], baseUrl: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !allowedLinks.includes(url.href)
  )
    return false;
  const base = new URL(baseUrl);
  if (url.origin === base.origin && url.pathname.startsWith("/api/email/tracking/")) return false;
  let path = url.pathname;
  try {
    for (let i = 0; i < 2; i++) path = decodeURIComponent(path);
  } catch {
    return false;
  }
  return !sensitivePart.test(`${url.hostname}${path}`);
}

function trackingBaseUrl(value: string | undefined): string {
  if (!value) throw new Error("Email tracking base URL is not configured");
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  ) {
    throw new Error("Email tracking base URL must be an HTTPS origin");
  }
  return url.origin;
}

function token(): string {
  return randomBytes(32).toString("base64url");
}

/**
 * Builds a candidate payload. The caller must persist tokens before exposing the
 * HTML; this function alone does not provide a complete tracking service.
 */
export function prepareEmailHtml(input: PreparationInput) {
  const authorized = trackingAuthorized(input.recipients, input.permissions);
  const opens =
    input.settings.enabled && input.settings.opens && input.requested.opens && authorized;
  const clicks =
    input.settings.enabled && input.settings.clicks && input.requested.clicks && authorized;
  const base = opens || clicks ? trackingBaseUrl(input.settings.trackingBaseUrl) : "";
  const document = /<!doctype\s+html\b|<html(?:\s|>)/i.test(input.html);
  const $ = load(input.html, {}, document);
  const links: TrackedLink[] = [];

  const rewrite = () => {
    if (!clicks) return;
    $("a[href]").each((_, element) => {
      const href = $(element).attr("href");
      if (!href || !isTrackableLink(href, input.settings.allowedLinks, base)) return;
      const link = { token: token(), url: new URL(href).href };
      links.push(link);
      $(element).attr("href", `${base}/api/email/tracking/click/${link.token}`);
    });
  };

  rewrite();
  if (input.signature?.html) {
    if (input.html.includes(input.signature.html)) {
      throw new Error("The email already contains the configured signature");
    }
    const signature = load(input.signature.html, {}, false);
    if (clicks && input.settings.trackSignatureLinks) {
      signature("a[href]").each((_, element) => {
        const href = signature(element).attr("href");
        if (!href || !isTrackableLink(href, input.settings.allowedLinks, base)) return;
        const link = { token: token(), url: new URL(href).href };
        links.push(link);
        signature(element).attr("href", `${base}/api/email/tracking/click/${link.token}`);
      });
    }
    if (document) $("body").append(signature.html());
    else $.root().append(signature.html());
  }
  const openToken = opens ? token() : undefined;
  if (openToken) {
    const pixel = `<img src="${base}/api/email/tracking/open/${openToken}" width="1" height="1" alt="" style="display:none" />`;
    if (document) $("body").append(pixel);
    else $.root().append(pixel);
  }
  const text = input.text ?? load(input.html, {}, false).text();
  return {
    html: $.html(),
    text: input.signature?.text ? `${text}\n\n${input.signature.text}` : text,
    openToken,
    links,
    tracking: { opens, clicks },
    warnings:
      (input.requested.opens || input.requested.clicks) && !authorized
        ? ["Tracking was not applied: recipient authorization is missing or invalid."]
        : [],
  };
}
