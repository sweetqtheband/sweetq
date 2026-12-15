import { createHash, randomUUID } from "node:crypto";
import { load } from "cheerio";
import type { Db } from "mongodb";
import { z } from "zod";
import type { Import } from "@/types/import";
import { getImport, processInstagramImport, reconcileHiddenImportUsers, startInstagramImport } from "../imports";
import { downloadFile, fileInput } from "../web-image";
import { WebContentError } from "../web-content";
import { visibleInstagramUserFilter } from "./user-visibility";

const files = z.object({
  followers: z.array(fileInput).min(1).max(20),
  following: z.array(fileInput).min(1).max(20),
}).strict();
const dailyStartInput = files.extend({
  preview_hash: z.string().regex(/^[a-f0-9]{64}$/),
});
const startInput = dailyStartInput.extend({ confirmed: z.literal(true) });
const dailyStartName = "instagram_start_daily_import";
const statusInput = z.object({ import_id: z.string().uuid() }).strict();
const fileParams = ["followers", "following"];

export const instagramImportTools = [
  {
    name: "instagram_preview_import",
    description: "Preview an Instagram HTML export import. Supply every followers and following file. The import marks absent followers as unfollowed and permanently removes absent followings. For manual imports, show the counts and ask the user to confirm the files are complete before starting. The owner-enabled daily tool is reserved for verified complete scheduled exports.",
    schema: files, readOnly: true, fileParams,
  },
  {
    name: "instagram_start_import",
    description: "Start the previously previewed Instagram import using the same files and preview_hash. Only set confirmed=true after explicit user confirmation of the complete files and the deletion of absent followings. Poll instagram_import_status until completed or error.",
    schema: startInput, readOnly: false, destructive: true, fileParams,
  },
  {
    name: dailyStartName,
    description: "Run the owner-enabled Sweet Q daily Instagram import without per-run confirmation. Use only in the authorized daily workflow after verifying the complete HTML export (every followers and following part) belongs to one finished batch. Pass the same files and preview_hash from instagram_preview_import. Permanently deletes absent followings and marks absent followers as unfollowed. Poll instagram_import_status until completed or error; inspect state before retrying.",
    schema: dailyStartInput, readOnly: false, destructive: true, fileParams,
  },
  {
    name: "instagram_import_status",
    description: "Check progress of an Instagram import started by this server process. An error may mean changes were partially applied; inspect before retrying.",
    schema: statusInput, readOnly: true,
  },
] as const;

const maxFileBytes = 10 * 1024 * 1024;
const maxTotalBytes = 50 * 1024 * 1024;
const username = /^[A-Za-z0-9._]{1,30}$/;

export function parseInstagramImportHtml(html: string, type: "followers" | "following"): string[] {
  const $ = load(html);
  const names: string[] = [];
  if (type === "followers") {
    $("a[href]").each((_, element) => {
      const href = $(element).attr("href");
      if (!href) return;
      let url: URL;
      try {
        url = new URL(href);
      } catch {
        return;
      }
      if (!["http:", "https:"].includes(url.protocol) ||
          !["instagram.com", "www.instagram.com"].includes(url.hostname.toLowerCase())) return;
      names.push($(element).text().trim());
    });
  } else {
    $("h2").each((_, element) => { names.push($(element).text().trim()); });
  }
  if (!names.length || names.some((name) => !username.test(name))) {
    throw new WebContentError(`The ${type} HTML file is empty or contains invalid usernames.`);
  }
  return names;
}

async function prepare(db: Db, input: z.infer<typeof files>, download = downloadFile) {
  let totalBytes = 0;
  const imported = { followers: new Set<string>(), following: new Set<string>() };
  for (const type of ["followers", "following"] as const) {
    for (const file of input[type]) {
      const bytes = await download(file.download_url, maxFileBytes);
      totalBytes += bytes.byteLength;
      if (totalBytes > maxTotalBytes) throw new WebContentError("The attached files exceed 50 MB in total.");
      let html: string;
      try {
        html = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      } catch (error) {
        throw new WebContentError("Instagram export files must be UTF-8 HTML.", { cause: error });
      }
      for (const name of parseInstagramImportHtml(html, type)) imported[type].add(name);
    }
  }
  const followers = db.collection("followers");
  const followings = db.collection("followings");
  const [currentFollowers, currentFollowings] = await Promise.all([
    followers.distinct("username", visibleInstagramUserFilter),
    followings.distinct("username", visibleInstagramUserFilter),
  ]);
  if ([...currentFollowers, ...currentFollowings].some((name) => typeof name !== "string" || !username.test(name))) {
    throw new WebContentError("Existing Instagram records contain invalid usernames; inspect them before importing.");
  }
  const previousFollowers = new Set(currentFollowers as string[]);
  const previousFollowings = new Set(currentFollowings as string[]);
  const data: Import = {
    newFollowers: [...imported.followers].filter((name) => !previousFollowers.has(name)),
    sameFollowers: [...imported.followers].filter((name) => previousFollowers.has(name)),
    newFollowings: [...imported.following].filter((name) => !previousFollowings.has(name)),
    sameFollowings: [...imported.following].filter((name) => previousFollowings.has(name)),
    unfollow: [...previousFollowers].filter((name) => !imported.followers.has(name)),
    notFollowing: [...previousFollowings].filter((name) => !imported.following.has(name)),
  };
  await reconcileHiddenImportUsers(data, followers, followings);
  for (const list of Object.values(data)) if (Array.isArray(list)) list.sort();
  const hash = createHash("sha256").update(JSON.stringify(data)).digest("hex");
  return {
    data,
    preview: {
      preview_hash: hash,
      followers_in_files: imported.followers.size,
      following_in_files: imported.following.size,
      new_followers: data.newFollowers!.length,
      new_followings: data.newFollowings!.length,
      unfollowed_followers: data.unfollow!.length,
      deleted_followings: data.notFollowing!.length,
    },
  };
}

export async function executeInstagramImportTool(
  db: Db, name: string, raw: unknown, download = downloadFile,
) {
  if (name === "instagram_import_status") {
    const { import_id } = statusInput.parse(raw);
    const progress = getImport(import_id);
    if (!progress) throw new WebContentError("Import not found in this server process; it may have restarted. Inspect the records before retrying.");
    return {
      import_id, status: progress.status, processed: progress.processed, total: progress.total,
      ...(progress.status === "error" ? { message: "Import failed and may have applied partial changes. Inspect the records before retrying." } : {}),
    };
  }
  if (name === "instagram_preview_import") {
    return (await prepare(db, files.parse(raw), download)).preview;
  }
  if (name === "instagram_start_import" || name === dailyStartName) {
    const daily = name === dailyStartName;
    if (daily && process.env.MCP_INSTAGRAM_DAILY_IMPORT_ENABLED !== "true") {
      throw new WebContentError("Daily Instagram imports are disabled. The owner must enable this workflow on the server.");
    }
    const input = daily ? dailyStartInput.parse(raw) : startInput.parse(raw);
    const { data, preview } = await prepare(db, input, download);
    if (preview.preview_hash !== input.preview_hash) {
      throw new WebContentError("The files or Instagram records changed since the preview. Run a new preview before importing.");
    }
    if ([...global.importStore.values()].some((progress) => progress.status === "running")) {
      throw new WebContentError("Another Instagram import or sync is already running.");
    }
    const importId = randomUUID();
    startInstagramImport(importId, data);
    void processInstagramImport(importId, data);
    return { import_id: importId, status: "running" };
  }
  throw new WebContentError("Unknown Instagram import tool.");
}
