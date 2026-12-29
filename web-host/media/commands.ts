/** `media_*`: what the desktop does with relay media beyond showing it. */
import { optionalText, text } from "../ipc/args";
import type { Commands } from "../ipc/types";
import type { Vault } from "../identity/vault";
import { mediaAuthorization } from "./auth";
import { downloadTarget, fallback } from "./url";

/** The uploaded file, or its stored form when the relay has no such variant. */
async function read(vault: Vault, source: string): Promise<Blob> {
  const target = downloadTarget(source);
  if (!target) throw new Error("Not a relay media URL");
  const load = async (url: string) =>
    fetch(url, {
      headers: { authorization: await mediaAuthorization(vault, url) },
      credentials: "omit",
      redirect: "error",
    });
  let response = await load(target);
  const other = response.status === 404 ? fallback(target) : undefined;
  if (other) response = await load(other);
  if (!response.ok) throw new Error("The download did not finish");
  return response.blob();
}

/** Saves through the browser's own downloads. */
function save(blob: Blob, name: string): void {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  // The download holds the URL until it has read it.
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

async function pngOf(blob: Blob): Promise<Blob> {
  if (blob.type === "image/png") return blob;
  const image = await createImageBitmap(blob);
  const canvas = new OffscreenCanvas(image.width, image.height);
  canvas.getContext("2d")?.drawImage(image, 0, 0);
  return canvas.convertToBlob({ type: "image/png" });
}

const fileName = (source: string, name: string | undefined) =>
  name || downloadTarget(source)?.split("/").pop() || "attachment";

export function mediaCommands(vault: Vault): Commands {
  return {
    media_stream_base: () => `${location.origin}/`,
    media_download: async (args) => {
      const source = text(args, "source");
      const blob = await read(vault, source);
      save(blob, fileName(source, optionalText(args, "name")));
    },
    // The browser doesn't say where a download went, so none is "saved".
    media_download_status: () => false,
    media_copy_image: async (args) => {
      // Write starts inside the gesture, with the image to follow.
      const image = read(vault, text(args, "source")).then(pngOf);
      await navigator.clipboard.write([
        new ClipboardItem({ "image/png": image }),
      ]);
    },
    media_lift_subject_supported: () => false,
    media_cache_clear: () => null,
    media_cache_forget: () => null,
    media_cache_usage: () => 0,
  };
}
