import { getDb } from "@/app/services/api/_db";
import { recordOpen } from "@/app/services/api/email/tracking";
import type { EmailRecord } from "@/app/services/api/email/lifecycle";
import type { Document } from "mongodb";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const pixel = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l1sAAAAASUVORK5CYII=",
  "base64"
);
const headers = {
  "Cache-Control": "no-store, private, max-age=0",
  "Content-Type": "image/png",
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
  if (/^[A-Za-z0-9_-]{43}$/.test(token)) {
    try {
      const db = await getDb();
      await recordOpen(
        db.collection<EmailRecord>("emails"),
        db.collection<Document>("emailEvents"),
        token
      );
    } catch (error) {
      console.error("[email-tracking] Open event failed", error instanceof Error ? error.name : "UnknownError");
      return new Response(null, { status: 503, headers });
    }
  }
  return new Response(pixel, { status: 200, headers });
}
