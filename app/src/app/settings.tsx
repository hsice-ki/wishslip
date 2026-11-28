import { router } from 'expo-router';
import { useState } from 'react';
import { Platform, Pressable, Switch, View } from 'react-native';

import { ThemeMark } from '@/components/ThemeMark';
import { useTheme } from '@/components/theming';
import {
  Button,
  Empty,
  ErrorState,
  Field,
  Loading,
  Notice,
  pointer,
  Screen,
  styles,
  T,
  TextLink,
} from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { copy, editLink } from '@/lib/links';
import { importEditLink, importMessage } from '@/lib/owner';
import { EditKeyError, storage } from '@/lib/storage';
import { extraThemeOptions, themeNames } from '@/lib/theme';
import type { Theme } from '@/lib/types';
import { useLoad } from '@/lib/useLoad';
import { parseEditLink } from '@/lib/wishes';

export default function Settings() {
  const [imported, setImported] = useState(0);
  return (
    <Screen documentTitle="Settings · Wishslip">
      <T variant="title">Settings</T>
      <Name />
      <Themes />
      <OpenEditLink onOpened={() => setImported((n) => n + 1)} />
      <EditLinks key={imported} />
      <View>
        <TextLink label="Privacy Policy" onPress={() => router.push('/legal/privacy')} />
        <TextLink label="Terms of Service" onPress={() => router.push('/legal/terms')} />
      </View>
    </Screen>
  );
}

function Name() {
  const [name, setName] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const loaded = useLoad(async () => {
    setName(await storage.firstName());
    return true;
  });

  async function save() {
    const stored = await storage.setFirstName(name);
    setMessage(stored ? 'Name saved' : 'This device would not save your name.');
  }

  return (
    <View style={styles.section}>
      <T variant="heading">First name</T>
      {loaded.loading && !loaded.data ? (
        <Loading label="Loading your name" />
      ) : (
        <>
          <Field
            label="Your first name (optional)"
            hint="Shown on lists you make and filled in when you claim a wish."
            value={name}
            onChangeText={setName}
            maxLength={40}
            autoComplete="given-name"
            onSubmitEditing={save}
          />
          <Button label="Save name" onPress={save} />
        </>
      )}
      <Notice text={message} />
    </View>
  );
}

function Themes() {
  const { colors } = useTheme();
  const { data, loading, reload, setData } = useLoad(() => storage.extraThemes());
  const [message, setMessage] = useState<string | null>(null);

  async function toggle(theme: Theme, on: boolean) {
    setData((all) => (on ? [...all, theme] : all.filter((t) => t !== theme)));
    const stored = await storage.setThemeEnabled(theme, on);
    setMessage(
      stored
        ? `${themeNames[theme]} theme ${on ? 'added to' : 'removed from'} new lists`
        : 'This device would not save that choice.',
    );
  }

  return (
    <View style={styles.section}>
      <T variant="heading">Themes</T>
      <T variant="small" muted>
        Add more themes to the picker when you make a list.
      </T>
      {!data ? (
        loading ? (
          <Loading label="Loading themes" />
        ) : (
          <ErrorState title="Themes did not load" message="Try again." onRetry={reload} />
        )
      ) : (
        extraThemeOptions.map((theme) => (
          // The whole row toggles for a large target. The switch stays the one focusable control.
          <Pressable
            key={theme}
            tabIndex={-1}
            accessible={false}
            onPress={() => toggle(theme, !data.includes(theme))}
            style={[styles.row, pointer, { backgroundColor: colors.card }]}
          >
            <ThemeMark theme={theme} />
            <T style={styles.grow}>{themeNames[theme]}</T>
            <Switch
              accessibilityLabel={`${themeNames[theme]} theme`}
              value={data.includes(theme)}
              onValueChange={(on) => toggle(theme, on)}
              trackColor={{ true: colors.mark, false: colors.muted }}
              thumbColor={colors.card}
              {...((Platform.OS === 'web' ? { activeThumbColor: colors.card } : {}) as object)}
              hitSlop={12}
            />
          </Pressable>
        ))
      )}
      <Notice text={message} />
    </View>
  );
}

/** Works without universal links: copy the link anywhere, paste it here. */
function OpenEditLink({ onOpened }: { onOpened: () => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function open() {
    if (busy) return;
    const link = parseEditLink(text);
    if (!link) {
      return setMessage('Paste the whole edit link. It contains /e/ and a secret part after #.');
    }
    setBusy(true);
    setMessage(null);
    try {
      const { saved } = await importEditLink(link.id, link.token);
      setText('');
      onOpened();
      if (!saved) {
        return setMessage(
          'This device would not save the link. You can edit the list until you close Wishslip.',
        );
      }
      router.push({ pathname: '/l/[id]', params: { id: link.id, message: 'Edit link opened' } });
    } catch (error) {
      setMessage(`The edit link did not open. ${importMessage(error)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.section}>
      <T variant="heading">Open an edit link</T>
      <Field
        label="Edit link"
        hint="Paste a link from another device to edit that list here."
        value={text}
        onChangeText={setText}
        onSubmitEditing={open}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        inputMode="url"
      />
      <Button label="Open edit link" busy={busy} disabled={!text.trim()} onPress={open} />
      <Notice text={message} />
    </View>
  );
}

function EditLinks() {
  const { colors } = useTheme();
  const [message, setMessage] = useState<string | null>(null);
  const { data, error, loading, reload } = useLoad(async () => {
    const ids = await storage.ownedListIds();
    return Promise.all(
      ids.map(async (id) => {
        const token = await storage.editToken(id).catch(() => null);
        // Without a token this reads as a viewer, which is enough for the name.
        const title = await api.getList(id, token).then(
          (d) => d.list.title,
          () => null,
        );
        return { id, token, title };
      }),
    );
  });

  async function copyLink(link: string) {
    setMessage(
      (await copy(link)) ? 'Edit link copied' : `Copy this edit link and keep it private: ${link}`,
    );
  }

  const missing = data?.some((entry) => entry.title === null);

  return (
    <View style={styles.section}>
      <T variant="heading">Edit links</T>
      <T variant="small" muted>
        An edit link opens your list on another device. Anyone who has it can change the list, so
        keep it private.
      </T>
      <Notice text={message} />
      {!data ? (
        loading ? (
          <Loading label="Loading your lists" />
        ) : (
          <ErrorState title="Edit links did not load" message={errorMessage(error)} onRetry={reload} />
        )
      ) : data.length === 0 ? (
        <Empty text="Make a list first, then copy its edit link here." />
      ) : (
        <>
          {data.map(({ id, token, title }) => (
            <View key={id} style={[styles.row, { backgroundColor: colors.card }]}>
              <T style={styles.grow}>{title ?? `List ${id.slice(0, 6)}`}</T>
              {token ? (
                <Button
                  label="Copy edit link"
                  accessibilityLabel={`Copy edit link for ${title ?? id}`}
                  onPress={() => copyLink(editLink(id, token))}
                />
              ) : (
                <T variant="small" muted style={styles.grow}>
                  {new EditKeyError().message}
                </T>
              )}
            </View>
          ))}
          {missing ? (
            <ErrorState
              title="Some list names did not load"
              message="The links still work. Check your connection to see the names."
              onRetry={reload}
            />
          ) : null}
        </>
      )}
    </View>
  );
}
