import { createContext, useContext } from 'react';
import { Platform, useColorScheme } from 'react-native';

import { accents, base, colorsFor } from '@/lib/theme';
import type { Scheme } from '@/lib/theme';
import type { Theme } from '@/lib/types';

const ThemeContext = createContext<Theme>('plain');
export const ThemeProvider = ThemeContext.Provider;

export const useScheme = (): Scheme => (useColorScheme() === 'dark' ? 'dark' : 'light');

/** `of` picks a list's own theme where the screen around it has another. */
export function useTheme(of?: Theme) {
  const around = useContext(ThemeContext);
  const theme = of ?? around;
  const scheme = useScheme();
  return { theme, colors: colorsFor(theme, scheme) };
}

/** Marks a web subtree so the focus ring picks up the list's accent. */
export const themeData = (theme: Theme) =>
  (Platform.OS === 'web' ? { dataSet: { wsTheme: theme } } : {}) as object;

/** Hover, pressed and disabled looks for every control, set once for the whole web app. */
function stateStyles(hover: string) {
  const tinted = (state: string) =>
    ['button:not(:disabled)', 'a[href]', '[data-ws-hover]']
      .map((control) => `${control}:not([data-ws-fill])${state}`)
      .join(',');
  const look = (state: string) =>
    `${tinted(state)}{background-color:${hover}!important}` +
    `[data-ws-fill]:not(:disabled)${state} *{text-decoration:underline!important}`;
  return `@media (hover:hover){${look(':hover')}}${look(':active')}`;
}

// react-native-web turns pointer events off on disabled controls, which also hides the cursor.
const cursors =
  'button:disabled,[aria-disabled="true"]:not([hidden]){cursor:not-allowed!important;pointer-events:auto!important}' +
  'label[for],input[type="date"],input[type="date"]::-webkit-calendar-picker-indicator{cursor:pointer}';

export function installWebStyles() {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return;
  if (document.getElementById('ws-styles')) return;
  const css = (scheme: Scheme) =>
    `html,body{background:${base[scheme].ground};color-scheme:${scheme}}` +
    stateStyles(base[scheme].hover) +
    (Object.keys(accents) as Theme[])
      .map(
        (theme) =>
          `[data-ws-theme="${theme}"] :focus-visible{outline:2px solid ${colorsFor(theme, scheme).mark}!important;outline-offset:2px}`,
      )
      .join('');
  const style = document.createElement('style');
  style.id = 'ws-styles';
  style.textContent = `${cursors}${css('light')}@media (prefers-color-scheme: dark){${css('dark')}}`;
  document.head.appendChild(style);
}
