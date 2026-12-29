/** The callback table Tauri keeps in the webview: `Channel` and event
 * listeners register a function and pass its number to a command. */
type Callback = (payload: unknown) => void;

const callbacks = new Map<number, Callback>();
let next = 1;

export function register(callback?: Callback, once = false): number {
  const id = next++;
  callbacks.set(id, (payload) => {
    if (once) callbacks.delete(id);
    callback?.(payload);
  });
  return id;
}

export function unregister(id: number): void {
  callbacks.delete(id);
}

export function run(id: number, payload: unknown): void {
  callbacks.get(id)?.(payload);
}

/** A sender for the `Channel` a command was given: the object itself, or the
 * `__CHANNEL__:<id>` string it serializes to in a header. Messages are
 * numbered, as `Channel` delivers them in that order. */
export function channelSender(
  value: unknown,
): ((message: unknown) => void) | undefined {
  const id = channelId(value);
  if (id === undefined) return undefined;
  let index = 0;
  return (message) => run(id, { message, index: index++ });
}

function channelId(value: unknown): number | undefined {
  if (typeof value === "string") {
    const match = /^__CHANNEL__:(\d+)$/.exec(value);
    return match ? Number(match[1]) : undefined;
  }
  const id = (value as { id?: unknown } | null | undefined)?.id;
  return typeof id === "number" ? id : undefined;
}
