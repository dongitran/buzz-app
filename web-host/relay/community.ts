import { relayOrigin } from "../../src/features/communities/destination";
import { text } from "../ipc/args";

const NOT_AN_ORIGIN =
  "Relay access requires an HTTPS origin without credentials or a path";

/** The command's community as a bare HTTPS origin, as native requires it. */
export function communityOrigin(args: unknown): string {
  const value = text(args, "community");
  const origin = relayOrigin(value);
  if (value !== origin && value !== `${origin}/`)
    throw new Error(NOT_AN_ORIGIN);
  return origin;
}

/** The same community as its live socket address. */
export function socketAddress(origin: string): string {
  return origin.replace(/^https:/, "wss:");
}
