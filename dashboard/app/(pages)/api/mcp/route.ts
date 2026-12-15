import { timingSafeEqual } from "node:crypto";
import type { InstagramPost } from "@/types/instagram-post";
import { getCollection, getDb } from "@/app/services/api/_db";
import { FactorySvc } from "@/app/services/api/factory";
import { instagramSvc as createInstagramService } from "@/app/services/api/instagram";
import { updatePendingUsers } from "@/app/services/api/instagram/pending-update";
import { updateUsers, UpdateUsersInputError } from "@/app/services/api/instagram/update-users";
import { filterDefinitions, listUsers, searchFilterOptions } from "@/app/services/api/instagram/user-list";
import { getCatalogUsers } from "@/app/services/api/instagram/catalog-users";
import { visibleInstagramUserFilter } from "@/app/services/api/instagram/user-visibility";
import { classifyMetaError, getStoryInsights, listStories, listStoryHistory } from "@/app/services/api/instagram/stories";
import {
  EmailListInput, EmailGetInput, EmailEventsInput, EmailStatsInput, EmailPendingInput,
  listEmails, getEmail, getEvents, getStats, listPending,
} from "@/app/services/api/email/queries";
import {
  GmailConnectInput, GmailStatusInput, beginGmailAuthorization, gmailAuthorizationStatus, gmailAuthConfig,
  GmailAuthorizationPendingError, GmailConfigurationError,
  type GmailAuthDocument,
} from "@/app/services/api/email/gmail-auth";
import {
  GmailSyncError, GmailSyncInput, GmailSyncStatusInput, gmailSyncStatus, runGmailSync,
} from "@/app/services/api/email/gmail-sync";
import {
  EmailConfirmationInput, EmailSendFailureInput, type EmailRecord,
} from "@/app/services/api/email/lifecycle";
import {
  EmailPrepareInput, EmailWorkflowError, prepareEmail, confirmEmailSent,
  reportEmailSendFailure, revokeEmailTracking,
} from "@/app/services/api/email/workflow";
import { EmailPreparationError } from "@/app/services/api/email/preparation";
import {
  ShortLinkCreateInput, ShortLinkGetInput, ShortLinkListInput, ShortLinkUpdateInput,
  ShortLinkError, createShortLink, deleteShortLink, getShortLinkStats, listShortLinks, shortLinkCollections, updateShortLink,
} from "@/app/services/api/short-links";
import { WebContentError, executeWebContentTool, webContentTools } from "@/app/services/api/web-content";
import { executeInstagramImportTool, instagramImportTools } from "@/app/services/api/instagram/import-mcp";
import { uploadWebNewsImage, webImageTool } from "@/app/services/api/web-image";
import { revalidatePath } from "next/cache";
import { createMcpHandler } from "mcp-handler";
import type { Page } from "puppeteer";
import { z } from "zod";
import { verifyOAuthAccessToken, oauthMetadata } from "@/app/services/api/oauth/runtime";
import {
  ListPostsInput,
  ListStoriesInput,
  ListStoryHistoryInput,
  GetStoryHistoryInput,
  GetPostInput,
  GetInsightsInput,
  GetAccountInsightsInput,
  SearchPostsInput,
  GetPendingUpdateUsersInput,
  GetUnnamedUsersInput,
  UpdatePendingUsersInput,
  UpdateUsersInput,
  ListUsersInput,
  FilterDefinitionsInput,
  FilterOptionsInput,
  CatalogUsersInput,
} from "@/app/services/api/instagram/validators";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const emailTools = [
  { name: "email_connect_gmail", description: "Start Gmail authorization for sweetqtheband@gmail.com using the existing Google OAuth client. The requested permission grants full mailbox access. The user must open the private authorization URL.", schema: GmailConnectInput, readOnly: false },
  { name: "email_get_gmail_status", description: "Check Gmail connection status without exposing tokens.", schema: GmailStatusInput, readOnly: true },
  { name: "email_sync", description: "Run an incremental Gmail read-only sync to detect replies, automatic replies and clearly attributable bounces; never sends or modifies mail. The first call records a history baseline.", schema: GmailSyncInput, readOnly: false },
  { name: "email_get_sync_status", description: "Get Gmail sync status and last run time without exposing credentials or mailbox contents.", schema: GmailSyncStatusInput, readOnly: true },
  { name: "email_prepare", description: "Prepare and persist a Gmail email after the user has authorized sending. Supply complete HTML including the corporate signature; include it in text too if providing text. Open tracking defaults to on. Select relevant non-sensitive content links to track: set tracking.clicks to true and tracking.links to their exact URLs present in the HTML. Selected links are automatically shortened. Do not select routine signature links unless relevant. Set opens false and omit link tracking when tracking is inappropriate or refused. Ensure tracking complies with applicable privacy requirements. Returns the exact sanitized HTML and text to send through Gmail; this tool does not send mail.", schema: EmailPrepareInput, readOnly: false },
  { name: "email_confirm_sent", description: "Confirm an email after Gmail has accepted it, linking its Gmail message and thread IDs. Do not call before a successful Gmail response.", schema: EmailConfirmationInput, readOnly: false },
  { name: "email_report_send_failure", description: "Record a definitive failure or an uncertain Gmail outcome. Use unknown if acceptance is uncertain; never resend an unknown email.", schema: EmailSendFailureInput, readOnly: false },
  { name: "email_revoke_tracking", description: "Stop recording opens and clicks for an email when the user requests it. Existing tracking links continue to redirect.", schema: EmailGetInput, readOnly: false },
  { name: "email_list", description: "List email tracking records; date filters use preparation time. Open and click events are not proof of human reading.", schema: EmailListInput, readOnly: true },
  { name: "email_get", description: "Get tracking metadata for one email; does not retrieve the message body.", schema: EmailGetInput, readOnly: true },
  { name: "email_get_events", description: "List recorded tracking events for an email; interactions are not attributed to individual recipients.", schema: EmailEventsInput, readOnly: true },
  { name: "email_get_stats", description: "Aggregate sent emails by preparation time. Open and click rates use their respective tracked sent messages as denominators.", schema: EmailStatsInput, readOnly: true },
  { name: "email_list_pending", description: "List sent emails with no identified human reply or bounce; automatic replies do not count as human replies.", schema: EmailPendingInput, readOnly: true },
];

