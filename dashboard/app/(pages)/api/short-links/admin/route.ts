import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/app/services/api/_db";
import { authorizeAdmin } from "@/app/services/api/admin-auth";
import {
  ShortLinkError, ShortLinkGetInput, createShortLink, getShortLinkStats, listShortLinks,
  shortLinkCollections, updateShortLink,
} from "@/app/services/api/short-links";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };

function failure(error: unknown) {
  if (error instanceof z.ZodError) {
    return NextResponse.json({ error: "invalidInput" }, { status: 400, headers });
  }
  if (error instanceof ShortLinkError) {
    const codes: Record<string, string> = {
      "Short link not found.": "notFound",
      "Short and tracking URLs cannot be used as destinations.": "invalidDestination",
      "Destination URL contains invalid encoding.": "invalidDestination",
      "Email tracking destinations cannot contain sensitive data, queries or fragments.": "invalidEmailDestination",
      "Public HTTPS origin is not configured.": "originNotConfigured",
      "Public URL must be an HTTPS origin.": "originNotConfigured",
      "Unable to allocate a unique short link.": "allocationFailed",
    };
    const code = codes[error.message];
    if (code) return NextResponse.json({ error: code }, { status: 400, headers });
    console.error("[short-link-admin] Short link error", error.message);
    return NextResponse.json({ error: "error" }, { status: 500, headers });
  }
  console.error("[short-link-admin] Request failed", error instanceof Error ? error.name : "UnknownError");
  return NextResponse.json({ error: "error" }, { status: 500, headers });
}

export async function GET(request: NextRequest) {
  try {
    if (!(await authorizeAdmin(request))) return NextResponse.json({ error: "notAuthorized" }, { status: 403, headers });
    const c = shortLinkCollections(await getDb());
    const slug = request.nextUrl.searchParams.get("slug");
    if (slug) return NextResponse.json(await getShortLinkStats(c, ShortLinkGetInput.parse({ slug }).slug), { headers });
    const cursor = request.nextUrl.searchParams.get("cursor") ?? undefined;
    return NextResponse.json(await listShortLinks(c, { limit: 25, ...(cursor ? { cursor } : {}) }), { headers });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    if (!(await authorizeAdmin(request))) return NextResponse.json({ error: "notAuthorized" }, { status: 403, headers });
    return NextResponse.json(await createShortLink(shortLinkCollections(await getDb()), await request.json()), { headers });
  } catch (error) {
    return failure(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    if (!(await authorizeAdmin(request))) return NextResponse.json({ error: "notAuthorized" }, { status: 403, headers });
    return NextResponse.json(await updateShortLink(shortLinkCollections(await getDb()), await request.json()), { headers });
  } catch (error) {
    return failure(error);
  }
}
