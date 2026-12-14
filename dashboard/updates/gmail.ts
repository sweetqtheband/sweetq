import { getDb } from "@/app/services/api/_db";
import type { GmailAuthDocument } from "@/app/services/api/email/gmail-auth";
import type { EmailRecord } from "@/app/services/api/email/lifecycle";
import {
  GmailSyncError, runGmailSync,
} from "@/app/services/api/email/gmail-sync";
import type { Document } from "mongodb";

const intervalMs = Number(process.env.GMAIL_SYNC_INTERVAL_MS ?? 300000);
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function run() {
  if (!Number.isSafeInteger(intervalMs) || intervalMs < 60000 || intervalMs > 3600000) {
    throw new Error("GMAIL_SYNC_INTERVAL_MS must be between 60000 and 3600000");
  }
  const db = await getDb();
  const collections = {
    state: db.collection<GmailAuthDocument>("emailSyncState"),
    emails: db.collection<EmailRecord>("emails"),
    events: db.collection<Document>("emailEvents"),
    locks: db.collection<Document>("scheduled_tasks"),
  };
  while (true) {
    const started = Date.now();
    try {
      const result = await runGmailSync(collections);
      if (result.status !== "locked") console.info("[gmail sync]", result.status, result.processed);
    } catch (error) {
      const message = error instanceof GmailSyncError
        ? error.status ? `Gmail HTTP ${error.status}` : error.message
        : error instanceof Error ? error.name : "UnknownError";
      console.error("[gmail sync] Failed", message);
    }
    await pause(Math.max(1000, intervalMs - (Date.now() - started)));
  }
}

run().catch((error) => {
  console.error("[gmail sync] Fatal error", error instanceof Error ? error.message : "unknown error");
  process.exitCode = 1;
});
