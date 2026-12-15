import { ObjectId } from "mongodb";
import { getDb } from "./_db";
import { normalizeRoutePattern } from "../route-config";

export async function validateRouteRequest(req: Request, id?: string) {
  const form = await req.clone().formData();
  const rawPath = form.get("path");
  if (typeof rawPath !== "string") throw new Error("La ruta es obligatoria");
  const path = normalizeRoutePattern(rawPath);
  const db = await getDb();
  const routes = await db.collection("routes").find({}, { projection: { path: 1 } }).toArray();
  for (const route of routes) {
    if (String(route._id) === id || typeof route.path !== "string") continue;
    let existing: string;
    try {
      existing = normalizeRoutePattern(route.path);
    } catch {
      console.error("Ruta configurada inválida:", String(route._id));
      continue;
    }
    if (existing === path) throw new Error("Ya existe una ruta con ese patrón");
  }
  const value = form.get("configId");
  if (value && value !== "none") {
    const configId = typeof value === "string" ? value.replace(/^config:/, "") : "";
    if (!ObjectId.isValid(configId)) {
      throw new Error("La configuración seleccionada no es válida");
    }
    if (!await db.collection("config").findOne({ _id: new ObjectId(configId) }, { projection: { _id: 1 } })) {
      throw new Error("La configuración seleccionada ya no existe");
    }
  }
}
