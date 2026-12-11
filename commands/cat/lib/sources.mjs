// The whitelisted sources. Nothing else is ever searched.
//
// A source is { id, search({ query, kind, page, limit }) } and returns
// { items: Candidate[], more: boolean }. A Candidate is
// { source, id, url, kind: "image"|"gif", licence, licenceUrl, author, landing, title, attribution }.
// Search results are remote data: every field is checked or reduced to plain text here.

import { isAccepted, normaliseLicence } from "./licence.mjs";

const DEFAULT_UA =
  "teleclaude-examples-cat/0.1 (+https://github.com/zmij/teleclaude-examples)";

/** Strips HTML (Wikimedia's Artist field is HTML) and squeezes whitespace; caps the length. */
export function plainText(value, max = 300) {
  if (typeof value !== "string") return "";
  const text = value
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** Only https URLs are followed. */
export function httpsUrl(value) {
  if (typeof value !== "string") return null;
  try {
    const u = new URL(value);
    return u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

async function getJson(fetchImpl, url, headers) {
  const res = await fetchImpl(url, { headers, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status}`);
  return res.json();
}

const LICENCE_NAMES = { cc0: "CC0 1.0", pdm: "Public Domain Mark", by: "CC BY" };

function attributionLine({ title, author, licence, licenceUrl, landing }) {
  const who = author ? ` by ${author}` : "";
  const name = title ? `"${title}"` : "Image";
  const lic = LICENCE_NAMES[licence] ?? licence;
  const link = licenceUrl ? ` (${licenceUrl})` : "";
  return `${name}${who}, ${lic}${link}. Source: ${landing ?? "unknown"}`;
}

/** Openverse: https://api.openverse.org/v1/ */
export function openverse({ fetch: fetchImpl = fetch, token, userAgent = DEFAULT_UA } = {}) {
  return {
    id: "openverse",
    async search({ query, kind, page, limit }) {
      const params = new URLSearchParams({
        q: query,
        license: "cc0,pdm,by",
        mature: "false",
        page: String(page),
        page_size: String(Math.min(limit, 20)),
      });
      if (kind === "gif") params.set("extension", "gif");
      else params.set("extension", "jpg,png,webp");
      const headers = { "User-Agent": userAgent, Accept: "application/json" };
      if (token) headers.Authorization = `Bearer ${token}`;
      const data = await getJson(fetchImpl, `https://api.openverse.org/v1/images/?${params}`, headers);
      const results = Array.isArray(data?.results) ? data.results : [];
      const items = [];
      for (const r of results) {
        const licence = normaliseLicence(r?.license);
        const url = httpsUrl(r?.url);
        if (!isAccepted(licence) || !url || typeof r?.id !== "string") continue;
        const c = {
          source: "openverse",
          id: `openverse:${r.id}`,
          url,
          kind,
          licence,
          licenceUrl: httpsUrl(r.license_url),
          author: plainText(r.creator, 120),
          landing: httpsUrl(r.foreign_landing_url),
          title: plainText(r.title, 120),
        };
        c.attribution = plainText(r.attribution, 400) || attributionLine(c);
        items.push(c);
      }
      const pages = Number(data?.page_count) || 0;
      return { items, more: page < pages };
    },
  };
}

/** Wikimedia Commons: https://www.mediawiki.org/wiki/API:Imageinfo */
export function wikimedia({ fetch: fetchImpl = fetch, userAgent = DEFAULT_UA } = {}) {
  return {
    id: "wikimedia",
    async search({ query, kind, page, limit }) {
      const n = Math.min(limit, 20);
      const params = new URLSearchParams({
        action: "query",
        format: "json",
        formatversion: "2",
        generator: "search",
        gsrnamespace: "6",
        // Full-text search on Commons is loose for GIFs (old cartoons match "funny"), so GIFs
        // must also have "cat" in the file name.
        gsrsearch: `${query} ${kind === "gif" ? "intitle:cat filemime:image/gif" : "filetype:bitmap -filemime:image/gif"}`,
        gsrlimit: String(n),
        gsroffset: String((page - 1) * n),
        prop: "imageinfo",
        iiprop: "url|mime|size|extmetadata",
        iiurlwidth: "1024",
        iiextmetadatafilter: "License|LicenseShortName|LicenseUrl|Artist|ObjectName",
      });
      const data = await getJson(fetchImpl, `https://commons.wikimedia.org/w/api.php?${params}`, {
        "User-Agent": userAgent,
        Accept: "application/json",
      });
      const pages = Array.isArray(data?.query?.pages) ? data.query.pages : [];
      const items = [];
      for (const p of pages) {
        const ii = p?.imageinfo?.[0];
        const meta = ii?.extmetadata ?? {};
        const licence = normaliseLicence(meta.License?.value);
        if (!isAccepted(licence) || typeof p?.pageid !== "number") continue;
        const isGif = ii?.mime === "image/gif";
        if ((kind === "gif") !== isGif) continue;
        // GIFs keep the original (thumbnails may lose the animation); stills use the 1024 px thumb.
        const url = httpsUrl(isGif ? ii.url : (ii.thumburl ?? ii.url));
        if (!url) continue;
        const c = {
          source: "wikimedia",
          id: `wikimedia:${p.pageid}`,
          url,
          kind,
          licence,
          licenceUrl: httpsUrl(meta.LicenseUrl?.value),
          author: plainText(meta.Artist?.value, 120),
          landing: httpsUrl(ii.descriptionurl),
          title: plainText(meta.ObjectName?.value ?? String(p.title ?? "").replace(/^File:/, ""), 120),
        };
        c.attribution = attributionLine(c);
        items.push(c);
      }
      return { items, more: Boolean(data?.continue) };
    },
  };
}

/** The default whitelist, in search order. */
export function defaultSources(options = {}) {
  return [openverse(options), wikimedia(options)];
}
