/** Calls with an agent, served beside the page at `__buzz-voice/v1/` (see
 * "Calls with an agent" in `web-host/README.md`). Most deployments have no such
 * service, and then these addresses answer anything, often the page itself:
 * only a well-formed answer counts. */
import { z } from "zod";
import type { Place } from "../../src/features/agent-calls/contracts";
import type { Vault } from "../identity/vault";
import { INVALID_REQUEST, optionalText, text } from "../ipc/args";
import type { Commands } from "../ipc/types";
import { httpAuthorization } from "../relay/auth";

const BASE = "__buzz-voice/v1/";
/** A call starts when the room exists and the agent is in it, which can take a
 * few seconds; a service that takes longer than this is not answering. */
const WAIT_MS = 10_000;

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const KEY = /^[0-9a-f]{64}$/;
const seconds = z.number().int().nonnegative();
const pubkey = z.string().regex(KEY);
const agent = z.object({
  pubkey,
  name: z.string().min(1).max(100),
});
const place: z.ZodType<Place> = z.object({
  relay: z.string().max(300),
  channel: z.string().regex(UUID),
  agent,
  rests_until: seconds.optional(),
  call: z
    .object({ started: seconds, people: z.array(pubkey).max(50) })
    .optional(),
});
const PLACES = z.object({
  places: z.array(place).max(100),
  minutes_left: seconds,
});
const TICKET = z.object({
  call: z.string().regex(UUID),
  room: z.string().min(1).max(200),
  identity: z.string().regex(/^[0-9a-f]{64}:[0-9a-f]{32}$/),
  started: seconds,
  url: z
    .string()
    .max(300)
    .regex(/^wss?:\/\//),
  token: z.string().min(1).max(8192),
  deadline: seconds,
  agent,
  minutes_left: seconds,
});
/** The refusals that the service has words for; anything else is `not_ready`. */
const REFUSAL = z.object({
  error: z.enum([
    "bad_request",
    "bad_signature",
    "not_allowed",
    "notice_needed",
    "no_agent_here",
    "too_large",
    "full",
    "too_many_requests",
    "no_minutes_left",
    "not_ready",
  ]),
});

async function ask(
  secret: Uint8Array,
  method: "GET" | "POST",
  path: string,
  body?: string,
): Promise<Response> {
  const url = new URL(import.meta.env.BASE_URL + BASE + path, location.origin)
    .href;
  return fetch(url, {
    method,
    ...(body !== undefined && { body }),
    headers: {
      Authorization: httpAuthorization(secret, url, method, body),
    },
    cache: "no-store",
    // The signature is for this origin and must not follow a redirect.
    redirect: "error",
    signal: AbortSignal.timeout(WAIT_MS),
  });
}

async function placesFor(secret: Uint8Array) {
  try {
    const response = await ask(secret, "GET", "places");
    if (response.status !== 200) return null;
    const answer = PLACES.safeParse(await response.json());
    return answer.success ? answer.data : null;
  } catch {
    // No network, or a page where the service's JSON would be.
    return null;
  }
}

/** What to call: the channel, and which of its agents where it has several. */
type Wanted = Readonly<{ relay: string; channel: string; agent?: string }>;

async function ticketFor(secret: Uint8Array, wanted: Wanted) {
  let response: Response;
  try {
    const body = JSON.stringify(wanted);
    response = await ask(secret, "POST", "join", body);
  } catch (error) {
    const late = error instanceof DOMException && error.name === "TimeoutError";
    return { ok: false as const, error: late ? "not_ready" : "offline" };
  }
  const answer: unknown = await response.json().catch(() => null);
  const ticket = TICKET.safeParse(answer);
  if (response.status === 200 && ticket.success)
    return { ok: true as const, ...ticket.data };
  const refusal = REFUSAL.safeParse(answer);
  return {
    ok: false as const,
    error: refusal.success ? refusal.data.error : "not_ready",
  };
}

export function voiceCommands(vault: Vault): Commands {
  return {
    agent_call_places: async () => placesFor((await vault.identity()).secret),
    agent_call_join: async (args) => {
      const relay = text(args, "relay");
      const channel = text(args, "channel");
      const agent = optionalText(args, "agent");
      if (agent !== undefined && !KEY.test(agent))
        throw new Error(INVALID_REQUEST);
      const wanted = { relay, channel, ...(agent && { agent }) };
      return ticketFor((await vault.identity()).secret, wanted);
    },
  };
}
