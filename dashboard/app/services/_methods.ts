import { HTTP_STATUS_CODES } from "../constants";
import { getFormData } from "../utils";
import { DELETE, POST, PUT } from "./_api";
import { AxiosInstance } from "axios";
import { Filters } from "./filters";
export const onSave = async (
  instance: AxiosInstance,
  router: any,
  data: any,
  files?: any,
  batch?: boolean
) => {
  const formData = getFormData(data, files);

  const response = await (data._id
    ? PUT(instance, data._id, formData)
    : POST(instance, formData, batch ? "/batch" : ""));

  router.refresh();

  setTimeout(() => {
    router.refresh();
  }, 0);
  return response.status === HTTP_STATUS_CODES.OK ? response.data : false;
};

export const onCopy = async (instance: AxiosInstance, router: any, data: any) => {
  if (data.title) {
    data.title = `Copia de ${data.title}`;
  }
  if (data.name) {
    data.name = `Copia de ${data.name}`;
  }
  delete data._id;

  const formData = getFormData(data);

  const response = await POST(instance, formData);

  router.refresh();

  setTimeout(() => {
    router.refresh();
  }, 0);
  return response.status === HTTP_STATUS_CODES.OK ? response.data : false;
};

export const onDelete = async (instance: AxiosInstance, router: any, ids: string | string[], batch?: boolean) => {
  if (Array.isArray(ids) && ids.length === 0) return false;

  try {
    if (Array.isArray(ids) && !batch) {
      const results = await Promise.allSettled(ids.map((id) => DELETE(instance, id)));
      const failed = results.find((result) => result.status === "rejected");
      if (failed?.status === "rejected") throw failed.reason;
      return results.every((result) =>
        result.status === "fulfilled" && !Array.isArray(result.value) &&
        result.value.status === HTTP_STATUS_CODES.OK
      );
    }

    const response = await DELETE(instance, ids, batch ? "/batch" : "", batch);
    return !Array.isArray(response) && response.status === HTTP_STATUS_CODES.OK;
  } finally {
    router.refresh();
  }
};

export const getMethods = (instance?: any, router?: any): Record<string, any> => ({
  onSave: (data: any, files: any) => onSave(instance, router, data, files),
  onDelete: (ids: string[], batch?: boolean) => onDelete(instance, router, ids, batch),
  onCopy: (data: any) => onCopy(instance, router, data),
  onListSave: (value: string) => onSave(instance, router, { name: value }, {}),
  onFilterSave: Filters.getMethods(router).onSave,
  onSort: (ids: string[]) => {
    ids.forEach((data: any, index: number) => {
      onSave(instance, router, { ...data, ordering: index });
    });
    return true;
  },
});
