/** What `relay_sign` may sign: the kinds `validate_event_at`
 * (src-tauri/src/relay/validation.rs) accepts, with its size limits. Desktop
 * also checks each kind's content; the relay checks it too. */
import { finalizeEvent, type VerifiedEvent } from "nostr-tools";
import { MAX_EVENT_BYTES as CATALOG_EVENT_BYTES } from "../../src/features/agents/catalog-envelope";
import { CANVAS_MAX_EVENT_BYTES } from "../../src/features/channel-templates/canvas-limits";
import { ARTIFACT_MAX_EVENT_BYTES } from "../../src/features/relay/artifact-event-limits";
import { SCHEDULE_MAX_EVENT_BYTES } from "../../src/features/relay/scheduled-sends-protocol";
import { record } from "../ipc/args";
import { socketAddress } from "./community";

export type EventTemplate = {
  kind: number;
  created_at: number;
  tags: string[][];
  content: string;
};

const RELAY_AUTH = 22242;
const LEAVE_REQUEST = 28936;
const ARTIFACT = 45010;
const SCHEDULE_INSTRUCTION = 30360;
const ARTIFACT_CONTENT_BYTES = 256 * 1024;
const DEFAULT_EVENT_BYTES = 64 * 1024;

const SIGNABLE = new Set([
  0,
  5,
  7,
  9,
  1984,
  9000,
  9001,
  9007,
  9030,
  9031,
  9032,
  9034,
  20001,
  20002,
  20003,
  RELAY_AUTH,
  LEAVE_REQUEST,
  30030,
  30175,
  30177,
  30178,
  30315,
  SCHEDULE_INSTRUCTION,
  30620,
  40003,
  40010,
  40011,
  40100,
  42000,
  ARTIFACT,
  46020,
  48103,
]);
const LARGE = new Map([
  [30175, CATALOG_EVENT_BYTES],
  [30178, CATALOG_EVENT_BYTES],
  [40100, CANVAS_MAX_EVENT_BYTES],
  [ARTIFACT, ARTIFACT_MAX_EVENT_BYTES],
  [SCHEDULE_INSTRUCTION, SCHEDULE_MAX_EVENT_BYTES],
]);
const byteLength = (value: unknown) =>
  new TextEncoder().encode(JSON.stringify(value)).length;

const strings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

export function eventTemplate(value: unknown): EventTemplate {
  const { kind, created_at, tags, content, ...rest } = record(value);
  if (
    Object.keys(rest).length ||
    typeof kind !== "number" ||
    !Number.isInteger(kind) ||
    typeof created_at !== "number" ||
    !Number.isSafeInteger(created_at) ||
    created_at < 0 ||
    typeof content !== "string" ||
    !Array.isArray(tags) ||
    !tags.every(strings)
  )
    throw new Error("Invalid event");
  return { kind, created_at, tags, content };
}

function checkRelayAuth(origin: string, event: EventTemplate): void {
  const named = (name: string) =>
    event.tags.filter((tag) => tag[0] === name && tag.length === 2);
  const [relay] = named("relay");
  const [challenge] = named("challenge");
  if (
    event.content !== "" ||
    event.tags.length !== 2 ||
    !relay?.[1] ||
    URL.parse(relay[1])?.href !== `${socketAddress(origin)}/` ||
    !challenge?.[1] ||
    challenge[1].length > 4096
  )
    throw new Error("Relay authentication does not match this community");
}

function checkLeaveRequest(event: EventTemplate): void {
  const [tag] = event.tags;
  if (event.content || event.tags.length !== 1 || tag?.join() !== "-")
    throw new Error("A leave request carries no content or other tags");
}

/** Only the author may delete by coordinate, but for owned workflows. */
function checkDeletion(event: EventTemplate, viewer: string): void {
  const coordinate = event.tags.find((tag) => tag[0] === "a")?.[1];
  if (
    coordinate &&
    !coordinate.startsWith("30620:") &&
    coordinate.split(":")[1] !== viewer
  )
    throw new Error("Only the author can delete this event");
}

export function signTemplate(
  origin: string,
  event: EventTemplate,
  secret: Uint8Array,
  viewer: string,
): VerifiedEvent {
  if (!SIGNABLE.has(event.kind))
    throw new Error("This event is not supported by the relay connection");
  if (event.kind === RELAY_AUTH) checkRelayAuth(origin, event);
  if (event.kind === LEAVE_REQUEST) checkLeaveRequest(event);
  if (event.kind === 5) checkDeletion(event, viewer);
  const limit = LARGE.get(event.kind) ?? DEFAULT_EVENT_BYTES;
  const commitment = [
    0,
    viewer,
    event.created_at,
    event.kind,
    event.tags,
    event.content,
  ];
  const oversized =
    byteLength(commitment) > limit ||
    (event.kind === ARTIFACT &&
      new TextEncoder().encode(event.content).length > ARTIFACT_CONTENT_BYTES);
  if (oversized) throw new Error("Relay event is too large");
  const signed = finalizeEvent({ ...event }, secret);
  // The relay limits the whole event, id and signature included.
  if (LARGE.has(event.kind) && byteLength(signed) > limit)
    throw new Error("Relay event is too large");
  return signed;
}
