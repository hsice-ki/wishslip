import { act } from 'react';
import { createRoot } from 'test-renderer';

import Layout from '@/app/_layout';
import { NavigationBar } from 'expo-navigation-bar';
import { useScheme } from '@/components/theming';
import type { Scheme } from '@/lib/theme';

jest.mock('@expo-google-fonts/hanken-grotesk', () => ({
  HankenGrotesk_400Regular: 1,
  HankenGrotesk_500Medium: 2,
  HankenGrotesk_600SemiBold: 3,
  useFonts: () => [true, null],
}));
jest.mock('expo-navigation-bar', () => ({ NavigationBar: jest.fn(() => null) }));
jest.mock('expo-status-bar', () => ({ StatusBar: () => null }));
jest.mock('expo-router', () => ({ router: {}, Stack: () => null }));
jest.mock('expo-share-intent', () => ({
  ShareIntentProvider: ({ children }: { children: unknown }) => children,
  useShareIntentContext: () => ({ hasShareIntent: false }),
}));
jest.mock('react-native-gesture-handler', () => ({
  GestureHandlerRootView: require('react-native').View,
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaProvider: ({ children }: { children: unknown }) => children,
}));
jest.mock('@/components/theming', () => ({ installWebStyles: () => {}, useScheme: jest.fn() }));
jest.mock('@/lib/api', () => ({ apiOrigin: () => 'https://api.example' }));
jest.mock('@/lib/share', () => ({ shareRoute: () => '/' }));

async function navigationBarStyle(scheme: Scheme) {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  jest.mocked(useScheme).mockReturnValue(scheme);
  jest.mocked(NavigationBar).mockClear();
  await act(async () => createRoot().render(<Layout />));
  return jest.mocked(NavigationBar).mock.calls.map(([props]) => props.style);
}

// Style names the button colour, so a dark ground takes light buttons.
test.each<[Scheme, string]>([
  ['light', 'dark'],
  ['dark', 'light'],
])('a %s theme gives the navigation bar style %s', async (scheme, style) => {
  expect(await navigationBarStyle(scheme)).toEqual([style]);
});
