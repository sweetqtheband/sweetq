import { Options as options, Types as types } from "@/app/services/config";
import { NextRequest } from "next/server";
import { corsOptions, getList, postItem } from "@/app/services/api/_db";
import { ERRORS, HTTP_STATUS_CODES } from "@/app/constants";
import { revalidatePath } from "next/cache";
import { PressKitDocumentError, validatePressKitDocument } from "@/app/services/api/press-kit-document";

const collection = "config";
const idx = "name";

export async function OPTIONS(req: NextRequest) {
  const [message, params] = corsOptions(req);
  return new Response(message, params);
}

export async function GET(req: NextRequest) {
  const [message, corsParams] = corsOptions(req);

  if (message?.error === ERRORS.CORS) {
    return new Response(message, corsParams);
  }

  return Response.json(
    await getList({
      req,
      collection,
      idx,
    }),
    corsParams
  );
}

export async function POST(req: NextRequest) {
  const [message, corsParams] = corsOptions(req);
  if (message?.error === ERRORS.CORS) return new Response(message, corsParams);
  try {
    await validatePressKitDocument(req);
    const item = await postItem({ req, collection, types, options });
    revalidatePath(`/admin/${collection}`);
    revalidatePath("/");

    return Response.json({ data: item }, { ...corsParams, status: HTTP_STATUS_CODES.OK });
  } catch (err: Error | any) {
    return Response.json({ err: err?.message }, { ...corsParams, status: err instanceof PressKitDocumentError ? 400 : HTTP_STATUS_CODES.ERROR });
  }
}
