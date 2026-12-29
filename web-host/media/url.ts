/** Relay media as a same-origin URL, which the service worker (media/sw.js)
 * answers with a signed request. `attachment-source.ts` accepts this form. */
export const MEDIA_PREFIX = "/__buzz-media/";

export function mediaPath(url: string): string {
  return `${location.origin}${MEDIA_PREFIX}${encodeURIComponent(url)}`;
}

const BUILT_VARIANT = /\.(?:emoji|medium|large)\.webp$/;

/** What native loads when the relay has no such variant; keep `sw.js` in step. */
export function fallback(url: string): string | undefined {
  if (url.endsWith(".thumb.webp")) return url.replace(/webp$/, "jpg");
  return BUILT_VARIANT.test(url) ? url.replace(BUILT_VARIANT, "") : undefined;
}

/** `/media/<sha256>` of a relay blob URL: variants of one upload share it. */
const blobOf = (url: URL) => url.origin + url.pathname.slice(0, 71);

/** What copy and download act on: the uploaded file the address names as
 * `original`, which every relay serves, rather than a variant of it. */
export function downloadTarget(source: string): string | undefined {
  const target = mediaTarget(source);
  if (!target) return undefined;
  const { searchParams } = new URL(source, location.origin);
  const original = searchParams.get("original");
  if (!original || !URL.canParse(original) || !URL.canParse(target))
    return target;
  return blobOf(new URL(original)) === blobOf(new URL(target))
    ? original
    : target;
}

/** The relay URL a media path carries, or undefined for any other URL. */
export function mediaTarget(path: string): string | undefined {
  const { origin, pathname } = new URL(path, location.origin);
  if (origin !== location.origin || !pathname.startsWith(MEDIA_PREFIX))
    return undefined;
  try {
    return decodeURIComponent(pathname.slice(MEDIA_PREFIX.length));
  } catch {
    return undefined;
  }
}
