import { act, useState } from 'react';
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { Pressable } from 'react-native';

import { DateField } from '../DateField';
import { installWebStyles } from '../theming';
import {
  Button,
  Choices,
  ConfirmButton,
  ErrorState,
  Field,
  Loading,
  Screen,
  Sheet,
  TextLink,
  Toast,
  Toggle,
  readingTime,
  useToast,
} from '../ui';
import type { Note } from '@/lib/flash';
import { colorsFor } from '@/lib/theme';

// ui.tsx borrows one view from each, and the real packages need a native runtime.
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { ScrollView: require('react-native-web').ScrollView },
}));
jest.mock('react-native-gesture-handler', () => ({
  GestureHandlerRootView: require('react-native-web').View,
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: require('react-native-web').View,
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

jest.mock('expo-router', () => ({
  ...jest.requireActual('expo-router'),
  // Both need a navigator around them.
  Stack: { Screen: () => null },
  useFocusEffect: (effect: () => void) => jest.requireActual('react').useEffect(effect, [effect]),
}));

let root: Root;
let page: HTMLDivElement;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  page = document.body.appendChild(document.createElement('div'));
  root = createRoot(page);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = '';
});

const render = (node: ReactNode) => act(() => root.render(node));
const one = <E extends Element = HTMLElement>(selector: string) => {
  const found = document.querySelectorAll<E>(selector);
  expect(found).toHaveLength(1);
  return found[0];
};
const button = (name: string) => one<HTMLButtonElement>(`button[aria-label="${name}"]`);
const click = (element: HTMLElement) => act(() => element.click());
const focusOn = (element: HTMLElement) => act(() => element.focus());
const settle = () => act(() => new Promise<void>((done) => setTimeout(done, 10)));

test('navigation renders real anchors and actions render buttons', () => {
  render(
    <>
      <Button label="Settings" href="/settings" />
      <TextLink label="Privacy Policy" href="/legal/privacy" />
      <Button label="Save name" onPress={() => {}} />
    </>,
  );
  expect(one('a[aria-label="Settings"]').getAttribute('href')).toBe('/settings');
  expect(one('a[aria-label="Privacy Policy"]').getAttribute('href')).toBe('/legal/privacy');
  expect(button('Save name').type).toBe('button');
});

test('a shop address opens in a new tab without a handle on this one', () => {
  render(<Button label="Shop" href={'https://shop.example/item' as '/'} />);
  const link = one('a');
  expect(link.getAttribute('href')).toBe('https://shop.example/item');
  expect(link.getAttribute('target')).toBe('_blank');
  expect(link.getAttribute('rel')).toBe('noopener noreferrer');
});

test('disabled and busy buttons are disabled', () => {
  render(
    <>
      <Button label="Open edit link" disabled />
      <Button label="Create list" busy />
    </>,
  );
  expect(button('Open edit link').disabled).toBe(true);
  expect(button('Create list').disabled).toBe(true);
});

test('a field has a real label and its hint describes the input', () => {
  render(<Field label="Edit link" hint="Paste a link." />);
  const input = one<HTMLInputElement>('input');
  expect(input.labels?.[0].textContent).toBe('Edit link');
  const hint = document.getElementById(input.getAttribute('aria-describedby')!);
  expect(hint?.textContent).toBe('Paste a link.');
});

test('the date field words its range in English and describes the input with it', () => {
  render(<DateField value="" onChange={() => {}} min="2026-11-29" max="2031-11-28" />);
  const input = one<HTMLInputElement>('input[type="date"]');
  expect(input.labels?.[0].textContent).toBe('Date (optional)');
  const hint = document.getElementById(input.getAttribute('aria-describedby')!);
  expect(hint?.textContent).toBe('Pick a date from November 29, 2026 to November 28, 2031.');
});

test('chips report which one is pressed', () => {
  render(
    <Choices
      label="Theme"
      value="plain"
      onChange={() => {}}
      options={[
        { value: 'plain', label: 'Plain' },
        { value: 'eid', label: 'Eid', disabled: true },
      ]}
    />,
  );
  expect(button('Theme: Plain').getAttribute('aria-pressed')).toBe('true');
  expect(button('Theme: Eid').disabled).toBe(true);
});

function Row({ onRow }: { onRow: () => void }) {
  const [on, setOn] = useState(false);
  return (
    <Pressable tabIndex={-1} onPress={onRow}>
      <Toggle label="Eid theme" value={on} onChange={setOn} />
    </Pressable>
  );
}

test('a switch is a named button that toggles once inside a pressable row', () => {
  const onRow = jest.fn();
  render(<Row onRow={onRow} />);
  const control = one<HTMLButtonElement>('button[role="switch"][aria-label="Eid theme"]');
  expect(control.type).toBe('button');
  expect(control.getAttribute('aria-checked')).toBe('false');
  click(control);
  expect(control.getAttribute('aria-checked')).toBe('true');
  // The browser turns these keys into a click on the button, so the row must not act on them.
  for (const key of ['Enter', ' ']) {
    act(() => {
      control.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      control.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true }));
    });
  }
  expect(onRow).not.toHaveBeenCalled();
});

