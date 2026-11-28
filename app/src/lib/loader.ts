export type LoadState<T> = { data: T | null; error: unknown; loading: boolean };

/** Keeps only the newest load's answer, and loads again if a local edit interrupted one. */
export function createLoader<T>(
  load: () => Promise<T>,
  apply: (change: (state: LoadState<T>) => LoadState<T>) => void,
) {
  let run = 0;
  let busy = false;

  async function reload(): Promise<void> {
    const mine = ++run;
    busy = true;
    apply((s) => ({ ...s, error: null, loading: true }));
    try {
      const data = await load();
      if (mine !== run) return;
      busy = false;
      apply(() => ({ data, error: null, loading: false }));
    } catch (error) {
      if (mine !== run) return;
      busy = false;
      apply((s) => ({ ...s, error, loading: false }));
    }
  }

  function setData(change: (data: T) => T): void {
    apply((s) => (s.data ? { ...s, data: change(s.data) } : s));
    // The running load predates this edit, so its answer would undo it.
    if (busy) reload();
  }

  return { reload, setData };
}
