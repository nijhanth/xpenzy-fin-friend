// Resolve a pasted share / webpage link to a direct ad image URL.
// Pure logic (fetch + DNS injected) so it can be unit-tested outside Deno.
// Security: HTTPS public hosts only, every redirect hop and every candidate
// image is re-validated, DNS answers must all be public, bodies are capped,
// and the result is only ever a verified raster image URL — never a proxy.

export class ResolverError extends Error {
  status: number;
  constructor(message: string, status = 422) {
    super(message);
    this.status = status;
  }
}

export type DnsLookup = (hostname: string) => Promise<string[]>;
export type FetchFn = (url: string, init: RequestInit) => Promise<Response>;

const MAX_REDIRECTS = 5;
const HTML_MAX_BYTES = 768 * 1024;
const FETCH_TIMEOUT_MS = 6000;
const MAX_CANDIDATES = 6;
const IMAGE_EXT = /\.(?:jpe?g|png|webp|gif|avif)(?:[?#]|$)/i;
const BLOCKED_SUFFIXES = [
  ".localhost", ".local", ".internal", ".intranet", ".home", ".lan",
  ".corp", ".invalid", ".test", ".example", ".onion",
];

export function isPublicIp(ip: string): boolean {
  const value = ip.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (value.includes(":")) return isPublicIpv6(value);
  const parts = value.split(".");
  if (parts.length !== 4 || parts.some((p) => !/^\d{1,3}$/.test(p))) return false;
  const [a, b, c] = parts.map(Number);
  if (parts.some((p) => Number(p) > 255)) return false;
  if (a === 0 || a === 10 || a === 127) return false;
  if (a === 100 && b >= 64 && b <= 127) return false; // CGNAT
  if (a === 169 && b === 254) return false; // link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 168) return false;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return false;
  if (a === 192 && b === 88 && c === 99) return false;
  if (a === 198 && (b === 18 || b === 19)) return false;
  if (a === 198 && b === 51 && c === 100) return false;
  if (a === 203 && b === 0 && c === 113) return false;
  if (a >= 224) return false; // multicast + reserved + broadcast
  return true;
}

function isPublicIpv6(ip: string): boolean {
  let value = ip.split("%")[0]; // drop zone id
  const mapped = value.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPublicIp(mapped[1]);
  if (value === "::" || value === "::1") return false;
  const head = value.split(":").filter(Boolean);
  const first = parseInt(head[0] || "0", 16);
  if ((first & 0xffc0) === 0xfe80) return false; // fe80::/10 link-local
  if ((first & 0xfe00) === 0xfc00) return false; // fc00::/7 unique-local
  if ((first & 0xff00) === 0xff00) return false; // multicast
  if (value.startsWith("2001:db8:") || value === "2001:db8::") return false; // documentation
  if (value.startsWith("64:ff9b:") || value.startsWith("100:")) return false; // NAT64 / discard
  if (value.startsWith("2001:") && head[1] === "0") return false; // Teredo embeds IPv4
  // Only global unicast 2000::/3 is public.
  return (first & 0xe000) === 0x2000;
}

const isIpLiteral = (host: string) =>
  /^\d+\.\d+\.\d+\.\d+$/.test(host) || host.includes(":");

export function parsePublicHttpsUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(String(raw || "").trim());
  } catch {
    throw new ResolverError("Paste a full https:// link.", 400);
  }
  if (url.protocol !== "https:") throw new ResolverError("Only https:// links are allowed.", 400);
  if (url.username || url.password) throw new ResolverError("Links with a username/password are not allowed.", 400);
  if (url.port && url.port !== "443") throw new ResolverError("Only standard https links are allowed.", 400);
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!host || host === "localhost" || BLOCKED_SUFFIXES.some((s) => host.endsWith(s))) {
    throw new ResolverError("That link points to a private address and cannot be used.", 400);
  }
  if (isIpLiteral(host) && !isPublicIp(host)) {
    throw new ResolverError("That link points to a private address and cannot be used.", 400);
  }
  url.hostname = host;
  return url;
}

async function assertPublicHost(url: URL, dnsLookup?: DnsLookup): Promise<void> {
  if (isIpLiteral(url.hostname) || !dnsLookup) return;
  let addresses: string[];
  try {
    addresses = await dnsLookup(url.hostname);
  } catch {
    throw new ResolverError("Could not reach that link. Check it and try again.", 502);
  }
  if (!addresses.length || addresses.some((ip) => !isPublicIp(ip))) {
    throw new ResolverError("That link points to a private address and cannot be used.", 400);
  }
}

