/** The two `Buffer` calls the reused `browser-host` record modules make. */
const encoder = new TextEncoder();

export const Buffer = {
  byteLength: (value: string): number => encoder.encode(value).length,
  from(data: string, encoding: "base64"): Uint8Array {
    if (encoding !== "base64") throw new Error("Only base64 is supported");
    return Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
  },
};
