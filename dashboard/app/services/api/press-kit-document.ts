import { ObjectId } from "mongodb";
import { NextRequest } from "next/server";
import { getCollection } from "./_db";

export class PressKitDocumentError extends Error {}

export async function validatePressKitDocument(req: NextRequest) {
  const form = await req.clone().formData();
  const value = form.get("pressKitDocument");
  if (value === null || value === "" || value === "undefined" || value === "none" || value === "legacy") return;
  if (typeof value !== "string" || !ObjectId.isValid(value)) throw new PressKitDocumentError("Documento de prensa inválido");
  const documents = await getCollection("documents");
  if (!await documents.findOne({ _id: new ObjectId(value) }, { projection: { _id: 1 } })) {
    throw new PressKitDocumentError("El documento de prensa seleccionado no existe");
  }
}
