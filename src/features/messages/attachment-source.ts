import { webHost } from "../../shared/host";

/** The path under which the host's media address carries the relay URL:
 * the `buzz-media` scheme on desktop, the media worker on web. */
function mediaPrefix(url: URL): string | undefined {
  if (webHost)
    return url.origin === location.origin &&
      url.pathname.startsWith("/__buzz-media/")
      ? "/__buzz-media/"
      : undefined;
  const scheme =
    (url.protocol === "buzz-media:" && url.hostname === "localhost") ||
    (url.protocol === "http:" && url.hostname === "buzz-media.localhost");
  return scheme && !url.port ? "/" : undefined;
}

/** Only the URLs `nativeMediaUrl` emits: convertFileSrc(relayMediaUrl,
 * "buzz-media"), optionally with a cache policy for the image and the original
 * a variant was made from. */
export function isNativeMediaSource(source: string): boolean {
  try {
    const url = new URL(source);
    const prefix = mediaPrefix(url);
    if (
      !prefix ||
      url.username ||
      url.password ||
      ![...url.searchParams].every(nativeMediaParam) ||
      url.hash
    )
      return false;
    const encoded = url.pathname.slice(prefix.length);
    const target = decodeURIComponent(encoded);
    if (!encoded || encodeURIComponent(target) !== encoded) return false;
    const media = new URL(target);
    if (media.href !== target) return false;
    return (
      media.protocol === "https:" &&
      !media.username &&
      !media.password &&
      !media.search &&
      !media.hash &&
      /^\/media\/[0-9a-f]{64}(?:\.(?:[a-z0-9]{1,8}|thumb\.(?:jpg|webp)|(?:emoji|medium|large)\.webp))?$/.test(
        media.pathname,
      ) &&
      [...url.searchParams.getAll("original")].every((original) =>
        sameBlob(original, media),
      )
    );
  } catch {
    return false;
  }
}

function nativeMediaParam([key, value]: [string, string]): boolean {
  return (
    key === "channel" ||
    key === "original" ||
    (key === "cache" && value === "no-store")
  );
}

/** `original` is the plain URL of `media`'s blob on the same relay. */
function sameBlob(original: string, media: URL): boolean {
  const url = new URL(original);
  return (
    url.href === original &&
    url.origin === media.origin &&
    !url.username &&
    !url.search &&
    !url.hash &&
    /^\/media\/[0-9a-f]{64}(?:\.[a-z0-9]{1,8})?$/.test(url.pathname) &&
    url.pathname.slice(0, 71) === media.pathname.slice(0, 71)
  );
}

export function isProxySource(source: string): boolean {
  try {
    const hasWindow = typeof window !== "undefined";
    const base = hasWindow ? window.location.href : "https://app.test";
    const url = new URL(source, base);
    const sameOrigin =
      url.origin === new URL(base).origin &&
      (hasWindow || source.startsWith("/"));
    return (
      sameOrigin &&
      url.pathname.startsWith("/api/relay") &&
      url.pathname.endsWith("/media")
    );
  } catch {
    return false;
  }
}

export function safeOpenUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:";
  } catch {
    return false;
  }
}
