import { s3File } from "@/app/utils";

export const DOCUMENT_PATH = "/documents";

export class DocumentValidationError extends Error {
  constructor(message: string, public readonly code?: "invalidFileName" | "fileNameInUse") {
    super(message);
  }
}

export function validateDocumentName(name: string): string {
  if (!name || name === "." || name === ".." || /[/\\\x00-\x1f\x7f]/.test(name) ||
      new TextEncoder().encode(name).length > 1000) {
    throw new DocumentValidationError("El nombre del archivo no es válido", "invalidFileName");
  }
  try {
    encodeURIComponent(name);
  } catch {
    throw new DocumentValidationError("El nombre del archivo no es válido", "invalidFileName");
  }
  return name;
}

export function documentFileUrl(name: string): string {
  return s3File(`${DOCUMENT_PATH}/${encodeURIComponent(validateDocumentName(name))}`);
}

export async function validateDocumentFile(file: File): Promise<{ extension: string; contentType: string }> {
  validateDocumentName(file.name);
  const extension = file.name.split(".").pop()?.toLowerCase();
  const acceptedTypes: Record<string, string[]> = {
    pdf: ["application/pdf", "application/octet-stream", ""],
    zip: ["application/zip", "application/x-zip-compressed", "application/octet-stream", ""],
  };
  if (!extension || !Object.hasOwn(acceptedTypes, extension) || !acceptedTypes[extension].includes(file.type)) {
    throw new DocumentValidationError("Solo se permiten archivos PDF o ZIP");
  }
  const bytes = new Uint8Array(await file.slice(0, 5).arrayBuffer());
  const valid = extension === "pdf"
    ? bytes.length >= 5 && String.fromCharCode(...bytes) === "%PDF-"
    : bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b &&
      ((bytes[2] === 3 && bytes[3] === 4) || (bytes[2] === 5 && bytes[3] === 6) ||
       (bytes[2] === 7 && bytes[3] === 8));
  if (!valid) throw new DocumentValidationError("El contenido no corresponde a un archivo PDF o ZIP válido");
  return { extension, contentType: extension === "pdf" ? "application/pdf" : "application/zip" };
}

export const Model = (data: { _id?: unknown; name?: unknown; file?: unknown }) => ({
  ...(data._id ? { _id: String(data._id) } : {}),
  name: String(data.name || ""),
  file: String(data.file || ""),
});
