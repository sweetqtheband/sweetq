import axios from "./_db";
import { BaseList } from "./_list";
import { FIELD_TYPES } from "../constants";
import { DOCUMENT_PATH } from "../models/documents";

const client = axios.create({ baseURL: `${process.env.NEXT_PUBLIC_API_URI}/documents` });

export const Documents = {
  ...BaseList(client),
  fields: {
    titles: { name: "fields.name", file: "fields.documentFile", shortSlug: "fields.documentSlug" },
    types: { _id: FIELD_TYPES.HIDDEN, name: FIELD_TYPES.TEXT, file: FIELD_TYPES.DOCUMENT_UPLOADER, shortSlug: FIELD_TYPES.TEXT },
    options: { file: { path: DOCUMENT_PATH } },
  },
  deleteSelected: (ids: string[]) => client.delete("", { data: { ids } }),
};
