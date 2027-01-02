/** The two questions to the service of calls, which the web host asks with the
 * person's key (web only, see web-host/voice/). */
import { invoke } from "@tauri-apps/api/core";
import type { Place } from "../../../features/agent-calls/contracts";

export type Agent = Readonly<{ pubkey: string; name: string }>;
export type Places = Readonly<{
  places: readonly Place[];
  minutes_left: number;
}>;
/** What lets this page into the room of a call. */
export type Ticket = Readonly<{
  call: string;
  identity: string;
  started: number;
  url: string;
  token: string;
  /** Until when the ticket opens the door, by the clock of the service. */
  deadline: number;
  agent: Agent;
}>;
export type Answer =
  | Readonly<{ ok: true } & Ticket>
  | Readonly<{ ok: false; error: string }>;

/** Null: this page has no such service. */
export const askPlaces = (): Promise<Places | null> =>
  invoke<Places | null>("agent_call_places");

/** `agent` says whom, and only where the channel has several. */
export const askTicket = (
  relay: string,
  channel: string,
  agent?: string,
): Promise<Answer> =>
  invoke<Answer>("agent_call_join", {
    relay,
    channel,
    ...(agent && { agent }),
  });
