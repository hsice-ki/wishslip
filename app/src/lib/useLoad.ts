import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

import { createLoader } from './loader';
import type { LoadState } from './loader';

/** Loads on every screen focus, keeping earlier data on screen while it refreshes. */
export function useLoad<T>(load: () => Promise<T>) {
  const [state, setState] = useState<LoadState<T>>({ data: null, error: null, loading: true });
  const latest = useRef(load);
  latest.current = load;
  const [{ reload, setData }] = useState(() => createLoader<T>(() => latest.current(), setState));

  useFocusEffect(
    useCallback(() => {
      reload();
    }, [reload]),
  );

  return { ...state, reload, setData };
}
