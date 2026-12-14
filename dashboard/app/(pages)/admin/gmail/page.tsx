import i18n from "@/app/services/translate";
import GmailView from "./view";

const keys = [
  "title", "subtitle", "loadError", "saveError", "saved", "refresh", "loading",
  "settings", "tracking", "globalTracking",
  "opens", "clicks", "allowedLinks", "allowedLinksHelp",
  "saveSettings", "address", "evidence", "evidenceHelp",
  "expiresAt", "gmail", "connected", "disconnected", "sync", "lastSync",
  "syncAttempt", "emails", "subject", "recipients", "preparedAt", "sendStatus",
  "noEmails", "loadMore", "stats", "sent", "opened", "clicked", "replied",
  "bounced", "openRate", "clickRate", "replyRate", "events", "noEvents",
  "eventType", "occurredAt", "reliability", "resourceNote",
  "permissionRequired",
  "permissionExpired", "notAuthorized",
  "trackedLinks", "lastClick",
] as const;

export default async function GmailPage() {
  await i18n.init();
  const translations = Object.fromEntries(
    keys.map((key) => [key, i18n.t(`emailDashboard.${key}`)])
  );
  return <GmailView translations={translations} />;
}
