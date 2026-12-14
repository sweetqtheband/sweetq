import i18n from "@/app/services/translate";
import ShortLinksView from "./view";

const keys = [
  "title", "subtitle", "url", "create", "refresh", "loading", "empty", "shortUrl",
  "destination", "status", "active", "inactive", "source", "email", "standalone",
  "details", "clicks", "firstClick", "lastClick", "devices", "referrers", "none",
  "save", "disable", "enable", "loadMore", "error", "saved", "note", "copy", "copied",
  "mobile", "tablet", "other", "desktop_or_unknown", "direct_or_unknown",
  "days", "referrersTruncated",
  "invalidInput", "notFound", "invalidDestination", "invalidEmailDestination",
  "originNotConfigured", "allocationFailed", "notAuthorized",
] as const;

export default async function ShortLinksPage() {
  await i18n.init();
  const translations = Object.fromEntries(keys.map((key) => [key, i18n.t(`shortLinks.${key}`)]));
  return <ShortLinksView translations={translations} />;
}
