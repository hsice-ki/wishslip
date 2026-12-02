import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { DateField } from './DateField';
import { Button, Choices, ConfirmButton, Field, Notice, Sheet, styles, T } from './ui';
import { api, ApiError, DATE_INCOMPLETE, errorMessage } from '@/lib/api';
import type { ListPatch } from '@/lib/api';
import { deleteList } from '@/lib/owner';
import { storage } from '@/lib/storage';
import { defaultThemes, extraThemeOptions, occasionNames, themeNames } from '@/lib/theme';
import type { List, Occasion } from '@/lib/types';
import { useLoad } from '@/lib/useLoad';
import { formatDate, isRealDate, latestDate, listChanges, tomorrowUtc } from '@/lib/wishes';

type Props = {
  list: List;
  token: string;
  onClose: () => void;
  onSaved: (list: List) => void;
  /** The server knows something this screen does not, such as the list having ended. */
  onStale: () => void;
  onCopyEditLink: () => void;
};

export function ListSettings({ list, token, onClose, onSaved, onStale, onCopyEditLink }: Props) {
  const main = list.kind === 'main';
  const extras = useLoad(() => storage.extraThemes());
  const [title, setTitle] = useState(list.title);
  const [ownerName, setOwnerName] = useState(list.ownerName ?? '');
  const [occasion, setOccasion] = useState<Occasion>(list.occasion ?? 'other');
  const [theme, setTheme] = useState(list.theme);
  const [date, setDate] = useState(list.eventDate ?? '');
  // Remounts the browser date input when the date is removed by button.
  const [dateVersion, setDateVersion] = useState(0);
  const [dateError, setDateError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // The current theme stays listed even if it was since switched off in Settings.
  const themes = [
    ...defaultThemes,
    ...extraThemeOptions.filter((t) => extras.data?.includes(t) || t === list.theme),
  ];

  async function save() {
    if (!title.trim()) return setMessage('Give the list a title.');
    if (date && !isRealDate(date)) return setDateError(DATE_INCOMPLETE);
    const changes: ListPatch = listChanges(list, {
      title: title.trim(),
      ownerName,
      theme,
      occasion,
      eventDate: date || null,
    });
    if (Object.keys(changes).length === 0) return onClose();
    setBusy(true);
    setMessage(null);
    setDateError(null);
    try {
      onSaved((await api.updateList(list.id, token, changes)).list);
    } catch (error) {
      setBusy(false);
      // The server owns the date rules, so a refused date is explained beside the field.
      const ended =
        'eventDate' in changes && error instanceof ApiError && error.code === 'conflict';
      if (ended || (error instanceof ApiError && error.field === 'eventDate')) {
        setDateError(errorMessage(error));
      } else {
        setMessage(`Your changes were not saved. ${errorMessage(error)}`);
      }
      if (ended) onStale();
    }
  }

  return (
    <Sheet title="List settings" onClose={onClose}>
      <Field label="Title" value={title} onChangeText={setTitle} maxLength={80} />
      <Field
        label="Your name on this list (optional)"
        hint="Friends see it with the list. Leave it empty to remove it."
        value={ownerName}
        onChangeText={setOwnerName}
        maxLength={40}
        autoComplete="given-name"
      />
      {main ? null : (
        <>
          <Choices
            label="Occasion"
            value={occasion}
            onChange={setOccasion}
            options={(Object.keys(occasionNames) as Occasion[]).map((value) => ({
              value,
              label: occasionNames[value],
            }))}
          />
          {list.ended ? (
            <View style={styles.section}>
              <T>Date: {list.eventDate ? formatDate(list.eventDate) : 'none'}</T>
              <T variant="small" muted>
                The date is locked because this list has ended. Close this, then choose what happens
                to the list.
              </T>
            </View>
          ) : (
            <View style={styles.section}>
              <DateField
                key={dateVersion}
                value={date}
                min={tomorrowUtc()}
                max={latestDate()}
                onChange={(value) => {
                  setDate(value);
                  setDateError(null);
                }}
              />
              {date ? (
                <Button
                  label="Remove date"
                  onPress={() => {
                    setDate('');
                    setDateError(null);
                    setDateVersion((n) => n + 1);
                  }}
                />
              ) : null}
            </View>
          )}
          {/* Outside the branch: a 409 locks the field and its message must stay visible. */}
          <Notice text={dateError} />
        </>
      )}
      <Choices
        label="Theme"
        value={theme}
        onChange={setTheme}
        options={themes.map((value) => ({ value, label: themeNames[value] }))}
      />
      <Notice text={message} />
      <Button kind="primary" label="Save changes" busy={busy} onPress={save} />
      <View style={styles.section}>
        <T variant="small" muted>
          Your edit link is the only way to change this list on another device. Keep it private.
        </T>
        <Button label="Copy edit link" onPress={onCopyEditLink} />
      </View>
      {main ? null : <DeleteList list={list} token={token} />}
    </Sheet>
  );
}

function DeleteList({ list, token }: { list: List; token: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function destroy() {
    setBusy(true);
    setError(null);
    try {
      await deleteList(list.id, token);
      router.replace('/');
    } catch (e) {
      setError(`The list was not deleted. ${errorMessage(e)}`);
      setBusy(false);
    }
  }

  return (
    <ConfirmButton
      label="Delete list"
      question={`Delete ${list.title} and all its wishes? This cannot be undone.`}
      confirmLabel="Yes, delete list"
      busy={busy}
      onConfirm={destroy}
    >
      <Notice text={error} />
    </ConfirmButton>
  );
}
