import { act } from 'react';
import { StyleSheet } from 'react-native';
import type { TextStyle } from 'react-native';
import { createRoot } from 'test-renderer';

import { StarButton } from '../OwnerView';
import type { Item } from '@/lib/types';

// The screen's modules need a native runtime, and the star only needs the theme.
jest.mock('react-native-reanimated', () => ({ __esModule: true, default: {} }));
jest.mock('react-native-sortables', () => ({ __esModule: true, default: {} }));
jest.mock('react-native-gesture-handler', () => ({}));
jest.mock('react-native-safe-area-context', () => ({}));
jest.mock('expo-router', () => ({}));
jest.mock('@/lib/api', () => ({ api: {}, briefReason: () => '', errorMessage: () => '' }));
jest.mock('@/lib/flash', () => ({ flash: () => {} }));
jest.mock('@/lib/links', () => ({}));
jest.mock('@/lib/owner', () => ({}));
jest.mock('@/lib/queue', () => ({ queued: () => {} }));
jest.mock('@/lib/wishes', () => ({ applyOrder: () => [], moveWish: () => null, ownerBanner: () => null, visibleItems: () => [] }));

/** Colour and opacity of each glyph the star draws. */
async function glyphs(starred: boolean) {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const wish = { id: 'w', title: 'Kettle', starred } as Item;
  const root = createRoot();
  await act(async () => root.render(<StarButton wish={wish} onPress={() => {}} />));
  return root.container
    .queryAll((node) => node.type === 'Text' && (node.props.children === '★' || node.props.children === '☆'))
    .map((node) => StyleSheet.flatten(node.props.style) as TextStyle);
}

test('an unstarred wish draws no fill, so Android cannot paint a transparent glyph black', async () => {
  const [fill] = await glyphs(false);
  expect(fill.color).not.toBe('transparent');
  expect(fill.opacity).toBe(0);
});

test('a starred wish shows the accent fill', async () => {
  const [fill] = await glyphs(true);
  expect(fill.opacity).toBe(1);
  expect(fill.color).not.toBe('transparent');
});
