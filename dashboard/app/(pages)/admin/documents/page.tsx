import { Documents } from "@/app/services/documents";
import i18n from "@/app/services/translate";
import { getTranslation } from "@/app/services/_list";
import DocumentsView from "./view";

export default async function DocumentsPage({ searchParams }: Readonly<{ searchParams: Promise<URLSearchParams> }>) {
  await i18n.init();
  const data = await Documents.getAll(await searchParams);
  if (!Array.isArray(data?.items)) throw new Error("No se han podido cargar los documentos");
  const translations = {
    ...Documents.getTranslations(i18n, Documents),
    ...getTranslation(i18n, "actions"),
    documentInUse: i18n.t("documents.inUse"),
    deleteError: i18n.t("documents.deleteError"),
    documentSaveError: i18n.t("documents.saveError"),
    documentSaved: i18n.t("documents.saved"),
    documentDeleted: i18n.t("documents.deleted"),
    invalidSlug: i18n.t("documents.invalidSlug"),
    slugTaken: i18n.t("documents.slugTaken"),
    linkMissing: i18n.t("documents.linkMissing"),
    allocationFailed: i18n.t("documents.allocationFailed"),
    linkChanged: i18n.t("documents.linkChanged"),
    invalidFileName: i18n.t("documents.invalidFileName"),
    fileNameInUse: i18n.t("documents.fileNameInUse"),
    fileReplacedSaveFailed: i18n.t("documents.fileReplacedSaveFailed"),
  };
  return <DocumentsView
    items={data.items}
    translations={translations}
    headers={[
      { key: "name", header: i18n.t("fields.name"), default: true },
      { key: "shortUrl", header: i18n.t("fields.documentShortUrl") },
    ]}
    total={data.total}
    limit={data?.next?.limit}
    pages={data.pages}
    fields={Documents.fields}
  />;
}
