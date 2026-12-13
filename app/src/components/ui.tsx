import { Link, router, Stack, useFocusEffect } from 'expo-router';
import type { Href } from 'expo-router';
import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { ComponentRef, ReactNode, Ref, RefObject } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import type {
  GestureResponderEvent,
  PressableProps,
  StyleProp,
  TextInputProps,
  TextProps,
  ViewStyle,
} from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated from 'react-native-reanimated';
import type { AnimatedRef } from 'react-native-reanimated';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemeProvider, themeData, useTheme } from './theming';
import type { Note, Say } from '@/lib/flash';
import { openShop } from '@/lib/links';
import type { Theme } from '@/lib/types';

const web = Platform.OS === 'web';
/** Room always kept under content for a toast of a few lines, so one leaving moves nothing. */
const TOAST_ROOM = 128;
/** Props only the DOM understands, left off native views. */
const onWeb = (props: object) => (web ? props : {});
const focus = (node: unknown, options?: FocusOptions) => {
  if (web) (node as HTMLElement | null)?.focus(options);
};

/** Gives a pressable that is neither a button nor a link the web hover style. */
export const hoverable = onWeb({ dataSet: { wsHover: 'true' } });

export const fonts = {
  regular: 'HankenGrotesk_400Regular',
  medium: 'HankenGrotesk_500Medium',
  semibold: 'HankenGrotesk_600SemiBold',
};

const variants = StyleSheet.create({
  title: { fontFamily: fonts.semibold, fontSize: 28, lineHeight: 34 },
  heading: { fontFamily: fonts.semibold, fontSize: 20, lineHeight: 26 },
  wish: { fontFamily: fonts.medium, fontSize: 16, lineHeight: 21 },
  body: { fontFamily: fonts.regular, fontSize: 16, lineHeight: 23 },
  small: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 18 },
});

/**
 * Whether buttons fit beside a title: gutters 32, theme mark 28 and two gaps 16, then room for a
 * 280 title and the owner's two buttons (228), both of which grow with the system font size.
 */
export const fitsBeside = (width: number, fontScale: number) =>
  width >= 76 + (280 + 228) * fontScale;

export function useBeside() {
  const { width, fontScale } = useWindowDimensions();
  return fitsBeside(width, fontScale);
}

type TProps = TextProps & {
  variant?: keyof typeof variants;
  muted?: boolean;
  ref?: Ref<ComponentRef<typeof Text>>;
};

export function T({ variant = 'body', muted, style, ...props }: TProps) {
  const { colors } = useTheme();
  const heading = variant === 'title' || variant === 'heading';
  return (
    <Text
      accessibilityRole={heading ? 'header' : undefined}
      {...(heading && Platform.OS === 'web'
        ? ({ 'aria-level': variant === 'title' ? 1 : 2 } as object)
        : {})}
      {...props}
      style={[variants[variant], { color: muted ? colors.muted : colors.ink }, style]}
    />
  );
}

type TapProps = PressableProps & {
  /** Where it navigates: a real anchor on web. An http address is a shop page in a new tab. */
  href?: Href;
  replace?: boolean;
  ref?: Ref<ComponentRef<typeof View>>;
};

/** The one pressable that can also be a link. */
export function Tap({ href, replace, ...props }: TapProps) {
  if (!href) return <Pressable {...props} />;
  if (typeof href === 'string' && /^https?:/i.test(href)) {
    const external = web
      ? // Without the link role, a button role would render a <button> and drop the address.
        { href, role: 'link', hrefAttrs: { target: '_blank', rel: 'noopener noreferrer' } }
      : { onPress: () => openShop(href) };
    return <Pressable {...props} {...(external as PressableProps)} />;
  }
  const { style, ...rest } = props;
  return (
    <Link href={href} replace={replace} push={!replace} asChild>
      <Anchor {...rest} look={style} />
    </Link>
  );
}

