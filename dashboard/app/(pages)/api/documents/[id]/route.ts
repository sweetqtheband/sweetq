import { ObjectId } from "mongodb";
import { NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { corsOptions, getCollection, getDb } from "@/app/services/api/_db";
import { uploadDocument } from "@/app/services/api/document-files";
import { createDocumentShortLink, deleteDocumentShortLink, DocumentShortLinkError, getDocumentShortLink, renameDocumentShortLink } from "@/app/services/api/document-short-links";
import { ERRORS } from "@/app/constants";
import { DOCUMENT_PATH, DocumentValidationError, validateDocumentFile, validateDocumentName } from "@/app/models/documents";
import { uploadSvc } from "@/app/services/api/upload";

export async function OPTIONS(req: NextRequest) {
  const [message, params] = corsOptions(req);
  return new Response(message, params);
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const [message, corsParams] = corsOptions(req);
  if (message?.error === ERRORS.CORS) return new Response(message, corsParams);
  let createdCode: string | undefined;
  let uploadedFilename: string | undefined;
  let replacingExisting = false;
  let renamedLink: { code: string; previousSlug: string } | undefined;
  let updated = false;
  try {
    const { id } = await params;
    if (!ObjectId.isValid(id)) return Response.json({ err: "Documento inválido" }, { ...corsParams, status: 400 });
    const collection = await getCollection("documents");
    const _id = new ObjectId(id);
    const existing = await collection.findOne({ _id });
    if (!existing) return Response.json({ err: "Documento no encontrado" }, { ...corsParams, status: 404 });
    const form = await req.formData();
    const name = form.get("name");
    const file = form.get("file");
    const slugValue = form.get("shortSlug");
    if (typeof name !== "string" || !name.trim() ||
        (!(file instanceof File) && file !== existing.file)) {
      return Response.json({ err: "Indica un nombre y un archivo PDF o ZIP" }, { ...corsParams, status: 400 });
    }
    const db = await getDb();
    const filename = file instanceof File ? validateDocumentName(file.name) : existing.file;
    if (file instanceof File) {
      await validateDocumentFile(file);
      if (await collection.findOne({ file: filename, _id: { $ne: _id } }, { projection: { _id: 1 } })) {
        throw new DocumentValidationError("Ya existe un documento con ese nombre", "fileNameInUse");
      }
      replacingExisting = filename === existing.file;
    }
    const requestedSlug = typeof slugValue === "string" && slugValue !== "undefined" ? slugValue.trim() : "";
    let code = existing.shortLinkCode;
    if (typeof code !== "string" || !code) {
      const link = await createDocumentShortLink(db, name.trim(), filename, requestedSlug || undefined);
      createdCode = link.code;
      code = link.code;
    } else if (requestedSlug) {
      const current = await getDocumentShortLink(db, code);
      if (!current) throw new DocumentShortLinkError("linkMissing");
      await renameDocumentShortLink(db, code, requestedSlug);
      if (current.slug !== requestedSlug) renamedLink = { code, previousSlug: current.slug };
    }
    const link = await getDocumentShortLink(db, code);
    if (!link) throw new DocumentShortLinkError("linkMissing");
    if (file instanceof File) {
      await uploadDocument(file, replacingExisting);
      uploadedFilename = filename;
    }
    const doc = { name: name.trim(), file: filename, shortLinkCode: code };
    const result = await collection.updateOne({ _id, file: existing.file }, { $set: doc });
    if (!result.matchedCount) throw new Error("El documento cambió mientras se guardaba");
    updated = true;
    revalidatePath("/admin/documents");
    revalidatePath("/admin/config");
    revalidatePath("/");
    return Response.json({ data: { ...doc, _id, shortSlug: link.slug, shortUrl: link.shortUrl } }, corsParams);
  } catch (error) {
    if (createdCode && !updated) {
      try {
        await deleteDocumentShortLink(await getDb(), createdCode);
      } catch (cleanupError) {
        console.error("Error al limpiar el enlace corto:", cleanupError);
      }
    }
    if (renamedLink && !updated) {
      try {
        await renameDocumentShortLink(await getDb(), renamedLink.code, renamedLink.previousSlug);
      } catch (cleanupError) {
        console.error("Error al restaurar el identificador del enlace:", cleanupError);
      }
    }
    if (uploadedFilename && !updated && !replacingExisting) {
      try {
        await uploadSvc.deleteS3(`${DOCUMENT_PATH}/${uploadedFilename}`);
      } catch (cleanupError) {
        console.error("Error al limpiar el archivo subido:", cleanupError);
      }
    }
    console.error("Error al actualizar el documento:", error);
    return Response.json(
      { err: uploadedFilename && replacingExisting && !updated ? "fileReplacedSaveFailed" : error instanceof DocumentShortLinkError ? error.code : error instanceof DocumentValidationError ? error.code || error.message : "Error al guardar el documento" },
      { ...corsParams, status: error instanceof DocumentShortLinkError || error instanceof DocumentValidationError ? 400 : 500 },
    );
  }
}
