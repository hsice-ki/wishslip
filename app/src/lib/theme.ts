import type { Occasion, Theme } from './types';

export type Scheme = 'light' | 'dark';

export const base = {
  light: {
    ground: '#F2F3F0',
    card: '#FFFFFF',
    ink: '#1E2629',
    muted: '#5A6468',
    line: '#D9DDDA',
    control: '#788286',
    hover: '#E4E7E4',
    danger: '#B3261E',
  },
  dark: {
    ground: '#15191B',
    card: '#1F2528',
    ink: '#ECEFEE',
    muted: '#A3ADB1',
    line: '#323A3E',
    control: '#737E83',
    hover: '#2B3337',
    danger: '#F2958C',
  },
};

/** The status bar text contrasts with the ground drawn behind it. */
export const statusBarStyle = (scheme: Scheme) => (scheme === 'dark' ? 'light' : 'dark');

export const accents: Record<Theme, Record<Scheme, string>> = {
  plain: { light: '#2C6E74', dark: '#6FB3B9' },
  birthday: { light: '#C98D10', dark: '#E0A83A' },
  christmas: { light: '#1E6B47', dark: '#5FB48A' },
  valentines: { light: '#B8344F', dark: '#E37D92' },
  hanukkah: { light: '#2F5FB3', dark: '#7DA2E6' },
  eid: { light: '#7A5B12', dark: '#D2B56A' },
  diwali: { light: '#B24A12', dark: '#EE9661' },
};

export const themeNames: Record<Theme, string> = {
  plain: 'Plain',
  birthday: 'Birthday',
  christmas: 'Christmas',
  valentines: "Valentine's",
  hanukkah: 'Hanukkah',
  eid: 'Eid',
  diwali: 'Diwali',
};

export const defaultThemes: Theme[] = ['plain', 'birthday', 'christmas', 'valentines'];
export const extraThemeOptions: Theme[] = ['hanukkah', 'eid', 'diwali'];

export const occasionNames: Record<Occasion, string> = {
  birthday: 'Birthday',
  christmas: 'Christmas',
  valentines: "Valentine's",
  other: 'Other',
};

export function colorsFor(theme: Theme, scheme: Scheme) {
  const c = base[scheme];
  // An unknown theme from a newer server falls back to Plain.
  const accent = (accents[theme] ?? accents.plain)[scheme];
  // Birthday gold is under 3:1 on light ground, so rings and outlines switch to ink.
  const weakAccent = theme === 'birthday' && scheme === 'light';
  const onAccent = scheme === 'dark' ? base.dark.ground : weakAccent ? c.ink : '#FFFFFF';
  return { ...c, accent, onAccent, mark: weakAccent ? c.ink : accent };
}

export type Colors = ReturnType<typeof colorsFor>;