// Link's prop merge drops a function style, so the style travels as `look`.
function Anchor({
  look,
  style: _,
  role,
  ...props
}: PressableProps & { look?: PressableProps['style'] }) {
  // Native keeps the caller's accessibilityRole instead of the link role Link adds.
  return <Pressable {...props} {...onWeb({ role })} style={look} />;
}

type ButtonProps = Omit<TapProps, 'style' | 'children'> & {
  label: string;
  /** `danger` is for actions that delete. */
  kind?: 'primary' | 'secondary' | 'quiet' | 'danger';
  busy?: boolean;
  style?: StyleProp<ViewStyle>;
};

export function Button({ label, kind = 'secondary', busy, disabled, style, ...props }: ButtonProps) {
  const { colors } = useTheme();
  const off = !!disabled || !!busy;
  const color =
    kind === 'primary' ? colors.onAccent : kind === 'danger' ? colors.danger : colors.ink;
  return (
    <Tap
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: off, busy: !!busy }}
      disabled={off}
      // A filled button underlines on hover, since a background tint would replace its accent.
      {...(kind === 'primary' ? onWeb({ dataSet: { wsFill: 'true' } }) : {})}
      {...props}
      style={({ pressed }) => [
        styles.button,
        kind === 'primary' && { backgroundColor: colors.accent },
        kind === 'secondary' && { borderWidth: 1, borderColor: colors.control },
        // The heavier edge keeps delete buttons apart without relying on colour.
        kind === 'danger' && { borderWidth: 2, borderColor: colors.danger },
        { opacity: off ? 0.5 : pressed ? 0.75 : 1 },
        style,
      ]}
    >
      {busy ? <ActivityIndicator color={color} /> : null}
      <T variant="wish" style={{ color, textAlign: 'center' }}>
        {label}
      </T>
    </Tap>
  );
}

/** A destructive button that asks first. Focus moves to Cancel, and back again after it. */
export function ConfirmButton({
  label,
  question,
  confirmLabel,
  busy,
  disabled,
  onConfirm,
  children,
}: {
  label: string;
  question: string;
  confirmLabel: string;
  busy?: boolean;
  disabled?: boolean;
  onConfirm: () => void;
  /** Shown between the question and the answers, for an error. */
  children?: ReactNode;
}) {
  const [confirming, setConfirming] = useState(false);
  // The trigger before the swap, Cancel after it.
  const target = useRef<ComponentRef<typeof View>>(null);
  const swapped = useRef(false);
  useLayoutEffect(() => {
    if (swapped.current) focus(target.current);
  }, [confirming]);
  function swap(next: boolean) {
    swapped.current = true;
    setConfirming(next);
  }

  // The keys stop React reusing one button's DOM node for the other.
  if (!confirming) {
    return (
      <Button
        key="ask"
        ref={target}
        kind="danger"
        label={label}
        disabled={disabled}
        onPress={() => swap(true)}
      />
    );
  }
  return (
    <View key="confirm" style={styles.section}>
      <T>{question}</T>
      {children}
      <View style={styles.wrap}>
        <Button
          kind="danger"
          label={confirmLabel}
          busy={busy}
          disabled={disabled}
          onPress={onConfirm}
        />
        <Button
          ref={target}
          kind="quiet"
          label="Cancel"
          disabled={busy || disabled}
          onPress={() => swap(false)}
        />
      </View>
    </View>
  );
}

/** Text that navigates. */
export function TextLink({ label, href }: { label: string; href: Href }) {
  return (
    <Tap
      accessibilityRole="link"
      accessibilityLabel={label}
      href={href}
      style={({ pressed }) => [styles.link, { opacity: pressed ? 0.6 : 1 }]}
    >
      <T style={{ textDecorationLine: 'underline' }}>{label}</T>
    </Tap>
  );
}

/** A field name. On web a <label> tied to the input with this id. */
export function Label({ htmlFor, children }: { htmlFor: string; children: string }) {
  const text = (
    <T variant="small" muted>
      {children}
    </T>
  );
  return web ? createElement('label', { htmlFor, style: { alignSelf: 'flex-start' } }, text) : text;
}

