/** A relay refuses a query with more filters than it advertises. The union of
 * the filters' results is the union of smaller queries' results, so such a
 * query is sent in parts and joined again. */
import type { RelayResponse } from "./send";

export function splitFilters(body: string, max: number): string[] | undefined {
  let filters: unknown;
  try {
    filters = JSON.parse(body);
  } catch {
    return undefined;
  }
  if (!Array.isArray(filters) || filters.length <= max) return undefined;
  const parts: string[] = [];
  for (let start = 0; start < filters.length; start += max)
    parts.push(JSON.stringify(filters.slice(start, start + max)));
  return parts;
}

/** One answer for all parts; any refused part answers for the whole query. */
export function joinResponses(
  responses: readonly RelayResponse[],
): RelayResponse {
  const failed = responses.find((response) => response.status !== 200);
  if (failed) return failed;
  const events = new Map<unknown, unknown>();
  for (const response of responses) {
    const rows: unknown = JSON.parse(response.body);
    if (!Array.isArray(rows)) throw new Error("Relay response is not a list");
    for (const row of rows)
      events.set((row as { id?: unknown } | null)?.id ?? row, row);
  }
  const [first] = responses;
  if (!first) throw new Error("Empty relay query");
  return { ...first, body: JSON.stringify([...events.values()]) };
}
