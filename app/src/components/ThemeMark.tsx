import { View } from 'react-native';
import type { ViewStyle } from 'react-native';

import { useTheme } from './theming';
import type { Theme } from '@/lib/types';

/** One small header mark per theme, drawn with views so it needs no image or icon font. */
export function ThemeMark({ theme }: { theme: Theme }) {
  const { colors } = useTheme();
  const fill = colors.accent;
  const box = (style: ViewStyle, key?: number) => (
    <View key={key} style={[{ position: 'absolute', backgroundColor: fill }, style]} />
  );
  const dot = (size: number, left: number, top: number, key?: number) =>
    box({ width: size, height: size, borderRadius: size / 2, left, top }, key);
  const triangle = (top: number, down = false) => (
    <View
      style={{
        position: 'absolute',
        left: 2,
        top,
        width: 0,
        height: 0,
        borderLeftWidth: 12,
        borderRightWidth: 12,
        borderLeftColor: 'transparent',
        borderRightColor: 'transparent',
        ...(down
          ? { borderTopWidth: 20, borderTopColor: fill }
          : { borderBottomWidth: 20, borderBottomColor: fill }),
      }}
    />
  );

  const marks: Record<Theme, React.ReactNode> = {
    plain: dot(16, 6, 6),
    birthday: (
      <>
        {box({ width: 12, height: 15, left: 8, top: 12, borderRadius: 2 })}
        {box({ width: 2, height: 4, left: 13, top: 9 })}
        {box({
          width: 7,
          height: 7,
          left: 10.5,
          top: 2,
          borderRadius: 4,
          borderTopLeftRadius: 0,
          transform: [{ rotate: '45deg' }],
        })}
      </>
    ),
    christmas: (
      <>
        {triangle(1)}
        {box({ width: 5, height: 6, left: 11.5, top: 21 })}
      </>
    ),
    valentines: (
      <>
        {dot(13, 2, 4)}
        {dot(13, 13, 4)}
        {box({ width: 13, height: 13, left: 7.5, top: 8.5, transform: [{ rotate: '45deg' }] })}
      </>
    ),
    hanukkah: (
      <>
        {triangle(1)}
        {triangle(7, true)}
      </>
    ),
    // The inset shadow leaves a crescent that works on any background.
    eid: (
      <View
        style={{
          position: 'absolute',
          left: 2,
          top: 2,
          width: 24,
          height: 24,
          borderRadius: 12,
          boxShadow: `inset 9px -3px 0px 0px ${fill}`,
        }}
      />
    ),
    diwali: (
      <>
        {box({
          width: 24,
          height: 12,
          left: 2,
          top: 15,
          borderBottomLeftRadius: 12,
          borderBottomRightRadius: 12,
        })}
        {dot(8, 10, 4)}
      </>
    ),
  };

  return (
    <View
      style={{ width: 28, height: 28 }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      aria-hidden
    >
      {marks[theme] ?? marks.plain}
    </View>
  );
}