test('a switch paints its track and thumb from tokens, with no shadow', () => {
  const rgb = (hex: string) =>
    `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;
  const colors = colorsFor('plain', 'light');
  render(<Row onRow={() => {}} />);
  const control = one('[role="switch"]');
  const track = control.firstElementChild as HTMLElement;
  const thumb = track.firstElementChild as HTMLElement;
  expect(track.style.backgroundColor).toBe(rgb(colors.control));
  expect(track.style.justifyContent).toBe('flex-start');
  expect(thumb.style.backgroundColor).toBe(rgb(colors.card));
  click(control);
  expect(track.style.backgroundColor).toBe(rgb(colors.mark));
  expect(track.style.justifyContent).toBe('flex-end');
  for (const part of [control, track, thumb]) expect(part.style.boxShadow).toBe('');
});

test('a screen sets the page title and has one main, a header and one h1', () => {
  render(
    <Screen documentTitle="Page not found · Wishslip">
      <ErrorState page title="Page not found" message="Check the link." />
    </Screen>,
  );
  expect(document.title).toBe('Page not found · Wishslip');
  expect(one('main h1').textContent).toBe('Page not found');
  one('h1');
  expect(one('header a').getAttribute('href')).toBe('/');
});

test('a loading screen still has an h1', () => {
  render(<Loading page label="Loading list" />);
  expect(one('h1').textContent).toBe('Loading list');
});

test('confirming moves focus to Cancel, and Cancel moves it back', () => {
  const onConfirm = jest.fn();
  render(
    <ConfirmButton
      label="Delete list"
      question="Delete it?"
      confirmLabel="Yes, delete list"
      onConfirm={onConfirm}
    />,
  );
  click(button('Delete list'));
  expect(document.activeElement).toBe(button('Cancel'));
  click(button('Cancel'));
  expect(document.activeElement).toBe(button('Delete list'));
  expect(onConfirm).not.toHaveBeenCalled();
});

function Opener({ auto = false }: { auto?: boolean }) {
  const [open, setOpen] = useState(auto);
  const [off, setOff] = useState(false);
  return (
    <Screen documentTitle="List">
      <ErrorState page title="My list" message="" />
      <Button label="List settings" onPress={() => setOpen(true)} />
      {open ? (
        <Sheet title="Settings sheet" onClose={() => setOpen(false)}>
          <Button label="Move earlier" disabled={off} onPress={() => setOff(true)} />
        </Sheet>
      ) : null}
    </Screen>
  );
}

test('a sheet is named, takes focus on its heading and gives it back', async () => {
  render(<Opener />);
  focusOn(button('List settings'));
  click(button('List settings'));
  await settle();
  const dialog = one('[role="dialog"]');
  const heading = document.getElementById(dialog.getAttribute('aria-labelledby')!)!;
  expect(heading.textContent).toBe('Settings sheet');
  expect(document.activeElement).toBe(heading);

  // The focused button turns disabled: focus stays in the sheet.
  focusOn(button('Move earlier'));
  click(button('Move earlier'));
  await settle();
  expect(document.activeElement).toBe(heading);

  click(button('Close'));
  await settle();
  expect(document.activeElement).toBe(button('List settings'));
});

test('a sheet that opened by itself hands focus to the page heading', async () => {
  render(<Opener auto />);
  await settle();
  expect(document.activeElement?.textContent).toBe('Settings sheet');
  click(button('Close'));
  await settle();
  expect(document.activeElement).toBe(one('h1'));
});

test('the web style layer covers hover, pressed and disabled', () => {
  installWebStyles();
  const css = document.getElementById('ws-styles')!.textContent!;
  expect(css).toContain('@media (hover:hover)');
  expect(css).toContain('cursor:not-allowed');
  expect(css).toContain('text-decoration:underline');
});

function Toasting({ first, onDismiss }: { first: Note; onDismiss?: () => void }) {
  const [note, setNote] = useState<Note | null>(null);
  const dismiss = () => {
    onDismiss?.();
    setNote(null);
  };
  return (
    <Screen documentTitle="List" toast={<Toast note={note} onDismiss={dismiss} />}>
      <ErrorState page title="My list" message="" />
      <Button label="Star" onPress={() => setNote({ ...first })} />
    </Screen>
  );
}

const region = () => one('[aria-live="polite"]');
const wait = (ms: number) => act(() => jest.advanceTimersByTime(ms));

describe('toast', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  test('fills a live region that was already there, outside the scrolling page', () => {
    render(<Toasting first={{ text: 'Wish starred' }} />);
    const live = region();
    expect(live.textContent).toBe('');
    click(button('Star'));
    expect(region()).toBe(live);
    expect(live.textContent).toBe('Wish starred');
    expect(one('main').contains(live)).toBe(false);
  });

  test('leaves after the reading time, and a repeat starts the time again', () => {
    render(<Toasting first={{ text: 'Wish starred' }} />);
    const time = readingTime('Wish starred');
    expect(time).toBeGreaterThanOrEqual(5000);
    click(button('Star'));
    wait(time - 1);
    click(button('Star'));
    wait(time - 1);
    expect(region().textContent).toBe('Wish starred');
    wait(1);
    expect(region().textContent).toBe('');
    expect(document.querySelector('[aria-label="Dismiss"]')).toBeNull();
  });

  test('a message to keep stays until Dismiss, and focus goes back', () => {
    const onDismiss = jest.fn();
    render(<Toasting first={{ text: 'Not saved.', keep: true }} onDismiss={onDismiss} />);
    focusOn(button('Star'));
    click(button('Star'));
    wait(600_000);
    expect(onDismiss).not.toHaveBeenCalled();
    focusOn(button('Dismiss'));
    click(button('Dismiss'));
    wait(1);
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(region().textContent).toBe('');
    expect(document.activeElement).toBe(button('Star'));
  });

  test('waits while it has focus, then carries on', () => {
    render(<Toasting first={{ text: 'Wish starred' }} />);
    click(button('Star'));
    focusOn(button('Dismiss'));
    wait(600_000);
    expect(region().textContent).toBe('Wish starred');
    focusOn(button('Star'));
    wait(readingTime('Wish starred'));
    expect(region().textContent).toBe('');
  });
});

function SheetToasting() {
  const { say, toast } = useToast();
  const [open, setOpen] = useState(false);
  const [refresh, setRefresh] = useState<Note | null>(null);
  return (
    <Screen
      documentTitle="List"
      toast={
        <>
          {toast}
          <Toast note={refresh} onDismiss={() => setRefresh(null)}>
            <Button label="Try again" />
          </Toast>
        </>
      }
    >
      <ErrorState page title="My list" message="" />
      <Button label="Star" onPress={() => say('Wish starred')} />
      <Button label="Edit" onPress={() => setOpen(true)} />
      {open ? (
        <Sheet title="Edit wish" onClose={() => setOpen(false)}>
          <Button label="Move later" onPress={() => say('Order saved')} />
          <Button label="Reload" onPress={() => setRefresh({ text: 'Stale', keep: true })} />
        </Sheet>
      ) : null}
    </Screen>
  );
}

describe('toast over a sheet', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  const shown = () =>
    [...document.querySelectorAll('[aria-live="polite"]')].filter((e) => e.textContent);

  test('a message said while it is open shows inside the dialog, once', () => {
    render(<SheetToasting />);
    click(button('Edit'));
    click(button('Move later'));
    expect(shown()).toHaveLength(1);
    expect(one('[role="dialog"]').contains(shown()[0])).toBe(true);
    // Closing hands the same message to the screen's live region.
    click(button('Close'));
    expect(shown().map((e) => e.textContent)).toEqual(['Order saved']);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    wait(readingTime('Order saved'));
    expect(shown()).toHaveLength(0);
  });

  test('inside a sheet it sits above the panel and is never clamped', () => {
    render(<SheetToasting />);
    click(button('Edit'));
    click(button('Move later'));
    const [live] = shown();
    const heading = one('[role="dialog"] h2');
    expect(live.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const text = live.firstElementChild!;
    expect(getComputedStyle(text).getPropertyValue('-webkit-line-clamp')).toBe('');
    expect(text.textContent).toBe('Order saved');
  });

  test('an action stays off the sheet and is back once it closes', () => {
    render(<SheetToasting />);
    click(button('Edit'));
    click(button('Reload'));
    expect(shown().map((e) => e.textContent)).toEqual(['Stale']);
    expect(document.querySelector('[aria-label="Try again"]')).toBeNull();
    click(button('Close'));
    expect(button('Try again')).toBeTruthy();
  });

  test('an earlier message waits under the sheet and comes back after it', () => {
    render(<SheetToasting />);
    click(button('Star'));
    click(button('Edit'));
    expect(shown()).toHaveLength(0);
    wait(600_000);
    click(button('Close'));
    expect(shown().map((e) => e.textContent)).toEqual(['Wish starred']);
  });

  test('Dismiss inside the sheet clears it and keeps focus in the sheet', async () => {
    render(<SheetToasting />);
    click(button('Edit'));
    click(button('Move later'));
    focusOn(button('Dismiss'));
    click(button('Dismiss'));
    // The mutation observer reports in a microtask.
    await act(async () => {});
    expect(shown()).toHaveLength(0);
    expect(one('[role="dialog"]').contains(document.activeElement)).toBe(true);
  });
});

test('delete buttons are drawn apart from other buttons', () => {
  render(
    <>
      <ConfirmButton label="Delete list" question="?" confirmLabel="Yes" onConfirm={() => {}} />
      <Button label="Keep this list" />
    </>,
  );
  const edge = (name: string) => getComputedStyle(button(name)).borderTopWidth;
  expect(edge('Delete list')).toBe('2px');
  expect(edge('Keep this list')).toBe('1px');
});
