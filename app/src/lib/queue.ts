const tails = new Map<string, Promise<unknown>>();

/** Runs writes for one list one at a time, so the server sees them in the order they were made. */
export function queued<T>(key: string, task: () => Promise<T>): Promise<T> {
  const next = (tails.get(key) ?? Promise.resolve()).then(task);
  tails.set(
    key,
    next.catch(() => undefined),
  );
  return next;
}

/** Resolves once the writes queued so far, including any queued in this same tick, are done. */
export async function settled(key: string): Promise<void> {
  await null;
  await tails.get(key);
}
