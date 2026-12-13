import { Image } from 'expo-image';
import type { Href } from 'expo-router';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { useTheme } from './theming';
import { hoverable, T, Tap } from './ui';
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
}: {
  wish: Pick<Item, 'title' | 'imageUrl' | 'siteIcon' | 'siteName'>;
}) {
  const { colors } = useTheme();
  const picture = useImage(wish.imageUrl);
  const icon = useImage(wish.siteIcon);
  return (
    <View style={[styles.picture, { backgroundColor: colors.card }]}>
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
              alt=""
              aria-hidden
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
  /** Makes the whole card one button, in place of the shop link on its picture. */
  onOpen?: () => void;
  openLabel?: string;
  /** Laid over the picture's top right corner. */
  corner?: ReactNode;
  /** Viewer cards say which wishes the owner starred, and fade the taken ones. */
  forViewer?: boolean;
};

export function WishCard({ wish, children, onOpen, openLabel, corner, forViewer }: Props) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const scale = useSharedValue(1);
  const taken = !!wish.claim;
  const priceLine = [wish.price, wish.siteName].filter(Boolean).join(' · ');
  const takenLine = wish.claim ? (wish.claim.name ? `Taken by ${wish.claim.name}` : 'Taken') : '';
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
  const url = !onOpen && wish.url ? toHttpUrl(wish.url) : null;
  const press = { onPressIn: () => dip(0.98), onPressOut: () => dip(1) };

  const picture = (
    <View style={forViewer && taken ? styles.faded : undefined}>
      <WishPicture wish={wish} />
    </View>
  );
  const body = (
    <>
      {url ? (
        <Tap
          accessibilityRole="link"
          accessibilityLabel={`Open ${wish.title} in the shop`}
          href={url as Href}
          {...press}
          style={styles.shop}
        >
          {picture}
        </Tap>
      ) : (
        // Padding, not margin: a margin on the aspect-ratio box shrinks it and shifts it left on Android.
        <View style={styles.inset}>{picture}</View>
      )}
      <Animated.View style={[styles.slip, slipStyle]}>
        <Perforation />
        <View style={styles.details}>
          {forViewer && wish.starred ? (
            <T variant="small" style={{ color: colors.mark }}>
              ★ Most wanted
            </T>
          ) : null}
          <T variant="wish" numberOfLines={3}>
            {wish.title}
          </T>
          {priceLine ? (
            <T variant="small" muted numberOfLines={2}>
              {priceLine}
            </T>
          ) : null}
          {wish.note ? (
            <T variant="small" muted numberOfLines={onOpen ? 2 : undefined}>
              {wish.note}
            </T>
          ) : null}
          {taken ? (
            <T variant="wish">{takenLine}</T>
          ) : null}
        </View>
        {children}
      </Animated.View>
    </>
  );

  return (
    <Animated.View style={[styles.card, { backgroundColor: colors.card }, cardStyle]}>
      {onOpen ? (
        <Tap
          accessibilityRole="button"
          // A button's name replaces its contents for screen readers, so it carries the details.
          accessibilityLabel={[openLabel ?? wish.title, priceLine, wish.note, takenLine].filter(Boolean).join(', ')}
          onPress={onOpen}
          {...press}
          {...hoverable}
          style={styles.whole}
        >
          {body}
        </Tap>
      ) : (
        body
      )}
      {corner ? (
        <View style={[styles.corner, { backgroundColor: colors.card }]}>{corner}</View>
      ) : null}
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
  picture: { aspectRatio: 1 },
  inset: { padding: 8 },
  // The same 8px frame, split so the focus ring fits inside the card's clipped edge.
  shop: { margin: 4, padding: 4, borderRadius: 10 },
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
  whole: { borderRadius: 14 },
  corner: { position: 'absolute', top: 12, right: 12, borderRadius: 22 },
  faded: { opacity: 0.35 },
  perforation: { height: 16, justifyContent: 'center' },
  dashes: { flexDirection: 'row', overflow: 'hidden', marginHorizontal: 12, gap: 4 },
  dash: { width: 5, height: 1 },
  notch: { position: 'absolute', top: 1, width: 14, height: 14, borderRadius: 7 },
  left: { left: -7 },
  right: { right: -7 },
  details: { paddingHorizontal: 12, paddingBottom: 8, gap: 4 },
});
