import { generateSecretKey, getPublicKey, nip19 } from "nostr-tools";
import { describe, expect, it } from "vitest";
import type { KeyRecords, SealedKey } from "./records";
import { ALREADY_SAVED, createVault, NO_IDENTITY } from "./vault";

/** The browser's one record, kept in memory. */
function memory(): KeyRecords & { stored(): SealedKey | undefined } {
  let record: SealedKey | undefined;
  return {
    stored: () => record,
    get: async () => record,
    add: async (next) => {
      if (record) throw new Error("exists");
      record = next;
    },
    remove: async () => {
      record = undefined;
    },
  };
}

const secret = generateSecretKey();
const nsec = nip19.nsecEncode(secret);

describe("the person's key on this device", () => {
  it("is stored sealed and comes back after a restart", async () => {
    const records = memory();
    await expect(createVault(records).import(nsec)).resolves.toBe(
      getPublicKey(secret),
    );
    const stored = records.stored();
    expect(stored?.wrap.extractable).toBe(false);
    expect(
      Buffer.from(stored?.data ?? new ArrayBuffer(0)).includes(
        Buffer.from(secret),
      ),
    ).toBe(false);
    await expect(createVault(records).export()).resolves.toBe(nsec);
  });

  it("is never overwritten", async () => {
    const records = memory();
    await createVault(records).create();
    await expect(createVault(records).import(nsec)).rejects.toThrow(
      ALREADY_SAVED,
    );
  });

  it("is gone once removed", async () => {
    const records = memory();
    const vault = createVault(records);
    await vault.import(nsec);
    await vault.remove();
    expect(records.stored()).toBeUndefined();
    await expect(vault.viewer()).resolves.toBeNull();
    await expect(vault.identity()).rejects.toThrow(NO_IDENTITY);
  });

  it.each([
    "",
    "nsec1short",
    nip19.npubEncode(getPublicKey(secret)),
    `${nsec.slice(0, -1)}${nsec.endsWith("q") ? "p" : "q"}`,
  ])("takes nothing but a whole nsec: case %#", async (value) => {
    const records = memory();
    await expect(createVault(records).import(value)).rejects.toThrow(
      "Enter a valid nsec private key",
    );
    expect(records.stored()).toBeUndefined();
  });
});
