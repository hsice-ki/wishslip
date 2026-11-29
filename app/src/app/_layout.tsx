import {
  HankenGrotesk_400Regular,
  HankenGrotesk_500Medium,
  HankenGrotesk_600SemiBold,
  useFonts,
} from '@expo-google-fonts/hanken-grotesk';
import { NavigationBar } from 'expo-navigation-bar';
import { router, Stack } from 'expo-router';
import { ShareIntentProvider, useShareIntentContext } from 'expo-share-intent';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { Platform, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { installWebStyles, useScheme } from '@/components/theming';
import { apiOrigin } from '@/lib/api';
import { shareRoute } from '@/lib/share';
import { base, statusBarStyle } from '@/lib/theme';

installWebStyles();

export default function Layout() {
  const [loaded, error] = useFonts({
    HankenGrotesk_400Regular,
    HankenGrotesk_500Medium,
    HankenGrotesk_600SemiBold,
  });
  const scheme = useScheme();
  const { ground, ink } = base[scheme];
  const statusBar = <StatusBar style={statusBarStyle(scheme)} />;
  // Same value as the status bar: style names the button colour, not the background.
  const navigationBar = <NavigationBar style={statusBarStyle(scheme)} />;
  if (Platform.OS !== 'web' && !apiOrigin()) {
    return (
      <>
        {statusBar}
        {navigationBar}
        <MissingServer ground={ground} ink={ink} />
      </>
    );
  }
  // A font that fails to load falls back to the system font rather than a blank screen.
  if (!loaded && !error) return null;
  return (
    <ShareIntentProvider>
      <GestureHandlerRootView style={{ flex: 1, backgroundColor: ground }}>
        <SafeAreaProvider>
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: ground } }} />
          <ShareTarget />
          {statusBar}
          {navigationBar}
        </SafeAreaProvider>
      </GestureHandlerRootView>
    </ShareIntentProvider>
  );
}

/** Opens Add a wish, or an edit link, when another app shares into Wishslip. */
function ShareTarget() {
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntentContext();
  useEffect(() => {
    if (!hasShareIntent) return;
    router.push(shareRoute(shareIntent));
    resetShareIntent();
  }, [hasShareIntent, shareIntent, resetShareIntent]);
  return null;
}

/** A native build without a server address would only produce broken requests and links. */
function MissingServer({ ground, ink }: { ground: string; ink: string }) {
  return (
    <View role="alert" style={{ flex: 1, justifyContent: 'center', padding: 16, backgroundColor: ground }}>
      <Text style={{ color: ink, fontSize: 16 }}>
        This build has no server address. Set EXPO_PUBLIC_API_URL and build Wishslip again.
      </Text>
    </View>
  );
}