const shortLinkTools = [
  { name: "short_link_create", description: "Create a short link to an HTTP(S) URL after user authorization.", schema: ShortLinkCreateInput, readOnly: false },
  { name: "short_link_list", description: "List standalone and email short links with cursor pagination.", schema: ShortLinkListInput, readOnly: true },
  { name: "short_link_get", description: "Get a short link and aggregated click, device and referrer statistics. Clicks may be automated.", schema: ShortLinkGetInput, readOnly: true },
  { name: "short_link_update", description: "Change a short link destination or activate/deactivate it after user authorization. Deactivated links stop redirecting.", schema: ShortLinkUpdateInput, readOnly: false },
  { name: "short_link_delete", description: "Permanently delete a short link and its shortener statistics. Ask for explicit user confirmation before setting confirmed=true.", schema: ShortLinkGetInput.extend({ confirmed: z.literal(true) }), readOnly: false, destructive: true },
];

interface AuthResult {
  valid: boolean;
  method?: "bearer" | "oauth";
  error?: string;
}

/**
 * Verify Bearer token (legacy MCP_READ_TOKEN)
 */
function verifyBearerToken(authHeader: string | null): boolean {
  const secret = process.env.MCP_READ_TOKEN;
  if (!secret || !authHeader) return false;

  const parts = authHeader.split(" ");
  if (parts.length !== 2 || parts[0] !== "Bearer") return false;

  const bearerToken = parts[1];
  const expected = Buffer.from(secret);
  const received = Buffer.from(bearerToken);

  if (
    expected.length !== received.length ||
    !timingSafeEqual(expected, received)
  ) {
    return false;
  }

  return true;
}

/**
 * Authenticate requests using the existing MCP token.
 */
async function authenticate(authHeader: string | null): Promise<AuthResult> {
  if (!authHeader) {
    return {
      valid: false,
      error: "Missing Authorization header",
    };
  }

  // Fall back to Bearer token (legacy)
  if (verifyBearerToken(authHeader)) {
    return { valid: true, method: "bearer" };
  }
  const parts = authHeader.split(" ");
  if (parts.length === 2 && parts[0] === "Bearer" &&
      process.env.MCP_OAUTH_ISSUER && process.env.MCP_OAUTH_COOKIE_KEY &&
      process.env.MCP_OAUTH_JWKS && await verifyOAuthAccessToken(parts[1])) {
    return { valid: true, method: "oauth" };
  }

  return {
    valid: false,
    error: "Invalid token",
  };
}

/**
 * Send SSE message
 */
function sendSSE(message: Record<string, unknown>): string {
  return `data: ${JSON.stringify(message)}\n\n`;
}

/**
 * Build WWW-Authenticate header for 401 responses
 */
function getWWWAuthenticateHeader(): string {
  if (process.env.MCP_OAUTH_ISSUER && process.env.MCP_OAUTH_COOKIE_KEY && process.env.MCP_OAUTH_JWKS) {
    try {
      return `Bearer resource_metadata="${oauthMetadata().metadata}", scope="instagram:read"`;
    } catch (error) {
      console.error("[MCP] OAuth configuration unavailable", error instanceof Error ? error.name : "unknown error");
    }
  }
  return 'Bearer realm="Instagram MCP"';
}

/**
 * Main MCP POST handler - processes tool calls
 */
