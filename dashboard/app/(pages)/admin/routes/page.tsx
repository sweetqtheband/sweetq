import { Routes } from "@/app/services/routes";
import i18n from "@/app/services/translate";
import RouteView from "./view";
import { getTranslation } from "@/app/services/_list";
import { getCollection } from "@/app/services/api/_db";

export default async function RoutesPage({
  searchParams,
}: Readonly<{ searchParams: Promise<URLSearchParams> }>) {
  await i18n.init();

  const data = await Routes.getAll(await searchParams);
  if (!Array.isArray(data?.items)) throw new Error("No se ha podido cargar el listado de rutas");
  const items = (await Routes.parseAll(data.items)).map((item) => ({
    ...item, configId: item.configId ? `config:${item.configId}` : "none",
  }));
  const configs = process.env.NEXT_PHASE === "phase-production-build" ? []
    : await (await getCollection("config")).find({}, { projection: { name: 1 } }).sort({ name: 1 }).toArray();
  const configOptions = configs.map((item) => ({ id: `config:${item._id}`, value: String(item.name) }));
  const existing = new Set(configOptions.map((option) => option.id));
  const missing: Array<{ id: string; value: string }> = [...new Set<string>(
    items.map((item) => String(item.configId)).filter((id) => id !== "none" && !existing.has(id)),
  )].map((id) => ({ id, value: `${id} (${i18n.t("routeConfig.unavailable")})` }));
  const fields = {
    ...Routes.fields,
    options: { ...Routes.fields.options, configId: { options: [
      { id: "none", value: "routeConfig.default" }, ...configOptions, ...missing,
    ] } },
  };

  const headers = [
    { key: "name", header: i18n.t("fields.name"), default: true },
    { key: "path", header: i18n.t("fields.path") },
    { key: "configId", header: i18n.t("routeConfig.configuration") },
  ];

  const translations = {
    ...Routes.getTranslations(i18n, { ...Routes, fields }),
    ...getTranslation(i18n, "actions"),
    saveError: i18n.t("actions.saveError"),
  };
  translations.options.configId = {
    none: i18n.t("routeConfig.default"),
    ...Object.fromEntries([...configOptions, ...missing].map((option) => [option.id, option.value])),
  };

  return (
    <RouteView
      items={items}
      translations={translations}
      headers={headers}
      total={data.total}
      limit={data?.next?.limit}
      pages={data.pages}
      fields={fields}
      noCopy
    />
  );
}
