import { Image } from 'expo-image';
import type { Href } from 'expo-router';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { useTheme } from './theming';
import { T, Tap } from './ui';
import type { Item } from '@/lib/types';
import { toHttpUrl } from '@/lib/wishes';

export const columnsFor = (width: number) => (width >= 960 ? 4 : width >= 600 ? 3 : 2);
export const GRID_GAP = 12;

/** Only http(s) pictures are loaded, whatever the server sends. */
function useImage(value: string | null) {
  const uri = value ? toHttpUrl(value) : null;
  const [failed, setFailed] = useState<string | null>(null);
  return { uri: uri && uri !== failed ? uri : null, onError: () => setFailed(uri) };
}

export function WishPicture({
  wish,
  style,
}: {
  wish: Pick<Item, 'title' | 'imageUrl' | 'siteIcon' | 'siteName'>;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  const picture = useImage(wish.imageUrl);
  const icon = useImage(wish.siteIcon);
  return (
    <View style={[styles.picture, { backgroundColor: colors.card }, style]}>
      {picture.uri ? (
        <Image
          source={{ uri: picture.uri }}
          onError={picture.onError}
          contentFit="contain"
          alt={wish.title || 'Wish picture'}
          accessibilityLabel={wish.title || 'Wish picture'}
          style={StyleSheet.absoluteFill}
        />
      ) : (
        <View style={[styles.placeholder, { borderColor: colors.line }]}>
          {icon.uri ? (
            <Image
              source={{ uri: icon.uri }}
              onError={icon.onError}
              contentFit="contain"
              alt={`${wish.siteName ?? 'Shop'} icon`}
              accessibilityLabel={`${wish.siteName ?? 'Shop'} icon`}
              style={styles.icon}
            />
          ) : null}
          <T variant="small" muted>
            No picture
          </T>
        </View>
      )}
    </View>
  );
}

/** The tear line: dashes between two half-circle notches cut out of the card edges. */
function Perforation() {
  const { colors } = useTheme();
  return (
    <View style={styles.perforation} aria-hidden>
      <View style={styles.dashes}>
        {Array.from({ length: 48 }, (_, i) => (
          <View key={i} style={[styles.dash, { backgroundColor: colors.line }]} />
        ))}
      </View>
      <View style={[styles.notch, styles.left, { backgroundColor: colors.ground }]} />
      <View style={[styles.notch, styles.right, { backgroundColor: colors.ground }]} />
    </View>
  );
}

type Props = {
  wish: Item;
  /** Buttons under the details. */
  children?: ReactNode;
};

export function WishCard({ wish, children }: Props) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const scale = useSharedValue(1);
  const taken = !!wish.claim;
  const shift = useSharedValue(taken ? 2 : 0);

  useEffect(() => {
    // Reduced motion: no slip movement at all, the "Taken" text carries the state.
    shift.value = reduced ? 0 : withTiming(taken ? 2 : 0, { duration: 250 });
  }, [taken, reduced, shift]);

  const cardStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  const slipStyle = useAnimatedStyle(() => ({ transform: [{ translateY: shift.value }] }));
  const dip = (to: number) => {
    if (!reduced) scale.value = withTiming(to, { duration: 120 });
  };
  // Only an http(s) address becomes a link.
  const url = wish.url ? toHttpUrl(wish.url) : null;

  return (
    <Animated.View style={[styles.card, { backgroundColor: colors.card }, cardStyle]}>
      {url ? (
        <Tap
          accessibilityRole="link"
          accessibilityLabel={`Open ${wish.title} in the shop`}
          href={url as Href}
          onPressIn={() => dip(0.98)}
          onPressOut={() => dip(1)}
          style={styles.shop}
        >
          <WishPicture wish={wish} style={styles.flush} />
        </Tap>
      ) : (
        <WishPicture wish={wish} />
      )}
      <Animated.View style={[styles.slip, slipStyle]}>
        <Perforation />
        <View style={styles.details}>
          <T variant="wish" numberOfLines={3}>
            {wish.title}
          </T>
          {wish.price || wish.siteName ? (
            <T variant="small" muted numberOfLines={2}>
              {[wish.price, wish.siteName].filter(Boolean).join(' · ')}
            </T>
          ) : null}
          {wish.note ? (
            <T variant="small" muted>
              {wish.note}
            </T>
          ) : null}
          {taken ? (
            <T variant="wish">{wish.claim?.name ? `Taken by ${wish.claim.name}` : 'Taken'}</T>
          ) : null}
        </View>
        {children}
      </Animated.View>
    </Animated.View>
  );
}

export function WishGrid({ items, render }: { items: Item[]; render: (wish: Item) => ReactNode }) {
  const columns = columnsFor(useWindowDimensions().width);
  return (
    <View style={styles.grid}>
      {items.map((wish) => (
        <View key={wish.id} style={{ width: `${100 / columns}%`, padding: GRID_GAP / 2 }}>
          {render(wish)}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', margin: -GRID_GAP / 2, alignItems: 'flex-start' },
  card: { borderRadius: 14, overflow: 'hidden' },
  picture: { aspectRatio: 1, margin: 8 },
  // The same 8px frame, split so the focus ring fits inside the card's clipped edge.
  shop: { margin: 4, padding: 4, borderRadius: 10 },
  flush: { margin: 0 },
  placeholder: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  icon: { width: 40, height: 40 },
  slip: { paddingBottom: 4 },
  perforation: { height: 16, justifyContent: 'center' },
  dashes: { flexDirection: 'row', overflow: 'hidden', marginHorizontal: 12, gap: 4 },
  dash: { width: 5, height: 1 },
  notch: { position: 'absolute', top: 1, width: 14, height: 14, borderRadius: 7 },
  left: { left: -7 },
  right: { right: -7 },
  details: { paddingHorizontal: 12, paddingBottom: 8, gap: 4 },
});
