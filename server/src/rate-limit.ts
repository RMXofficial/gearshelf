/** Fixed-window counter held in memory: enough for a single process. */
export function createRateLimiter(max: number, windowMs: number, now: () => number = Date.now) {
  const windows = new Map<string, { count: number; resetAt: number }>();

  return {
    /** Counts one attempt and reports whether it is within the limit. */
    hit(key: string): boolean {
      const time = now();
      if (windows.size > 10_000) {
        for (const [k, w] of windows) if (w.resetAt <= time) windows.delete(k);
      }
      const current = windows.get(key);
      if (!current || current.resetAt <= time) {
        windows.set(key, { count: 1, resetAt: time + windowMs });
        return true;
      }
      current.count += 1;
      return current.count <= max;
    },
    reset(key: string): void {
      windows.delete(key);
    },
  };
}
