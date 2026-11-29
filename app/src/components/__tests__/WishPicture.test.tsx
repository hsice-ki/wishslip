import { act } from 'react';
import { createRoot } from 'test-renderer';

import { WishPicture } from '../WishCard';

// The card needs native gesture and animation modules, and the picture only needs the theme.
jest.mock('react-native-reanimated', () => ({ __esModule: true, default: {} }));
jest.mock('react-native-gesture-handler', () => ({}));
jest.mock('react-native-safe-area-context', () => ({}));
jest.mock('expo-router', () => ({}));
jest.mock('expo-image', () => {
  const { createElement } = require('react');
  return { Image: (props: object) => createElement('Image', props) };
});

test('the shop icon placeholder is decoration, not a labelled image', async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const root = createRoot();
  await act(async () =>
    root.render(
      <WishPicture
        wish={{ title: 'Kettle', imageUrl: null, siteIcon: 'https://shop.example/icon.png', siteName: '' }}
      />,
    ),
  );
  const [icon] = root.container.queryAll((node) => node.type === 'Image');
  expect(icon.props.alt).toBe('');
  expect(icon.props.accessibilityLabel).toBeUndefined();
  expect(icon.props['aria-hidden']).toBe(true);
});
