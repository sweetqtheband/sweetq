import { Options as options, Types as types } from "@/app/services/linkPage";
import { NextRequest } from "next/server";
import { corsOptions, deleteItem, getDb, putItem } from "@/app/services/api/_db";
import { ERRORS, HTTP_STATUS_CODES } from "@/app/constants";
import { Model } from "@/app/models/linkPage";
import { revalidatePath } from "next/cache";
import { validateLinkPageShortLink } from "@/app/services/api/linkPageShortLinks";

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
    await validateLinkPageShortLink(await getDb(), (await req.clone().formData()).get("shortLinkCode"));
    const item = await putItem({ id, req, collection: "link_page", types, options, validate: Model });
    revalidatePath("/links");
    revalidatePath("/admin/link-page");
    return Response.json({ data: item }, { ...corsParams, status: HTTP_STATUS_CODES.OK });
  } catch (error) {
    return Response.json({ err: error instanceof Error ? error.message : "Error saving link" },
      { ...corsParams, status: HTTP_STATUS_CODES.ERROR });
  }
}

export async function DELETE(req: NextRequest, { params }: Params) {
  const [message, corsParams] = corsOptions(req);
  if (message?.error === ERRORS.CORS) return new Response(message, corsParams);
  try {
    const { id } = await params;
    const item = await deleteItem({ id, req, collection: "link_page" });
    revalidatePath("/links");
    revalidatePath("/admin/link-page");
    return Response.json({ data: item }, { ...corsParams, status: HTTP_STATUS_CODES.OK });
  } catch (error) {
    return Response.json({ err: error instanceof Error ? error.message : "Error deleting link" },
      { ...corsParams, status: HTTP_STATUS_CODES.ERROR });
  }
}
