import { getDb } from "@/app/services/api/_db";
import type { EmailRecord } from "@/app/services/api/email/lifecycle";
import { getTrackedLink } from "@/app/services/api/email/tracking";
import type { Document } from "mongodb";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const headers = {
  "Cache-Control": "no-store, private, max-age=0",
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow",
};

export async function GET(
  _request: Request,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params;
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return new Response(null, { status: 404, headers });
  try {
    const db = await getDb();
    const destination = await getTrackedLink(
      db.collection<EmailRecord>("emails"),
      token,
      db.collection<Document>("emailEvents")
    );
    if (!destination) return new Response(null, { status: 404, headers });
    return new Response(null, {
      status: 302,
      headers: { ...headers, Location: destination.href },
    });
  } catch (error) {
    console.error("[email-tracking] Click event failed", error instanceof Error ? error.name : "UnknownError");
    return new Response("Tracking temporarily unavailable", {
      status: 503,
      headers: { ...headers, "Content-Type": "text/plain; charset=utf-8" },
    });
  }
}
