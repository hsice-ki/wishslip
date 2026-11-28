import { act } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import type { ViewStyle } from 'react-native';
import { createRoot } from 'test-renderer';

import { ListHeader } from '../ListHeader';
import { Button, fitsBeside } from '../ui';
import type { List } from '@/lib/types';

// ui.tsx borrows one view from each, and the real packages need a native runtime.
jest.mock('react-native-reanimated', () => ({ __esModule: true, default: {} }));
jest.mock('react-native-gesture-handler', () => ({}));
jest.mock('react-native-safe-area-context', () => ({}));
jest.mock('expo-router', () => ({}));
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(),
}));

const list = { title: 'Birthday testg', theme: 'birthday', ownerName: 'Sam' } as List;

/** The direction of the box that holds both the title and the action. */
async function direction(width: number, fontScale = 1) {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  jest.mocked(useWindowDimensions).mockReturnValue({ width, height: 800, scale: 1, fontScale });
  const root = createRoot();
  await act(async () =>
    root.render(<ListHeader list={list} count={0} action={<Button label="Share list" />} />),
  );
  const [box] = root.container.children;
  if (typeof box === 'string') throw new Error('The header drew no box');
  return (StyleSheet.flatten(box.props.style) as ViewStyle).flexDirection ?? 'column';
}

test('the actions move beside the title only where both fit', () => {
  expect(fitsBeside(583, 1)).toBe(false);
  expect(fitsBeside(584, 1)).toBe(true);
  // Larger system text needs more room.
  expect(fitsBeside(600, 1.3)).toBe(false);
  expect(fitsBeside(740, 1.3)).toBe(true);
});

test.each([320, 375, 412, 583])('at %i the title has its own row above the actions', async (width) => {
  expect(await direction(width)).toBe('column');
});

test.each([600, 1100])('at %i the actions sit beside the title', async (width) => {
  expect(await direction(width)).toBe('row');
});

test('large system text keeps the actions below the title', async () => {
  expect(await direction(600, 1.3)).toBe('column');
});
