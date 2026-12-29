/** Narrowing for command arguments. Native rejects a malformed call during
 * deserialization; these do the same. */
export const INVALID_REQUEST = "Invalid request";

export function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error(INVALID_REQUEST);
  return value as Record<string, unknown>;
}

export function field(args: unknown, name: string): unknown {
  return record(args)[name];
}

export function text(args: unknown, name: string): string {
  const value = field(args, name);
  if (typeof value !== "string") throw new Error(INVALID_REQUEST);
  return value;
}

export function optionalText(args: unknown, name: string): string | undefined {
  const value = field(args, name);
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") throw new Error(INVALID_REQUEST);
  return value;
}

export function integer(args: unknown, name: string): number {
  const value = field(args, name);
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
    throw new Error(INVALID_REQUEST);
  return value;
}

export function list(args: unknown, name: string): unknown[] {
  const value = field(args, name);
  if (!Array.isArray(value)) throw new Error(INVALID_REQUEST);
  return value;
}
