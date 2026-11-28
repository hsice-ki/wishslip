import { act } from 'react';
import type { ReactElement } from 'react';
import { Platform, StyleSheet } from 'react-native';
import { createRoot } from 'test-renderer';

import { Button, Choices, Field, Sheet, styles, TextLink, Toggle } from '../ui';
import { colorsFor } from '@/lib/theme';

// ui.tsx borrows one view from each, and the real packages need a native runtime.
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { ScrollView: require('react-native').ScrollView },
}));
jest.mock('react-native-gesture-handler', () => ({
  GestureHandlerRootView: require('react-native').View,
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: require('react-native').View,
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 48, left: 0 }),
}));

const mockPush = jest.fn();
jest.mock('expo-router', () => {
  const { cloneElement } = jest.requireActual('react');
  return {
    // Stands in for Link asChild, which hands its child a role and a press handler.
    Link: ({ children }: { children: React.ReactElement }) =>
      cloneElement(children, { role: 'link', onPress: mockPush }),
  };
});

async function mount(node: ReactElement) {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const root = createRoot();
  await act(async () => root.render(node));
  return root;
}

async function render(node: ReactElement) {
  const root = await mount(node);
  return (label: string) =>
    root.container.queryAll((node) => node.props.accessibilityLabel === label)[0].props;
}

test('on native a navigation button is still announced as a button', async () => {
  const find = await render(<Button label="Settings" href="/settings" />);
  expect(find('Settings').accessibilityRole).toBe('button');
  expect(find('Settings').role).toBeUndefined();
  await act(async () => find('Settings').onClick({}));
  expect(mockPush).toHaveBeenCalled();
});

test('on native links, disabled buttons, chips and fields keep their names and states', async () => {
  const find = await render(
    <>
      <TextLink label="Privacy Policy" href="/legal/privacy" />
      <Button label="Open edit link" disabled />
      <Choices
        label="Theme"
        value="plain"
        onChange={() => {}}
        options={[{ value: 'plain', label: 'Plain' }]}
      />
      <Field label="Title" hint="Shown to friends." />
    </>,
  );
  expect(find('Privacy Policy').accessibilityRole).toBe('link');
  expect(find('Open edit link').accessibilityState.disabled).toBe(true);
  expect(find('Title').accessibilityHint).toBe('Shown to friends.');
});

test('a sheet keeps its last control above the bottom system bar', async () => {
  const root = await mount(
    <Sheet title="Edit wish" onClose={() => {}}>
      {null}
    </Sheet>,
  );
  // The Jest ScrollView leaves contentContainerStyle on the scroll view itself.
  const [scroll] = root.container.queryAll((node) => !!node.props.contentContainerStyle);
  expect(StyleSheet.flatten(scroll.props.contentContainerStyle).paddingBottom).toBe(
    styles.sheetContent.paddingBottom + 48,
  );
});

const colors = colorsFor('plain', 'light');
const switches = (
  <>
    <Toggle label="Off" value={false} onChange={() => {}} />
    <Toggle label="On" value onChange={() => {}} />
  </>
);

test('on iOS the switch thumb is card on a control or accent track', async () => {
  const find = await render(switches);
  expect(find('Off')).toMatchObject({ thumbTintColor: colors.card, tintColor: colors.control });
  expect(find('On')).toMatchObject({ thumbTintColor: colors.card, onTintColor: colors.mark });
  expect(find('Off').style).toContainEqual(
    expect.objectContaining({ backgroundColor: colors.control }),
  );
});

test('on Android the overhanging switch thumb never matches the row behind it', async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  const find = await render(switches);
  expect(find('Off').thumbTintColor ?? find('Off').thumbColor).toBe(colors.muted);
  expect(find('On').thumbTintColor ?? find('On').thumbColor).toBe(colors.mark);
});
