/** Adds the communities that this deployment's directory lists for the
 * person's key (web only, see web-host/directory/). */
import { invoke } from "@tauri-apps/api/core";
import { z } from "zod";
import { communityDestination } from "./destination";
import type { Communities } from "./service";

/** What this device has been offered, per key. Signing out erases it. */
const RECORD = "buzz-directory.v1:";
const OFFERED = z.array(z.string());

type Target = Pick<Communities, "snapshot" | "applySync" | "select">;

function offeredBefore(viewer: string): Set<string> {
  try {
    const saved = localStorage.getItem(RECORD + viewer) ?? "[]";
    return new Set(OFFERED.parse(JSON.parse(saved)));
  } catch {
    // An unreadable record only means that everything is offered again.
    return new Set();
  }
}

/** The ID of an address, unless this build cannot open it. */
function openable(address: string): string[] {
  try {
    return [communityDestination(address).id];
  } catch {
    return [];
  }
}

/**
 * Adds each listed community that `viewer` was never offered here, without
 * connecting to it: a person can belong to dozens, and the app connects to
 * them as it does to any saved community. Each is added only once, so one that
 * the person removes does not come back. Nothing is ever removed.
 */
export async function addListedCommunities(
  communities: Target,
  viewer: string,
  read = () => invoke<string[] | null>("community_directory"),
): Promise<void> {
  const listed = await read();
  const before = communities.snapshot();
  // The key can change while the directory is answering.
  if (!listed?.length || before.viewer !== viewer) return;
  const offered = offeredBefore(viewer);
  const saved = new Set(before.memberships.map((membership) => membership.id));
  const ids = listed.flatMap(openable);
  const fresh = ids.filter((id) => !offered.has(id) && !saved.has(id));
  if (fresh.length) {
    await communities.applySync(before.sync, fresh);
    // Someone with no community yet lands in one, as after joining it.
    const [first] = fresh;
    if (first && !saved.size && !communities.snapshot().selected)
      communities.select(first);
  }
  localStorage.setItem(
    RECORD + viewer,
    JSON.stringify([...new Set([...offered, ...ids])]),
  );
}
