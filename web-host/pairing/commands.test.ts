/** The phone here does the NIP-AB calculations with node:crypto, apart from the
 * code under test, so both sides have to agree with the specification. */
import { createECDH, hkdfSync } from "node:crypto";
import {
  type Event,
  finalizeEvent,
  generateSecretKey,
  getPublicKey,
  nip44,
} from "nostr-tools";
import { describe, expect, it, vi } from "vitest";
import type { KeyRecords, SealedKey } from "../identity/records";
import { createVault } from "../identity/vault";
import { pairingCommands } from "./commands";
import type { Socket } from "./relay";

const derive = (key: Buffer, salt: Buffer | string, info: string) =>
  Buffer.from(hkdfSync("sha256", key, salt, info, 32));

/** The scanning device. */
class Phone {
  readonly key = generateSecretKey();
  readonly publicKey = getPublicKey(this.key);
  received: Record<string, unknown>[] = [];
  code = "";
  #source = "";
  #secret = Buffer.alloc(0);
  #transcript = "";

  scan(uri: string): Event {
    const url = new URL(uri);
    this.#source = url.hostname;
    this.#secret = Buffer.from(url.searchParams.get("secret") ?? "", "hex");
    const ecdh = createECDH("secp256k1");
    ecdh.setPrivateKey(Buffer.from(this.key));
    const shared = ecdh.computeSecret(Buffer.from(`02${this.#source}`, "hex"));
    const sas = derive(shared, this.#secret, "nostr-pair-sas-v1");
    this.code = String(sas.readUInt32BE(0) % 1_000_000).padStart(6, "0");
    const session = derive(this.#secret, "", "nostr-pair-session-id");
    const parts = [
      session,
      Buffer.from(this.#source, "hex"),
      Buffer.from(this.publicKey, "hex"),
      sas,
    ];
    this.#transcript = derive(
      Buffer.concat(parts),
      this.#secret,
      "nostr-pair-transcript-v1",
    ).toString("hex");
    return this.message({
      type: "offer",
      session_id: session.toString("hex"),
      version: 1,
    });
  }

  message(body: Record<string, unknown>): Event {
    const conversation = nip44.v2.utils.getConversationKey(
      this.key,
      this.#source,
    );
    return finalizeEvent(
      {
        kind: 24134,
        created_at: Math.floor(Date.now() / 1000),
        tags: [["p", this.#source]],
        content: nip44.v2.encrypt(JSON.stringify(body), conversation),
      },
      this.key,
    );
  }

  read(event: Event): void {
    const conversation = nip44.v2.utils.getConversationKey(
      this.key,
      event.pubkey,
    );
    this.received.push(
      JSON.parse(nip44.v2.decrypt(event.content, conversation)),
    );
  }

  proofMatches(): boolean {
    return this.received.some(
      (message) => message.transcript_hash === this.#transcript,
    );
  }
}

/** A pairing relay that hands what the desktop publishes to the phone. */
class Relay implements Socket {
  onopen: WebSocket["onopen"] = null;
  onmessage: WebSocket["onmessage"] = null;
  onclose: WebSocket["onclose"] = null;
  closed = false;

  constructor(
    private readonly phone: Phone,
    private readonly refuse = false,
  ) {
    queueMicrotask(() => {
      this.onopen?.call(this as unknown as WebSocket, new globalThis.Event(""));
      if (refuse) this.deliver("AUTH", "challenge");
    });
  }

  send(data: string): void {
    const [type, value] = JSON.parse(data);
    if (type === "REQ" && !this.refuse) this.deliver("EOSE", "pair");
    if (type === "AUTH") this.deliver("OK", value.id, false, "restricted: no");
    if (type !== "EVENT") return;
    this.phone.read(value);
    this.deliver("OK", value.id, true, "");
  }

  deliver(...frame: unknown[]): void {
    const event = new MessageEvent("message", { data: JSON.stringify(frame) });
    queueMicrotask(() =>
      this.onmessage?.call(this as unknown as WebSocket, event),
    );
  }

  close(): void {
    this.closed = true;
  }
}

function records(): KeyRecords {
  let held: SealedKey | undefined;
  return {
    get: async () => held,
    add: async (record) => {
      held = record;
    },
    remove: async () => {
      held = undefined;
    },
  };
}

async function attempt(refuse = false) {
  const vault = createVault(records());
  const viewer = await vault.create();
  const phone = new Phone();
  let relay: Relay | undefined;
  const commands = pairingCommands(vault, {
    socket: () => {
      relay = new Relay(phone, refuse);
      return relay;
    },
    info: async () => ({}),
    qr: async (uri) => `<svg>${uri}</svg>`,
  });
  const id = crypto.randomUUID();
  const call = (name: string) => commands[name]?.({ id }, {});
  const status = () =>
    call("pairing_status") as { phase: string; uri: string; code: string };
  const reaches = (phase: string) =>
    vi.waitFor(() => expect(status().phase).toBe(phase));
  commands.pairing_start?.(
    { id, viewer, community: "https://community.example.org" },
    {},
  );
  const scan = async () => {
    await reaches("qr");
    relay?.deliver("EVENT", "pair", phone.scan(status().uri));
    await reaches("code");
  };
  const reply = (body: Record<string, unknown>) =>
    relay?.deliver("EVENT", "pair", phone.message(body));
  return { vault, viewer, phone, call, status, reaches, scan, reply };
}

const sent = (phone: Phone) => phone.received.map((message) => message.type);

describe("pairing a phone from the browser", () => {
  it("gives the account to the phone that shows the same digits", async () => {
    const pairing = await attempt();
    await pairing.scan();
    expect(pairing.status().code).toBe(pairing.phone.code);
    expect(pairing.phone.received).toEqual([]);

    pairing.call("pairing_confirm");
    await vi.waitFor(() =>
      expect(sent(pairing.phone)).toEqual(["sas-confirm", "payload"]),
    );
    expect(pairing.phone.proofMatches()).toBe(true);
    const payload = JSON.parse(String(pairing.phone.received[1]?.payload));
    expect(payload).toEqual({
      relayUrl: "https://community.example.org",
      pubkey: pairing.viewer,
      nsec: await pairing.vault.export(),
    });

    pairing.reply({ type: "complete", success: true });
    await pairing.reaches("complete");
  });

  it("sends no account when the digits are denied", async () => {
    const pairing = await attempt();
    await pairing.scan();
    pairing.call("pairing_deny");
    await pairing.reaches("error");
    expect(sent(pairing.phone)).toEqual(["abort"]);
  });

  it("can't call an account back once it has left", async () => {
    const pairing = await attempt();
    await pairing.scan();
    pairing.call("pairing_confirm");
    await vi.waitFor(() => expect(pairing.phone.received).toHaveLength(2));
    await expect(pairing.call("pairing_cancel")).resolves.toEqual({
      phase: "uncertain",
    });
    expect(sent(pairing.phone)).not.toContain("abort");
  });

  it("says so when the community turns the pairing key away", async () => {
    const pairing = await attempt(true);
    await pairing.reaches("error");
    expect(pairing.status()).toMatchObject({
      message: "This community didn’t accept the pairing connection.",
    });
  });
});
