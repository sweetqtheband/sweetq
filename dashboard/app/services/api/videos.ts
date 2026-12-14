import { Model } from "@/app/models/videos";
import { BaseSvc } from "./_base";
import { Collection, Document } from "mongodb";

export const videosSvc = (collection: Collection<Document>) => ({
  ...BaseSvc(collection, Model),
  modelize: (value: Record<string, unknown>) => value,
});
