import { Options as options, Types as types } from "@/app/services/news";
import { NextRequest } from "next/server";
import { corsOptions, deleteItem, putItem } from "@/app/services/api/_db";
import { ERRORS, HTTP_STATUS_CODES } from "@/app/constants";
import { revalidatePath } from "next/cache";
import { validateNews } from "@/app/models/news";

const collection = "news";

interface Params {
  params: Promise<{
    id: string;
  }>;
}

export async function OPTIONS(req: NextRequest) {
  const [message, params] = corsOptions(req);
  return new Response(message, params);
}

export async function PUT(req: NextRequest, { params }: Params) {
  const [message, corsParams] = corsOptions(req);

  if (message?.error === ERRORS.CORS) {
    return new Response(message, corsParams);
  }
  const { id } = await params;

  try {
    const item = await putItem({ id, req, collection, types, options, validate: validateNews, removeUploadedFiles: false });

    return Response.json({ data: item }, { ...corsParams, status: HTTP_STATUS_CODES.OK });
  } catch (err: any) {
    return Response.json({ err: err?.message }, { ...corsParams, status: HTTP_STATUS_CODES.ERROR });
  }
}

export async function DELETE(req: NextRequest, { params }: Params) {
  const [message, corsParams] = corsOptions(req);
  if (message?.error === ERRORS.CORS) return new Response(message, corsParams);
  const { id } = await params;

  try {
    const item = await deleteItem({ id, req, collection });
    revalidatePath(`/admin/${collection}`);

    return Response.json({ data: item }, { ...corsParams, status: HTTP_STATUS_CODES.OK });
  } catch (err: any) {
    return Response.json({ err: err?.message }, { ...corsParams, status: HTTP_STATUS_CODES.ERROR });
  }
}
