// app/api/upload/route.js
import { S3Client, PutObjectCommand, DeleteObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";

// Configura el cliente de S3
const s3Client = new S3Client({
  region: process.env.NEXT_PUBLIC_AWS_REGION ?? "",
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID ?? "",
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY ?? "",
  },
});

interface File {
  filepath: string;
  originalFilename: string;
  mimetype: string;
}

interface UploadService {
  deleteS3: (file: string) => Promise<boolean>;
  uploadS3: (file: any, folder: string, onlyIfAbsent?: boolean) => Promise<boolean>;
}

export class UploadConflictError extends Error {}

export async function getS3FileSize(file: string): Promise<number> {
  const result = await s3Client.send(new HeadObjectCommand({
    Bucket: process.env.NEXT_PUBLIC_AWS_BUCKET_NAME ?? "",
    Key: file,
  }));
  if (typeof result.ContentLength !== "number") throw new Error("S3 no ha devuelto el tamaño del archivo");
  return result.ContentLength;
}

export const uploadSvc: UploadService = {
  deleteS3: async (file: string) => {
    const bucketName = process.env.NEXT_PUBLIC_AWS_BUCKET_NAME ?? "";
    const params = {
      Bucket: bucketName,
      Key: file,
    };

    try {
      await s3Client.send(new DeleteObjectCommand(params));
      return true;
    } catch (error) {
      throw new Error("S3 delete error");
    }
  },
  uploadS3: async (file, folder, onlyIfAbsent = false) => {
    if (file instanceof File) {
      const bucketName = process.env.NEXT_PUBLIC_AWS_BUCKET_NAME ?? "";
      const arrayBuffer = await file.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);
      const params = {
        Bucket: bucketName,
        Key: `${folder}/${file.name}`,
        Body: buffer,
        ContentType: file.type,
        ...(onlyIfAbsent ? { IfNoneMatch: "*" } : {}),
      };

      try {
        await s3Client.send(new PutObjectCommand(params));
        return true;
      } catch (error) {
        if (onlyIfAbsent && typeof error === "object" && error !== null && "$metadata" in error) {
          const metadata = error.$metadata as { httpStatusCode?: number };
          if (metadata.httpStatusCode === 409 || metadata.httpStatusCode === 412) {
            throw new UploadConflictError("S3 object already exists");
          }
        }
        console.log(error);
        throw new Error("S3 upload error");
      }
    } else {
      return false;
    }
  },
};
