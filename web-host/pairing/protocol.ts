/** The source side of NIP-AB, ported from crates/pairing, which the desktop
 * uses. This device shows the QR code and sends the account to the phone.
 * https://github.com/block/buzz/blob/main/docs/nips/NIP-AB.md */
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import {
  bytesToHex,
  concatBytes,
  hexToBytes,
  utf8ToBytes,
} from "@noble/hashes/utils.js";
import {
  type Event,
  type EventTemplate,
  finalizeEvent,
  generateSecretKey,
  getPublicKey,
  nip44,
  verifyEvent,
} from "nostr-tools";
import { record } from "../ipc/args";

export const PAIRING_KIND = 24134;
const LIFETIME_MS = 120_000;
const PHONE_CANCELLED =
  "Pairing was cancelled on your phone. Try again when you’re ready.";
const PHONE_REFUSED =
  "Your phone couldn’t save the account. Try pairing again.";

const derive = (ikm: Uint8Array, salt: Uint8Array, info: string) =>
  hkdf(sha256, ikm, salt, utf8ToBytes(info), 32);

export const sessionId = (secret: Uint8Array): Uint8Array =>
  derive(secret, new Uint8Array(0), "nostr-pair-session-id");

/** The bare x-coordinate of the shared point. NIP-44 would hash it. */
export const sharedX = (key: Uint8Array, publicKey: string): Uint8Array =>
  secp256k1.getSharedSecret(key, hexToBytes(`02${publicKey}`)).slice(1, 33);

/** The six digits both devices get only if nobody sits between them. */
export function comparisonCode(shared: Uint8Array, secret: Uint8Array) {
  const input = derive(shared, secret, "nostr-pair-sas-v1");
  const value = new DataView(input.buffer, input.byteOffset).getUint32(0);
  return { input, code: String(value % 1_000_000).padStart(6, "0") };
}

/** Binds the confirmation to these two devices and this QR code. */
export function transcriptHash(
  secret: Uint8Array,
  source: string,
  target: string,
  input: Uint8Array,
): string {
  const transcript = concatBytes(
    sessionId(secret),
    hexToBytes(source),
    hexToBytes(target),
    input,
  );
  return bytesToHex(derive(transcript, secret, "nostr-pair-transcript-v1"));
}

/** The text inside the QR code. It holds no account key. */
export const pairingUri = (
  source: string,
  secret: Uint8Array,
  relay: string,
): string =>
  `nostrpair://${source}?secret=${bytesToHex(secret)}&relay=${encodeURIComponent(relay)}&v=1`;

export type Step = Readonly<{
  events: Event[];
  code?: string;
  complete?: boolean;
  /** Why the exchange is over, for the person. */
  refused?: string;
}>;

type State = "waiting" | "confirming" | "payload" | "done";

const nothing: Step = { events: [] };

/** One pairing attempt under a throwaway key. */
export class Source {
  readonly #key = generateSecretKey();
  readonly #secret = crypto.getRandomValues(new Uint8Array(32));
  readonly #seen = new Set<string>();
  #state: State = "waiting";
  #peer: string | undefined;
  #input: Uint8Array | undefined;
  #expires = performance.now() + LIFETIME_MS;
  readonly publicKey = getPublicKey(this.#key);
  readonly uri: string;

  constructor(relay: string) {
    this.uri = pairingUri(this.publicKey, this.#secret, relay);
  }

  sign(template: EventTemplate): Event {
    return finalizeEvent(template, this.#key);
  }

  /** Counts the two minutes from when the code is shown. */
  startLifetime(): number {
    this.#expires = performance.now() + LIFETIME_MS;
    return this.#expires;
  }

  receive(event: Event): Step {
    if (this.#state === "done" || performance.now() >= this.#expires)
      return nothing;
    const message = this.#open(event);
    if (!message) return nothing;
    if (this.#state !== "waiting") return this.#answered(event, message);
    return message.type === "offer" ? this.#offered(event, message) : nothing;
  }

  /** The person compared the digits: the proof, then the account. */
  confirm(payload: string): Event[] {
    if (this.#state !== "confirming" || !this.#peer || !this.#input)
      throw new Error("This confirmation has expired. Try pairing again.");
    const proof = transcriptHash(
      this.#secret,
      this.publicKey,
      this.#peer,
      this.#input,
    );
    const events = [
      this.#send({ type: "sas-confirm", transcript_hash: proof }),
      this.#send({ type: "payload", payload_type: "custom", payload }),
    ];
    this.#state = "payload";
    return events;
  }

  /** Tells a phone that has answered that this attempt is over. */
  abort(): Event | undefined {
    if (this.#state === "done" || !this.#peer) return;
    const event = this.#send({ type: "abort", reason: "user_denied" });
    this.#state = "done";
    return event;
  }

  #send(message: Record<string, unknown>): Event {
    if (!this.#peer) throw new Error("No phone has answered yet");
    const conversation = nip44.v2.utils.getConversationKey(
      this.#key,
      this.#peer,
    );
    // NIP-AB asks for up to 30 s of jitter, against traffic matching.
    const [jitter = 0] = crypto.getRandomValues(new Uint8Array(1));
    return this.sign({
      kind: PAIRING_KIND,
      created_at: Math.floor(Date.now() / 1000) - (jitter % 31),
      tags: [["p", this.#peer]],
      content: nip44.v2.encrypt(JSON.stringify(message), conversation),
    });
  }

  /** The message inside a valid event for this key, from the locked peer. */
  #open(event: Event): Record<string, unknown> | undefined {
    const ours = event.tags.some(
      ([name, value]) => name === "p" && value === this.publicKey,
    );
    if (event.kind !== PAIRING_KIND || !ours || this.#seen.has(event.id))
      return;
    if (this.#peer && event.pubkey !== this.#peer) return;
    if (event.content.length < 132 || event.content.length > 87_472) return;
    try {
      if (!verifyEvent(event)) return;
      const conversation = nip44.v2.utils.getConversationKey(
        this.#key,
        event.pubkey,
      );
      const text = nip44.v2.decrypt(event.content, conversation);
      return record(JSON.parse(text));
    } catch {
      // Anyone can write to this key; what can't be read is not for us.
      return;
    }
  }

  #offered(event: Event, message: Record<string, unknown>): Step {
    const expected = bytesToHex(sessionId(this.#secret));
    const version = message.version ?? 1;
    if (message.session_id !== expected || version !== 1) return nothing;
    this.#peer = event.pubkey;
    const shared = sharedX(this.#key, this.#peer);
    const comparison = comparisonCode(shared, this.#secret);
    this.#input = comparison.input;
    this.#state = "confirming";
    this.#seen.add(event.id);
    return { events: [], code: comparison.code };
  }

  #answered(event: Event, message: Record<string, unknown>): Step {
    const aborted = message.type === "abort";
    const completed = this.#state === "payload" && message.type === "complete";
    if (!aborted && !completed) return nothing;
    this.#state = "done";
    this.#seen.add(event.id);
    if (aborted) return { events: [], refused: PHONE_CANCELLED };
    return message.success === true
      ? { events: [], complete: true }
      : { events: [], refused: PHONE_REFUSED };
  }
}
