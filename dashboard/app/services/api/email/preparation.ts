import { createHash, randomBytes } from "node:crypto";
import { load } from "cheerio";
import sanitizeHtml from "sanitize-html";


type PreparationInput = {
  html: string;
  text?: string;
  recipients: string[];
  settings: {
    trackingBaseUrl?: string;
  };
  requested: { opens: boolean; clicks: boolean; links: string[] };
  shortenLinks?: boolean;
};

type TrackedLink = { token: string; url: string; shortSlug?: string };

export class EmailPreparationError extends Error {}

const normalizeAddress = (address: string) => address.trim().toLowerCase();
const sensitivePart =
  /(?:unsubscribe|opt[-_]?out|baja|cancelar|auth|login|log[-_]?in|sign[-_]?in|oauth|password|contrase(?:n|ñ)a|reset|verify|verification|confirm|token|secret|session|credential|invite|invitacion)/i;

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
  let path = url.pathname;
  try {
    for (let i = 0; i < 2; i++) path = decodeURIComponent(path);
  } catch {
    return false;
  }
  if (url.origin === base.origin && /^\/+(?:s|api\/+email\/+tracking)(?:\/|$)/.test(path)) return false;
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

const safeLength = /^-?(?:\d+(?:\.\d+)?|\.\d+)(?:px|pt|em|rem|%)?(?:\s+-?(?:\d+(?:\.\d+)?|\.\d+)(?:px|pt|em|rem|%)?){0,3}$/i;
const safeColor = /^(?:#[\da-f]{3,8}|[a-z]{3,20}|rgba?\([\d.,%\s]+\)|transparent|currentcolor)$/i;

export function sanitizeEmailHtml(html: string): string {
  const isDocument = /^\s*<!doctype\s+html\b/i.test(html);
  const sanitized = sanitizeHtml(html, {
    allowedTags: [
      "a", "abbr", "b", "blockquote", "br", "caption", "center", "code", "div", "em",
      "font", "h1", "h2", "h3", "h4", "h5", "h6", "hr", "i", "img", "li", "ol",
      "p", "pre", "s", "small", "span", "strong", "sub", "sup", "table", "tbody",
      "td", "tfoot", "th", "thead", "tr", "u", "ul", "html", "head", "body", "title",
    ],
    allowedAttributes: {
      "*": ["style", "align", "valign", "dir", "lang"],
      a: ["href", "name", "target", "title"],
      img: ["src", "alt", "title", "width", "height", "border"],
      table: ["cellpadding", "cellspacing", "border", "width", "height"],
      td: ["colspan", "rowspan", "width", "height"],
      th: ["colspan", "rowspan", "width", "height"],
    },
    allowedStyles: {
      "*": {
        color: [safeColor],
        "background-color": [safeColor],
        "font-family": [/^[\w\s,"'-]{1,100}$/],
        "font-size": [/^(?:\d+(?:\.\d+)?|\.\d+)(?:px|pt|em|rem|%)$/i],
        "font-style": [/^(?:normal|italic|oblique)$/i],
        "font-weight": [/^(?:normal|bold|[1-9]00)$/i],
        "text-align": [/^(?:left|right|center|justify|start|end)$/i],
        "text-decoration": [/^(?:none|underline|overline|line-through)$/i],
        "text-transform": [/^(?:none|capitalize|uppercase|lowercase)$/i],
        "vertical-align": [/^(?:baseline|sub|super|top|text-top|middle|bottom|text-bottom)$/i],
        "line-height": [/^(?:normal|\d+(?:\.\d+)?(?:px|pt|em|rem|%)?)$/i],
        margin: [safeLength],
        "margin-bottom": [safeLength],
        "margin-left": [safeLength],
        "margin-right": [safeLength],
        "margin-top": [safeLength],
        padding: [safeLength],
        "padding-bottom": [safeLength],
        "padding-left": [safeLength],
        "padding-right": [safeLength],
        "padding-top": [safeLength],
        width: [safeLength],
        height: [safeLength],
        "max-width": [safeLength],
        "border-collapse": [/^(?:collapse|separate)$/i],
        display: [/^(?:block|inline|inline-block|table|table-cell|table-row|none)$/i],
        "white-space": [/^(?:normal|nowrap|pre|pre-wrap|pre-line)$/i],
      },
    },
    allowedSchemes: ["http", "https", "mailto", "tel", "cid"],
    allowedSchemesByTag: { img: ["https", "cid"] },
    allowProtocolRelative: false,
    enforceHtmlBoundary: false,
  });
  return isDocument ? `<!DOCTYPE html>${sanitized.replace(/^\s*<!doctype\s+html\s*>/i, "")}` : sanitized;
}

/**
 * Builds a candidate payload. The caller must persist tokens before exposing the
 * HTML; this function alone does not provide a complete tracking service.
 */
export function prepareEmailHtml(input: PreparationInput, createToken: () => string = token) {
  const { opens, clicks } = input.requested;
  const base = opens || clicks ? trackingBaseUrl(input.settings.trackingBaseUrl) : "";
  const cleanHtml = sanitizeEmailHtml(input.html);
  const document = /<!doctype\s+html\b|<html(?:\s|>)/i.test(cleanHtml);
  const $ = load(cleanHtml, {}, document);
  const links: TrackedLink[] = [];
  const requestedLinks = input.requested.links.map((link) => {
    let normalized: string;
    try {
      normalized = new URL(link).href;
    } catch {
      throw new EmailPreparationError("Tracking URL is invalid");
    }
    if (!isTrackableLink(normalized, [normalized], base)) throw new EmailPreparationError("Tracking URL is not allowed");
    return normalized;
  });
  const unmatched = new Set(requestedLinks);

  const rewrite = () => {
    if (!clicks) return;
    $("a[href]").each((_, element) => {
      const href = $(element).attr("href");
      if (!href || !isTrackableLink(href, requestedLinks, base)) return;
      const link: TrackedLink = { token: createToken(), url: new URL(href).href };
      if (input.shortenLinks) link.shortSlug = `e${createHash("sha256").update(link.token).digest("base64url").slice(0, 16)}`;
      unmatched.delete(link.url);
      links.push(link);
      $(element).attr("href", link.shortSlug ? `${base}/s/${link.shortSlug}` : `${base}/api/email/tracking/click/${link.token}`);
    });
  };

  rewrite();
  if (unmatched.size) throw new EmailPreparationError("Some tracking URLs were not found in the email HTML");
  const openToken = opens ? createToken() : undefined;
  if (openToken) {
    const pixel = `<img src="${base}/api/email/tracking/open/${openToken}" width="1" height="1" alt="" style="display:none" />`;
    if (document) $("body").append(pixel);
    else $.root().append(pixel);
  }
  let text = input.text ?? load(cleanHtml, {}, false).text();
  for (const link of links) {
    const escaped = link.url.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const trackingUrl = link.shortSlug ? `${base}/s/${link.shortSlug}` : `${base}/api/email/tracking/click/${link.token}`;
    text = text.replace(new RegExp(`${escaped}(?=$|[\\s)\\],.!?;:])`, "g"), trackingUrl);
  }
  return {
    html: $.html(),
    text,
    openToken,
    links,
    tracking: { opens, clicks },
    warnings: [],
  };
}
