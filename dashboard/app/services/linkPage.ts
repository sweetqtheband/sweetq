import axios from "./_db";
import { BaseList } from "./_list";
import { FIELD_TYPES } from "../constants";
import { linkIcons, type LinkPageItem } from "../models/linkPage";
import { localizedText } from "./content-localization";
import { onSave } from "./_methods";

export const Types = {
  _id: FIELD_TYPES.HIDDEN,
  legacyKey: FIELD_TYPES.HIDDEN,
  title: FIELD_TYPES.TEXT,
  url: FIELD_TYPES.TEXT,
  shortLinkCode: FIELD_TYPES.SELECT,
  icon: FIELD_TYPES.SELECT,
  button: FIELD_TYPES.SELECT,
  ordering: FIELD_TYPES.HIDDEN,
  published: FIELD_TYPES.BOOLEAN,
};

export const Options = {
  title: { language: true },
  shortLinkCode: { options: [] as Array<{ id: string; value: string }> },
  icon: { options: linkIcons.map((id) => ({ id, value: `linkPage.icons.${id}` })) },
  button: { options: [
    { id: "primary", value: "linkPage.primary" },
    { id: "secondary", value: "linkPage.secondary" },
  ] },
};

const fields = {
  titles: {
    title: "fields.title",
    url: "linkPage.url",
    shortLinkCode: "linkPage.shortLink",
    icon: "linkPage.icon",
    button: "linkPage.button",
    ordering: "linkPage.ordering",
    published: "fields.published",
  },
  types: Types,
  options: Options,
};

const client = axios.create({ baseURL: `${process.env.NEXT_PUBLIC_API_URI}/link-page` });
const base = BaseList(client);

export const LinkPage = {
  ...base,
  fields,
  parseAll: (data: LinkPageItem[] = []) => data.map((item) => ({
    ...item, title: localizedText(item.title, "título"), shortLinkCode: item.shortLinkCode || "none",
  })),
  getMethods: (router?: Parameters<typeof base.getMethods>[0]): Record<string, any> => ({
    ...base.getMethods(router),
    onCopy: (item: LinkPageItem) => {
      const { _id, legacyKey, ...copy } = item;
      const title = Object.fromEntries(Object.entries(item.title).map(([locale, value]) => [
        locale, `${locale === "en" ? "Copy of" : "Copia de"} ${value}`,
      ]));
      return onSave(client, router, { ...copy, title });
    },
  }),
};
