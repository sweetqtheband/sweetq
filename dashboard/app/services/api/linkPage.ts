import { Model } from "@/app/models/linkPage";
import { BaseSvc } from "./_base";
import { ObjectId, type Collection, type Document } from "mongodb";

export const linkPageSvc = (collection: Collection<Document>) => ({
  ...BaseSvc(collection, Model),
  modelize: (value: Record<string, unknown>) => value,
});

export async function reorderLinkPage(collection: Collection<Document>, original: unknown, reordered: unknown) {
  if (!Array.isArray(original) || !Array.isArray(reordered) || original.length < 2 ||
      original.length !== reordered.length ||
      !original.every((id) => typeof id === "string" && /^[a-f\d]{24}$/i.test(id)) ||
      !reordered.every((id) => typeof id === "string") ||
      new Set(original).size !== original.length ||
      new Set(reordered).size !== reordered.length ||
      reordered.some((id) => !original.includes(id))) {
    throw new Error("El orden indicado no es válido");
  }
  const items = await collection.find({}, { projection: { ordering: 1 } }).sort({ ordering: 1, _id: 1 }).toArray();
  const ids = items.map((item) => String(item._id));
  const start = ids.indexOf(original[0]);
  if (start < 0 || !original.every((id, index) => ids[start + index] === id)) {
    throw new Error("El listado ha cambiado. Actualízalo y vuelve a intentarlo");
  }
  ids.splice(start, original.length, ...reordered);
  const positions = new Map(items.map((item) => [String(item._id), item.ordering]));
  const updates = ids.flatMap((id, ordering) => positions.get(id) === ordering ? [] : [{
    updateOne: {
      filter: { _id: new ObjectId(id), ordering: positions.get(id) === undefined
        ? { $exists: false } : positions.get(id) },
      update: { $set: { ordering } },
    },
  }]);
  if (updates.length && (await collection.bulkWrite(updates)).matchedCount !== updates.length) {
    throw new Error("El listado ha cambiado. Actualízalo y vuelve a intentarlo");
  }
}
