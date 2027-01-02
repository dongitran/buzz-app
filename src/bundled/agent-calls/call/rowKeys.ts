/** The keys of the list of agents: arrows, Home and End move among the rows
 * that can be pressed, and typing goes to the search field where there is one. */
import type { KeyboardEvent } from "react";

const ROWS = "[data-agent]:not(:disabled)";

export const rowsIn = (list: Element | null): HTMLElement[] => [
  ...(list?.querySelectorAll<HTMLElement>(ROWS) ?? []),
];

function target(key: string, at: number, count: number): number | undefined {
  if (key === "ArrowDown") return at < 0 ? 0 : (at + 1) % count;
  if (key === "ArrowUp") return at < 0 ? count - 1 : (at - 1 + count) % count;
  // In the search field these two move in the text.
  if (at < 0) return undefined;
  if (key === "Home") return 0;
  return key === "End" ? count - 1 : undefined;
}

const typed = (event: KeyboardEvent): boolean =>
  event.key.length === 1 &&
  event.key !== " " &&
  !(event.ctrlKey || event.metaKey || event.altKey);

export function moveAmongRows(
  event: KeyboardEvent<HTMLElement>,
  search: HTMLElement | null,
): void {
  const rows = rowsIn(event.currentTarget);
  const at = rows.indexOf(event.target as HTMLElement);
  const inSearch = event.target === search;
  // Enter in the search field calls the first agent that it found.
  if (inSearch && event.key === "Enter") {
    event.preventDefault();
    rows[0]?.click();
    return;
  }
  // The key that has just moved the focus still writes its character.
  if (!inSearch && typed(event)) {
    search?.focus();
    return;
  }
  const next = rows.length ? target(event.key, at, rows.length) : undefined;
  if (next === undefined) return;
  event.preventDefault();
  rows[next]?.focus();
}
