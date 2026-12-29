/** `node:crypto` for the reused `browser-host` record modules. */
import { hmac } from "@noble/hashes/hmac.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";

export const randomUUID = (): string => crypto.randomUUID();

export function createHmac(algorithm: "sha256", key: Uint8Array) {
  if (algorithm !== "sha256") throw new Error("Only SHA-256 is supported");
  const state = hmac.create(sha256, key);
  const api = {
    update(data: string) {
      state.update(utf8ToBytes(data));
      return api;
    },
    digest(encoding: "hex"): string {
      if (encoding !== "hex") throw new Error("Only hex is supported");
      return bytesToHex(state.digest());
    },
  };
  return api;
}
