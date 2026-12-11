// Downloads one candidate. Remote content is untrusted: the size is capped while streaming,
// and the bytes must be a real JPEG, PNG, WebP or GIF (by magic bytes, not by header alone).

import { createHash } from "node:crypto";

const TYPES = [
  { mime: "image/jpeg", ext: "jpg", kind: "image", test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  {
    mime: "image/png",
    ext: "png",
    kind: "image",
    test: (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47,
  },
  {
    mime: "image/webp",
    ext: "webp",
    kind: "image",
    test: (b) => b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP",
  },
  {
    mime: "image/gif",
    ext: "gif",
    kind: "gif",
    test: (b) => ["GIF87a", "GIF89a"].includes(b.subarray(0, 6).toString("latin1")),
  },
];

/** Recognises the image type from the first bytes, or null. */
export function sniff(bytes) {
  if (!bytes || bytes.length < 12) return null;
  return TYPES.find((t) => t.test(bytes)) ?? null;
}

/**
 * Fetches `url` and returns { bytes, mime, ext, kind, sha256 }.
 * Throws with a reason when the answer is not OK, too big, or not an accepted image.
 */
export async function download(url, { fetch: fetchImpl = fetch, maxBytes, userAgent, timeoutMs = 30_000 }) {
  const res = await fetchImpl(url, {
    headers: { "User-Agent": userAgent, Accept: "image/*" },
    redirect: "follow",
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`download answered ${res.status}`);
  if (res.url && !res.url.startsWith("https:")) throw new Error("download was redirected off https");
  const type = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (type && !type.startsWith("image/")) throw new Error(`download is ${type}, not an image`);
  const declared = Number(res.headers.get("content-length"));
  if (declared > maxBytes) throw new Error(`download is ${declared} bytes, over the ${maxBytes} cap`);

  const chunks = [];
  let total = 0;
  for await (const chunk of res.body) {
    total += chunk.length;
    if (total > maxBytes) throw new Error(`download passed the ${maxBytes} byte cap`);
    chunks.push(chunk);
  }
  const bytes = Buffer.concat(chunks);
  const found = sniff(bytes);
  if (!found) throw new Error("download is not a JPEG, PNG, WebP or GIF");
  return {
    bytes,
    mime: found.mime,
    ext: found.ext,
    kind: found.kind,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
}