async function legacyPost(request: Request) {
  try {
    // Verify authentication
    const authHeader = request.headers.get("authorization");
    const auth = await authenticate(authHeader);

    if (!auth.valid) {
      return new Response(
        sendSSE({
          jsonrpc: "2.0",
          error: { code: -32600, message: "Unauthorized" },
          id: null,
        }),
        {
          status: 401,
          headers: {
            "Content-Type": "text/event-stream",
            "WWW-Authenticate": getWWWAuthenticateHeader(),
          },
        }
      );
    }

    const body = (await request.json()) as any;
    const { jsonrpc, method, params, id } = body;

    // Handle tools/call RPC method
    if (method === "tools/call") {
      const { name, arguments: args } = params;

      try {
        if (instagramImportTools.some((tool) => tool.name === name)) {
          const result = await executeInstagramImportTool(await getDb(), name, args);
          return new Response(
            sendSSE({ jsonrpc, result: { content: [{ type: "text", text: JSON.stringify(result) }] }, id }),
            { status: 200, headers: { "Content-Type": "text/event-stream" } }
          );
        }
        if (name === webImageTool.name) {
          const result = await uploadWebNewsImage(args);
          return new Response(
            sendSSE({ jsonrpc, result: { content: [{ type: "text", text: JSON.stringify(result) }] }, id }),
            { status: 200, headers: { "Content-Type": "text/event-stream" } }
          );
        }
        if (webContentTools.some((tool) => tool.name === name)) {
          const result = await executeWebContentTool(await getDb(), name, args);
          if (!["web_list", "web_get"].includes(name)) {
            revalidatePath("/");
            revalidatePath("/links");
            revalidatePath("/admin/gigs");
            revalidatePath("/admin/news");
            revalidatePath("/admin/link-page");
            revalidatePath("/admin/bands");
          }
          return new Response(
            sendSSE({ jsonrpc, result: { content: [{ type: "text", text: JSON.stringify(result) }] }, id }),
            { status: 200, headers: { "Content-Type": "text/event-stream" } }
          );
        }
        if (shortLinkTools.some((tool) => tool.name === name)) {
          const db = await getDb();
          const collections = shortLinkCollections(db);
          let result: unknown;
          if (name === "short_link_create") result = await createShortLink(collections, args);
          else if (name === "short_link_list") result = await listShortLinks(collections, args);
          else if (name === "short_link_get") result = await getShortLinkStats(collections, ShortLinkGetInput.parse(args).slug);
          else if (name === "short_link_delete") {
            const input = ShortLinkGetInput.extend({ confirmed: z.literal(true) }).parse(args);
            const alias = await collections.aliases.findOne({ slug: input.slug });
            if (await db.collection("link_page").findOne({ shortLinkCode: alias?.target ?? input.slug }, { projection: { _id: 1 } })) {
              throw new WebContentError("Remove this short link from the /links page before deleting it.");
            }
            await deleteShortLink(collections, input.slug);
            result = { deleted: true };
          }
          else result = await updateShortLink(collections, args);
          return new Response(
            sendSSE({ jsonrpc, result: { content: [{ type: "text", text: JSON.stringify(result) }] }, id }),
            { status: 200, headers: { "Content-Type": "text/event-stream" } }
          );
        }
        if (emailTools.some((tool) => tool.name === name)) {
          let result: unknown;
          if (name === "email_connect_gmail") {
            GmailConnectInput.parse(args);
            const config = gmailAuthConfig();
            result = await beginGmailAuthorization((await getDb()).collection<GmailAuthDocument>("emailSyncState"), config);
          } else if (name === "email_get_gmail_status") {
            GmailStatusInput.parse(args);
            result = await gmailAuthorizationStatus((await getDb()).collection<GmailAuthDocument>("emailSyncState"));
          } else if (name === "email_sync") {
            GmailSyncInput.parse(args);
            const db = await getDb();
            result = await runGmailSync({
              state: db.collection<GmailAuthDocument>("emailSyncState"),
              emails: db.collection("emails"),
              events: db.collection("emailEvents"),
              locks: db.collection("scheduled_tasks"),
            });
          } else if (name === "email_get_sync_status") {
            GmailSyncStatusInput.parse(args);
            result = await gmailSyncStatus((await getDb()).collection<GmailAuthDocument>("emailSyncState"));
          } else if (name === "email_prepare") {
            const input = EmailPrepareInput.parse(args);
            const db = await getDb();
            result = await prepareEmail({
              emails: db.collection<EmailRecord>("emails"),
              events: db.collection("emailEvents"),
            }, input);
          } else if (name === "email_confirm_sent") {
            const input = EmailConfirmationInput.parse(args);
            const db = await getDb();
            result = await confirmEmailSent({
              emails: db.collection<EmailRecord>("emails"),
              events: db.collection("emailEvents"),
            }, input);
          } else if (name === "email_report_send_failure") {
            const input = EmailSendFailureInput.parse(args);
            const db = await getDb();
            result = await reportEmailSendFailure({
              emails: db.collection<EmailRecord>("emails"),
              events: db.collection("emailEvents"),
            }, input);
          } else if (name === "email_revoke_tracking") {
            const input = EmailGetInput.parse(args);
            const db = await getDb();
            result = await revokeEmailTracking({
              emails: db.collection<EmailRecord>("emails"),
              events: db.collection("emailEvents"),
            }, input.emailId);
          } else if (name === "email_list") {
            const input = EmailListInput.parse(args);
            result = await listEmails(await getCollection("emails"), input);
          } else if (name === "email_get") {
            const input = EmailGetInput.parse(args);
            result = await getEmail(await getCollection("emails"), input);
          } else if (name === "email_get_events") {
            const input = EmailEventsInput.parse(args);
            const [emails, events] = await Promise.all([getCollection("emails"), getCollection("emailEvents")]);
            result = await getEvents(emails, events, input);
          } else if (name === "email_get_stats") {
            const input = EmailStatsInput.parse(args);
            result = await getStats(await getCollection("emails"), input);
          } else {
            const input = EmailPendingInput.parse(args);
            result = await listPending(await getCollection("emails"), input);
          }
          return new Response(
            sendSSE({ jsonrpc, result: { content: [{ type: "text", text: JSON.stringify(result) }] }, id }),
            { status: 200, headers: { "Content-Type": "text/event-stream" } }
          );
        }
        if (name === "instagram_get_users_to_catalog") {
          const input = CatalogUsersInput.parse(args);
          const [users, tags] = await Promise.all([
            getCollection(input.origin),
            getCollection("tags"),
          ]);
          const result = await getCatalogUsers(input, users, tags, async (conversationId) => {
            const instagram = createInstagramService(await getCollection("instagram"));
            const token = await instagram.getAccessToken(instagram);
            if (!token?.long_live_access_token) throw new Error("Instagram access token unavailable");
            return instagram.getMessages(instagram, conversationId, undefined, null, [], null, false, false, true);
          });
          return new Response(
            sendSSE({
              jsonrpc,
              result: { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] },
              id,
            }),
            { status: 200, headers: { "Content-Type": "text/event-stream" } }
          );
        }

        if (["instagram_get_followers", "instagram_get_followings", "instagram_get_filter_definitions", "instagram_search_filter_options"].includes(name)) {
          let result: unknown;
          if (name === "instagram_get_filter_definitions") {
            FilterDefinitionsInput.parse(args);
            result = filterDefinitions;
          } else if (name === "instagram_search_filter_options") {
            const input = FilterOptionsInput.parse(args);
            const collections = { country: "countries", state: "states", city: "cities", tag: "tags" };
            result = await searchFilterOptions(await getCollection(collections[input.type]), input);
          } else {
            const input = ListUsersInput.parse(args);
            const collection = name === "instagram_get_followers" ? "followers" : "followings";
            result = await listUsers(await getCollection(collection), input);
          }
          return new Response(
            sendSSE({
              jsonrpc,
              result: { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] },
              id,
            }),
            { status: 200, headers: { "Content-Type": "text/event-stream" } }
          );
        }

        if (name === "instagram_update_users") {
          const input = UpdateUsersInput.parse(args);
          const [followers, followings] = await Promise.all([
            getCollection("followers"),
            getCollection("followings"),
          ]);
          const result = await updateUsers(input, { followers, followings });
          return new Response(
            sendSSE({
              jsonrpc,
              result: {
                content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
                isError: [...result.followers, ...result.followings].some((user) => user.status !== "updated"),
              },
              id,
            }),
            { status: 200, headers: { "Content-Type": "text/event-stream" } }
          );
        }

        if (name === "instagram_get_unnamed_users") {
          GetUnnamedUsersInput.parse(args);
          const [followersCollection, followingsCollection] = await Promise.all([
            getCollection("followers"),
            getCollection("followings"),
          ]);
          const filter = {
            ...visibleInstagramUserFilter,
            extracted: true,
            username: { $regex: "\\S" },
            full_name: { $regex: "\\S" },
            $expr: {
              $and: [
                { $eq: [{ $type: "$username" }, "string"] },
                { $eq: [{ $type: "$full_name" }, "string"] },
                {
                  $or: [
                    { $in: [{ $type: "$short_name" }, ["null", "missing"]] },
                    { $and: [
                      { $eq: [{ $type: "$short_name" }, "string"] },
                      { $eq: ["$short_name", ""] },
                    ] },
                  ],
                },
              ],
            },
          };
          const [followers, followings] = await Promise.all([
            followersCollection.find(filter).toArray(),
            followingsCollection.find(filter).toArray(),
          ]);
          return new Response(
            sendSSE({
              jsonrpc,
              result: {
                content: [{
                  type: "text",
                  text: JSON.stringify({ followers, followings }, null, 2),
                }],
              },
              id,
            }),
            { status: 200, headers: { "Content-Type": "text/event-stream" } }
          );
        }

        if (name === "instagram_update_pending_users") {
          const input = UpdatePendingUsersInput.parse(args);
          const [followers, followings] = await Promise.all([
            getCollection("followers"),
            getCollection("followings"),
          ]);
          const instagram = createInstagramService(followers);
          let page: Page | undefined;
          try {
            const result = await updatePendingUsers(input, { followers, followings }, {
              getProfile: async (username) => {
                if (!page) {
                  const { browser } = await instagram.getPuppeteerEnvironment();
                  if (!browser) throw new Error("Instagram browser unavailable");
                  page = await browser.newPage();
                  await page.setRequestInterception(true);
                  page.on("request", (request) => {
                    if (["image", "font", "stylesheet", "media"].includes(request.resourceType())) {
                      void request.abort();
                    } else {
                      void request.continue();
                    }
                  });
                }
                return instagram.getInstagramProfile(page, username);
              },
              updateUser: (profile, current, collection, matches, filter) =>
                instagram.updateUser(profile, current, collection, matches, undefined, { filter, upsert: false }),
            });
            return new Response(
              sendSSE({
                jsonrpc,
                result: {
                  content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
                  isError: [...result.followers, ...result.followings].some((user) => user.status === "error"),
                },
                id,
              }),
              { status: 200, headers: { "Content-Type": "text/event-stream" } }
            );
          } finally {
            if (page) await page.close();
          }
        }

        if (name === "instagram_get_pending_update_users") {
          GetPendingUpdateUsersInput.parse(args);
          const [followersCollection, followingsCollection] = await Promise.all([
            getCollection("followers"),
            getCollection("followings"),
          ]);
          const filter = { ...visibleInstagramUserFilter, extracted: false };
          const [followers, followings] = await Promise.all([
            followersCollection.find(filter).toArray(),
            followingsCollection.find(filter).toArray(),
          ]);
          return new Response(
            sendSSE({
              jsonrpc,
              result: {
                content: [{
                  type: "text",
                  text: JSON.stringify({ followers, followings }, null, 2),
                }],
              },
              id,
            }),
            { status: 200, headers: { "Content-Type": "text/event-stream" } }
          );
        }

        if (name === "instagram_list_story_history" || name === "instagram_get_story_history") {
          const stories = await getCollection("instagram_stories");
          const result = name === "instagram_list_story_history"
            ? await listStoryHistory(stories, ListStoryHistoryInput.parse(args))
            : await stories.findOne({ id: GetStoryHistoryInput.parse(args).story_id });
          if (result === null) throw new Error("Story not found");
          return new Response(sendSSE({ jsonrpc, result: { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] }, id }), {
            status: 200, headers: { "Content-Type": "text/event-stream" },
          });
        }

        const collection = await getCollection("instagram");
        const instagramSvc = FactorySvc("instagram", collection);
        const tokenData = await instagramSvc.getAccessToken(instagramSvc);

        if (!tokenData?.long_live_access_token) {
          return new Response(
            sendSSE({
              jsonrpc,
              result: {
                content: [
                  {
                    type: "text",
                    text: "Error: No Instagram token found",
                  },
                ],
                isError: true,
              },
              id,
            }),
            {
              status: 200,
              headers: { "Content-Type": "text/event-stream" },
            }
          );
        }

        let result: unknown;

        switch (name) {
          case "instagram_list_stories": {
            const input = ListStoriesInput.parse(args);
            result = await listStories(tokenData.long_live_access_token, input.limit, input.cursor);
            break;
          }
          case "instagram_list_posts": {
            const input = ListPostsInput.parse(args);
            const posts = await instagramSvc.listInstagramPosts(
              tokenData.long_live_access_token,
              tokenData.user_id,
              input.limit,
              input.cursor,
              input.media_type
            );

            let filteredPosts = posts.posts;
            if (input.start_date || input.end_date) {
              const startDate = input.start_date
                ? new Date(input.start_date)
                : null;
              const endDate = input.end_date ? new Date(input.end_date) : null;

              filteredPosts = filteredPosts.filter((post: InstagramPost) => {
                const postDate = new Date(post.timestamp);
                if (startDate && postDate < startDate) return false;
                if (endDate && postDate > endDate) return false;
                return true;
              });
            }

            result = {
              posts: filteredPosts,
              paging: {
                next_cursor: posts.nextCursor,
                has_more: posts.hasMore,
              },
            };
            break;
          }

          case "instagram_get_post": {
            const input = GetPostInput.parse(args);
            const post = await instagramSvc.getInstagramPost(
              tokenData.long_live_access_token,
              input.post_id
            );
            result = post;
            break;
          }

          case "instagram_get_insights": {
            const input = GetInsightsInput.parse(args);
            const stories = await getCollection("instagram_stories");
            let isStory = Boolean(await stories.findOne({ id: input.post_id }));
            let storyLookupWarning: string | undefined;
            if (!isStory && tokenData.user_id) {
              try {
                let cursor: string | undefined;
                const seen = new Set<string>();
                do {
                  const page = await listStories(tokenData.long_live_access_token, 50, cursor);
                  isStory = page.stories.some((item) => item.id === input.post_id);
                  if (page.paging.has_more && (!page.paging.next_cursor || seen.has(page.paging.next_cursor))) {
                    throw new Error("Invalid stories pagination");
                  }
                  cursor = page.paging.has_more ? page.paging.next_cursor ?? undefined : undefined;
                  if (cursor) seen.add(cursor);
                } while (!isStory && cursor);
              } catch (error) {
                storyLookupWarning = error instanceof Error ? error.message : "Story type detection failed";
                console.error("[MCP] Story type detection failed", storyLookupWarning);
              }
            }
            if (isStory) {
              result = await getStoryInsights(tokenData.long_live_access_token, input.post_id, input.metrics);
            } else {
              try {
                const postInsights = await instagramSvc.getPostInsights(tokenData.long_live_access_token, input.post_id, input.metrics);
                const requested = input.metrics ?? ["reach", "views", "total_interactions", "shares"];
                const unavailable = requested.filter((metric) => !postInsights.available.includes(metric)).map((metric) => ({ metric, reason: "unavailable" }));
                result = { ...postInsights, ...(unavailable.length ? { unavailable } : {}), ...(storyLookupWarning ? { warning: storyLookupWarning } : {}) };
              } catch (error) {
                const reason = classifyMetaError(error, tokenData.long_live_access_token);
                if (reason !== "incompatible_or_unavailable") throw error;
                const partial = await getStoryInsights(tokenData.long_live_access_token, input.post_id, input.metrics ?? ["reach", "views", "total_interactions", "shares"]);
                result = storyLookupWarning ? { ...partial, warning: storyLookupWarning } : partial;
              }
            }
            break;
          }

          case "instagram_get_account_insights": {
            const input = GetAccountInsightsInput.parse(args);
            const insights = await instagramSvc.getAccountInsights(
              tokenData.long_live_access_token,
              tokenData.user_id,
              input.period || "lifetime"
            );
            result = insights;
            break;
          }

          case "instagram_search_posts": {
            const input = SearchPostsInput.parse(args);
            const posts = await instagramSvc.searchPosts(
              input.query,
              input.limit || 50,
              input.skip || 0,
              input.media_type
            );
            result = {
              posts: posts.posts,
              count: posts.count,
            };
            break;
          }

          default:
            return new Response(
              sendSSE({
                jsonrpc,
                error: { code: -32601, message: `Unknown method: ${name}` },
                id,
              }),
              {
                status: 200,
                headers: { "Content-Type": "text/event-stream" },
              }
            );
        }

        return new Response(
          sendSSE({
            jsonrpc,
            result: {
              content: [
                {
                  type: "text",
                  text: JSON.stringify(result, null, 2),
                },
              ],
            },
            id,
          }),
          {
            status: 200,
            headers: { "Content-Type": "text/event-stream" },
          }
        );
      } catch (error) {
        console.error("[MCP] Tool request failed", error instanceof Error ? error.name : "unknown error");
        return new Response(
          sendSSE({
            jsonrpc,
            result: {
              content: [
                {
                  type: "text",
                  text: error instanceof GmailConfigurationError || error instanceof GmailAuthorizationPendingError ||
                    error instanceof GmailSyncError || error instanceof EmailWorkflowError || error instanceof EmailPreparationError || error instanceof ShortLinkError || error instanceof WebContentError
                    ? `Error: ${error.message}`
                    : (name.startsWith("email_") || name.startsWith("short_link_") || name.startsWith("web_")) && error instanceof z.ZodError
                    ? `Error: Invalid input: ${error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ")}`
                    : name.startsWith("email_") || name.startsWith("short_link_") || name.startsWith("web_")
                    ? "Error: Request failed. Check the input and verify the record exists."
                    : error instanceof UpdateUsersInputError
                    ? `Error: ${error.message}`
                    : name === "instagram_get_insights"
                      ? "Error: Instagram insights request failed. Check the post ID, requested metrics, and insights permission."
                      : name === "instagram_list_stories" && error instanceof Error && error.message.startsWith("Instagram stories request failed:")
                        ? `Error: ${error.message}`
                      : "Error: Instagram request failed",
                },
              ],
              isError: true,
            },
            id,
          }),
          {
            status: 200,
            headers: { "Content-Type": "text/event-stream" },
          }
        );
      }
    }

    // Handle tools/list RPC method (discovery)
    if (method === "tools/list") {
      return new Response(
        sendSSE({
          jsonrpc,
          result: {
            tools: [
              ...emailTools.map((tool) => ({
                name: tool.name, description: tool.description, inputSchema: z.toJSONSchema(tool.schema),
              })),
              ...shortLinkTools.map((tool) => ({
                name: tool.name, description: tool.description, inputSchema: z.toJSONSchema(tool.schema),
              })),
              ...webContentTools.map((tool) => ({
                name: tool.name, description: tool.description, inputSchema: z.toJSONSchema(tool.schema),
              })),
              ...instagramImportTools.map((tool) => ({
                name: tool.name, description: tool.description, inputSchema: z.toJSONSchema(tool.schema),
                ...("fileParams" in tool ? { _meta: { "openai/fileParams": tool.fileParams } } : {}),
              })),
              { name: webImageTool.name, description: webImageTool.description,
                inputSchema: z.toJSONSchema(webImageTool.schema), _meta: { "openai/fileParams": webImageTool.fileParams } },
              ...[
                { name: "instagram_list_stories", description: "List active Instagram stories", inputSchema: z.toJSONSchema(ListStoriesInput) },
                { name: "instagram_list_story_history", description: "List saved stories and latest metrics", inputSchema: z.toJSONSchema(ListStoryHistoryInput) },
                { name: "instagram_get_story_history", description: "Get a saved story with metric snapshots", inputSchema: z.toJSONSchema(GetStoryHistoryInput) },
                { name: "instagram_get_users_to_catalog", description: "List catalog candidates or retrieve a candidate's private incoming messages", inputSchema: z.toJSONSchema(CatalogUsersInput) },
                { name: "instagram_get_followers", description: "List filtered followers", inputSchema: z.toJSONSchema(ListUsersInput) },
                { name: "instagram_get_followings", description: "List filtered followings", inputSchema: z.toJSONSchema(ListUsersInput) },
                { name: "instagram_get_filter_definitions", description: "Describe user filters and their options", inputSchema: z.toJSONSchema(FilterDefinitionsInput) },
                { name: "instagram_search_filter_options", description: "Search filter option catalogs", inputSchema: z.toJSONSchema(FilterOptionsInput) },
              ],
              {
                name: "instagram_update_users",
                description: "Update supplied fields for existing followers and followings identified by _id",
                inputSchema: {
                  type: "object",
                  properties: {
                    followers: { type: "array", items: { type: "object" } },
                    followings: { type: "array", items: { type: "object" } },
                  },
                },
              },
              {
                name: "instagram_get_unnamed_users",
                description: "List extracted followers and followings with a username and full name whose short name is null, empty, or missing",
                inputSchema: { type: "object", properties: {}, required: [] },
              },
              {
                name: "instagram_update_pending_users",
                description: "Fetch Instagram profiles and update the supplied pending followers and followings",
                inputSchema: {
                  type: "object",
                  properties: {
                    followers: { type: "array", items: { type: "object" } },
                    followings: { type: "array", items: { type: "object" } },
                  },
                  required: ["followers", "followings"],
                },
              },
              {
                name: "instagram_get_pending_update_users",
                description:
                  "List followers and followings pending Instagram profile extraction",
                inputSchema: {
                  type: "object",
                  properties: {},
                  required: [],
                },
              },
              {
                name: "instagram_list_posts",
                description:
                  "List Instagram posts with pagination and optional filtering by media type and date range",
                inputSchema: {
                  type: "object",
                  properties: {
                    limit: {
                      type: "number",
                      description: "Number of posts to return (1-50)",
                      default: 20,
                    },
                    cursor: {
                      type: "string",
                      description: "Cursor for pagination",
                    },
                    media_type: {
                      type: "string",
                      enum: ["IMAGE", "VIDEO", "CAROUSEL_ALBUM", "REELS"],
                      description: "Filter by media type",
                    },
                    start_date: {
                      type: "string",
                      description: "Filter posts from this date (ISO 8601)",
                    },
                    end_date: {
                      type: "string",
                      description: "Filter posts until this date (ISO 8601)",
                    },
                  },
                  required: [],
                },
              },
              {
                name: "instagram_get_post",
                description:
                  "Get detailed information about a specific Instagram post",
                inputSchema: {
                  type: "object",
                  properties: {
                    post_id: {
                      type: "string",
                      description: "The Instagram post ID",
                    },
                  },
                  required: ["post_id"],
                },
              },
              {
                name: "instagram_get_insights",
                description:
                  "Get metrics and insights for a post, reel, carousel or story",
                inputSchema: {
                  type: "object",
                  properties: {
                    post_id: {
                      type: "string",
                      description: "The Instagram post ID",
                    },
                    metrics: {
                      type: "array",
                      items: { type: "string" },
                      description:
                        "Specific metrics to retrieve (reach, views, total_interactions, etc.)",
                    },
                  },
                  required: ["post_id"],
                },
              },
              {
                name: "instagram_get_account_insights",
                description: "Get account-level metrics and statistics",
                inputSchema: {
                  type: "object",
                  properties: {
                    period: {
                      type: "string",
                      enum: ["lifetime", "day"],
                      description: "Time period for the insights",
                      default: "lifetime",
                    },
                  },
                  required: [],
                },
              },
              {
                name: "instagram_search_posts",
                description: "Search Instagram posts by text in captions",
                inputSchema: {
                  type: "object",
                  properties: {
                    query: {
                      type: "string",
                      description: "Search term or phrase",
                    },
                    limit: {
                      type: "number",
                      description: "Max results (default 50)",
                      default: 50,
                    },
                    skip: {
                      type: "number",
                      description: "Skip results (for pagination)",
                      default: 0,
                    },
                    media_type: {
                      type: "string",
                      enum: ["IMAGE", "VIDEO", "CAROUSEL_ALBUM", "REELS"],
                      description: "Filter by media type (optional)",
                    },
                  },
                  required: ["query"],
                },
              },
            ],
          },
          id,
        }),
        {
          status: 200,
          headers: { "Content-Type": "text/event-stream" },
        }
      );
    }

    return new Response(
      sendSSE({
        jsonrpc,
        error: {
          code: -32601,
          message: `Method not implemented: ${method}`,
        },
        id,
      }),
      {
        status: 200,
        headers: { "Content-Type": "text/event-stream" },
      }
    );
  } catch (error) {
    console.error("[MCP Error]", error);
    return new Response(
      `data: ${JSON.stringify({
        jsonrpc: "2.0",
        error: {
          code: -32603,
          message: "Internal error",
        },
        id: null,
      })}\n\n`,
      {
        status: 500,
        headers: { "Content-Type": "text/event-stream" },
      }
    );
  }
}

