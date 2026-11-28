import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform, Pressable, Switch, View } from 'react-native';

import { ThemeMark } from '@/components/ThemeMark';
import { useTheme } from '@/components/theming';
import {
  Button,
  Empty,
  ErrorState,
  Field,
  hoverable,
  Loading,
  Notice,
  Screen,
  styles,
  T,
  TextLink,
} from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { copy, editLink } from '@/lib/links';
import { editRoute } from '@/lib/share';
import { EditKeyError, storage } from '@/lib/storage';
import { extraThemeOptions, themeNames } from '@/lib/theme';
import type { Theme } from '@/lib/types';
import { useLoad } from '@/lib/useLoad';
import { parseEditLink } from '@/lib/wishes';

export default function Settings() {
  return (
    <Screen documentTitle="Settings · Wishslip">
      <T variant="title">Settings</T>
      <Name />
      <Themes />
      <OpenEditLink />
      <EditLinks />
      <View>
        <TextLink label="Privacy Policy" href="/legal/privacy" />
        <TextLink label="Terms of Service" href="/legal/terms" />
      </View>
    </Screen>
  );
}

function Name() {
  const [name, setName] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  // Once only: reloading on focus would overwrite a name that is typed but not saved.
  useEffect(() => {
    storage.firstName().then((stored) => {
      setName(stored);
      setLoading(false);
    });
  }, []);

  async function save() {
    const stored = await storage.setFirstName(name);
    setMessage(stored ? 'Name saved' : 'This device would not save your name.');
  }

  return (
    <View style={styles.section}>
      <T variant="heading">First name</T>
      {loading ? (
        <Loading label="Loading your name" />
      ) : (
        <>
          <Field
            label="Your first name (optional)"
            hint="Used on lists you make and when you claim a wish. Change an existing list in its List settings."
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
            {...hoverable}
            style={({ pressed }) => [
              styles.row,
              { backgroundColor: colors.card, opacity: pressed ? 0.75 : 1 },
            ]}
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
function OpenEditLink() {
  const [text, setText] = useState('');
  const [message, setMessage] = useState<string | null>(null);

  function open() {
    const link = parseEditLink(text);
    if (!link) {
      return setMessage('Paste the whole edit link. It contains /e/ and a secret part after #.');
    }
    setText('');
    setMessage(null);
    // The edit link screen asks before anything is added to this device.
    router.push(editRoute(link));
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
      <Button label="Open edit link" disabled={!text.trim()} onPress={open} />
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
