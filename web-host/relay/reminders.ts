/** NIP-ER reminders (kind 30300): self-encrypted only, never a general NIP-44
 * or signing primitive. A port of src-tauri/src/relay/reminders.rs. */
import { finalizeEvent, nip44, type Event } from "nostr-tools";
import type { Identity } from "../identity/vault";
import { record } from "../ipc/args";

const KIND = 30300;
const MAX_PLAINTEXT = 16 * 1024;
const DAY = 86_400;
const INVALID = "Invalid reminder";
const HEX32 = /^[0-9a-f]{32}$/;
const HEX64 = /^[0-9a-f]{64}$/;
const now = () => Math.floor(Date.now() / 1000);

const bytes = (value: string) => new TextEncoder().encode(value).length;
const short = (value: unknown, max: number) =>
  typeof value === "string" && value.length <= max;
const hex = (value: unknown) => typeof value === "string" && HEX64.test(value);

/** The target dialect shared with beta desktop and mobile. */
function validTarget(value: unknown): boolean {
  const target = record(value);
  const channel = target.channelId;
  return (
    Object.keys(target).length === 4 &&
    hex(target.eventId) &&
    hex(target.authorPubkey) &&
    typeof channel === "string" &&
    channel.length > 0 &&
    channel.length <= 256 &&
    short(target.preview, 1024)
  );
}

function validContent(value: unknown, status: string): boolean {
  const content = record(value);
  const known = ["target", "note", "status", "label"];
  const { note, label, target } = content;
  if (Object.keys(content).some((key) => !known.includes(key))) return false;
  if (content.status !== status) return false;
  if (note !== undefined && !short(note, 4096)) return false;
  if (
    label !== undefined &&
    !(typeof label === "string" && /^[a-z0-9-]{1,64}$/.test(label))
  )
    return false;
  if (target !== undefined) return validTarget(target);
  return typeof note === "string" && note.length > 0;
}

function conversation(identity: Identity): Uint8Array {
  return nip44.v2.utils.getConversationKey(identity.secret, identity.viewer);
}

/** An own reminder's content, or undefined: other clients may write records
 * this one can't read, which are skipped, not fatal. */
function decode(event: Event, identity: Identity) {
  try {
    const selectors = event.tags.filter((tag) => tag[0] === "d");
    if (
      event.kind !== KIND ||
      event.pubkey !== identity.viewer ||
      selectors.length !== 1 ||
      event.content.length > 4 * MAX_PLAINTEXT
    )
      return undefined;
    const plaintext = nip44.v2.decrypt(event.content, conversation(identity));
    if (bytes(plaintext) > MAX_PLAINTEXT) return undefined;
    const content = record(JSON.parse(plaintext));
    const { status } = content;
    if (typeof status !== "string" || !validContent(content, status))
      return undefined;
    return { eventId: event.id, content };
  } catch {
    return undefined;
  }
}

export function decodeReminders(events: unknown[], identity: Identity) {
  if (events.length > 256 || bytes(JSON.stringify(events)) > 4 * 1024 * 1024)
    throw new Error("Reminder decode capacity exceeded");
  return events
    .map((event) => decode(event as Event, identity))
    .filter((row) => row !== undefined);
}

function schedule(intent: Record<string, unknown>) {
  const { notBefore, expiration } = intent;
  const unset = (value: unknown) => value === undefined || value === null;
  if (unset(notBefore) && unset(expiration))
    return { tag: undefined, status: "pending" };
  if (Number.isSafeInteger(notBefore) && unset(expiration))
    return { tag: ["not_before", String(notBefore)], status: "pending" };
  const at = expiration as number;
  const lifetime = at - now();
  if (
    !unset(notBefore) ||
    !Number.isSafeInteger(at) ||
    lifetime < 29 * DAY ||
    lifetime > 91 * DAY
  )
    throw new Error(INVALID);
  const done = record(intent.content).status === "done";
  return {
    tag: ["expiration", String(at)],
    status: done ? "done" : "cancelled",
  };
}

/** `d` and a creation time: now, or just after a future-dated predecessor. */
function coordinate(intent: Record<string, unknown>) {
  const { d, createdAt } = intent;
  if (
    typeof d !== "string" ||
    !HEX32.test(d) ||
    typeof createdAt !== "number" ||
    !Number.isSafeInteger(createdAt) ||
    createdAt + 60 < now() ||
    createdAt > now() + 3600
  )
    throw new Error(INVALID);
  return { d, createdAt };
}

export function signReminder(value: unknown, identity: Identity) {
  const intent = record(value);
  const { d, createdAt } = coordinate(intent);
  const { tag, status } = schedule(intent);
  const plaintext = JSON.stringify(intent.content);
  if (!validContent(intent.content, status) || bytes(plaintext) > MAX_PLAINTEXT)
    throw new Error(INVALID);
  return finalizeEvent(
    {
      kind: KIND,
      created_at: createdAt,
      content: nip44.v2.encrypt(plaintext, conversation(identity)),
      tags: [["d", d], ...(tag ? [tag] : [])],
    },
    identity.secret,
  );
}

export function signReminderDeletion(value: unknown, identity: Identity) {
  const { d, createdAt } = coordinate(record(value));
  return finalizeEvent(
    {
      kind: 5,
      created_at: createdAt,
      content: "",
      tags: [
        ["a", `${KIND}:${identity.viewer}:${d}`],
        ["k", String(KIND)],
      ],
    },
    identity.secret,
  );
}

/** Which status a record's tags allow, for the shapes `signReminder` writes. */
function tagStatus(tags: string[][]): "pending" | "closed" | undefined {
  const [d, when, extra] = tags;
  if (extra || d?.length !== 2 || d[0] !== "d" || !HEX32.test(d[1] ?? ""))
    return undefined;
  if (!when) return "pending";
  if (when.length !== 2 || !/^(0|[1-9]\d{0,15})$/.test(when[1] ?? ""))
    return undefined;
  if (when[0] === "not_before") return "pending";
  return when[0] === "expiration" ? "closed" : undefined;
}

/** Admits for publication only a record shaped like `signReminder` output. */
export function admitReminder(event: Event, identity: Identity): void {
  const allowed = tagStatus(event.tags);
  const status = decode(event, identity)?.content.status;
  const matches =
    allowed === "pending"
      ? status === "pending"
      : allowed === "closed" && (status === "done" || status === "cancelled");
  if (!matches) throw new Error(INVALID);
}
