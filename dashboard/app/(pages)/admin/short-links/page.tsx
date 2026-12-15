import i18n from "@/app/services/translate";
import ShortLinksView from "./view";

const keys = [
  "url", "create", "refresh", "loading", "empty", "shortUrl", "viewFile",
  "destination", "status", "active", "inactive", "source", "email", "standalone",
  "clicks", "firstClick", "lastClick", "devices", "referrers", "none",
  "save", "disable", "enable", "loadMore", "error", "saved", "note", "copy", "copied",
  "mobile", "tablet", "other", "desktop_or_unknown", "direct_or_unknown",
  "days", "referrersTruncated",
  "invalidInput", "notFound", "invalidDestination", "invalidEmailDestination",
  "originNotConfigured", "allocationFailed", "notAuthorized",
  "slug", "slugOptional", "slugHelp", "slugWarning", "invalidSlug", "partialSave",
  "slugTaken", "slugTakenOrChanged", "slugChanged", "emailNotSent",
  "documentDestination", "documentDelete",
  "delete", "deleteConfirm", "deleteWarning", "cancel", "deleted",
] as const;

export default async function ShortLinksPage() {
  await i18n.init();
  const translations = Object.fromEntries(keys.map((key) => [key, i18n.t(`shortLinks.${key}`)]));
  translations.close = i18n.t("actions.close");
  translations.add = i18n.t("actions.add");
  return <ShortLinksView translations={translations} />;
}
