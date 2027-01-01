import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import { TASK_TYPE } from "./types";

/**
 * NIP-AR's standard `d` for the one task of a thread: UUIDv8 of the first 16
 * bytes of SHA-256("nip-ar-artifact\0" + h + "\0" + type + "\0" + key).
 */
export function derivedTaskId(channelId: string, threadRootId: string): string {
  const key = `nip-ar-artifact\0${channelId}\0${TASK_TYPE}\0${threadRootId}`;
  const bytes = sha256(utf8ToBytes(key)).slice(0, 16);
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x80;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = bytesToHex(bytes);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
