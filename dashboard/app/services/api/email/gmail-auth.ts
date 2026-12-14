import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { MongoServerError, type Collection } from "mongodb";
import { z } from "zod";

const gmailScope = "https://mail.google.com/";
const gmailAccount = "sweetqtheband@gmail.com";
const callbackPath = "/api/email/gmail/oauth/callback";
const pendingLifetime = 10 * 60 * 1000;

type EncryptedToken = { iv: string; tag: string; ciphertext: string };
type GmailAuthDocument = {
  _id: string;
  pending?: { stateHash: string; verifier: EncryptedToken; expiresAt: Date; status: "pending" | "processing" };
  connection?: {
    token: EncryptedToken;
    accessToken?: EncryptedToken;
    accessTokenExpiresAt?: Date;
    account: string;
    scope: string;
    connectedAt: Date;
  };
  sync?: {
    historyId?: string;
    lastSyncedAt?: Date;
    lastAttemptedAt?: Date;
    status?: string;
    error?: string | null;
    lastMessageCount?: number;
  };
};
type Config = { clientId: string; clientSecret: string; redirectUri: string; key: Buffer };

export const GmailConnectInput = z.object({}).strict();
export const GmailStatusInput = z.object({}).strict();

export class GmailConfigurationError extends Error {}
export class GmailAuthorizationPendingError extends Error {}

export function gmailAuthConfig(): Config {
  const { GMAIL_OAUTH_CLIENT_ID: clientId, GMAIL_OAUTH_CLIENT_SECRET: clientSecret,
    GMAIL_OAUTH_ENCRYPTION_KEY: encodedKey, MCP_OAUTH_ISSUER: issuer } = process.env;
  if (!clientId || !clientSecret || !encodedKey || !issuer) {
    throw new GmailConfigurationError("Faltan las credenciales de Gmail, la clave de cifrado o el issuer MCP.");
  }
  const key = Buffer.from(encodedKey, "base64url");
  if (!/^[A-Za-z0-9_-]{43}$/.test(encodedKey) || key.length !== 32 || key.toString("base64url") !== encodedKey) {
    throw new GmailConfigurationError("La clave de cifrado Gmail debe tener 32 bytes en base64url.");
  }
  let origin: URL;
  try {
    origin = new URL(issuer);
  } catch {
    throw new GmailConfigurationError("El issuer MCP debe ser un origen HTTPS.");
  }
  if (origin.protocol !== "https:" || origin.origin !== issuer || origin.username || origin.password) {
    throw new GmailConfigurationError("El issuer MCP debe ser un origen HTTPS.");
  }
  return { clientId, clientSecret, key, redirectUri: `${issuer}${callbackPath}` };
}

function encrypt(value: string, key: Buffer): EncryptedToken {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from("sweetq:gmail-oauth:v1"));
  const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return { iv: iv.toString("base64url"), tag: cipher.getAuthTag().toString("base64url"), ciphertext: ciphertext.toString("base64url") };
}

export function decryptGmailToken(value: EncryptedToken, key: Buffer): string {
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(value.iv, "base64url"));
  decipher.setAAD(Buffer.from("sweetq:gmail-oauth:v1"));
  decipher.setAuthTag(Buffer.from(value.tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(value.ciphertext, "base64url")), decipher.final()]).toString("utf8");
}

const hash = (value: string) => createHash("sha256").update(value).digest("base64url");

export async function beginGmailAuthorization(collection: Collection<GmailAuthDocument>, config = gmailAuthConfig()) {
  const state = randomBytes(32).toString("base64url");
  const verifier = randomBytes(32).toString("base64url");
  const now = new Date();
  const expiresAt = new Date(now.getTime() + pendingLifetime);
  try {
    await collection.updateOne(
      { _id: "gmail", $or: [{ pending: { $exists: false } }, { "pending.expiresAt": { $lte: now } }] },
      { $set: { pending: { stateHash: hash(state), verifier: encrypt(verifier, config.key), expiresAt, status: "pending" } } },
      { upsert: true }
    );
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) {
      throw new GmailAuthorizationPendingError("Ya hay una autorización Gmail pendiente; espera a que caduque.");
    }
    throw error;
  }
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: config.clientId, redirect_uri: config.redirectUri, response_type: "code",
    scope: gmailScope, access_type: "offline", prompt: "consent", login_hint: gmailAccount,
    state, code_challenge: hash(verifier), code_challenge_method: "S256",
  }).toString();
  return { authorizationUrl: url.href, expiresAt: expiresAt.toISOString(), account: gmailAccount,
    message: "Open the URL privately and authorize the existing Gmail client. The requested permission grants full mailbox access." };
}

