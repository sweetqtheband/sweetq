import { Options as options, Types as types } from "@/app/services/videos";
import { NextRequest } from "next/server";
import { corsOptions, deleteItem, putItem } from "@/app/services/api/_db";
import { ERRORS, HTTP_STATUS_CODES } from "@/app/constants";
import { Model } from "@/app/models/videos";

type Params = { params: Promise<{ id: string }> };

export async function OPTIONS(req: NextRequest) {
  const [message, params] = corsOptions(req);
  return new Response(message, params);
}

export async function PUT(req: NextRequest, { params }: Params) {
  const [message, corsParams] = corsOptions(req);
  if (message?.error === ERRORS.CORS) return new Response(message, corsParams);
  try {
    const { id } = await params;
    const item = await putItem({ id, req, collection: "videos", types, options, validate: Model, removeUploadedFiles: false });
    return Response.json({ data: item }, { ...corsParams, status: HTTP_STATUS_CODES.OK });
  } catch (error) {
    return Response.json({ err: error instanceof Error ? error.message : "Error saving video" },
      { ...corsParams, status: HTTP_STATUS_CODES.ERROR });
  }
}

export async function DELETE(req: NextRequest, { params }: Params) {
  const [message, corsParams] = corsOptions(req);
  if (message?.error === ERRORS.CORS) return new Response(message, corsParams);
  try {
    const { id } = await params;
    const item = await deleteItem({ id, req, collection: "videos" });
    return Response.json({ data: item }, { ...corsParams, status: HTTP_STATUS_CODES.OK });
  } catch (error) {
    return Response.json({ err: error instanceof Error ? error.message : "Error deleting video" },
      { ...corsParams, status: HTTP_STATUS_CODES.ERROR });
  }
}
