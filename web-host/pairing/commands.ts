/** `pairing_*`: what src-tauri/src/pairing/mod.rs does, in the browser. */
import { type Event, nip19 } from "nostr-tools";
import type { PairingStatus } from "../../src/features/pairing/client";
import type { Vault } from "../identity/vault";
import { text } from "../ipc/args";
import type { Commands } from "../ipc/types";
import { iconData, renderQr } from "../platform/qr";
import { communityOrigin } from "../relay/community";
import { relayInfo } from "../relay/info";
import { Source, type Step } from "./protocol";
import {
  Channel,
  CLOSED_EARLY,
  createInbox,
  eventFrom,
  type Inbox,
  listen,
  pairingRelay,
  type Signal,
  type Socket,
} from "./relay";

const SETUP_MS = 35_000;
// The relay sidecar closes connections after 120 s; expiry must win.
const CONNECTION_MS = 115_000;
const CANCEL_MS = 3_000;
const UNAVAILABLE = "This comparison is no longer available.";

export type PairingDeps = Readonly<{
  socket(url: string): Socket;
  info(origin: string): Promise<Readonly<Record<string, unknown>>>;
  qr(uri: string): Promise<string>;
}>;
const browser: PairingDeps = {
  socket: (url) => new WebSocket(url),
  info: relayInfo,
  qr: async (uri) => renderQr(uri, "light", await iconData()),
};

/** A refusal: the account did not leave, so nothing is left in doubt. */
class Refused extends Error {}

type Attempt = {
  id: string;
  abort: AbortController;
  inbox: Inbox<Signal>;
  status: PairingStatus;
  payloadSent: boolean;
  deciding: boolean;
  finished: Promise<void>;
};
type Request = Readonly<{ viewer: string; origin: string }>;
type Link = Readonly<{
  socket: Socket;
  channel: Channel;
  source: Source;
  payload: string;
}>;

async function payloadFor(
  vault: Vault,
  { viewer, origin }: Request,
): Promise<string> {
  const identity = await vault.identity();
  if (identity.viewer !== viewer)
    throw new Refused("The active account changed. Reopen Pair mobile.");
  const nsec = nip19.nsecEncode(identity.secret);
  return JSON.stringify({ relayUrl: origin, pubkey: viewer, nsec });
}

/** Publishes what a step produced. True when the phone has the account. */
function apply(attempt: Attempt, link: Link, step: Step): boolean {
  for (const event of step.events) link.channel.publish(event);
  if (step.refused) throw new Refused(step.refused);
  if (step.code) attempt.status = { phase: "code", code: step.code };
  return step.complete === true;
}

/** True when the signal completed the pairing. */
function advance(attempt: Attempt, link: Link, signal: Signal): boolean {
  if (signal === "closed") throw new Error(CLOSED_EARLY);
  if (signal === "open") return false;
  if (signal === "deny") {
    tellPhone(link);
    throw new Refused("Pairing was canceled.");
  }
  if (signal === "confirm") {
    const events = link.source.confirm(link.payload);
    // From here the phone may have the account even if nothing else arrives.
    attempt.payloadSent = true;
    return apply(attempt, link, { events });
  }
  if (link.channel.handle(signal)) return false;
  const event = eventFrom(signal);
  return event ? apply(attempt, link, link.source.receive(event)) : false;
}

/** Holds the one live attempt. */
class PairingHost {
  #current: Attempt | undefined;

  constructor(
    private readonly vault: Vault,
    private readonly deps: PairingDeps,
  ) {}

  start(args: unknown): null {
    const id = text(args, "id");
    const viewer = text(args, "viewer");
    if (!/^[0-9a-f-]{36}$/i.test(id))
      throw new Error("Unsupported pairing request.");
    if (!/^[0-9a-f]{64}$/i.test(viewer))
      throw new Error("Choose your Buzz account before pairing.");
    const origin = communityOrigin(args);
    this.#current?.abort.abort();
    const attempt = newAttempt(id);
    this.#current = attempt;
    attempt.finished = this.#run(attempt, { viewer, origin });
    return null;
  }

  status(args: unknown): PairingStatus {
    const current = this.#current;
    return current?.id === text(args, "id")
      ? current.status
      : { phase: "cancelled" };
  }

  async cancel(args: unknown): Promise<PairingStatus> {
    const attempt = this.#current;
    if (!attempt || attempt.id !== text(args, "id"))
      return { phase: "cancelled" };
    attempt.abort.abort();
    let outcome: PairingStatus = { phase: "cancelled" };
    // After the account was sent, later reads must not report it unsent.
    if (!attempt.payloadSent) this.#current = undefined;
    else {
      const { phase } = attempt.status;
      if (!["complete", "uncertain", "error"].includes(phase))
        attempt.status = { phase: "uncertain" };
      outcome = attempt.status;
    }
    await within(attempt.finished, CANCEL_MS);
    return outcome;
  }

