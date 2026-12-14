import { getDb } from "@/app/services/api/_db";
import { completeGmailAuthorization, gmailAuthConfig, type GmailAuthDocument } from "@/app/services/api/email/gmail-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const headers = {
  "Cache-Control": "no-store",
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
};

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const states = params.getAll("state");
  const codes = params.getAll("code");
  const errors = params.getAll("error");
  if (states.length !== 1 || !((codes.length === 1 && errors.length === 0) || (codes.length === 0 && errors.length === 1))) {
    return new Response("Respuesta de autorización inválida.", { status: 400, headers });
  }
  try {
    const config = gmailAuthConfig();
    const db = await getDb();
    await completeGmailAuthorization(db.collection<GmailAuthDocument>("emailSyncState"), states[0], codes[0] ?? null, config);
    return new Response(null, {
      status: 303,
      headers: { ...headers, Location: "/api/email/gmail/oauth/complete" },
    });
  } catch (error) {
    console.error("[Gmail OAuth] Authorization failed", error instanceof Error ? error.name : "unknown error");
    return new Response("No se pudo completar la conexión con Gmail. Inicia de nuevo la autorización y comprueba la cuenta y los permisos.", {
      status: 400, headers,
    });
  }
}
