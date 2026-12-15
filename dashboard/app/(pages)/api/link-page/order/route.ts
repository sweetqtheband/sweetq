import { NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { corsOptions, getCollection } from "@/app/services/api/_db";
import { ERRORS } from "@/app/constants";
import { reorderLinkPage } from "@/app/services/api/linkPage";

export async function OPTIONS(req: NextRequest) {
  const [message, params] = corsOptions(req);
  return new Response(message, params);
}

export async function POST(req: NextRequest) {
  const [message, corsParams] = corsOptions(req);
  if (message?.error === ERRORS.CORS) return new Response(message, corsParams);
  try {
    const { original, reordered } = await req.json();
    await reorderLinkPage(await getCollection("link_page"), original, reordered);
    revalidatePath("/links");
    revalidatePath("/admin/link-page");
    return Response.json({ ok: true }, corsParams);
  } catch (error) {
    console.error("No se ha podido guardar el orden de Links:", error);
    return Response.json({ err: error instanceof Error ? error.message : "Error saving order" },
      { ...corsParams, status: 400 });
  }
}
