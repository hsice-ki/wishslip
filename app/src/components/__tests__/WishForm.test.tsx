import { act } from 'react';
import { createRoot } from 'test-renderer';

import { WishForm } from '../WishForm';

// The form's modules need a native runtime, and the test only counts what is on screen.
jest.mock('react-native-reanimated', () => ({ __esModule: true, default: {} }));
jest.mock('react-native-gesture-handler', () => ({}));
jest.mock('react-native-safe-area-context', () => ({}));
jest.mock('expo-router', () => ({}));
jest.mock('expo-image', () => ({ Image: () => null }));
jest.mock('@/lib/links', () => ({ webOrigin: () => 'https://wishslip.example' }));
const mockUnfurl = jest.fn();
jest.mock('@/lib/api', () => ({
  api: { unfurl: (url: string) => mockUnfurl(url) },
  ApiError: class extends Error {},
  briefReason: () => '',
  errorMessage: () => 'No connection.',
}));

async function mount(initial?: { id: string; title: string }) {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const root = createRoot();
  await act(async () =>
    root.render(<WishForm initial={initial} submitLabel="Save" onSubmit={async () => {}} />),
  );
  const all = () => root.container.queryAll((node) => node.type === 'TextInput');
  const fields = () => all().map((node) => node.props.accessibilityLabel);
  const link = () => all()[0].props;
  return { fields, link };
}

const found = { title: 'Kettle', price: '$40', siteName: 'Shop', imageUrl: null, siteIcon: null };

test('a new wish asks for one link, and a pasted link adds no fields', async () => {
  mockUnfurl.mockResolvedValue(found);
  const form = await mount();
  expect(form.fields()).toEqual(['Link']);
  await act(async () => form.link().onChangeText('https://shop.example/kettle'));
  expect(mockUnfurl).toHaveBeenCalled();
  expect(form.fields()).toEqual(['Link']);
});

test('a failed lookup opens the fields, without the shop internals', async () => {
  mockUnfurl.mockRejectedValue(new Error('down'));
  const form = await mount();
  await act(async () => form.link().onChangeText('https://shop.example/lamp'));
  expect(form.fields()).toEqual(['Link', 'Title', 'Price', 'Note', 'Picture link']);
});

test('a saved wish opens with its details', async () => {
  const form = await mount({ id: 'w', title: 'Kettle' });
  expect(form.fields()).toContain('Title');
});
