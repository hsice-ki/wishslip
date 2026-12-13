import { act } from 'react';
import { createRoot } from 'test-renderer';

import { WishCard } from '../WishCard';
import type { Item } from '@/lib/types';

// The card's modules need a native runtime, and the test only reads the button's name.
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: require('react-native').View },
  useAnimatedStyle: () => ({}),
  useReducedMotion: () => true,
  useSharedValue: (value: number) => ({ value }),
  withTiming: (value: number) => value,
}));
jest.mock('react-native-gesture-handler', () => ({}));
jest.mock('react-native-safe-area-context', () => ({}));
jest.mock('expo-router', () => ({}));
jest.mock('expo-image', () => ({ Image: () => null }));

async function buttonName(wish: Partial<Item>) {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const root = createRoot();
  const full = { id: 'w', title: 'Kettle', url: null, imageUrl: null, siteIcon: null, siteName: null, price: null, note: null, claim: null, ...wish } as Item;
  await act(async () => root.render(<WishCard wish={full} onOpen={() => {}} openLabel="Edit Kettle" />));
  return root.container.queryAll((node) => node.props.accessibilityRole === 'button')[0].props.accessibilityLabel;
}

test('a card that is one button names its price, shop, note and who took it', async () => {
  expect(
    await buttonName({ price: '$40', siteName: 'Shop', note: 'Green one', claim: { taken: true, name: 'Sam' } }),
  ).toBe('Edit Kettle, $40 · Shop, Green one, Taken by Sam');
});

test('a bare wish is named by its action alone', async () => {
  expect(await buttonName({})).toBe('Edit Kettle');
});
