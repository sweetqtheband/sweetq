import { News } from "@/app/services/news";
import type { New } from "@/types/new";
import i18n from "@/app/services/translate";
import NewsView from "./view";
import { getTranslation } from "@/app/services/_list";
import { publicationStatus } from "@/app/services/content-publication";

export default async function NewsPage({
  searchParams,
}: Readonly<{ searchParams?: Promise<URLSearchParams> }>) {
  await i18n.init();

  const data = await News.getAll(await searchParams);
  const items: New[] = (await News.parseAll(data.items)).map((item) => ({
    ...item, publicationStatus: i18n.t(`fields.${publicationStatus(item)}`),
  }));

  const headers = [
    { key: "thumbnail", header: i18n.t("fields.cover") },
    { key: "title", header: i18n.t("fields.title"), default: true },
    { key: "type", header: i18n.t("fields.type") },
    { key: "publishAt", header: i18n.t("fields.publishAt") },
    { key: "publicationStatus", header: i18n.t("fields.published") },
  ];

  const translations = {
    ...News.getTranslations(i18n, News),
    ...getTranslation(i18n, "actions"),
    publishNow: i18n.t("actions.publishNow"),
    saveError: i18n.t("actions.saveError"),
  };

  return (
    <NewsView
      items={items}
      translations={translations}
      headers={headers}
      total={data.total}
      limit={data?.next?.limit}
      pages={data.pages}
      fields={News.fields}
    />
  );
}