const toolResultSchema = z.object({
  result: z.object({
    content: z.array(z.object({ type: z.literal("text"), text: z.string() })),
    isError: z.boolean().optional(),
  }).optional(),
  error: z.object({ message: z.string() }).optional(),
});

export async function POST(request: Request) {
  const authorization = request.headers.get("authorization");
  let valid = false;
  try {
    valid = !!authorization && (await authenticate(authorization)).valid;
  } catch (error) {
    console.error("[MCP] Authentication unavailable", error instanceof Error ? error.message : "unknown error");
    return Response.json({ error: "Authentication unavailable" }, { status: 503 });
  }
  if (!authorization || !valid) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: {
        "Content-Type": "application/json",
        "WWW-Authenticate": getWWWAuthenticateHeader(),
      },
    });
  }

  const tools = [
    ...emailTools,
    ...shortLinkTools,
    ...webContentTools,
    ...instagramImportTools,
    webImageTool,
    { name: "instagram_get_users_to_catalog", description: "List catalog candidates or retrieve a selected candidate's private incoming messages for AI analysis", schema: CatalogUsersInput, readOnly: true },
    { name: "instagram_get_followers", description: "List filtered followers with pagination; find IDs using instagram_search_filter_options", schema: ListUsersInput, readOnly: true },
    { name: "instagram_get_followings", description: "List filtered followings with pagination; find IDs using instagram_search_filter_options", schema: ListUsersInput, readOnly: true },
    { name: "instagram_get_filter_definitions", description: "Describe available follower and following filters", schema: FilterDefinitionsInput, readOnly: true },
    { name: "instagram_search_filter_options", description: "Search countries, states, cities, and tags for filter IDs; disambiguate by parent", schema: FilterOptionsInput, readOnly: true },
    { name: "instagram_list_posts", description: "List Instagram posts with pagination and filters", schema: ListPostsInput, readOnly: true },
    { name: "instagram_list_stories", description: "List active stories with pagination and expiration", schema: ListStoriesInput, readOnly: true },
    { name: "instagram_list_story_history", description: "List stored stories and latest metrics with filters and pagination", schema: ListStoryHistoryInput, readOnly: true },
    { name: "instagram_get_story_history", description: "Get a stored story and all metric snapshots by ID", schema: GetStoryHistoryInput, readOnly: true },
    { name: "instagram_get_post", description: "Get an Instagram post by ID", schema: GetPostInput, readOnly: true },
    { name: "instagram_get_insights", description: "Get insights for an Instagram post, reel, carousel or story", schema: GetInsightsInput, readOnly: true },
    { name: "instagram_get_account_insights", description: "Get account-level insights", schema: GetAccountInsightsInput, readOnly: true },
    { name: "instagram_search_posts", description: "Search Instagram post captions", schema: SearchPostsInput, readOnly: true },
    { name: "instagram_get_pending_update_users", description: "List followers and followings pending Instagram profile extraction", schema: GetPendingUpdateUsersInput, readOnly: true },
    { name: "instagram_get_unnamed_users", description: "List extracted followers and followings with a username and full name whose short name is null, empty, or missing", schema: GetUnnamedUsersInput, readOnly: true },
    { name: "instagram_update_pending_users", description: "Fetch Instagram profiles and update the supplied pending followers and followings", schema: UpdatePendingUsersInput, readOnly: false },
    { name: "instagram_update_users", description: "Update supplied fields for existing followers and followings identified by _id", schema: UpdateUsersInput, readOnly: false },
  ];

  const handler = createMcpHandler((server) => {
    for (const tool of tools) {
      server.registerTool(tool.name, {
        description: tool.description,
        inputSchema: tool.schema,
        annotations: { readOnlyHint: tool.readOnly, ...("destructive" in tool ? { destructiveHint: tool.destructive } : {}) },
        ...("fileParams" in tool ? { _meta: { "openai/fileParams": tool.fileParams } } : {}),
      }, async (args: unknown) => {
        const response = await legacyPost(new Request(request.url, {
          method: "POST",
          headers: {
            authorization,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method: "tools/call",
            params: { name: tool.name, arguments: args },
          }),
        }));
        const event = await response.text();
        const data = event.startsWith("data: ") ? event.slice(6).trim() : event;
        const result = toolResultSchema.parse(JSON.parse(data));
        if (result.result) return result.result;
        return {
          content: [{ type: "text" as const, text: result.error?.message ?? "MCP tool failed" }],
          isError: true,
        };
      });
    }
  }, { serverInfo: { name: "Sweet Q – MCP", version: "1.0.0" } });

  if (!request.headers.has("accept")) {
    const headers = new Headers(request.headers);
    headers.set("accept", "application/json, text/event-stream");
    return handler(new Request(request, { headers }));
  }
  return handler(request);
}

