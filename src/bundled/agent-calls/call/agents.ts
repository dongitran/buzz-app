/** Who can be called, as the list shows them: in which group, in what order,
 * and what it says about each. */
import type { Place } from "../../../features/agent-calls/contracts";
import {
  matchPerson,
  normalizeName,
  peopleSearch,
} from "../../../features/search/person-match";

/** From this many agents on, the list can be searched. */
export const SEARCH_FROM = 8;

export type Group = "yours" | "others";

export type Row = Readonly<{
  place: Place;
  /** `yours` only where the owner of the agent is proved to be the person. */
  group: Group;
  /** "Minh’s agent" or "Your agent", only where the owner is proved. */
  owner: string | undefined;
}>;

export const keyOf = (row: Row): string => row.place.agent.pubkey;

/** By name in the language of the person, then by owner. */
export const sorted = (rows: readonly Row[]): Row[] =>
  [...rows].sort(
    (a, b) =>
      a.place.agent.name.localeCompare(b.place.agent.name) ||
      (a.owner ?? "").localeCompare(b.owner ?? "") ||
      keyOf(a).localeCompare(keyOf(b)),
  );

/** "đ" is a letter of its own to Unicode, and a "d" to whoever types without
 * Vietnamese marks. */
const plain = (text: string): string =>
  text.replaceAll("đ", "d").replaceAll("Đ", "D");

/** Whether the typed text finds the agent by its name or its owner. */
export function finds(row: Row, query: string): boolean {
  if (!normalizeName(query)) return true;
  return [row.place.agent.name, row.owner].some(
    (text) => !!text && !!matchPerson(plain(text), plain(query), peopleSearch),
  );
}

/** Who is in the call that goes on, by the names the app knows. */
export function inCall(
  people: readonly string[],
  viewer: string,
  nameOf: (pubkey: string) => string | undefined,
): string {
  const known = [
    ...(people.includes(viewer) ? ["You"] : []),
    ...people.filter((key) => key !== viewer).map(nameOf),
  ];
  const first = known.find(Boolean);
  const others = people.length - 1;
  if (!first)
    return others > 0
      ? `${people.length} people are in a call`
      : "Somebody is in a call";
  if (others < 1) return `${first} ${first === "You" ? "are" : "is"} in a call`;
  return `${first} and ${others} ${others === 1 ? "other" : "others"} are in a call`;
}