  decide(args: unknown, decision: "confirm" | "deny"): null {
    const attempt = this.#current;
    if (attempt?.id !== text(args, "id") || attempt.status.phase !== "code")
      throw new Error(UNAVAILABLE);
    if (attempt.deciding)
      throw new Error("A pairing decision is already in progress.");
    attempt.deciding = true;
    if (decision === "confirm") attempt.status = { phase: "transferring" };
    attempt.inbox.push(decision);
    return null;
  }

  /** Opens the socket to the community's pairing relay. */
  async #connect(attempt: Attempt, origin: string, signal: AbortSignal) {
    const relay = pairingRelay(origin, await this.deps.info(origin));
    const source = new Source(relay);
    const socket = this.deps.socket(relay);
    listen(socket, attempt.inbox);
    try {
      if ((await attempt.inbox.take(signal)) !== "open")
        throw new Error(
          "Couldn’t connect for pairing. Check your connection and try again.",
        );
    } catch (error) {
      socket.close();
      throw error;
    }
    return { source, socket, channel: new Channel(socket, source, relay) };
  }

  async #run(attempt: Attempt, request: Request): Promise<void> {
    let link: Link | undefined;
    const setup = AbortSignal.any([
      attempt.abort.signal,
      AbortSignal.timeout(SETUP_MS),
    ]);
    try {
      const payload = await payloadFor(this.vault, request);
      const started = performance.now();
      link = {
        ...(await this.#connect(attempt, request.origin, setup)),
        payload,
      };
      link.channel.subscribe();
      const offers = await link.channel.ready(attempt.inbox, setup);
      const svg = await this.deps.qr(link.source.uri);
      const lifetime = link.source.startLifetime();
      attempt.status = { phase: "qr", svg, uri: link.source.uri };
      const deadline = Math.min(lifetime, started + CONNECTION_MS);
      await exchange(attempt, link, offers, deadline);
      attempt.status = { phase: "complete" };
    } catch (error) {
      settle(attempt, error);
    } finally {
      farewell(attempt, link);
    }
  }
}

/** Answers the phone until it has the account, or the attempt ends. */
async function exchange(
  attempt: Attempt,
  link: Link,
  offers: readonly Event[],
  deadline: number,
): Promise<void> {
  const remaining = Math.max(0, Math.round(deadline - performance.now()));
  const signal = AbortSignal.any([
    attempt.abort.signal,
    AbortSignal.timeout(remaining),
  ]);
  for (const event of offers)
    if (apply(attempt, link, link.source.receive(event))) return;
  while (!advance(attempt, link, await attempt.inbox.take(signal)));
}

function newAttempt(id: string): Attempt {
  return {
    id,
    abort: new AbortController(),
    inbox: createInbox<Signal>(),
    status: { phase: "connecting" },
    payloadSent: false,
    deciding: false,
    finished: Promise.resolve(),
  };
}

export function pairingCommands(
  vault: Vault,
  deps: PairingDeps = browser,
): Commands {
  const host = new PairingHost(vault, deps);
  return {
    pairing_account: async () => (await vault.identity()).viewer,
    pairing_start: (args) => host.start(args),
    pairing_status: (args) => host.status(args),
    pairing_cancel: (args) => host.cancel(args),
    pairing_confirm: (args) => host.decide(args, "confirm"),
    pairing_deny: (args) => host.decide(args, "deny"),
  };
}

/** How a failed attempt reads. A cancelled one already has its outcome. */
function settle(attempt: Attempt, error: unknown): void {
  if (attempt.abort.signal.aborted) return;
  const shown = attempt.status.phase !== "connecting";
  const timedOut =
    error instanceof DOMException && error.name === "TimeoutError";
  const refused = error instanceof Refused;
  if (attempt.payloadSent && !refused) attempt.status = { phase: "uncertain" };
  else if (timedOut && shown) attempt.status = { phase: "expired" };
  else
    attempt.status = {
      phase: "error",
      message: timedOut
        ? "Pairing setup timed out. Check your connection and try again."
        : error instanceof Error
          ? error.message
          : "Pairing stopped unexpectedly. Create a new code and try again.",
    };
}

function tellPhone(link: Link): void {
  try {
    const event = link.source.abort();
    if (event) link.channel.publish(event);
  } catch {
    // The connection is already gone.
  }
}

/** A cancelled attempt tells a waiting phone, unless the account is already on
 * its way: an abort would interrupt the import. */
function farewell(attempt: Attempt, link: Link | undefined): void {
  if (!link) return;
  if (attempt.abort.signal.aborted && !attempt.payloadSent) tellPhone(link);
  link.socket.close();
}

async function within(work: Promise<void>, limit: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () =>
        reject(
          new Error(
            "Couldn’t cancel pairing. Close this window before trying again.",
          ),
        ),
      limit,
    );
  });
  await Promise.race([work, late]).finally(() => clearTimeout(timer));
}
