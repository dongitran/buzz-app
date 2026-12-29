/** `plugin:event`, so the app's `listen` hears what this host reports. */
import { field, integer, text } from "./args";
import { run } from "./callbacks";
import type { Commands } from "./types";

type Listener = Readonly<{ event: string; handler: number }>;

const listeners = new Map<number, Listener>();
let next = 1;

export function emit(event: string, payload: unknown): void {
  for (const [id, listener] of listeners)
    if (listener.event === event) run(listener.handler, { event, id, payload });
}

export const eventCommands: Commands = {
  "plugin:event|listen": (args) => {
    const id = next++;
    listeners.set(id, {
      event: text(args, "event"),
      handler: integer(args, "handler"),
    });
    return id;
  },
  "plugin:event|unlisten": (args) => {
    listeners.delete(integer(args, "eventId"));
  },
  "plugin:event|emit": (args) => {
    emit(text(args, "event"), field(args, "payload"));
  },
};
