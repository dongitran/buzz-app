/** Reads the app may abandon by id (`relay_http_cancel`). A cancel may
 * overtake its read, so it is remembered until the read starts. */
export function createReads() {
  const running = new Map<string, AbortController>();
  const early = new Set<string>();
  return {
    cancel(id: string): void {
      const read = running.get(id);
      if (read) read.abort();
      else early.add(id);
    },
    /** Runs `read`, answering `cancelled()` if the app abandons it. */
    async run<T>(
      id: string,
      read: (signal: AbortSignal) => Promise<T>,
      cancelled: () => T,
    ): Promise<T> {
      if (early.delete(id)) return cancelled();
      const controller = new AbortController();
      running.set(id, controller);
      try {
        return await read(controller.signal);
      } catch (error) {
        if (controller.signal.aborted) return cancelled();
        throw error;
      } finally {
        running.delete(id);
      }
    },
  };
}
export type Reads = ReturnType<typeof createReads>;
