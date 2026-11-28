import { router } from 'expo-router';
import { createElement, useState } from 'react';
import { Platform, View } from 'react-native';

import { ThemeProvider, useTheme } from '@/components/theming';
import { ThemeMark } from '@/components/ThemeMark';
import { Button, Choices, ErrorState, Field, Loading, Notice, Screen, styles, T } from '@/components/ui';
import { ApiError, errorMessage } from '@/lib/api';
import { createList, MAIN_ELSEWHERE } from '@/lib/owner';
import { storage } from '@/lib/storage';
import { defaultThemes, extraThemeOptions, occasionNames, themeNames } from '@/lib/theme';
import type { ListKind, Occasion, Theme } from '@/lib/types';
import { useLoad } from '@/lib/useLoad';
import { earliestDate, isRealDate } from '@/lib/wishes';

export default function NewList() {
  const [theme, setTheme] = useState<Theme>('plain');
  return (
    <Screen theme={theme} documentTitle="New list · Wishslip">
      <ThemeProvider value={theme}>
        <T variant="title">New list</T>
        <Form theme={theme} setTheme={setTheme} />
      </ThemeProvider>
    </Screen>
  );
}

function Form({ theme, setTheme }: { theme: Theme; setTheme: (theme: Theme) => void }) {
  const device = useLoad(async () => {
    const mainId = await storage.mainListId();
    return {
      hasMain: !!(mainId && (await storage.editToken(mainId))),
      themes: await storage.extraThemes(),
    };
  });
  const [kind, setKind] = useState<ListKind>('occasion');
  const [occasion, setOccasion] = useState<Occasion>('birthday');
  const [title, setTitle] = useState('');
  const [date, setDate] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [dateError, setDateError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!device.data) {
    return device.loading ? (
      <Loading label="Loading" />
    ) : (
      <ErrorState
        title="This form did not load"
        message="Wishslip could not read this device. Try again."
        onRetry={device.reload}
      />
    );
  }
  const { hasMain, themes } = device.data;
  const options = [...defaultThemes, ...extraThemeOptions.filter((t) => themes.includes(t))];

  function pickOccasion(next: Occasion) {
    setOccasion(next);
    setTheme(next === 'other' ? 'plain' : next);
  }

  async function submit() {
    if (!title.trim()) return setMessage('Give the list a title.');
    if (kind === 'occasion' && date) {
      if (!isRealDate(date)) return setMessage('Write the date as year-month-day, like 2027-03-14.');
      if (date < earliestDate()) return setMessage('Pick a date that has not passed.');
    }
    setBusy(true);
    setMessage(null);
    setDateError(null);
    try {
      const { list, saved } = await createList({
        kind,
        title: title.trim(),
        theme,
        ...(kind === 'occasion' ? { occasion, eventDate: date || undefined } : {}),
      });
      router.replace({
        pathname: '/l/[id]',
        params: saved
          ? { id: list.id, message: 'List created' }
          : {
              id: list.id,
              message: 'This device would not save your edit rights. Copy the edit link now.',
            },
      });
    } catch (error) {
      setBusy(false);
      // The server words its own date rules, so show that text beside the date.
      if (error instanceof ApiError && error.code === 'bad_request' && /date/i.test(error.message)) {
        return setDateError(error.message);
      }
      setMessage(
        error instanceof ApiError && error.code === 'conflict' && kind === 'main'
          ? `${MAIN_ELSEWHERE}.`
          : `The list was not created. ${errorMessage(error)}`,
      );
    }
  }

  return (
    <View style={styles.section}>
      <Choices
        label="Kind of list"
        value={kind}
        onChange={setKind}
        options={[
          { value: 'occasion', label: 'Occasion list' },
          { value: 'main', label: 'Main wishlist', disabled: hasMain },
        ]}
      />
      {hasMain ? (
        <T variant="small" muted>
          You already have a main wishlist.
        </T>
      ) : null}
      {kind === 'occasion' ? (
        <Choices
          label="Occasion"
          value={occasion}
          onChange={pickOccasion}
          options={(Object.keys(occasionNames) as Occasion[]).map((value) => ({
            value,
            label: occasionNames[value],
          }))}
        />
      ) : null}
      <Field
        label="Title"
        placeholder={kind === 'main' ? 'My wishlist' : "Sam's birthday"}
        value={title}
        onChangeText={setTitle}
        maxLength={80}
      />
      {kind === 'occasion' ? <DateField value={date} onChange={setDate} /> : null}
      {kind === 'occasion' ? <Notice text={dateError} /> : null}
      <Choices
        label="Theme"
        value={theme}
        onChange={setTheme}
        options={options.map((value) => ({ value, label: themeNames[value] }))}
      />
      <ThemeMark theme={theme} />
      <Notice text={message} />
      <Button kind="primary" label="Create list" busy={busy} onPress={submit} />
    </View>
  );
}

/** Browsers have a date picker built in. Phones get a plain text field. */
function DateField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const { colors } = useTheme();
  if (Platform.OS !== 'web') {
    return (
      <Field
        label="Date (optional)"
        placeholder="2027-03-14"
        hint="Year-month-day"
        value={value}
        onChangeText={onChange}
        maxLength={10}
        keyboardType="numbers-and-punctuation"
      />
    );
  }
  return (
    <View style={{ gap: 4 }}>
      <T variant="small" muted>
        Date (optional)
      </T>
      {createElement('input', {
        type: 'date',
        'aria-label': 'Date (optional)',
        value,
        min: earliestDate(),
        onChange: (event: { target: { value: string } }) => onChange(event.target.value),
        style: {
          minHeight: 44,
          padding: '0 12px',
          border: `1px solid ${colors.muted}`,
          borderRadius: 10,
          background: colors.card,
          color: colors.ink,
          font: '16px HankenGrotesk_400Regular, sans-serif',
        },
      })}
    </View>
  );
}
