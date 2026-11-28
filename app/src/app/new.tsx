import { router, useNavigation } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { DateField } from '@/components/DateField';
import { ThemeProvider } from '@/components/theming';
import { ThemeMark } from '@/components/ThemeMark';
import { Button, Choices, ErrorState, Field, Loading, Notice, Screen, styles, T } from '@/components/ui';
import { ApiError, errorMessage } from '@/lib/api';
import { flash } from '@/lib/flash';
import { createList, MAIN_ELSEWHERE } from '@/lib/owner';
import { storage } from '@/lib/storage';
import { defaultThemes, extraThemeOptions, occasionNames, themeNames } from '@/lib/theme';
import type { ListKind, Occasion, Theme } from '@/lib/types';
import { useLoad } from '@/lib/useLoad';
import { isRealDate, latestDate, localToday } from '@/lib/wishes';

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
  const navigation = useNavigation();
  const device = useLoad(async () => {
    const mainId = await storage.mainListId();
    return {
      // An unreadable key still means this device has a main wishlist.
      hasMain: !!mainId && (await storage.editToken(mainId).then(Boolean, () => true)),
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
      if (date < localToday()) return setMessage('Pick a date that has not passed.');
      if (date > latestDate()) return setMessage('Pick a date within the next 5 years.');
    }
    setBusy(true);
    setMessage(null);
    setDateError(null);
    try {
      const { openId, message: done } = await createList({
        kind,
        title: title.trim(),
        theme,
        ...(kind === 'occasion' ? { occasion, eventDate: date || undefined } : {}),
      });
      // Going elsewhere while this ran wins over opening the new list.
      if (!navigation.isFocused()) return;
      flash(openId!, done);
      router.replace({ pathname: '/l/[id]', params: { id: openId! } });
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
      {kind === 'occasion' ? (
        <DateField value={date} onChange={setDate} min={localToday()} max={latestDate()} />
      ) : null}
      {kind === 'occasion' ? <Notice text={dateError} /> : null}
      <View style={styles.field}>
        <Choices
          label="Theme"
          value={theme}
          onChange={setTheme}
          options={options.map((value) => ({ value, label: themeNames[value] }))}
        />
        <View style={styles.inline}>
          <ThemeMark theme={theme} />
          <T variant="small" muted style={styles.grow}>
            This mark shows beside your list title.
          </T>
        </View>
      </View>
      <Notice text={message} />
      <Button kind="primary" label="Create list" busy={busy} onPress={submit} />
    </View>
  );
}
