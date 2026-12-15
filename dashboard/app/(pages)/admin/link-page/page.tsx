import { LinkPage } from "@/app/services/linkPage";
import i18n from "@/app/services/translate";
import { getTranslation } from "@/app/services/_list";
import { getDb } from "@/app/services/api/_db";
import { linkPageShortLinkOptions } from "@/app/services/api/linkPageShortLinks";
import LinkPageView from "./view";

export default async function LinkPageAdmin({ searchParams }: Readonly<{ searchParams: Promise<URLSearchParams> }>) {
  await i18n.init();
  const data = await LinkPage.getAll(await searchParams);
  if (!Array.isArray(data?.items)) throw new Error("No se ha podido cargar el listado de la página de enlaces");
  const items = LinkPage.parseAll(data.items);
  const shortLinks = process.env.NEXT_PHASE === "phase-production-build" ? [] : await linkPageShortLinkOptions(await getDb());
  const available = new Set(shortLinks.map((item) => item.id));
  const missing = [...new Set(items.map((item) => item.shortLinkCode))]
    .filter((code) => code !== "none" && !available.has(code))
    .map((id) => ({ id, value: `${id} (${i18n.t("linkPage.unavailable")})` }));
  const shortOptions = [
    { id: "none", value: "linkPage.noShortLink" },
    ...shortLinks,
    ...missing,
  ];
  const fields = {
    ...LinkPage.fields,
    options: { ...LinkPage.fields.options, shortLinkCode: { options: shortOptions } },
  };
  const translations = {
    ...LinkPage.getTranslations(i18n, { ...LinkPage, fields }),
    ...getTranslation(i18n, "actions"),
    saveError: i18n.t("actions.saveError"),
    sortUnavailable: i18n.t("linkPage.sortUnavailable"),
    resetSort: i18n.t("linkPage.resetSort"),
  };
  translations.options.shortLinkCode = {
    none: i18n.t("linkPage.noShortLink"),
    ...Object.fromEntries([...shortLinks, ...missing].map((option) => [option.id, option.value])),
  };
  return <LinkPageView items={items} fields={fields} translations={translations}
    headers={[
      { key: "title", header: i18n.t("fields.title"), default: true },
      { key: "button", header: i18n.t("linkPage.button") },
      { key: "published", header: i18n.t("fields.published") },
    ]}
    total={data.total} limit={data?.next?.limit} pages={data.pages} />;
}
