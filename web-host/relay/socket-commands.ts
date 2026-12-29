/** The live socket. "public" tells the app to open a browser WebSocket itself,
 * which authenticates with `relay_sign` (NIP-42). */
import { text } from "../ipc/args";
import type { Commands } from "../ipc/types";

export const socketCommands: Commands = {
  relay_socket_connect: (args) => {
    if (new URL(text(args, "relay")).protocol !== "wss:")
      throw new Error("Relay access requires a secure WebSocket");
    return "public";
  },
  relay_socket_close: () => null,
};
