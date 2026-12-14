import { Videos } from "@/app/services/videos";
import type { Video } from "@/types/video";
import i18n from "@/app/services/translate";
import { getTranslation } from "@/app/services/_list";
import { publicationStatus } from "@/app/services/content-publication";
import VideosView from "./view";

export default async function VideosPage({ searchParams }: Readonly<{ searchParams?: Promise<URLSearchParams> }>) {
  await i18n.init();
  const data = await Videos.getAll(await searchParams);
  const items: Video[] = (await Videos.parseAll(data.items)).map((item) => ({
    ...item, publicationStatus: i18n.t(`fields.${publicationStatus(item)}`),
  }));
  const headers = [
    { key: "thumbnail", header: i18n.t("fields.cover") },
    { key: "title", header: i18n.t("fields.title"), default: true },
    { key: "publishAt", header: i18n.t("fields.publishAt") },
    { key: "publicationStatus", header: i18n.t("fields.published") },
  ];
  return <VideosView items={items} headers={headers} total={data.total} limit={data?.next?.limit}
    pages={data.pages} fields={Videos.fields}
    translations={{ ...Videos.getTranslations(i18n, Videos), ...getTranslation(i18n, "actions"),
      publishNow: i18n.t("actions.publishNow"), saveError: i18n.t("actions.saveError") }} />;
}