const BROWSER_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36",
  Accept: "text/html,application/xhtml+xml,image/avif,image/webp,image/*,*/*;q=0.8",
  "Accept-Language": "en-IN,en;q=0.9",
};

interface FollowResult {
  response: Response | null;
  finalUrl: URL;
  // Google Images share links redirect through /imgres?imgurl=<direct image>.
  // That page itself often 429s datacenter IPs, so stop at the redirect and
  // verify the imgurl candidate directly instead of fetching the page.
  imgUrlCandidate?: string;
  imgRefUrl?: string;
}

async function fetchFollowingRedirects(
  start: URL,
  fetchFn: FetchFn,
  dnsLookup: DnsLookup | undefined,
  extraHeaders: Record<string, string> = {},
): Promise<FollowResult> {
  let current = start;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    await assertPublicHost(current, dnsLookup);
    let response: Response;
    try {
      response = await fetchFn(current.toString(), {
        method: "GET",
        redirect: "manual",
        headers: { ...BROWSER_HEADERS, ...extraHeaders },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
    } catch {
      throw new ResolverError("Could not load that link. It may be slow or blocking us — upload the image instead.", 502);
    }
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      await response.body?.cancel().catch(() => {});
      if (!location) throw new ResolverError("That link redirected without a destination.", 502);
      if (hop === MAX_REDIRECTS) throw new ResolverError("That link redirects too many times.", 502);
      const next = parsePublicHttpsUrl(new URL(location, current).toString());
      const imgUrl = next.searchParams.get("imgurl");
      if (imgUrl && /(^|\.)google\.[a-z.]+$/i.test(next.hostname)) {
        return {
          response: null,
          finalUrl: next,
          imgUrlCandidate: imgUrl,
          imgRefUrl: next.searchParams.get("imgrefurl") || undefined,
        };
      }
      current = next;
      continue;
    }
    return { response, finalUrl: current };
  }
  throw new ResolverError("That link redirects too many times.", 502);
}

async function readCapped(response: Response, maxBytes: number): Promise<Uint8Array> {
  if (!response.body) return new Uint8Array();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value.subarray(0, maxBytes - total));
        total += Math.min(value.length, maxBytes - total);
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { out.set(chunk, offset); offset += chunk.length; }
  return out;
}

