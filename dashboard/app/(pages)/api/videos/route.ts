import { Options as options, Types as types } from "@/app/services/videos";
import { NextRequest } from "next/server";
import { corsOptions, getList, postItem } from "@/app/services/api/_db";
import { ERRORS, HTTP_STATUS_CODES } from "@/app/constants";
import { Model } from "@/app/models/videos";
import { revalidatePath } from "next/cache";

export async function OPTIONS(req: NextRequest) {
  const [message, params] = corsOptions(req);
  return new Response(message, params);
}

export async function GET(req: NextRequest) {
  const [message, corsParams] = corsOptions(req);
  if (message?.error === ERRORS.CORS) return new Response(message, corsParams);
  return Response.json(await getList({ req, collection: "videos", idx: "title.es",
    searchFields: ["title.es", "title.en", "title"] }), corsParams);
}

export async function POST(req: NextRequest) {
  const [message, corsParams] = corsOptions(req);
  if (message?.error === ERRORS.CORS) return new Response(message, corsParams);
  try {
    const item = await postItem({ req, collection: "videos", types, options, validate: Model });
    revalidatePath("/admin/videos");
    return Response.json({ data: item }, { ...corsParams, status: HTTP_STATUS_CODES.OK });
  } catch (error) {
    return Response.json({ err: error instanceof Error ? error.message : "Error saving video" },
      { ...corsParams, status: HTTP_STATUS_CODES.ERROR });
  }
}
