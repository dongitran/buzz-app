/** Base64 of a JSON value's UTF-8 bytes, for `Authorization: Nostr …`. */
export function base64Json(value: unknown): string {
  let binary = "";
  for (const byte of new TextEncoder().encode(JSON.stringify(value)))
    binary += String.fromCharCode(byte);
  return btoa(binary);
}