/**
 * GET request for tool discovery (for direct HTTP clients)
 */
export async function GET(request: Request) {
  // Verify authentication
  const authHeader = request.headers.get("authorization");
  let auth: AuthResult;
  try {
    auth = await authenticate(authHeader);
  } catch (error) {
    console.error("[MCP] Authentication unavailable", error instanceof Error ? error.message : "unknown error");
    return Response.json({ error: "Authentication unavailable" }, { status: 503 });
  }

  if (!auth.valid) {
    return new Response(
      JSON.stringify({
        error: "Unauthorized",
        error_description: auth.error,
      }),
      {
        status: 401,
        headers: {
          "Content-Type": "application/json",
          "WWW-Authenticate": getWWWAuthenticateHeader(),
        },
      }
    );
  }

  // Return tool list for discovery
  return new Response(
    JSON.stringify({
      tools: [
        ...emailTools.map(({ name, description }) => ({ name, description })),
        ...shortLinkTools.map(({ name, description }) => ({ name, description })),
        ...webContentTools.map(({ name, description }) => ({ name, description })),
        ...instagramImportTools.map(({ name, description }) => ({ name, description })),
        { name: webImageTool.name, description: webImageTool.description },
        { name: "instagram_list_stories", description: "List active Instagram stories" },
        { name: "instagram_list_story_history", description: "List saved stories and latest metrics" },
        { name: "instagram_get_story_history", description: "Get a saved story with all metric snapshots" },
        { name: "instagram_get_users_to_catalog", description: "List catalog candidates or retrieve a candidate's private incoming messages" },
        { name: "instagram_get_followers", description: "List filtered followers with pagination" },
        { name: "instagram_get_followings", description: "List filtered followings with pagination" },
        { name: "instagram_get_filter_definitions", description: "Describe available user filters" },
        { name: "instagram_search_filter_options", description: "Search filter option catalogs" },
        {
          name: "instagram_update_users",
          description: "Update supplied fields for existing followers and followings identified by _id",
        },
        {
          name: "instagram_get_unnamed_users",
          description: "List extracted followers and followings with a username and full name whose short name is null, empty, or missing",
        },
        {
          name: "instagram_update_pending_users",
          description: "Fetch Instagram profiles and update the supplied pending followers and followings",
        },
        {
          name: "instagram_get_pending_update_users",
          description: "List followers and followings pending Instagram profile extraction",
        },
        {
          name: "instagram_list_posts",
          description:
            "List Instagram posts with pagination and optional filtering",
        },
        {
          name: "instagram_get_post",
          description:
            "Get detailed information about a specific Instagram post",
        },
        {
          name: "instagram_get_insights",
          description: "Get metrics and insights for a specific Instagram post",
        },
        {
          name: "instagram_get_account_insights",
          description: "Get account-level metrics and statistics",
        },
        {
          name: "instagram_search_posts",
          description: "Search Instagram posts by text in captions",
        },
      ],
    }),
    {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }
  );
}
