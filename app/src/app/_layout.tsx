import {
  HankenGrotesk_400Regular,
  HankenGrotesk_500Medium,
  HankenGrotesk_600SemiBold,
  useFonts,
} from '@expo-google-fonts/hanken-grotesk';
import { router, Stack } from 'expo-router';
import { ShareIntentProvider, useShareIntentContext } from 'expo-share-intent';
import { useEffect } from 'react';
import { useColorScheme } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { installWebStyles } from '@/components/theming';
import { base } from '@/lib/theme';
import { findUrl } from '@/lib/wishes';

installWebStyles();

export default function Layout() {
  const [loaded, error] = useFonts({
    HankenGrotesk_400Regular,
    HankenGrotesk_500Medium,
    HankenGrotesk_600SemiBold,
  });
  const ground = base[useColorScheme() === 'dark' ? 'dark' : 'light'].ground;
  // A font that fails to load falls back to the system font rather than a blank screen.
  if (!loaded && !error) return null;
  return (
    <ShareIntentProvider>
      <GestureHandlerRootView style={{ flex: 1, backgroundColor: ground }}>
        <SafeAreaProvider>
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: ground } }} />
          <ShareTarget />
        </SafeAreaProvider>
      </GestureHandlerRootView>
    </ShareIntentProvider>
  );
}

/** Opens Add a wish when another app shares a link into Wishslip. */
function ShareTarget() {
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntentContext();
  useEffect(() => {
    if (!hasShareIntent) return;
    const url = findUrl(shareIntent.webUrl ?? shareIntent.text ?? '');
    const title = shareIntent.meta?.title ?? (url ? '' : (shareIntent.text ?? ''));
    router.push({ pathname: '/add', params: { url: url ?? '', title: title.slice(0, 200) } });
    resetShareIntent();
  }, [hasShareIntent, shareIntent, resetShareIntent]);
  return null;
}
