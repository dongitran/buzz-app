/** What a whole community refused, as `community_refusal` reads it in
 * src-tauri/src/relay.rs; the app listens for `relay-refusal`. */
import { emit } from "../ipc/events";
import type { RelayResponse } from "./send";

const MEMBERSHIP = new Set([
  "relay_membership_required",
  "relay membership required",
  "blocked: you are banned from this community",
]);

export function communityRefusal({
  status,
  body,
}: RelayResponse): "sign-in" | "access" | undefined {
  if (status === 401 && body === "authentication required\n") return "sign-in";
  if (status !== 403) return undefined;
  if (body === "evidence rejected\n") return "sign-in";
  if (body === "authorization denied\n") return "access";
  try {
    const value = JSON.parse(body) as { error?: unknown } | null;
    return typeof value?.error === "string" && MEMBERSHIP.has(value.error)
      ? "access"
      : undefined;
  } catch {
    return undefined;
  }
}

export function reportRefusal(origin: string, response: RelayResponse): void {
  const refusal = communityRefusal(response);
  if (refusal) emit("relay-refusal", { community: origin, refusal });
}
