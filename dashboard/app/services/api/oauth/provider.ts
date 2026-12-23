import { errors, Provider } from "oidc-provider";
import type { JWKS } from "oidc-provider";
import type { Db } from "mongodb";
import { createMongoAdapter } from "./mongo-adapter";
import { createHash } from "node:crypto";

export const MCP_OAUTH_SCOPE = "instagram:read";
const DAY = 24 * 60 * 60;
const ACCESS_TOKEN_TTL = 31 * DAY;

export interface McpOAuthProviderConfig {
  issuer: string;
  resource: string;
  cookieKeys: string[];
  jwks: JWKS;
  connect?: () => Promise<Db>;
}

export function createMcpOAuthProvider(config: McpOAuthProviderConfig): Provider {
  const issuer = new URL(config.issuer);
  const resource = new URL(config.resource);
  if (
    issuer.protocol !== "https:" ||
    resource.protocol !== "https:" ||
    issuer.origin !== resource.origin ||
    config.issuer !== issuer.origin ||
    config.resource !== `${issuer.origin}/api/mcp` ||
    issuer.search || issuer.hash || resource.search || resource.hash
  ) {
    throw new Error("OAuth issuer and resource must be HTTPS URLs on the same origin");
  }
  if (config.cookieKeys.length === 0 || config.cookieKeys.some((key) => key.length < 32)) {
    throw new Error("OAuth cookie keys must each be at least 32 characters");
  }
  if (!config.jwks.keys.length) {
    throw new Error("A persistent OAuth signing key is required");
  }

  const provider = new Provider(config.issuer, {
    adapter: createMongoAdapter(config.connect, `${createHash("sha256").update(config.issuer).digest("hex").slice(0, 24)}_`),
    jwks: config.jwks,
    cookies: { keys: config.cookieKeys },
    pkce: { required: () => true },
    scopes: [MCP_OAUTH_SCOPE],
    responseTypes: ["code"],
    expiresWithSession: () => false,
    issueRefreshToken: (_ctx, client) => client.grantTypeAllowed("refresh_token"),
    rotateRefreshToken: true,
    ttl: {
      AccessToken: ACCESS_TOKEN_TTL,
      AuthorizationCode: 300,
      Interaction: 600,
      Grant: 180 * DAY,
      IdToken: 3600,
      Session: 8 * 3600,
      RefreshToken: 90 * DAY,
    },
    routes: {
      authorization: "/api/oauth/authorize",
      token: "/api/oauth/token",
      revocation: "/api/oauth/revoke",
    },
    features: {
      devInteractions: { enabled: false },
      revocation: { enabled: true },
      dPoP: { enabled: false },
      userinfo: { enabled: false },
      rpInitiatedLogout: { enabled: false },
      pushedAuthorizationRequests: { enabled: false },
      clientIdMetadataDocument: {
        enabled: true,
        ack: "draft-02",
        allowFetch: (_ctx, clientId) => {
          const url = new URL(clientId);
          return url.origin === "https://chatgpt.com" &&
            !url.search && !url.hash &&
            /^\/oauth\/(?:[A-Za-z0-9_-]+\/)?client\.json$/.test(url.pathname);
        },
      },
      resourceIndicators: {
        enabled: true,
        defaultResource: () => config.resource,
        getResourceServerInfo: (_ctx, requested) => {
          if (requested !== config.resource) throw new errors.InvalidTarget();
          return {
            audience: config.resource,
            scope: MCP_OAUTH_SCOPE,
            accessTokenFormat: "opaque",
            accessTokenTTL: ACCESS_TOKEN_TTL,
          };
        },
      },
    },
    interactions: {
      url: (_ctx, interaction) => `/api/oauth/interaction/${interaction.uid}`,
    },
    findAccount: async (_ctx, accountId) => ({
      accountId,
      async claims() {
        return { sub: accountId };
      },
    }),
  });
  provider.proxy = true;
  provider.on("server_error", (_ctx, error) => {
    const name = /^[A-Za-z][A-Za-z0-9]{0,80}$/.test(error.name) ? error.name : "Error";
    const stack = typeof error.stack === "string" ? error.stack : "";
    const frames = stack.split("\n").slice(1).flatMap((line) => {
      const location = line.match(/(?:^|\/)([A-Za-z0-9_.-]+\.(?:[cm]?js|ts)):(\d+):(\d+)/);
      return location ? [`${location[1]}:${location[2]}:${location[3]}`] : [];
    }).slice(0, 5);
    const message = typeof error.message === "string" ? error.message : "";
    const fingerprint = createHash("sha256").update(message).digest("hex").slice(0, 16);
    const knownMessages = new Set([
      "OAuth grant already consumed or expired",
      "scope cannot be assigned after mask has been set",
      "response too large",
      "fetch failed",
      "not implemented",
    ]);
    const category = knownMessages.has(message) ? message : "unclassified";
    console.error("[MCP OAuth] Provider server error", name, `category=${category}`,
      `fingerprint=${fingerprint}`, `stack=${frames.length ? frames.join(",") : "unavailable"}`);
  });
  return provider;
}
