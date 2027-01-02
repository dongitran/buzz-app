import type { EventTemplate } from "nostr-tools";
import {
  deliver,
  type Refusal,
} from "../../../features/agents/agent-config-artifacts";
import type { RelayEvent } from "../../../features/relay/events";
import type { RelaySession } from "../../../features/relay/session";
import { readRevisions } from "./reads";

const WRITE_TIMEOUT_MS = 30_000;

export type Written =
  | Readonly<{ status: "written"; event: RelayEvent }>
  /** The head moved, or the identity is taken: read again. */
  | Readonly<{ status: "conflict" }>
  /** Deleted meanwhile (or, for a restore, live again). */
  | Readonly<{ status: "deleted" }>
  | Readonly<{ status: "denied" | "failed"; message: string }>;

const failed = (message: string): Written => ({ status: "failed", message });

function refusedAs(refusal: Refusal, message: string): Written {
  if (refusal === "conflict") return { status: "conflict" };
  if (/deleted artifacts require restore/i.test(message))
    return { status: "deleted" };
  if (refusal === "archived")
    return { status: "denied", message: "This channel is archived." };
  if (refusal === "permission")
    return {
      status: "denied",
      message: "You don't have permission to change tasks here.",
    };
  if (refusal === "rate-limited")
    return failed("The relay is busy. Try again in a moment.");
  if (refusal === "too-large") return failed("This task is too large to save.");
  if (/root must be an existing conversation anchor/i.test(message))
    return failed(
      "The first message of this thread is no longer there. Create the task from the Work page instead.",
    );
  return failed(
    `The relay refused the change: ${message.replace(/^[a-z-]+:\s*/, "")}`,
  );
}

/** A lost answer counts as saved only when the head is the revision signed. */
async function confirm(
  session: RelaySession,
  event: RelayEvent,
  channelId: string,
  id: string,
): Promise<Written> {
  const newest = await readRevisions(session, channelId, id, 1).catch(() => []);
  return newest[0]?.id === event.id
    ? { status: "written", event }
    : failed(
        "Couldn't confirm that the change was saved. Check the task before trying again.",
      );
}

/** Signs and publishes one revision of the task `id`. */
export async function writeRevision(
  session: RelaySession,
  template: EventTemplate,
  channelId: string,
  id: string,
): Promise<Written> {
  const writer = session.configArtifactWriter;
  if (!writer) return failed("This community can't save tasks.");
  const signal = AbortSignal.any([
    session.lifetimeSignal,
    AbortSignal.timeout(WRITE_TIMEOUT_MS),
  ]);
  let event: RelayEvent;
  try {
    event = await writer.sign(template, signal);
  } catch {
    return failed("The task could not be signed. It may be too large.");
  }
  const delivery = await deliver(writer, event, signal);
  if (delivery.status === "accepted") return { status: "written", event };
  if (delivery.status === "uncertain")
    return confirm(session, event, channelId, id);
  return refusedAs(delivery.refusal, delivery.message);
}