type FieldProps = TextInputProps & { label: string; hint?: string };

export function Field({ label, hint, style, multiline, ...props }: FieldProps) {
  const { colors } = useTheme();
  const id = useId();
  const hintId = `${id}hint`;
  return (
    <View style={styles.field}>
      <Label htmlFor={id}>{label}</Label>
      <TextInput
        // accessibilityHint does nothing on web.
        {...onWeb({ id, 'aria-describedby': hint ? hintId : undefined })}
        accessibilityLabel={label}
        accessibilityHint={hint}
        placeholderTextColor={colors.muted}
        selectionColor={colors.mark}
        multiline={multiline}
        {...props}
        style={[
          styles.input,
          multiline && styles.multiline,
          { color: colors.ink, borderColor: colors.control, backgroundColor: colors.card },
          style,
        ]}
      />
      {hint ? (
        <T variant="small" muted id={hintId}>
          {hint}
        </T>
      ) : null}
    </View>
  );
}

export function Choices<V extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: V; label: string; disabled?: boolean }[];
  value: V;
  onChange: (value: V) => void;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.field} role="group" aria-label={label}>
      <T variant="small" muted>
        {label}
      </T>
      <View style={styles.wrap}>
        {options.map((option) => {
          const selected = option.value === value;
          return (
            // A toggle button, because react-native-web gives radios no space-bar activation.
            <Pressable
              key={option.value}
              role="button"
              aria-label={`${label}: ${option.label}`}
              aria-pressed={selected}
              accessibilityState={{ selected, disabled: !!option.disabled }}
              disabled={option.disabled}
              onPress={() => onChange(option.value)}
              style={({ pressed }) => [
                styles.chip,
                {
                  borderColor: selected ? colors.mark : colors.control,
                  borderWidth: selected ? 2 : 1,
                  backgroundColor: colors.card,
                  opacity: option.disabled ? 0.5 : pressed ? 0.75 : 1,
                },
              ]}
            >
              <T variant={selected ? 'wish' : 'body'}>{option.label}</T>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** An on/off control in token colours. Each platform needs its own drawing to stay visible. */
export function Toggle({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean;
  onChange: (value: boolean) => void;
}) {
  const { colors } = useTheme();
  const track = value ? colors.mark : colors.control;
  if (web) {
    // react-native-web's Switch has a fixed thumb shadow, and its thumb overhangs the track.
    return createElement(
      'button',
      {
        type: 'button',
        role: 'switch',
        'aria-checked': value,
        'aria-label': label,
        onClick: (event: MouseEvent) => {
          // A pressable row around the switch would toggle it a second time.
          event.stopPropagation();
          onChange(!value);
        },
        style: toggle.button,
      },
      createElement(
        'span',
        {
          style: {
            ...toggle.track,
            backgroundColor: track,
            justifyContent: value ? 'flex-end' : 'flex-start',
          },
        },
        createElement('span', { style: { ...toggle.thumb, backgroundColor: colors.card } }),
      ),
    );
  }
  // Android's thumb overhangs a see-through track, so the thumb itself must show on the row.
  const androidThumb = value ? colors.mark : colors.muted;
  return (
    <Switch
      accessibilityLabel={label}
      value={value}
      onValueChange={onChange}
      trackColor={{ true: colors.mark, false: colors.control }}
      // iOS fills the off track from this prop, not from trackColor.
      ios_backgroundColor={colors.control}
      thumbColor={Platform.OS === 'android' ? androidThumb : colors.card}
      hitSlop={12}
    />
  );
}

// DOM styles for the web switch. Forced colours would otherwise erase both shapes.
const toggle = {
  button: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: 52,
    height: 44,
    flexShrink: 0,
    padding: 0,
    border: 0,
    borderRadius: 10,
    backgroundColor: 'transparent',
    cursor: 'pointer',
  },
  track: {
    display: 'flex',
    alignItems: 'center',
    width: 44,
    height: 24,
    borderRadius: 12,
    padding: '0 3px',
    forcedColorAdjust: 'none',
  },
  thumb: { width: 18, height: 18, borderRadius: 9, forcedColorAdjust: 'none' },
};

/** A real <header> on web. Native has no such element. */
export function Header({ children }: { children: ReactNode }) {
  if (!web) return <>{children}</>;
  return createElement('header', { style: { display: 'flex', flexDirection: 'column' } }, children);
}

function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}

/** Props for a control that goes back. On web it is a link home that prefers history. */
export function backLink(): Pick<TapProps, 'href' | 'replace' | 'onPress'> {
  if (!web) return { onPress: goBack };
  return {
    href: '/',
    replace: true,
    onPress: (event: GestureResponderEvent) => {
      const click = event as unknown as MouseEvent;
      // A modified click opens the link in a new tab, so leave it to the browser.
      if (click.metaKey || click.ctrlKey || click.shiftKey || !router.canGoBack()) return;
      click.preventDefault();
      router.back();
    },
  };
}

/** The screen's <main>, so a sheet or toast can hand focus back to it. */
const MainContext = createContext<RefObject<ComponentRef<typeof View> | null> | null>(null);

/** Lets an open sheet draw the screen's toast in its own layer, above the backdrop. */
const SheetHost = createContext<{ toast: ReactNode; cover: () => () => void } | null>(null);

/** Where a toast is drawn: on the screen, under an open sheet, or inside one. */
const Layer = createContext<'screen' | 'covered' | 'sheet'>('screen');

type ScreenProps = {
  theme?: Theme;
  documentTitle: string;
  back?: boolean;
  children: ReactNode;
  scrollRef?: AnimatedRef<Animated.ScrollView>;
  /** `Toast`s, laid over the bottom of the screen. */
  toast?: ReactNode;
  /** Main actions, pinned under the page so they never scroll away. Toasts sit above them. */
  bar?: ReactNode;
};

export function Screen(props: ScreenProps) {
  return (
    <ThemeProvider value={props.theme ?? 'plain'}>
      <ScreenBody {...props} />
    </ThemeProvider>
  );
}

function ScreenBody({ documentTitle, back = true, children, scrollRef, toast, bar }: ScreenProps) {
  const { theme, colors } = useTheme();
  const main = useRef<ComponentRef<typeof View>>(null);
  const [sheets, setSheets] = useState(0);
  const cover = useCallback(() => {
    setSheets((n) => n + 1);
    return () => setSheets((n) => n - 1);
  }, []);
  const [docked, setDocked] = useState(0);
  // A taller toast gets its own height, so the last row can still be scrolled clear of it.
  // Both sit inside the safe area, which already covers the bottom inset.
  const room = Math.max(TOAST_ROOM, docked + 16);
  // Stack options do not reach document.title.
  useFocusEffect(
    useCallback(() => {
      if (web) document.title = documentTitle;
    }, [documentTitle]),
  );
  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: colors.ground }]} {...themeData(theme)}>
      <Stack.Screen options={{ title: documentTitle }} />
      <KeyboardAvoidingView
        style={styles.fill}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.fill}>
          <Animated.ScrollView
            ref={scrollRef}
            keyboardShouldPersistTaps="handled"
            // Browsers then scroll a focused control clear of the toast.
            style={toast ? (onWeb({ scrollPaddingBottom: room }) as ViewStyle) : undefined}
            contentContainerStyle={[styles.content, !!toast && { paddingBottom: room }]}
          >
            {back ? (
              <Header>
                <Tap
                  accessibilityRole="button"
                  accessibilityLabel="Back"
                  {...backLink()}
                  style={styles.back}
                >
                  <T>‹ Back</T>
                </Tap>
              </Header>
            ) : null}
            <View ref={main} {...onWeb({ role: 'main' })} style={styles.main}>
              <MainContext.Provider value={main}>
                <SheetHost.Provider value={{ toast, cover }}>{children}</SheetHost.Provider>
              </MainContext.Provider>
            </View>
          </Animated.ScrollView>
          {toast ? (
            <View style={styles.dock}>
              <View
                style={styles.dockColumn}
                onLayout={(event) => setDocked(event.nativeEvent.layout.height)}
              >
                <MainContext.Provider value={main}>
                  <Layer.Provider value={sheets ? 'covered' : 'screen'}>{toast}</Layer.Provider>
                </MainContext.Provider>
              </View>
            </View>
          ) : null}
        </View>
        {bar ? (
          <View style={[styles.bar, { backgroundColor: colors.card, borderColor: colors.line }]}>
            <View style={styles.barColumn}>{bar}</View>
          </View>
        ) : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function Sheet({
  title,
  onClose,
  children,
  footer,
  closeLabel = 'Close',
  dismissOutside,
  menu,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** The sheet's main action, pinned under the scrolling part. */
  footer?: ReactNode;
  closeLabel?: string;
  /** A tap beside the panel closes it. Off for forms, where a stray tap would lose typing. */
  dismissOutside?: boolean;
  /** A small drop-down under the screen's top right corner, with no heading of its own. */
  menu?: boolean;
}) {
  const { theme, colors } = useTheme();
  const headingId = useId();
  const heading = useRef<ComponentRef<typeof Text>>(null);
  const panel = useRef<ComponentRef<typeof View>>(null);
  const main = useContext(MainContext);
  const host = useContext(SheetHost);
  const cover = host?.cover;
  useLayoutEffect(() => cover?.(), [cover]);
  // Android 15+ and iOS draw the sheet under the system bar, outside any SafeAreaView.
  const { bottom } = useSafeAreaInsets();
  // Read during the first render, before anything in the sheet takes focus.
  const [opener] = useState(() => (web ? (document.activeElement as HTMLElement | null) : null));

  useEffect(() => {
    if (!web) return;
    // A focused control that disappears or turns disabled would drop focus to the page.
    const watch = new MutationObserver(() => {
      const active = document.activeElement;
      if (!active || active === document.body || active.matches(':disabled')) {
        // No scroll: this can fire while someone is further down the form.
        focus(heading.current, { preventScroll: true });
      }
    });
    // The parent of the panel, so the toast above it is watched too.
    watch.observe((panel.current as unknown as HTMLElement).parentElement!, {
      subtree: true,
      childList: true,
      attributeFilter: ['disabled'],
    });
    return () => {
      watch.disconnect();
      const page = main?.current as unknown as HTMLElement | null | undefined;
      // After the modal's focus trap has let go.
      setTimeout(() => restoreFocus(opener, page));
    };
  }, [main, opener]);

  return (
    <Modal
      transparent
      visible
      animationType="none"
      onRequestClose={onClose}
      onShow={() => focus(heading.current)}
      // These reach the element with role="dialog".
      {...onWeb(menu ? { 'aria-label': title } : { 'aria-labelledby': headingId })}
    >
      <GestureHandlerRootView style={styles.fill}>
        <KeyboardAvoidingView
          // Android too: a short sheet would otherwise sit wholly behind the keyboard.
          behavior={web ? undefined : 'padding'}
          style={styles.backdrop}
          // Here rather than on the panel, so VoiceOver reaches the toast beside it.
          accessibilityViewIsModal
          {...themeData(theme)}
        >
          {dismissOutside ? (
            <Pressable
              accessible={false}
              tabIndex={-1}
              onPress={onClose}
              style={StyleSheet.absoluteFill}
            />
          ) : null}
          {menu ? (
            <SafeAreaView edges={['top']} style={styles.menuArea}>
              <View
                ref={panel}
                aria-label={web ? undefined : title}
                style={[styles.menu, { backgroundColor: colors.card }]}
              >
                {children}
              </View>
            </SafeAreaView>
          ) : (
          <>
          {/* Its own room above the panel, so a toast never covers the sheet's controls. */}
          {host?.toast ? (
            <SafeAreaView edges={['top']} style={styles.grows}>
              <View style={styles.aboveSheet}>
                <Layer.Provider value="sheet">{host.toast}</Layer.Provider>
              </View>
            </SafeAreaView>
          ) : null}
          <View
            ref={panel}
            aria-label={web ? undefined : title}
            style={[styles.sheet, { backgroundColor: colors.card }]}
          >
            {/* Outside the scroll view, so Close stays reachable on a long form. */}
            <View style={[styles.between, styles.sheetHead]}>
              <T
                ref={heading}
                id={headingId}
                variant="heading"
                style={styles.grow}
                {...onWeb({ tabIndex: -1 })}
              >
                {title}
              </T>
              <Button kind="quiet" label={closeLabel} onPress={onClose} />
            </View>
            <Animated.ScrollView
              style={styles.sheetScroll}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={[
                styles.sheetContent,
                { paddingBottom: footer ? 16 : styles.sheetContent.paddingBottom + bottom },
              ]}
            >
              {children}
            </Animated.ScrollView>
            {footer ? (
              <View style={[styles.sheetFoot, { borderColor: colors.line, paddingBottom: 12 + bottom }]}>
                {footer}
              </View>
            ) : null}
          </View>
          </>
          )}
        </KeyboardAvoidingView>
      </GestureHandlerRootView>
    </Modal>
  );
}

function restoreFocus(
  opener: HTMLElement | null,
  page: HTMLElement | null | undefined,
  options?: FocusOptions,
) {
  // Another sheet opened in the meantime and owns focus.
  if (document.querySelector('[role="dialog"]')) return;
  if (opener?.isConnected && opener !== document.body && !opener.matches(':disabled')) {
    return opener.focus(options);
  }
  // The opener is gone, or the sheet opened by itself: start again at the page heading.
  const title = page?.querySelector('h1');
  title?.setAttribute('tabindex', '-1');
  // Safari does not focus a tapped button, so a missing opener must not scroll the page away.
  title?.focus(options ?? { preventScroll: opener === document.body });
}

// iOS has no live regions, so it needs the message spoken.
function useAnnounce(message: string | Note | null) {
  useEffect(() => {
    if (Platform.OS !== 'ios' || !message) return;
    AccessibilityInfo.announceForAccessibility(
      typeof message === 'string' ? message : message.text,
    );
  }, [message]);
}

/** Long enough to notice the message and read it slowly. */
export const readingTime = (text: string) => 5000 + 60 * text.length;

type FocusMove = { currentTarget: Node; relatedTarget: HTMLElement | null };

/** A status message for `Screen`'s `toast`: laid over the page, with no motion to reduce. */
export function Toast({
  note: latest,
  onDismiss,
  children,
}: {
  note: Note | null;
  onDismiss: () => void;
  /** An action beside Dismiss. */
  children?: ReactNode;
}) {
  const { colors } = useTheme();
  const main = useContext(MainContext);
  const layer = useContext(Layer);
  // A sheet shows only what happens while it is open. Earlier messages wait on the screen.
  const [earlier] = useState(() => (layer === 'sheet' ? latest : null));
  const note = layer === 'covered' || latest === earlier ? null : latest;
  // The room above a sheet holds two lines beside one button, so an action waits for the screen.
  const short = layer === 'sheet';
  // Held per note, so a pointer left resting on the spot does not hold the next one.
  const [hovered, setHovered] = useState<Note | null>(null);
  const [focused, setFocused] = useState<Note | null>(null);
  const held = hovered === note || focused === note;
  const dismiss = useRef(onDismiss);
  dismiss.current = onDismiss;
  const within = useRef(false);
  const from = useRef<HTMLElement | null>(null);
  useAnnounce(note);

  useEffect(() => {
    if (!note || note.keep || held) return;
    const timer = setTimeout(() => dismiss.current(), readingTime(note.text));
    return () => clearTimeout(timer);
  }, [note, held]);

  // The focused button leaves with the message, which would drop focus to the page.
  useLayoutEffect(() => {
    if (note || !within.current) return;
    within.current = false;
    const page = main?.current as unknown as HTMLElement | null | undefined;
    setTimeout(() => {
      if (document.activeElement !== document.body) return;
      restoreFocus(from.current, page, { preventScroll: true });
    });
  }, [main, note]);

  const watch = onWeb({
    onPointerEnter: () => setHovered(note),
    onPointerLeave: () => setHovered(null),
    onFocus: ({ currentTarget, relatedTarget }: FocusMove) => {
      if (!currentTarget.contains(relatedTarget)) from.current = relatedTarget;
      within.current = true;
      setFocused(note);
    },
    onBlur: ({ currentTarget, relatedTarget }: FocusMove) => {
      // No destination means the button was removed or the window lost focus.
      if (relatedTarget && !currentTarget.contains(relatedTarget)) within.current = false;
      setFocused(null);
    },
  });

  return (
    <View
      {...watch}
      style={
        note
          ? [
              styles.notice,
              styles.toast,
              short && styles.toastShort,
              { borderColor: colors.mark, backgroundColor: colors.card },
            ]
          : null
      }
    >
      {/* Stays mounted so screen readers hear the text when it appears. */}
      <View
        aria-live="polite"
        accessibilityLiveRegion="polite"
        style={note ? [styles.toastText, short && styles.toastTextShort] : null}
      >
        {note ? <T>{note.text}</T> : null}
      </View>
      {note ? (
        <View style={styles.toastActions}>
          {short ? null : children}
          <Button kind="quiet" label="Dismiss" onPress={() => dismiss.current()} />
        </View>
      ) : null}
    </View>
  );
}

/** One note at a time, and the toast that shows it, for `Screen`'s `toast`. */
export function useToast(first?: () => Note | null) {
  const [note, setNote] = useState<Note | null>(first ?? null);
  const say = useCallback<Say>((text, keep) => setNote(text ? { text, keep } : null), []);
  return { note, say, toast: <Toast note={note} onDismiss={() => say(null)} /> };
}

/** A message that belongs beside a field or a form, in the flow of the page. */
export function Notice({ text, children }: { text: string | null; children?: ReactNode }) {
  const { colors } = useTheme();
  useAnnounce(text);
  // The live region stays mounted so screen readers hear the text when it appears.
  return (
    <View aria-live="polite" accessibilityLiveRegion="polite">
      {text ? (
        <View style={[styles.notice, { borderColor: colors.mark, backgroundColor: colors.card }]}>
          <T>{text}</T>
          {children}
        </View>
      ) : null}
    </View>
  );
}

/** Pass `page` when this is all the screen shows, so the screen still has its h1. */
export function Loading({ label, page }: { label: string; page?: boolean }) {
  const { colors } = useTheme();
  const h1 = page ? { accessibilityRole: 'header' as const, ...onWeb({ 'aria-level': 1 }) } : {};
  return (
    <View style={styles.state}>
      <ActivityIndicator color={colors.mark} />
      <T muted {...h1}>
        {label}
      </T>
    </View>
  );
}

export function ErrorState({
  title,
  message,
  onRetry,
  page,
  children,
}: {
  title: string;
  message: string;
  onRetry?: () => void;
  /** This error is the whole screen, so its title is the h1. */
  page?: boolean;
  children?: ReactNode;
}) {
  return (
    <View style={styles.state} role="alert">
      <T variant={page ? 'title' : 'heading'} style={styles.center}>
        {title}
      </T>
      <T muted style={styles.center}>
        {message}
      </T>
      {onRetry ? <Button label="Try again" onPress={onRetry} /> : null}
      {children}
    </View>
  );
}

export function Empty({ text, children }: { text: string; children?: ReactNode }) {
  return (
    <View style={styles.state}>
      <T muted style={styles.center}>
        {text}
      </T>
      {children}
    </View>
  );
}

export const styles = StyleSheet.create({
  fill: { flex: 1 },
  // Without minWidth, one long word pushes the controls beside it off a web screen.
  grow: { flex: 1, minWidth: 0 },
  center: { textAlign: 'center' },
  content: { width: '100%', maxWidth: 720, alignSelf: 'center', padding: 16, gap: 16 },
  main: { gap: 16 },
  back: {
    minHeight: 44,
    minWidth: 44,
    justifyContent: 'center',
    alignSelf: 'flex-start',
    // The hover tint gets some room while the text stays on the gutter.
    marginLeft: -8,
    paddingHorizontal: 8,
    borderRadius: 10,
  },
  button: {
    minHeight: 44,
    minWidth: 44,
    borderRadius: 10,
    paddingHorizontal: 16,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  link: {
    minHeight: 44,
    justifyContent: 'center',
    alignSelf: 'flex-start',
    marginLeft: -8,
    paddingHorizontal: 8,
    borderRadius: 10,
  },
  field: { gap: 4 },
  input: {
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontFamily: fonts.regular,
    fontSize: 16,
  },
  multiline: { minHeight: 88, textAlignVertical: 'top' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    minHeight: 44,
    minWidth: 44,
    borderRadius: 8,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
  },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  section: { gap: 8 },
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: {
    width: '100%',
    maxWidth: 720,
    maxHeight: '90%',
    flexShrink: 1,
    alignSelf: 'center',
    borderTopLeftRadius: 14,
    borderTopRightRadius: 14,
    boxShadow: '0px -4px 16px rgba(0,0,0,0.2)',
  },
  sheetHead: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4 },
  sheetScroll: { flexGrow: 0, flexShrink: 1 },
  sheetContent: { padding: 16, paddingTop: 8, paddingBottom: 32, gap: 16 },
  sheetFoot: { borderTopWidth: 1, paddingHorizontal: 16, paddingTop: 12, gap: 8 },
  bar: { borderTopWidth: 1, alignItems: 'center' },
  barColumn: { width: '100%', maxWidth: 720, paddingHorizontal: 16, paddingVertical: 12, gap: 8 },
  notice: { borderWidth: 1, borderRadius: 10, padding: 12, gap: 8 },
  dock: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    pointerEvents: 'box-none',
  },
  dockColumn: {
    width: '100%',
    maxWidth: 720,
    paddingHorizontal: 16,
    paddingBottom: 12,
    gap: 8,
    pointerEvents: 'box-none',
  },
  toast: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' },
  // The button's own padding spaces it, which leaves the text 16px more.
  toastShort: { flexWrap: 'nowrap', paddingVertical: 4, paddingRight: 4, gap: 0 },
  toastText: { flexGrow: 1, flexShrink: 1, flexBasis: 200 },
  toastTextShort: { flexBasis: 0 },
  grows: { flexGrow: 1, pointerEvents: 'box-none' },
  // 64 clears the screen's padding and its header button.
  menuArea: {
    flex: 1,
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
    alignItems: 'flex-end',
    paddingHorizontal: 16,
    paddingTop: 64,
    pointerEvents: 'box-none',
  },
  menu: { minWidth: 200, borderRadius: 14, padding: 8, boxShadow: '0px 4px 16px rgba(0,0,0,0.2)' },
  // 64 holds a two-line toast. A longer one pushes the panel down rather than cover it.
  aboveSheet: {
    flexGrow: 1,
    justifyContent: 'flex-end',
    minHeight: 64,
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
    paddingHorizontal: 16,
    paddingVertical: 4,
    pointerEvents: 'box-none',
  },
  toastActions: { flexDirection: 'row', gap: 8, marginLeft: 'auto' },
  state: { paddingVertical: 32, alignItems: 'center', gap: 12 },
  row: {
    minHeight: 56,
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  stacked: { flexDirection: 'column', alignItems: 'stretch' },
  menuButton: {
    width: 44,
    height: 44,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  menuLine: { width: 20, height: 2, borderRadius: 1 },
});
