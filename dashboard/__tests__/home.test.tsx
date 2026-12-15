import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { gigDateToLocalDate, localDateToGigDate, normalizeGigDate } from "../app/(pages)/home/helpers";
import { Gigs } from "../app/services/gigs";
import { FIELD_TYPES } from "../app/constants";
import { legacyVideos, parseVideos } from "../app/(pages)/home/video-config";
import { googleMapEmbed, youtubeEmbed, youtubeThumbnail } from "../app/(pages)/home/links";
import { Model as NewsModel, validateNews, normalizeNewsType } from "../app/models/news";
import { Model as ConfigModel } from "../app/models/config";
import { Model as VideoModel } from "../app/models/videos";
import { validateSocialLogo } from "../app/models/socialNetworks";
import { documentFileUrl, validateDocumentFile, validateDocumentName } from "../app/models/documents";
import { publicationFields, publicationStatus, publicContentQuery } from "../app/services/content-publication";
import { formDataToObject, getFormData } from "../app/utils";
import { Types as VideoTypes, Videos } from "../app/services/videos";
import { localizeContent } from "../app/services/content-localization";
import { ObjectId } from "mongodb";
import { JSDOM } from "jsdom";

register("./fixtures/style-loader.mjs", import.meta.url);

test("concert calendar dates survive timezone changes and legacy Madrid midnight timestamps", async () => {
  const { renderField } = await import("../app/render");
  const previous = process.env.TZ;
  try {
    for (const timezone of ["Europe/Madrid", "UTC", "America/Los_Angeles", "Pacific/Kiritimati"]) {
      process.env.TZ = timezone;
      for (const value of ["2027-06-12", "2027-06-11T22:00:00.000Z", new Date("2027-06-11T22:00:00Z")]) {
        assert.equal(normalizeGigDate(value), "2027-06-12");
        assert.equal(localDateToGigDate(gigDateToLocalDate(value)!), "2027-06-12");
        const [gig] = await Gigs.parseAll([{ _id: new ObjectId(), id: "1",
          date: value instanceof Date ? value.toISOString() : value, hour: "20:00" }], {
          t: () => "%D/%m/%Y",
        });
        assert.equal(gig.datehour, "12/06/2027 20:00");
      }
      assert.equal(normalizeGigDate("2027-01-11T23:00:00.000Z"), "2027-01-12");
      assert.equal(normalizeGigDate("2027-06-12T00:00:00.000Z"), "2027-06-12");
      assert.equal(normalizeGigDate("2027-06-11T23:00:00.000Z"), "2027-06-11");
      let saved = "";
      const field = renderField({
        type: FIELD_TYPES.DATE, field: "date", value: "2027-06-11T22:00:00.000Z",
        formState: {}, fields: Gigs.fields, translations: { locale: "en", fields: { date: "Date" } },
        onInputHandler: (_name: string, value: string) => { saved = value; },
      })!;
      const picker = field.props.children.props.children;
      assert.equal(localDateToGigDate(picker.props.value), "2027-06-12");
      picker.props.onChange([new Date(2027, 5, 12)]);
      assert.equal(saved, "2027-06-12");
    }
  } finally {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  }
});

