/** The pairing connection, as src-tauri/src/pairing/relay.rs opens it: find
 * the community's pairing relay, sign in as the throwaway key, subscribe. */
import { type Event, validateEvent } from "nostr-tools";
import { PAIRING_KIND, type Source } from "./protocol";

const BUFFERED_OFFERS = 32;
export const CLOSED_EARLY = "The pairing connection closed. Try again.";

export function pairingRelay(
  origin: string,
  info: Readonly<Record<string, unknown>>,
): string {
  const advertised = info.pairing_relay_url;
  if (advertised !== undefined) {
    const url = typeof advertised === "string" ? URL.parse(advertised) : null;
    if (url?.protocol !== "wss:" || url.username || url.password || url.hash)
      throw new Error("The community returned an unsupported pairing address.");
    return url.href;
  }
  const url = new URL(origin);
  url.protocol = "wss:";
  const nips = info.supported_nips;
  if (Array.isArray(nips) && nips.includes(43)) url.pathname = "/pair";
  return url.href;
}

export type Inbox<T> = Readonly<{
  push(item: T): void;
  take(signal: AbortSignal): Promise<T>;
}>;

/** Items in arrival order; a take ends early when the signal does. */
export function createInbox<T>(): Inbox<T> {
  const items: T[] = [];
  let wake = () => {};
  return {
    push(item) {
      items.push(item);
      wake();
    },
    async take(signal) {
      for (;;) {
        signal.throwIfAborted();
        const item = items.shift();
        if (item !== undefined) return item;
        await new Promise<void>((resolve, reject) => {
          const abort = () => reject(signal.reason);
          signal.addEventListener("abort", abort, { once: true });
          wake = () => {
            signal.removeEventListener("abort", abort);
            resolve();
          };
        });
      }
    },
  };
}

export type Frame = readonly unknown[];
/** What moves an attempt on: the connection, the relay or the person. */
export type Signal = Frame | "open" | "closed" | "confirm" | "deny";
export type Socket = Pick<
  WebSocket,
  "send" | "close" | "onopen" | "onmessage" | "onclose"
>;

function frame(data: unknown): Frame | undefined {
  try {
    const value: unknown = JSON.parse(String(data));
    return Array.isArray(value) ? value : undefined;
  } catch {
    return;
  }
}

/** The event a subscription frame carries, when it is shaped like one. The
 * protocol still checks its id and signature. */
export function eventFrom(value: Frame): Event | undefined {
  const [type, subscription, event] = value;
  if (type !== "EVENT" || subscription !== "pair") return;
  return validateEvent(event) ? (event as Event) : undefined;
}

/** Puts what the socket says in the inbox. */
export function listen(socket: Socket, inbox: Inbox<Signal>): void {
  socket.onopen = () => inbox.push("open");
  socket.onmessage = ({ data }) => {
    const value = frame(data);
    if (value) inbox.push(value);
  };
  socket.onclose = () => inbox.push("closed");
}

/** Authentication stays live after EOSE: some relays challenge the first
 * publication. */
export class Channel {
  readonly #unacknowledged = new Map<string, Event>();
  #authentication: string | undefined;
  #challenges = 0;

  constructor(
    private readonly socket: Socket,
    private readonly source: Source,
    private readonly relay: string,
  ) {}

  subscribe(): void {
    const filter = { kinds: [PAIRING_KIND], "#p": [this.source.publicKey] };
    this.#write("REQ", "pair", filter);
  }

  publish(event: Event): void {
    this.#unacknowledged.set(event.id, event);
    this.#write("EVENT", event);
  }

  /** True when the frame belonged to the connection itself. */
  handle(value: Frame): boolean {
    const [type, first, second] = value;
    if (type === "AUTH") this.#challenge(first);
    else if (type === "OK") this.#acknowledged(value);
    else if (type === "CLOSED" && first === "pair") {
      if (!String(second).startsWith("auth-required:"))
        throw new Error("The community closed pairing. Try again.");
    } else return false;
    return true;
  }

  /** Waits for the subscription, keeping offers that arrive first. */
  async ready(inbox: Inbox<Signal>, signal: AbortSignal): Promise<Event[]> {
    const offers: Event[] = [];
    for (;;) {
      const value = await inbox.take(signal);
      if (value === "closed") throw new Error(CLOSED_EARLY);
      if (typeof value === "string" || this.handle(value)) continue;
      if (value[0] === "EOSE" && value[1] === "pair") return offers;
      const offer = eventFrom(value);
      if (!offer) continue;
      if (offers.length >= BUFFERED_OFFERS)
        throw new Error("Too much pairing traffic. Try again.");
      offers.push(offer);
    }
  }

  #write(...value: unknown[]): void {
    this.socket.send(JSON.stringify(value));
  }

  #challenge(value: unknown): void {
    if (++this.#challenges > 3)
      throw new Error("The relay repeated its account challenge. Try again.");
    if (typeof value !== "string")
      throw new Error("Couldn’t authenticate pairing.");
    const event = this.source.sign({
      kind: 22242,
      created_at: Math.floor(Date.now() / 1000),
      tags: [
        ["relay", this.relay],
        ["challenge", value],
      ],
      content: "",
    });
    this.#authentication = event.id;
    this.#write("AUTH", event);
  }

  #acknowledged([, id, accepted, reason]: Frame): void {
    if (this.#authentication && id === this.#authentication) {
      if (accepted !== true)
        throw new Error("This community didn’t accept the pairing connection.");
      this.#authentication = undefined;
      this.subscribe();
      // Replays what still waits for a receipt; the phone drops repeats.
      for (const event of this.#unacknowledged.values())
        this.#write("EVENT", event);
    } else if (typeof id === "string" && this.#unacknowledged.has(id)) {
      if (accepted === true) this.#unacknowledged.delete(id);
      else if (!String(reason).startsWith("auth-required:"))
        throw new Error("The community couldn’t deliver pairing. Try again.");
    }
  }
}
