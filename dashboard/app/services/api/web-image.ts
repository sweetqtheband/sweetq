import { randomUUID } from "node:crypto";
import { lookup } from "node:dns/promises";
import { request } from "node:https";
import { BlockList, isIP } from "node:net";
import sharp from "sharp";
import { z } from "zod";
import { uploadSvc } from "./upload";
import { WebContentError } from "./web-content";

const maxBytes = 5 * 1024 * 1024;
export const fileInput = z.object({
  download_url: z.string().url().max(4096),
  file_id: z.string().min(1).max(512),
  mime_type: z.string().max(200).optional(),
  file_name: z.string().max(255).optional(),
}).strict();
export const webImageInput = z.object({ file: fileInput }).strict();
export const webImageTool = {
  name: "web_upload_news_image",
  description: "Upload an image attached by the user to S3 for a news item. Use the returned image filename in web_create_news or web_update_news.",
  schema: webImageInput,
  readOnly: false,
  fileParams: ["file"],
} as const;

const blocked = new BlockList();
for (const [address, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
  ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
  ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) blocked.addSubnet(address, prefix, "ipv4");
blocked.addSubnet("2001::", 23, "ipv6");
blocked.addSubnet("2001:db8::", 32, "ipv6");
blocked.addSubnet("2002::", 16, "ipv6");
const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");

export function isPublicFileAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !blocked.check(address, "ipv4");
  if (family === 6) return globalV6.check(address, "ipv6") && !blocked.check(address, "ipv6");
  return false;
}

export async function downloadFile(value: string, limit = maxBytes): Promise<Buffer> {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) {
    throw new WebContentError("File download URL must use HTTPS on the standard port.");
  }
  const addresses = await lookup(url.hostname, { all: true, verbatim: true });
  if (!addresses.length || addresses.some(({ address }) => !isPublicFileAddress(address))) {
    throw new WebContentError("File download host is not publicly routable.");
  }
  const target = addresses[0];
  return new Promise((resolve, reject) => {
    const req = request(url, {
      family: target.family,
      lookup: (_host, _options, callback) => callback(null, target.address, target.family),
    }, (response) => {
      if (response.statusCode !== 200) {
        response.resume();
        reject(new WebContentError("The attached file could not be downloaded."));
        return;
      }
      const length = Number(response.headers["content-length"]);
      if (Number.isFinite(length) && length > limit) {
        response.destroy();
        reject(new WebContentError(`The attached file exceeds ${limit} bytes.`));
        return;
      }
      const chunks: Buffer[] = [];
      let total = 0;
      response.on("data", (chunk: Buffer) => {
        total += chunk.length;
        if (total > limit) {
          response.destroy(new WebContentError(`The attached file exceeds ${limit} bytes.`));
          return;
        }
        chunks.push(chunk);
      });
      response.on("end", () => resolve(Buffer.concat(chunks)));
      response.on("error", reject);
      response.on("aborted", () => reject(new WebContentError("File download was interrupted.")));
    });
    req.setTimeout(15000, () => req.destroy(new WebContentError("File download timed out.")));
    req.on("error", reject);
    req.end();
  });
}

export async function uploadWebNewsImage(
  raw: unknown,
  dependencies: { download?: typeof downloadFile; upload?: typeof uploadSvc.uploadS3 } = {},
) {
  const { file } = webImageInput.parse(raw);
  const bytes = await (dependencies.download ?? downloadFile)(file.download_url);
  const image = sharp(bytes, { limitInputPixels: 40_000_000, failOn: "error" });
  const metadata = await image.metadata();
  if (!metadata.format || !["jpeg", "png", "webp", "gif"].includes(metadata.format)) {
    throw new WebContentError("Only JPEG, PNG, WebP and GIF images are supported.");
  }
  const output = await image.rotate().webp({ quality: 90 }).toBuffer();
  const filename = `${randomUUID()}.webp`;
  const upload = new File([new Uint8Array(output)], filename, { type: "image/webp" });
  if (!(await (dependencies.upload ?? uploadSvc.uploadS3)(upload, "/imgs/news", true))) {
    throw new WebContentError("Image upload failed.");
  }
  return { image: filename };
}
