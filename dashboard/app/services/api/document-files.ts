import { DOCUMENT_PATH, DocumentValidationError, validateDocumentFile } from "@/app/models/documents";
import { UploadConflictError, uploadSvc } from "./upload";

export async function uploadDocument(file: File, replaceExisting = false): Promise<string> {
  const { contentType } = await validateDocumentFile(file);
  const upload = new File([await file.arrayBuffer()], file.name, { type: contentType });
  try {
    if (!await uploadSvc.uploadS3(upload, DOCUMENT_PATH, !replaceExisting)) {
      throw new Error("No se ha podido subir el documento");
    }
  } catch (error) {
    if (error instanceof UploadConflictError) {
      throw new DocumentValidationError("Ya existe un archivo con ese nombre", "fileNameInUse");
    }
    throw error;
  }
  return file.name;
}
