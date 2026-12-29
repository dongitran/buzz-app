/** `node:timers/promises`' `setImmediate`: yield to the event loop, unless the
 * caller gave up. */
export function setImmediate<T>(
  value?: T,
  options?: Readonly<{ signal?: AbortSignal }>,
): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const signal = options?.signal;
    if (signal?.aborted) return reject(signal.reason);
    setTimeout(() => resolve(value), 0);
  });
}
