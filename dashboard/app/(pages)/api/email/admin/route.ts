import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/app/services/api/_db";
import { authSvc } from "@/app/services/api/auth";
import { userSvc } from "@/app/services/api/user";
import { TOKENS, USER_PROFILES } from "@/app/constants";
import {
  EmailEventsInput, EmailListInput, EmailStatsInput, ensureEmailQueryIndexes,
  getEvents, getTrackedLinks, listEmails, getStats,
} from "@/app/services/api/email/queries";
import type { Document } from "mongodb";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const jsonHeaders = { "Cache-Control": "no-store" };

async function authorizeAdmin(request: NextRequest) {
  if (!(await authSvc.isAuth(request, TOKENS.ACCESS))) return false;
  const token = await authSvc.getTokenByAuth(request, TOKENS.ACCESS);
  if (!token?._uid) return false;
  const user = await userSvc.getById(String(token._uid));
  if (!user) return false;
  const parsedUser = await userSvc.parseUser(user);
  return parsedUser.profile === USER_PROFILES.ADMIN;
}

export async function GET(request: NextRequest) {
  try {
    if (!(await authorizeAdmin(request))) {
      return NextResponse.json({ error: "Not authorized" }, { status: 403, headers: jsonHeaders });
    }
    const db = await getDb();
    const emails = db.collection<Document>("emails");
    const events = db.collection<Document>("emailEvents");
    await ensureEmailQueryIndexes(emails, events);
    const emailId = request.nextUrl.searchParams.get("emailId");
    if (emailId) {
      const cursor = request.nextUrl.searchParams.get("cursor") ?? undefined;
      const input = EmailEventsInput.parse({ emailId, limit: 100, ...(cursor ? { cursor } : {}) });
      const [emailEvents, links] = await Promise.all([
        getEvents(emails, events, input, ["open", "click"]),
        getTrackedLinks(emails, events, input.emailId),
      ]);
      return NextResponse.json({ events: emailEvents, links }, { headers: jsonHeaders });
    }
    const rawLimit = Number(request.nextUrl.searchParams.get("limit") ?? 25);
    const cursor = request.nextUrl.searchParams.get("cursor") ?? undefined;
    const [emailPage, stats] = await Promise.all([
      listEmails(emails, EmailListInput.parse({ tracked: true, limit: rawLimit, ...(cursor ? { cursor } : {}) })),
      getStats(emails, EmailStatsInput.parse({ tracked: true })),
    ]);
    return NextResponse.json({
      emails: emailPage,
      stats,
    }, { headers: jsonHeaders });
  } catch (error) {
    console.error("[email-admin] Load failed", error instanceof Error ? error.name : "UnknownError");
    return NextResponse.json({ error: "Unable to load email tracking data." }, { status: 500, headers: jsonHeaders });
  }
}
