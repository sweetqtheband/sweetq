import { Config } from "@/app/services/config";
import type { ConfigType } from "@/types/config";
import i18n from "@/app/services/translate";
import ConfigView from "./view";
import { getTranslation } from "@/app/services/_list";
import { getCollection } from "@/app/services/api/_db";

export default async function ConfigPage({
  searchParams,
}: Readonly<{ searchParams: Promise<URLSearchParams> }>) {
  await i18n.init();

  const data = await Config.getAll(await searchParams);
  const parsedItems: ConfigType[] = await Config.parseAll(data.items);
  const items = parsedItems.map((item) => ({
    ...item,
    pressKitDocument: item.pressKitDocument ?? (item.pressKitDocument === null || !item.pressKitUrl ? "none" : "legacy"),
  }));
  const documents = process.env.NEXT_PHASE === "phase-production-build"
    ? []
    : await (await getCollection("documents")).find({}, { projection: { name: 1 } }).sort({ name: 1 }).toArray();
  const documentOptions = documents.map((item) => ({ id: String(item._id), value: String(item.name) }));
  const fields = {
    ...Config.fields,
    options: {
      ...Config.fields.options,
      pressKitDocument: { options: [
        { id: "none", value: "fields.noDocument" },
        ...(items.some((item) => item.pressKitDocument === "legacy") ? [{ id: "legacy", value: "fields.legacyPressKit" }] : []),
        ...documentOptions,
      ] },
    },
  };

  const headers = [
    { key: "name", header: i18n.t("fields.name"), default: true },
    { key: "default", header: i18n.t("fields.default"), default: false },
  ];

  const translations = {
    ...Config.getTranslations(i18n, { ...Config, fields }),
    ...getTranslation(i18n, "actions"),
  };
  translations.options.pressKitDocument = {
    none: i18n.t("fields.noDocument"),
    legacy: i18n.t("fields.legacyPressKit"),
    ...Object.fromEntries(documentOptions.map((option) => [option.id, option.value])),
  };
  return (
    <ConfigView
      items={items}
      translations={translations}
      headers={headers}
      total={data.total}
      limit={data?.next?.limit}
      pages={data.pages}
      fields={fields}
    />
  );
}