async function requestJson(fetcher: typeof fetch, url: string, options: RequestInit): Promise<unknown> {
  let response: Response;
  try {
    response = await fetcher(url, { ...options, redirect: "error", signal: AbortSignal.timeout(15000) });
  } catch {
    throw new Error("Google is unavailable");
  }
  if (!response.ok) throw new Error(`Google request failed (HTTP ${response.status})`);
  try {
    return await response.json();
  } catch {
    throw new Error("Invalid response from Google");
  }
}

const tokenResponse = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1),
  scope: z.string().min(1),
});
const profileResponse = z.object({ emailAddress: z.string().email() });

export async function completeGmailAuthorization(
  collection: Collection<GmailAuthDocument>,
  state: string,
  code: string | null,
  config = gmailAuthConfig(),
  fetcher: typeof fetch = fetch
) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(state) || (code !== null && (!code || code.length > 4096))) {
    throw new Error("Invalid Gmail authorization response");
  }
  const stateHash = hash(state);
  const claimed = await collection.findOneAndUpdate(
    { _id: "gmail", "pending.stateHash": stateHash, "pending.status": "pending", "pending.expiresAt": { $gt: new Date() } },
    { $set: { "pending.status": "processing" } },
    { returnDocument: "after" }
  );
  if (!claimed?.pending) throw new Error("Gmail authorization expired or was already used");
  try {
    if (!code) throw new Error("Gmail authorization was denied");
    const verifier = decryptGmailToken(claimed.pending.verifier, config.key);
    const tokens = tokenResponse.parse(await requestJson(fetcher, "https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: config.clientId, client_secret: config.clientSecret, code,
        code_verifier: verifier, redirect_uri: config.redirectUri, grant_type: "authorization_code",
      }),
    }));
    const scopes = tokens.scope.trim().split(/\s+/);
    if (scopes.length !== 1 || scopes[0] !== gmailScope) throw new Error("Unexpected Gmail permissions");
    const profile = profileResponse.parse(await requestJson(fetcher, "https://gmail.googleapis.com/gmail/v1/users/me/profile", {
      headers: { authorization: `Bearer ${tokens.access_token}` },
    }));
    if (profile.emailAddress.toLowerCase() !== gmailAccount) throw new Error("Unexpected Gmail account");
    const result = await collection.updateOne(
      { _id: "gmail", "pending.stateHash": stateHash, "pending.status": "processing", "pending.expiresAt": { $gt: new Date() } },
      {
        $set: { connection: { token: encrypt(tokens.refresh_token, config.key), account: gmailAccount, scope: gmailScope, connectedAt: new Date() } },
        $unset: { pending: "" },
      }
    );
    if (result.modifiedCount !== 1) throw new Error("Gmail authorization expired before it could be saved");
  } catch (error) {
    await collection.updateOne({ _id: "gmail", "pending.stateHash": stateHash }, { $unset: { pending: "" } });
    throw error;
  }
}

export async function gmailAuthorizationStatus(collection: Collection<GmailAuthDocument>) {
  const record = await collection.findOne({ _id: "gmail" }, {
    projection: { "connection.account": 1, "connection.scope": 1, "connection.connectedAt": 1, "pending.expiresAt": 1 },
  });
  return {
    connected: !!record?.connection,
    account: record?.connection?.account ?? null,
    scope: record?.connection?.scope ?? null,
    connectedAt: record?.connection?.connectedAt ?? null,
    pending: !!record?.pending?.expiresAt && record.pending.expiresAt > new Date(),
    synchronizationImplemented: true,
  };
}

export type { GmailAuthDocument };
