/** The person's one key. It is saved encrypted and held in memory for this
 * page; only an explicit export hands it back to the interface.
 *
 * This keeps the key off disk in the clear and away from other origins. It
 * cannot keep it from a script running in this page, so the web app loads no
 * third-party code (see the content security policy). */
import { generateSecretKey, getPublicKey, nip19 } from "nostr-tools";
import { MALFORMED_IDENTITY } from "../../src/features/identity/service";
import { browserRecords, type KeyRecords, type SealedKey } from "./records";

export const ALREADY_SAVED =
  "An identity is already saved; nothing was overwritten";
export const NO_IDENTITY = "Set up your identity first";
const INVALID_KEY = "Enter a valid nsec private key";

function parse(nsec: string): Uint8Array {
  const value = nsec.trim();
  if (value.length !== 63 || !/^(nsec1|NSEC1)/.test(value))
    throw new Error(INVALID_KEY);
  try {
    const decoded = nip19.decode(value.toLowerCase());
    if (decoded.type !== "nsec") throw new Error(INVALID_KEY);
    // Rejects a scalar outside the curve order.
    getPublicKey(decoded.data);
    return decoded.data;
  } catch {
    throw new Error(INVALID_KEY);
  }
}

async function seal(secret: Uint8Array): Promise<SealedKey> {
  const wrap = await crypto.subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    wrap,
    new Uint8Array(secret),
  );
  return { wrap, iv, data };
}

async function unseal(record: SealedKey): Promise<Uint8Array> {
  try {
    const secret = new Uint8Array(
      await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: record.iv },
        record.wrap,
        record.data,
      ),
    );
    getPublicKey(secret);
    return secret;
  } catch {
    throw new Error(MALFORMED_IDENTITY);
  }
}

export type Identity = Readonly<{ secret: Uint8Array; viewer: string }>;

export function createVault(records: KeyRecords = browserRecords) {
  let held: Identity | undefined;
  const hold = (secret: Uint8Array): Identity => {
    held = { secret, viewer: getPublicKey(secret) };
    return held;
  };
  async function restore(): Promise<Identity | undefined> {
    if (held) return held;
    const record = await records.get();
    return record ? hold(await unseal(record)) : undefined;
  }
  async function save(secret: Uint8Array): Promise<string> {
    if (await restore()) throw new Error(ALREADY_SAVED);
    const record = await seal(secret);
    try {
      await records.add(record);
    } catch {
      // Another tab saved first, or storage refused the write.
      throw new Error(
        (await records.get())
          ? ALREADY_SAVED
          : "Could not save the identity in this browser",
      );
    }
    return hold(secret).viewer;
  }
  return {
    viewer: async (): Promise<string | null> =>
      (await restore())?.viewer ?? null,
    /** The key, for one operation of this host. */
    async identity(): Promise<Identity> {
      const identity = await restore();
      if (!identity) throw new Error(NO_IDENTITY);
      return identity;
    },
    create: (): Promise<string> => save(generateSecretKey()),
    import: async (nsec: string): Promise<string> => save(parse(nsec)),
    async export(): Promise<string> {
      const identity = await restore();
      if (!identity) throw new Error(NO_IDENTITY);
      return nip19.nsecEncode(identity.secret);
    },
    async remove(): Promise<void> {
      await records.remove();
      held?.secret.fill(0);
      held = undefined;
    },
  };
}
export type Vault = ReturnType<typeof createVault>;
