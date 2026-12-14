import { Model } from "@/app/models/documents";
import type { Collection } from "mongodb";
import { BaseSvc } from "./_base";

export const documentsSvc = (collection: Collection) => BaseSvc(collection, Model);