test("video configuration validates JSON and only allows YouTube embeds", () => {
  const items = parseVideos('[{"title":"Test","url":"https://youtu.be/_4V9ZS51sok","cover":"https://example.com/image.jpg"}]');
  assert.equal(items.length, 1);
  assert.match(youtubeEmbed(items[0].url)!, /^https:\/\/www\.youtube-nocookie\.com\/embed\//);
  assert.throws(() => parseVideos("{"));
  assert.throws(() => parseVideos('[{"title":"Test","url":"https://example.com/embed/_4V9ZS51sok"}]'));
  assert.throws(() => parseVideos('[{"title":"Test","url":"https://youtu.be/_4V9ZS51sok","cover":"javascript:alert(1)"}]'));
  assert.equal(googleMapEmbed("https://evil.example/maps/embed"), undefined);
  assert.ok(googleMapEmbed("https://www.google.com/maps/embed?pb=example"));
  assert.throws(() => ConfigModel({ homeVideos: "not json" }));
  assert.deepEqual(legacyVideos(items, "config", new Set(["config-config-0"])), []);
  assert.equal(legacyVideos(items, "config", new Set()).length, 1);
});

test("YouTube thumbnails are derived only from supported video URLs", () => {
  const expected = "https://i.ytimg.com/vi/_4V9ZS51sok/hqdefault.jpg";
  assert.equal(youtubeThumbnail("https://youtu.be/_4V9ZS51sok?t=30"), expected);
  assert.equal(youtubeThumbnail("https://www.youtube.com/watch?v=_4V9ZS51sok"), expected);
  assert.equal(youtubeThumbnail("https://www.youtube.com/embed/_4V9ZS51sok"), expected);
  assert.equal(youtubeThumbnail("https://youtube.com/shorts/_4V9ZS51sok"), expected);
  assert.equal(youtubeThumbnail("https://music.youtube.com/watch?v=_4V9ZS51sok"), expected);
  assert.match(youtubeEmbed("https://youtube.com/shorts/_4V9ZS51sok")!, /\/embed\/_4V9ZS51sok/);
  assert.equal(youtubeThumbnail("https://youtube.com.evil.example/watch?v=_4V9ZS51sok"), undefined);
  assert.equal(youtubeThumbnail("https://youtu.be/not-valid"), undefined);
  const base = { _id: new ObjectId(), title: "Video", url: "https://youtu.be/_4V9ZS51sok",
    published: false, ordering: 0 };
  const [automatic, legacy, custom] = Videos.parseAll([
    base,
    { ...base, homeLegacyKey: "legacy", coverUrl: expected },
    { ...base, homeLegacyKey: "legacy", coverUrl: "https://example.com/custom.jpg" },
  ]);
  assert.equal(automatic.thumbnail, expected);
  assert.equal(legacy.thumbnail, expected);
  assert.equal(legacy.coverUrl, undefined);
  assert.equal(custom.thumbnail, "https://example.com/custom.jpg");
  assert.equal(custom.coverUrl, "https://example.com/custom.jpg");
});

test("platform logos accept image uploads and reject non-images", () => {
  validateSocialLogo({ logo: new File(["<svg/>"], "logo.svg", { type: "image/svg+xml" }) });
  validateSocialLogo({ logo: "existing.svg" });
  assert.throws(() => validateSocialLogo({ logo: new File(["data"], "bad.txt", { type: "text/plain" }) }), /imagen/);
});

test("documents accept valid PDF and ZIP files and reject other or mismatched content", async () => {
  assert.deepEqual(await validateDocumentFile(new File(["%PDF-1.7"], "rider.pdf", { type: "application/pdf" })),
    { extension: "pdf", contentType: "application/pdf" });
  assert.deepEqual(await validateDocumentFile(new File([new Uint8Array([0x50, 0x4b, 3, 4])], "kit.zip", { type: "application/x-zip-compressed" })),
    { extension: "zip", contentType: "application/zip" });
  await assert.rejects(validateDocumentFile(new File(["%PDF-1.7"], "kit.exe", { type: "application/pdf" })), /PDF o ZIP/);
  await assert.rejects(validateDocumentFile(new File(["%PDF-1.7"], "kit.constructor", { type: "application/pdf" })), /PDF o ZIP/);
  await assert.rejects(validateDocumentFile(new File(["invalid"], "kit.zip", { type: "application/zip" })), /contenido/i);
  await assert.rejects(validateDocumentFile(new File(["%PDF-1.7"], "kit.zip", { type: "application/pdf" })), /PDF o ZIP/);
});

test("document uploads keep their original names and protect existing objects", async (t) => {
  const previousRegion = process.env.NEXT_PUBLIC_AWS_REGION;
  process.env.NEXT_PUBLIC_AWS_REGION ||= "eu-west-1";
  const { uploadDocument } = await import("../app/services/api/document-files");
  const { UploadConflictError, uploadSvc } = await import("../app/services/api/upload");
  if (previousRegion === undefined) delete process.env.NEXT_PUBLIC_AWS_REGION;
  else process.env.NEXT_PUBLIC_AWS_REGION = previousRegion;
  const uploaded: Array<{ name: string; onlyIfAbsent?: boolean }> = [];
  const send = t.mock.method(uploadSvc, "uploadS3", async (file: File, _path: string, onlyIfAbsent?: boolean) => {
    uploaded.push({ name: file.name, onlyIfAbsent });
    return true;
  });
  const file = new File(["%PDF-1.7"], "Dossier #1.pdf", { type: "application/pdf" });
  assert.equal(await uploadDocument(file), file.name);
  assert.equal(await uploadDocument(file, true), file.name);
  assert.deepEqual(uploaded, [
    { name: file.name, onlyIfAbsent: true },
    { name: file.name, onlyIfAbsent: false },
  ]);
  send.mock.mockImplementation(async () => { throw new UploadConflictError("exists"); });
  await assert.rejects(uploadDocument(file), (error: Error & { code?: string }) => error.code === "fileNameInUse");
  assert.throws(() => validateDocumentName("../kit.zip"), /nombre/);
  assert.throws(() => validateDocumentName("folder\\kit.zip"), /nombre/);
  assert.ok(documentFileUrl(file.name).endsWith("/documents/Dossier%20%231.pdf"));
});

test("press kit configuration supports a document, an explicit empty selection and legacy links", () => {
  const id = new ObjectId().toString();
  assert.equal(ConfigModel({ pressKitDocument: id }).pressKitDocument, id);
  assert.equal(ConfigModel({ pressKitDocument: "none" }).pressKitDocument, null);
  assert.equal(ConfigModel({ pressKitDocument: "legacy", pressKitUrl: "https://example.com/kit.zip" }).pressKitUrl, "https://example.com/kit.zip");
  assert.equal(ConfigModel({ pressKitDocument: "legacy" }).pressKitDocument, undefined);
  assert.throws(() => ConfigModel({ pressKitDocument: "invalid" }), /documento/i);
});

test("press kit accepts local short links without accepting unsafe paths", async () => {
  const { default: PressKit } = await import("../app/(pages)/home/components/press-kit/component");
  const labels = { title: "Press", text: "Download", download: "Download" };
  const html = renderToStaticMarkup(<PressKit {...labels} url="/s/sweetq-presskit" />);
  assert.match(html, /href="\/s\/sweetq-presskit"/);
  assert.match(renderToStaticMarkup(<PressKit {...labels} url="/s/sweetq-presskit" size={14945835} locale="es" />), /Download \(14,9 MB\)/);
  assert.match(renderToStaticMarkup(<PressKit {...labels} url="/s/sweetq-presskit" size={14945835} locale="en" />), /Download \(14\.9 MB\)/);
  assert.match(renderToStaticMarkup(<PressKit {...labels} url="/s/sweetq-presskit" size={512} locale="en" />), /Download \(512 B\)/);
  assert.doesNotMatch(html, /\(.*[KMG]?B\)/);
  assert.equal(renderToStaticMarkup(<PressKit {...labels} url="//example.com/bad" />), "");
  assert.equal(renderToStaticMarkup(<PressKit {...labels} url="/s/bad/other" />), "");
});

test("header platforms display their configured logos with accessible names", async () => {
  const { default: SocialNetworksModule } = await import("../app/(pages)/home/components/header/modules/social-networks");
  const html = renderToStaticMarkup(await SocialNetworksModule({
    config: {}, i18n: null, socials: [
      { id: "1", name: "Spotify", link: "https://example.com/spotify", logo: "https://example.com/logo.svg" },
      { id: "2", name: "Other", link: "https://example.com/other" },
    ],
  }));
  const dom = new JSDOM(html);
  const links = dom.window.document.querySelectorAll(".sq-platforms-icons a");
  assert.equal(links.length, 2);
  assert.equal(links[0].querySelector("img")?.getAttribute("alt"), "Spotify");
  assert.equal(links[0].querySelector("img")?.getAttribute("src"), "https://example.com/logo.svg");
  assert.equal(links[1].textContent, "Other");
  dom.window.close();
});

test("footer shows configured contact and shared social logos, preserving order", async () => {
  const { default: Footer } = await import("../app/(pages)/home/components/footer/component");
  const dom = new JSDOM(renderToStaticMarkup(<Footer title="Contact" email="hello@example.com" socials={[
    { id: "1", name: "Header", link: "https://example.com/header", logo: "https://example.com/header.svg", placement: "platforms" },
    { id: "2", name: "Custom", link: "https://example.com/custom", logo: "https://example.com/custom.svg", placement: "contact" },
    { id: "3", name: "Shared", link: "https://example.com/shared", logo: "https://example.com/shared.svg", placement: "both" },
    { id: "4", name: "No logo", link: "https://example.com/text", placement: "contact" },
    { id: "5", name: "Unassigned", link: "https://example.com/unassigned" },
    { id: "6", name: "Unsafe", link: "javascript:alert(1)", placement: "contact" },
  ]} />));
  const links = [...dom.window.document.querySelectorAll(".sq-contact a")];
  assert.deepEqual(links.map((link) => link.getAttribute("aria-label")), ["Custom", "Shared", "No logo", "Email"]);
  assert.equal(links[0].querySelector("img")?.getAttribute("src"), "https://example.com/custom.svg");
  assert.equal(links[0].querySelector("img")?.getAttribute("alt"), "");
  assert.equal(links[1].querySelector("img")?.getAttribute("src"), "https://example.com/shared.svg");
  assert.equal(links[2].textContent, "No logo");
  assert.equal(links[3].getAttribute("href"), "mailto:hello@example.com");
  dom.window.close();
});

test("news model preserves an unchecked button and migration identity", () => {
  const news = NewsModel({ title: "Test", type: "news", text: "Text", button: "false", homeLegacyKey: "legacy" });
  assert.equal(news.button, false);
  assert.equal(news.homeLegacyKey, "legacy");
});

test("news and videos require valid publication dates only when published", () => {
  const future = "2030-07-12T14:30:00.000Z";
  assert.deepEqual(publicationFields({ published: "false" }), { published: false });
  assert.deepEqual(publicationFields({ published: true, publishAt: future }), {
    published: true, publishAt: new Date(future),
  });
  assert.throws(() => publicationFields({ published: true }), /fecha de publicación/i);
  assert.throws(() => publicationFields({ published: false, publishAt: "invalid" }), /no es válida/i);
  validateNews({ title: "Video", text: "Text", type: "video", published: false });
  validateNews({ title: "Contest", text: "Text", type: "contest", published: true, publishAt: future });
  assert.throws(() => validateNews({ title: "News", text: "Text", type: "gig", published: true }), /fecha/i);
  assert.equal(normalizeNewsType("info gig g20241102"), "gig");
  assert.equal(normalizeNewsType("video ley"), "video");
  assert.equal(normalizeNewsType("info cover ley"), "release");

  const video = VideoModel({ title: "  Video  ", url: "https://youtu.be/_4V9ZS51sok",
    published: "true", publishAt: future, ordering: "3", homeLegacyKey: "legacy" });
  assert.deepEqual(video.title, { es: "  Video  " });
  assert.equal(video.ordering, 3);
  assert.equal(video.homeLegacyKey, "legacy");
  assert.equal(video.publishAt?.toISOString(), future);
  assert.throws(() => VideoModel({ title: "Video", url: "https://example.com", published: false }), /YouTube/);
  assert.throws(() => VideoModel({ title: "Video", url: "https://youtu.be/_4V9ZS51sok", published: true }), /fecha/i);
  assert.throws(() => VideoModel({ title: "Video", url: "https://youtu.be/_4V9ZS51sok", coverUrl: "javascript:alert(1)" }), /portada/i);
});

test("localized content round-trips through multipart and falls back for legacy text", () => {
  const form = getFormData({ title: { es: "Vídeo", en: "Video" }, url: "https://youtu.be/_4V9ZS51sok", published: "false" });
  const parsed = formDataToObject(form, VideoTypes, { title: { language: true } });
  const video = VideoModel(parsed);
  assert.deepEqual(video.title, { es: "Vídeo", en: "Video" });
  assert.equal(localizeContent(video.title, "en"), "Video");
  assert.equal(localizeContent({ es: "Vídeo", en: "" }, "en"), "Vídeo");
  assert.equal(localizeContent("Texto antiguo", "en"), "Texto antiguo");
  const news = NewsModel({ title: { es: "Noticia", en: "News" }, type: "news",
    text: { es: "Texto", en: "Text" }, subtitle: "Antiguo", buttonText: { es: "Leer", en: "Read" } });
  assert.equal(localizeContent(news.title, "en"), "News");
  assert.deepEqual(news.subtitle, { es: "Antiguo" });
  assert.deepEqual(news.buttonText, { es: "Leer", en: "Read" });
  assert.throws(() => VideoModel({ title: { es: 5 }, url: "https://youtu.be/_4V9ZS51sok" }), /idioma/i);
});

test("video records accept an uploaded MP4 or a YouTube URL", () => {
  const uploaded = new File(["video"], "demo.mp4", { type: "video/mp4" });
  const fileVideo = VideoModel({ title: "Video", video: uploaded, published: false });
  assert.equal(fileVideo.video, "demo.mp4");
  assert.equal(fileVideo.url, undefined);
  assert.equal(VideoModel({ title: "Video", video: "demo.mp4" }).video, "demo.mp4");
  assert.throws(() => VideoModel({ title: "Video" }), /YouTube o sube un vídeo/i);
  assert.throws(() => VideoModel({ title: "Video", video: new File(["x"], "bad.txt", { type: "text/plain" }) }), /MP4/);
  assert.throws(() => VideoModel({ title: "Video", url: "https://example.com", video: uploaded }), /YouTube/);
});

test("publication status and multipart values preserve schedules and drafts", () => {
  const now = new Date("2026-01-10T12:00:00Z");
  assert.equal(publicationStatus({ published: false, publishAt: "2030-01-01" }, now), "unpublished");
  assert.equal(publicationStatus({ published: true, publishAt: "2030-01-01" }, now), "scheduled");
  assert.equal(publicationStatus({ published: true, publishAt: "2020-01-01" }, now), "published");
  const form = getFormData({ title: "Example", published: "false", publishAt: "2030-01-01T10:15:00Z", image: undefined });
  const parsed = formDataToObject(form, VideoTypes);
  assert.equal(parsed.published, false);
  assert.equal(parsed.publishAt.toISOString(), "2030-01-01T10:15:00.000Z");
  assert.equal(parsed.image, null);
  assert.deepEqual(publicContentQuery(now), { $or: [
    { published: true, publishAt: { $lte: now } },
    { published: { $ne: false }, publishAt: { $exists: false } },
  ] });
});

test("gigs display upcoming and past dates with resolved bands and ticket rules", async () => {
  const { default: Gigs } = await import("../app/(pages)/home/components/gigs/component");
  const labels = { title: "Gigs", next: "Next", past: "Past", show: "Show", hide: "Hide", empty: "Empty", map: "Map", close: "Close", free: "Free", tickets: "Tickets", more: "More" };
  const html = renderToStaticMarkup(<Gigs today="2026-01-10" currentTime="12:00" labels={labels} gigs={[
    { id: "1", date: "2026-01-10", hour: "20:00", title: "Today", venue: "Venue", map: "https://www.google.com/maps/embed?pb=example", tickets: "https://example.com/tickets", bands: [] },
    { id: "2", date: "2025-01-01", title: "Old", tickets: "https://example.com/old", bands: [{ id: "b", name: "Band" }] },
    { id: "3", date: "2026-01-10", hour: "10:00", title: "Earlier today", bands: [] },
  ]} />);
  assert.match(html, /Today/);
  assert.match(html, /Old/);
  assert.match(html, /Band/);
  assert.match(html, /https:\/\/example.com\/tickets/);
  assert.doesNotMatch(html, /https:\/\/example.com\/old/);
  const dom = new JSDOM(html);
  assert.match(dom.window.document.querySelector(".sq-gigs-list-collapsed")!.textContent!, /Earlier today/);
  assert.match(dom.window.document.querySelector(".sq-gig:not(.sq-gig-past) .sq-media-trigger")!.textContent!, /Venue/);
  assert.equal(dom.window.document.querySelector(".sq-gigs-toggle")!.getAttribute("aria-expanded"), "false");
  dom.window.close();
  assert.equal(normalizeGigDate(new Date("2026-01-10T00:00:00Z")), "2026-01-10");
});

test("video news shows an accessible play icon with or without a cover", async () => {
  const { default: News } = await import("../app/(pages)/home/components/news/component");
  const dom = new JSDOM(renderToStaticMarkup(<News close="Close" watch="Watch" items={[
    { id: "1", type: "video", title: "Video news", text: "Text",
      link: "https://youtu.be/_4V9ZS51sok", image: "https://example.com/cover.jpg", showButton: false },
    { id: "2", type: "video", title: "No cover", text: "Text",
      link: "https://youtu.be/_4V9ZS51sok", showButton: false },
  ]} />));
  const triggers = dom.window.document.querySelectorAll<HTMLButtonElement>(".sq-news .sq-media-trigger");
  assert.equal(triggers.length, 2);
  assert.ok(triggers[0].querySelector(".sq-news-video-frame img"));
  assert.ok(triggers[1].querySelector(".sq-news-video-frame--empty"));
  for (const trigger of triggers) {
    assert.ok(trigger.querySelector(".sq-news-play.icon-play[aria-hidden='true']"));
    assert.equal(trigger.querySelector(".visually-hidden")?.textContent, "Watch");
  }
  dom.window.close();
});

test("news actions use the style and icon for their destination", async () => {
  const { default: News } = await import("../app/(pages)/home/components/news/component");
  const items = [
    { id: "spotify", type: "release", linkType: "spotify", link: "https://open.spotify.com/album/example" },
    { id: "youtube", type: "news", linkType: "youtube", link: "https://youtu.be/_4V9ZS51sok" },
    { id: "video", type: "video", link: "https://youtu.be/_4V9ZS51sok" },
    { id: "gig", type: "gig", linkType: "link", link: "https://example.com/gig" },
    { id: "generic", type: "news", linkType: "link", link: "https://example.com/news" },
    { id: "hidden", type: "news", link: "https://example.com/hidden", showButton: false },
    { id: "unsafe", type: "news", link: "javascript:alert(1)" },
  ].map((item) => ({ title: item.id, text: "Text", buttonText: "Open", showButton: true, ...item }));
  const dom = new JSDOM(renderToStaticMarkup(<News items={items} close="Close" watch="Watch" />));
  const actions = dom.window.document.querySelectorAll<HTMLAnchorElement>(".sq-news-action");
  assert.equal(actions.length, 5);
  assert.ok(actions[0].matches(".sq-news-action--spotify"));
  assert.ok(actions[0].querySelector(".icon-spotify[aria-hidden='true']"));
  assert.ok(actions[1].matches(".sq-news-action--youtube"));
  assert.ok(actions[1].querySelector(".icon-youtube[aria-hidden='true']"));
  assert.ok(actions[2].matches(".sq-news-action--youtube"));
  assert.ok(actions[3].querySelector(".icon-gigs[aria-hidden='true']"));
  assert.ok(actions[4].matches(".sq-news-action--default"));
  assert.equal(actions[4].querySelector(".sq-news-action-icon"), null);
  assert.equal(actions[0].target, "_blank");
  assert.equal(actions[0].rel, "noopener noreferrer");
  dom.window.close();
});
