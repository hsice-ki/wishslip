import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

type State<T> = { data: T | null; error: unknown; loading: boolean };

/** Loads on every screen focus, keeping earlier data on screen while it refreshes. */
export function useLoad<T>(load: () => Promise<T>) {
  const [state, setState] = useState<State<T>>({ data: null, error: null, loading: true });
  const latest = useRef(load);
  latest.current = load;
  const run = useRef(0);

  const reload = useCallback(async () => {
    const mine = ++run.current;
    setState((s) => ({ ...s, error: null, loading: true }));
    try {
      const data = await latest.current();
      if (mine === run.current) setState({ data, error: null, loading: false });
    } catch (error) {
      if (mine === run.current) setState((s) => ({ ...s, error, loading: false }));
    }
  }, []);

  const setData = useCallback((change: (data: T) => T) => {
    // A local edit wins over a refresh that started before it.
    run.current++;
    setState((s) => (s.data ? { ...s, loading: false, data: change(s.data) } : s));
  }, []);

  useFocusEffect(
    useCallback(() => {
      reload();
    }, [reload]),
  );

  return { ...state, reload, setData };
}
