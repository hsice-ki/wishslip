import { act } from 'react';
import { StyleSheet, useColorScheme } from 'react-native';
import type { ViewStyle } from 'react-native';
import { createRoot } from 'test-renderer';

import { ThemeMark } from '../ThemeMark';
import { ThemeProvider } from '../theming';
import { accents } from '@/lib/theme';
import type { Scheme } from '@/lib/theme';
import type { Theme } from '@/lib/types';

/** Every colour a mark paints with, whether it draws by fill, border or shadow. */
async function colours(theme: Theme, around: Theme) {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const root = createRoot();
  await act(async () =>
    root.render(
      <ThemeProvider value={around}>
        <ThemeMark theme={theme} />
      </ThemeProvider>,
    ),
  );
  const painted = root.container.queryAll(() => true).flatMap((node) => {
    const style = (StyleSheet.flatten(node.props.style) ?? {}) as ViewStyle;
    return [
      style.backgroundColor,
      style.borderTopColor,
      style.borderBottomColor,
      String(style.boxShadow ?? '').match(/#[0-9A-F]{6}/i)?.[0],
    ].filter((colour) => colour && colour !== 'transparent');
  });
  return [...new Set(painted)];
}

describe.each<Scheme>(['light', 'dark'])('%s mode', (scheme) => {
  beforeEach(() => jest.mocked(useColorScheme).mockReturnValue(scheme));

  test.each(Object.keys(accents) as Theme[])(
    'the %s mark keeps its own accent on a screen with another theme',
    async (theme) => {
      const around: Theme = theme === 'plain' ? 'christmas' : 'plain';
      expect(await colours(theme, around)).toEqual([accents[theme][scheme]]);
    },
  );

  test('a theme this app does not know is drawn as Plain', async () => {
    expect(await colours('newer' as Theme, 'christmas')).toEqual([accents.plain[scheme]]);
  });
});
