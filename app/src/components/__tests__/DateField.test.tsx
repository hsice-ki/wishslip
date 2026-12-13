import { act } from 'react';
import { createRoot } from 'test-renderer';

import { DateField } from '../DateField';

jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { ScrollView: require('react-native').ScrollView },
}));
jest.mock('react-native-gesture-handler', () => ({
  GestureHandlerRootView: require('react-native').View,
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: require('react-native').View,
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

async function render(value: string, onChange = jest.fn()) {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const root = createRoot();
  await act(async () =>
    root.render(<DateField value={value} onChange={onChange} min="2027-03-10" max="2032-03-10" />),
  );
  const find = (label: string) =>
    root.container.queryAll((node) => node.props.accessibilityLabel === label)[0]?.props;
  const press = (label: string) => act(async () => find(label).onClick({}));
  return { find, press, onChange };
}

// Run under TZ=Etc/GMT+12 and TZ=Etc/GMT-14 too: Jest cannot switch zones inside a test.
test('the tapped day is the saved day', async () => {
  const { press, onChange } = await render('');
  await press('Date (optional), not set');
  await press('March 14, 2027');
  expect(onChange).toHaveBeenCalledWith('2027-03-14');
});

test('a far date takes five taps and days outside the range are off', async () => {
  const { find, press, onChange } = await render('');
  await press('Date (optional), not set');
  expect(find('March 9, 2027').accessibilityState.disabled).toBe(true);
  expect(find('Previous month').accessibilityState.disabled).toBe(true);
  await press('March 2027');
  await press('2031');
  await press('December 2031');
  await press('December 25, 2031');
  expect(onChange).toHaveBeenCalledWith('2031-12-25');
});

test('a chosen date shows in words and one tap removes it', async () => {
  const { find, press, onChange } = await render('2027-03-14');
  expect(find('Date (optional), March 14, 2027')).toBeDefined();
  await press('Remove date');
  expect(onChange).toHaveBeenCalledWith('');
});
