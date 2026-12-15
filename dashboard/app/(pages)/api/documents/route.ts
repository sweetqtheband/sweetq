import { ObjectId } from "mongodb";
import { NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { corsOptions, getCollection, getDb, getList } from "@/app/services/api/_db";
import { uploadDocument } from "@/app/services/api/document-files";
import { createDocumentShortLink, deleteDocumentShortLink, DocumentShortLinkError, getDocumentShortLink } from "@/app/services/api/document-short-links";
import { ERRORS } from "@/app/constants";
import { DOCUMENT_PATH, DocumentValidationError, validateDocumentName } from "@/app/models/documents";
import { uploadSvc } from "@/app/services/api/upload";

export async function OPTIONS(req: NextRequest) {
  const [message, params] = corsOptions(req);
  return new Response(message, params);
}

export async function GET(req: NextRequest) {
  const [message, corsParams] = corsOptions(req);
  if (message?.error === ERRORS.CORS) return new Response(message, corsParams);
  const data = await getList({ req, collection: "documents", idx: "name" });
  if (!("items" in data) || !Array.isArray(data.items)) return Response.json({ err: "No se han podido cargar los documentos" }, { ...corsParams, status: 500 });
  const db = await getDb();
  const items = await Promise.all(data.items.map(async (item) => {
    const link = item.shortLinkCode ? await getDocumentShortLink(db, item.shortLinkCode) : null;
    return { ...item, shortSlug: link?.slug, shortUrl: link?.shortUrl };
  }));
  return Response.json({ ...data, items }, corsParams);
}

export async function POST(req: NextRequest) {
  const [message, corsParams] = corsOptions(req);
  if (message?.error === ERRORS.CORS) return new Response(message, corsParams);
  let createdCode: string | undefined;
  let uploadedFilename: string | undefined;
  let inserted = false;
  try {
    const form = await req.formData();
    const name = form.get("name");
    const file = form.get("file");
    const slugValue = form.get("shortSlug");
    if (typeof name !== "string" || !name.trim() || !(file instanceof File)) {
      return Response.json({ err: "Indica un nombre y un archivo PDF o ZIP" }, { ...corsParams, status: 400 });
    }
    const db = await getDb();
    const filename = validateDocumentName(file.name);
    if (await db.collection("documents").findOne({ file: filename }, { projection: { _id: 1 } })) {
      throw new DocumentValidationError("Ya existe un documento con ese nombre", "fileNameInUse");
    }
    await uploadDocument(file);
    uploadedFilename = filename;
    const _id = new ObjectId();
    const requestedSlug = typeof slugValue === "string" && slugValue !== "undefined" ? slugValue.trim() : "";
    const link = await createDocumentShortLink(db, name.trim(), filename, requestedSlug || undefined);
    createdCode = link.code;
    const doc = { _id, name: name.trim(), file: filename, shortLinkCode: link.code };
    await db.collection("documents").insertOne(doc);
    inserted = true;
    revalidatePath("/admin/documents");
    revalidatePath("/admin/config");
    return Response.json({ data: { ...doc, shortSlug: link.slug, shortUrl: (await getDocumentShortLink(db, link.code))?.shortUrl } }, corsParams);
  } catch (error) {
    if (createdCode && !inserted) {
      try {
        await deleteDocumentShortLink(await getDb(), createdCode);
      } catch (cleanupError) {
        console.error("Error al limpiar el enlace corto:", cleanupError);
      }
    }
    if (uploadedFilename && !inserted) {
      try {
        await uploadSvc.deleteS3(`${DOCUMENT_PATH}/${uploadedFilename}`);
      } catch (cleanupError) {
        console.error("Error al limpiar el archivo subido:", cleanupError);
      }
    }
    console.error("Error al crear el documento:", error);
    return Response.json(
      { err: error instanceof DocumentShortLinkError ? error.code : error instanceof DocumentValidationError ? error.code || error.message : "Error al guardar el documento" },
      { ...corsParams, status: error instanceof DocumentShortLinkError || error instanceof DocumentValidationError ? 400 : 500 },
    );
  }
}

export async function DELETE(req: NextRequest) {
  const [message, corsParams] = corsOptions(req);
  if (message?.error === ERRORS.CORS) return new Response(message, corsParams);
  try {
    const { ids } = await req.json();
    if (!Array.isArray(ids) || !ids.length || !ids.every((id) => typeof id === "string" && ObjectId.isValid(id))) {
      return Response.json({ err: "Selección de documentos inválida" }, { ...corsParams, status: 400 });
    }
    const configs = await getCollection("config");
    if (await configs.findOne({ pressKitDocument: { $in: ids } }, { projection: { _id: 1 } })) {
      return Response.json({ err: "Hay documentos seleccionados en una configuración" }, { ...corsParams, status: 409 });
    }
    const collection = await getCollection("documents");
    const query = { _id: { $in: ids.map((id) => new ObjectId(id)) } };
    const documents = await collection.find(query, { projection: { shortLinkCode: 1 } }).toArray();
    await collection.deleteMany(query);
    const db = await getDb();
    for (const document of documents) {
      if (typeof document.shortLinkCode === "string") await deleteDocumentShortLink(db, document.shortLinkCode);
    }
    revalidatePath("/admin/documents");
    revalidatePath("/admin/config");
    revalidatePath("/");
    return Response.json({ data: true }, corsParams);
  } catch (error) {
    console.error("Error al borrar documentos:", error);
    return Response.json({ err: "No se han podido borrar los documentos" }, { ...corsParams, status: 500 });
  }
}