export function sniffImageType(bytes: Uint8Array): string | null {
  const starts = (...sig: number[]) => sig.every((b, i) => bytes[i] === b);
  if (starts(0xff, 0xd8, 0xff)) return "image/jpeg";
  if (starts(0x89, 0x50, 0x4e, 0x47)) return "image/png";
  if (starts(0x47, 0x49, 0x46, 0x38)) return "image/gif";
  const ascii = (from: number, to: number) =>
    String.fromCharCode(...bytes.subarray(from, to));
  if (bytes.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  if (bytes.length >= 12 && ascii(4, 8) === "ftyp" && /avif|avis/.test(ascii(8, 12))) return "image/avif";
  return null;
}

interface VerifiedImage { url: string; verified: boolean }

// Some CDNs (e.g. Ford/Akamai) 403 datacenter IPs while a phone browser
// loads the same image fine. A blocked check on an image-extension URL is
// returned unverified and the admin preview is the final check; a 404 or a
// 200 that is not image bytes is still rejected outright.
async function verifyImage(
  candidate: URL,
  fetchFn: FetchFn,
  dnsLookup?: DnsLookup,
): Promise<VerifiedImage | null> {
  try {
    const { response, finalUrl } = await fetchFollowingRedirects(
      candidate, fetchFn, dnsLookup, { Range: "bytes=0-2047" },
    );
    if (!response) return null;
    if (!response.ok && response.status !== 206) {
      await response.body?.cancel().catch(() => {});
      if ([401, 403, 429, 503].includes(response.status) && IMAGE_EXT.test(finalUrl.pathname)) {
        return { url: finalUrl.toString(), verified: false };
      }
      return null;
    }
    const bytes = await readCapped(response, 2048);
    if (!sniffImageType(bytes)) return null;
    const type = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (type && !type.startsWith("image/") && type !== "application/octet-stream" && type !== "binary/octet-stream") {
      return null;
    }
    return { url: finalUrl.toString(), verified: true };
  } catch {
    return null;
  }
}

const decodeEntities = (text: string) =>
  text
    .replace(/&amp;/gi, "&").replace(/&quot;/gi, '"').replace(/&#0?39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<").replace(/&gt;/gi, ">")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)));

const metaContent = (html: string, keys: string[]): string | null => {
  for (const key of keys) {
    const patterns = [
      new RegExp(`<meta[^>]+(?:property|name)\\s*=\\s*["']${key}["'][^>]+content\\s*=\\s*["']([^"']+)["']`, "i"),
      new RegExp(`<meta[^>]+content\\s*=\\s*["']([^"']+)["'][^>]+(?:property|name)\\s*=\\s*["']${key}["']`, "i"),
    ];
    for (const pattern of patterns) {
      const match = html.match(pattern);
      if (match?.[1]) return decodeEntities(match[1].trim());
    }
  }
  return null;
};

const isJunkImage = (url: string) =>
  /google\.com\/images\/branding|googlelogo|gstatic\.com\/images\/branding|favicon|sprite|placeholder|avatar|profile[_-]?pic/i.test(url);

export function extractImageCandidates(html: string, pageUrl: URL): string[] {
  const found: string[] = [];
  const push = (raw: string | null | undefined) => {
    if (!raw) return;
    try {
      const resolved = new URL(decodeEntities(raw.trim()), pageUrl);
      if (resolved.protocol !== "https:" || isJunkImage(resolved.toString())) return;
      const text = resolved.toString();
      if (!found.includes(text)) found.push(text);
    } catch { /* ignore bad candidate */ }
  };

  // Google Images share page: <title>Google Image Result for <direct image></title>
  const googleTitle = html.match(/Google Image Result for\s+(https?:\/\/[^\s<"]+)/i);
  if (googleTitle) push(googleTitle[1]);
  // Google Images result links carry the original in ?imgurl=
  for (const match of html.matchAll(/[?&]imgurl=([^&"']+)/gi)) {
    try { push(decodeURIComponent(match[1])); } catch { /* ignore */ }
    if (found.length >= MAX_CANDIDATES) break;
  }
  for (const key of ["og:image:secure_url", "og:image", "twitter:image", "twitter:image:src"]) {
    push(metaContent(html, [key]));
  }
  const imageSrc = html.match(/<link[^>]+rel\s*=\s*["']image_src["'][^>]+href\s*=\s*["']([^"']+)["']/i)
    || html.match(/<link[^>]+href\s*=\s*["']([^"']+)["'][^>]+rel\s*=\s*["']image_src["']/i);
  push(imageSrc?.[1]);
  // JSON-LD "image": "…" / "image": ["…"] / "image": {"url": "…"}
  for (const match of html.matchAll(/"image"\s*:\s*(?:"([^"]+)"|\[\s*"([^"]+)"|\{\s*"url"\s*:\s*"([^"]+)")/gi)) {
    push(match[1] || match[2] || match[3]);
    if (found.length >= MAX_CANDIDATES) break;
  }
  if (!found.length) {
    // Last resort: biggest-looking <img> on the page.
    const imgs: { url: string; score: number }[] = [];
    for (const match of html.matchAll(/<img[^>]+>/gi)) {
      const tag = match[0];
      const src = tag.match(/\bsrc\s*=\s*["']([^"']+)["']/i)?.[1]
        || tag.match(/\bdata-src\s*=\s*["']([^"']+)["']/i)?.[1];
      if (!src || isJunkImage(src)) continue;
      const width = Number(tag.match(/\bwidth\s*=\s*["']?(\d+)/i)?.[1] || 0);
      const score = width + (/banner|hero|billboard|cover|og[_-]?image/i.test(src) ? 500 : 0)
        + (IMAGE_EXT.test(src) ? 100 : 0);
      imgs.push({ url: src, score });
    }
    imgs.sort((a, b) => b.score - a.score);
    for (const img of imgs.slice(0, 3)) push(img.url);
  }
  return found.slice(0, MAX_CANDIDATES);
}

export function extractPageInfo(html: string, pageUrl: URL): { title: string; siteName: string } {
  const rawTitle = metaContent(html, ["og:title", "twitter:title"])
    || decodeEntities(html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1]?.trim() || "");
  const title = rawTitle.replace(/^Google Image Result for\s+https?:\/\/\S+$/i, "").trim().slice(0, 160);
  const siteName = (metaContent(html, ["og:site_name"]) || pageUrl.hostname.replace(/^www\./, "")).slice(0, 80);
  return { title, siteName };
}

export interface ResolvedAdImage {
  imageUrl: string;
  pageUrl: string;
  title: string;
  siteName: string;
  verified: boolean;
}

export async function resolveAdImage(
  rawUrl: string,
  options: { fetchFn?: FetchFn; dnsLookup?: DnsLookup } = {},
): Promise<ResolvedAdImage> {
  const fetchFn = options.fetchFn ?? ((url, init) => fetch(url, init));
  const start = parsePublicHttpsUrl(rawUrl);
  // A pasted Google imgres link already carries the direct image.
  const startImgUrl = start.searchParams.get("imgurl");
  const followed = startImgUrl && /(^|\.)google\.[a-z.]+$/i.test(start.hostname)
    ? { response: null, finalUrl: start, imgUrlCandidate: startImgUrl, imgRefUrl: start.searchParams.get("imgrefurl") || undefined }
    : await fetchFollowingRedirects(start, fetchFn, options.dnsLookup);
  const { response, finalUrl } = followed;
  if (followed.imgUrlCandidate) {
    const verified = await verifyImage(
      parsePublicHttpsUrl(followed.imgUrlCandidate), fetchFn, options.dnsLookup,
    );
    if (verified) {
      let pageUrl = verified.url;
      let siteName = new URL(verified.url).hostname.replace(/^www\./, "");
      if (followed.imgRefUrl) {
        try {
          const ref = parsePublicHttpsUrl(followed.imgRefUrl);
          pageUrl = ref.toString();
          siteName = ref.hostname.replace(/^www\./, "");
        } catch { /* keep image host */ }
      }
      return { imageUrl: verified.url, pageUrl, title: "", siteName, verified: verified.verified };
    }
    throw new ResolverError("Found the image link but it would not load. Upload the image instead.");
  }
  if (!response) throw new ResolverError("Could not load that link. Upload the image instead.", 502);
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw new ResolverError(
      `That link opened with an error (${response.status}). Upload the image instead.`, 502,
    );
  }
  const contentType = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();

  // Already a direct image: verify the bytes, return it as-is.
  if (contentType.startsWith("image/") || IMAGE_EXT.test(finalUrl.pathname)) {
    const bytes = await readCapped(response, 2048);
    if (sniffImageType(bytes)) {
      return {
        imageUrl: finalUrl.toString(),
        pageUrl: finalUrl.toString(),
        title: "",
        siteName: finalUrl.hostname.replace(/^www\./, ""),
        verified: true,
      };
    }
    throw new ResolverError("That link is not a usable image. Upload the image instead.");
  }

  if (!/text\/html|application\/xhtml|text\/plain/.test(contentType)) {
    await response.body?.cancel().catch(() => {});
    throw new ResolverError("No image found in that link. Paste a direct image link or upload the image.");
  }
  const html = new TextDecoder("utf-8", { fatal: false }).decode(
    await readCapped(response, HTML_MAX_BYTES),
  );
  const candidates = extractImageCandidates(html, finalUrl);
  const { title, siteName } = extractPageInfo(html, finalUrl);
  let blockedFallback: VerifiedImage | null = null;
  for (const candidate of candidates) {
    let candidateUrl: URL;
    try {
      candidateUrl = parsePublicHttpsUrl(candidate);
    } catch {
      continue;
    }
    const verified = await verifyImage(candidateUrl, fetchFn, options.dnsLookup);
    if (verified?.verified) {
      return { imageUrl: verified.url, pageUrl: finalUrl.toString(), title, siteName, verified: true };
    }
    if (verified && !blockedFallback) blockedFallback = verified;
  }
  if (blockedFallback) {
    return { imageUrl: blockedFallback.url, pageUrl: finalUrl.toString(), title, siteName, verified: false };
  }
  throw new ResolverError(
    "No image found in that link. Paste a direct image link (.jpg / .png / .webp) or upload the image.",
  );
}
