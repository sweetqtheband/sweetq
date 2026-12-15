import { Options as options, Types as types } from "@/app/services/routes";
import { NextRequest } from "next/server";
import { corsOptions, getList, postItem } from "@/app/services/api/_db";
import { revalidatePath } from "next/cache";
import { ERRORS, HTTP_STATUS_CODES } from "@/app/constants";
import { Model } from "@/app/models/routes";
import { validateRouteRequest } from "@/app/services/api/route-validation";

const collection = "routes";
const idx = "name.es";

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
      searchFields: ["name.es", "name.en", "name"],
    }),
    corsParams
  );
}

export async function POST(req: NextRequest) {
  const [message, corsParams] = corsOptions(req);

  if (message?.error === ERRORS.CORS) {
    return new Response(message, corsParams);
  }

  try {
    await validateRouteRequest(req);
    const item = await postItem({ req, collection, types, options, validate: Model });
    revalidatePath(`/admin/${collection}`);

    return Response.json({ data: item }, { ...corsParams, status: HTTP_STATUS_CODES.OK });
  } catch (err: Error | any) {
    return Response.json({ err: err?.message }, { ...corsParams, status: HTTP_STATUS_CODES.ERROR });
  }
}
