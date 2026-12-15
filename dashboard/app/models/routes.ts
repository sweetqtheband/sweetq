import { ObjectId } from "mongodb";
import { localizedText } from "@/app/services/content-localization";
import { normalizeRoutePattern } from "@/app/services/route-config";

export const Model = (data: Record<string, unknown>) => {
  const name = localizedText(data.name ?? "", "nombre");
  if (!Object.values(name).some((value) => value.trim())) throw new Error("El nombre es obligatorio");
  if (typeof data.path !== "string") throw new Error("La ruta es obligatoria");
  const path = normalizeRoutePattern(data.path);
  const configId = typeof data.configId === "string" && data.configId !== "none"
    ? data.configId.replace(/^config:/, "") : "";
  if (configId && !ObjectId.isValid(configId)) throw new Error("La configuración seleccionada no es válida");
  return { ...(data._id ? { _id: String(data._id) } : {}), name, path,
    ...(configId ? { configId } : {}) };
};
