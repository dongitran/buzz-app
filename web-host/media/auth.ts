/** The page's side of the media worker: sign a read of one relay blob. */
import { relayOrigin } from "../../src/features/communities/destination";
import type { Vault } from "../identity/vault";
import { blobAuthorization } from "../relay/auth";

const BLOB =
  /^\/media\/[0-9a-f]{64}(?:\.(?:[a-z0-9]{1,8}|thumb\.(?:jpg|webp)|(?:emoji|medium|large)\.webp))?$/;

/** Only a blob on an HTTPS relay; never an arbitrary URL. */
export function blobUrl(value: string): URL | undefined {
  try {
    const url = new URL(value);
    const plain =
      url.href === value && !url.search && !url.hash && !url.username;
    return plain &&
      url.origin === relayOrigin(url.origin) &&
      BLOB.test(url.pathname)
      ? url
      : undefined;
  } catch {
    return undefined;
  }
}

export async function mediaAuthorization(
  vault: Vault,
  value: string,
): Promise<string> {
  const url = blobUrl(value);
  if (!url) throw new Error("Not a relay media URL");
  const { secret } = await vault.identity();
  return blobAuthorization(secret, "get", url);
}

function answerWorker(vault: Vault): void {
  navigator.serviceWorker.addEventListener("message", (event) => {
    const { type, url } = event.data ?? {};
    const [port] = event.ports;
    if (type !== "buzz-media-auth" || typeof url !== "string" || !port) return;
    mediaAuthorization(vault, url).then(
      (authorization) => port.postMessage({ authorization }),
      () => port.postMessage({}),
    );
  });
  navigator.serviceWorker.startMessages();
}

/** How long startup waits for the worker to take the page. */
const START_MS = 4000;

async function takeControl(): Promise<void> {
  try {
    await navigator.serviceWorker.register("/buzz-sw.js", { scope: "/" });
    const registration = await navigator.serviceWorker.ready;
    if (navigator.serviceWorker.controller) return;
    const controlled = new Promise<void>((resolve) => {
      navigator.serviceWorker.addEventListener(
        "controllerchange",
        () => resolve(),
        { once: true },
      );
    });
    registration.active?.postMessage({ type: "buzz-claim" });
    await controlled;
  } catch {
    // Private browsing in some engines refuses service workers.
  }
}

/** Registers the media worker and waits until it controls this page, so the
 * first images load. Without one the app still runs; media does not. A browser
 * may also leave a registration pending forever, so the wait is bounded. */
export async function startMedia(vault: Vault): Promise<void> {
  if (!("serviceWorker" in navigator)) return;
  answerWorker(vault);
  await Promise.race([
    takeControl(),
    new Promise((resolve) => setTimeout(resolve, START_MS)),
  ]);
}
