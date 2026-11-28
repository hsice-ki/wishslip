import { router, Stack } from 'expo-router';
import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import type { PressableProps, StyleProp, TextInputProps, TextProps, ViewStyle } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated from 'react-native-reanimated';
import type { AnimatedRef } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemeProvider, themeData, useTheme } from './theming';
import type { Theme } from '@/lib/types';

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

type TProps = TextProps & { variant?: keyof typeof variants; muted?: boolean };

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

export const pointer = (Platform.OS === 'web' ? { cursor: 'pointer' } : {}) as ViewStyle;

type ButtonProps = Omit<PressableProps, 'style' | 'children'> & {
  label: string;
  kind?: 'primary' | 'secondary' | 'quiet';
  busy?: boolean;
  style?: StyleProp<ViewStyle>;
};

export function Button({ label, kind = 'secondary', busy, disabled, style, ...props }: ButtonProps) {
  const { colors } = useTheme();
  const off = !!disabled || !!busy;
  const color = kind === 'primary' ? colors.onAccent : colors.ink;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: off, busy: !!busy }}
      disabled={off}
      {...props}
      style={({ pressed }) => [
        styles.button,
        !off && pointer,
        kind === 'primary' && { backgroundColor: colors.accent },
        kind === 'secondary' && { borderWidth: 1, borderColor: colors.muted },
        { opacity: off ? 0.5 : pressed ? 0.75 : 1 },
        style,
      ]}
    >
      {busy ? <ActivityIndicator color={color} /> : null}
      <T variant="wish" style={{ color, textAlign: 'center' }}>
        {label}
      </T>
    </Pressable>
  );
}

/** Text that navigates. */
export function TextLink({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.link, pointer, { opacity: pressed ? 0.6 : 1 }]}
    >
      <T style={{ textDecorationLine: 'underline' }}>{label}</T>
    </Pressable>
  );
}

type FieldProps = TextInputProps & { label: string; hint?: string };

export function Field({ label, hint, style, multiline, ...props }: FieldProps) {
  const { colors } = useTheme();
  return (
    <View style={styles.field}>
      <T variant="small" muted>
        {label}
      </T>
      <TextInput
        accessibilityLabel={label}
        accessibilityHint={hint}
        placeholderTextColor={colors.muted}
        selectionColor={colors.mark}
        multiline={multiline}
        {...props}
        style={[
          styles.input,
          multiline && styles.multiline,
          { color: colors.ink, borderColor: colors.muted, backgroundColor: colors.card },
          style,
        ]}
      />
      {hint ? (
        <T variant="small" muted>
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
              style={[
                styles.chip,
                pointer,
                {
                  borderColor: selected ? colors.mark : colors.line,
                  borderWidth: selected ? 2 : 1,
                  backgroundColor: colors.card,
                  opacity: option.disabled ? 0.5 : 1,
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

export function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}

type ScreenProps = {
  theme?: Theme;
  documentTitle: string;
  back?: boolean;
  children: ReactNode;
  scrollRef?: AnimatedRef<Animated.ScrollView>;
};

export function Screen(props: ScreenProps) {
  return (
    <ThemeProvider value={props.theme ?? 'plain'}>
      <ScreenBody {...props} />
    </ThemeProvider>
  );
}

function ScreenBody({ documentTitle, back = true, children, scrollRef }: ScreenProps) {
  const { theme, colors } = useTheme();
  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: colors.ground }]} {...themeData(theme)}>
      <Stack.Screen options={{ title: documentTitle }} />
      <KeyboardAvoidingView
        style={styles.fill}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Animated.ScrollView
          ref={scrollRef}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.content}
        >
          {back ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Back"
              onPress={goBack}
              style={[styles.back, pointer]}
            >
              <T>‹ Back</T>
            </Pressable>
          ) : null}
          {children}
        </Animated.ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function Sheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const { theme, colors } = useTheme();
  return (
    <Modal transparent visible animationType="none" onRequestClose={onClose}>
      <GestureHandlerRootView style={styles.fill}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.backdrop}
          {...themeData(theme)}
        >
          <View
            accessibilityViewIsModal
            aria-label={title}
            style={[styles.sheet, { backgroundColor: colors.card }]}
          >
            <Animated.ScrollView
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.sheetContent}
            >
              <View style={styles.between}>
                <T variant="heading" style={styles.grow}>
                  {title}
                </T>
                <Button kind="quiet" label="Close" onPress={onClose} />
              </View>
              {children}
            </Animated.ScrollView>
          </View>
        </KeyboardAvoidingView>
      </GestureHandlerRootView>
    </Modal>
  );
}

export function Notice({ text, children }: { text: string | null; children?: ReactNode }) {
  const { colors } = useTheme();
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

export function Loading({ label }: { label: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.state}>
      <ActivityIndicator color={colors.mark} />
      <T muted>{label}</T>
    </View>
  );
}

export function ErrorState({
  title,
  message,
  onRetry,
  children,
}: {
  title: string;
  message: string;
  onRetry?: () => void;
  children?: ReactNode;
}) {
  return (
    <View style={styles.state} role="alert">
      <T variant="heading" style={styles.center}>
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
  grow: { flex: 1 },
  center: { textAlign: 'center' },
  content: { width: '100%', maxWidth: 720, alignSelf: 'center', padding: 16, gap: 16 },
  back: { minHeight: 44, minWidth: 44, justifyContent: 'center', alignSelf: 'flex-start' },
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
  link: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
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
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  section: { gap: 8 },
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: {
    width: '100%',
    maxWidth: 720,
    maxHeight: '90%',
    alignSelf: 'center',
    borderTopLeftRadius: 14,
    borderTopRightRadius: 14,
    boxShadow: '0px -4px 16px rgba(0,0,0,0.2)',
  },
  sheetContent: { padding: 16, paddingBottom: 32, gap: 16 },
  notice: { borderWidth: 1, borderRadius: 10, padding: 12, gap: 8 },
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
});
