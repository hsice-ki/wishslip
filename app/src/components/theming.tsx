import { createContext, useContext } from 'react';
import { Platform, useColorScheme } from 'react-native';

import { accents, base, colorsFor } from '@/lib/theme';
import type { Scheme } from '@/lib/theme';
import type { Theme } from '@/lib/types';

const ThemeContext = createContext<Theme>('plain');
export const ThemeProvider = ThemeContext.Provider;

export function useTheme() {
  const theme = useContext(ThemeContext);
  const scheme: Scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  return { theme, colors: colorsFor(theme, scheme) };
}

/** Marks a web subtree so the focus ring picks up the list's accent. */
export const themeData = (theme: Theme) =>
  (Platform.OS === 'web' ? { dataSet: { wsTheme: theme } } : {}) as object;

export function installWebStyles() {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return;
  if (document.getElementById('ws-styles')) return;
  const css = (scheme: Scheme) =>
    `html,body{background:${base[scheme].ground};color-scheme:${scheme}}` +
    (Object.keys(accents) as Theme[])
      .map(
        (theme) =>
          `[data-ws-theme="${theme}"] :focus-visible{outline:2px solid ${colorsFor(theme, scheme).mark}!important;outline-offset:2px}`,
      )
      .join('');
  const style = document.createElement('style');
  style.id = 'ws-styles';
  style.textContent = `${css('light')}@media (prefers-color-scheme: dark){${css('dark')}}`;
  document.head.appendChild(style);
}
