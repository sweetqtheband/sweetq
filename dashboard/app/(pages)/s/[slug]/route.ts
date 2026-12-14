import { getDb } from "@/app/services/api/_db";
import { resolveShortLink, shortLinkCollections } from "@/app/services/api/short-links";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const headers = {
  "Cache-Control": "no-store, private, max-age=0",
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow",
};

export async function GET(request: Request, context: { params: Promise<{ slug: string }> }) {
  const { slug } = await context.params;
  if (!/^[es][A-Za-z0-9_-]{16}$/.test(slug)) return new Response(null, { status: 404, headers });
  try {
    const url = await resolveShortLink(shortLinkCollections(await getDb()), slug, request.headers);
    if (!url) return new Response(null, { status: 404, headers });
    return new Response(null, { status: 302, headers: { ...headers, Location: url.href } });
  } catch (error) {
    console.error("[short-link] Redirect failed", error instanceof Error ? error.name : "UnknownError");
    return new Response("Short link temporarily unavailable", { status: 503, headers });
  }
}
