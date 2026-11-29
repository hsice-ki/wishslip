import { type Href, router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';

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
  Toggle,
  useBeside,
  useToast,
} from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import type { Say } from '@/lib/flash';
import { copy, editLink, webOrigin } from '@/lib/links';
import { editRoute } from '@/lib/share';
import { EditKeyError, storage } from '@/lib/storage';
import { extraThemeOptions, themeNames } from '@/lib/theme';
import type { Theme } from '@/lib/types';
import { useLoad } from '@/lib/useLoad';
import { parseEditLink, parseShareLink } from '@/lib/wishes';

export default function Settings() {
  const { say, toast } = useToast();
  return (
    <Screen documentTitle="Settings · Wishslip" toast={toast}>
      <T variant="title">Settings</T>
      <Name say={say} />
      <Themes say={say} />
      <OpenEditLink />
      <OpenShareLink />
      <EditLinks say={say} />
      <View>
        <TextLink label="Privacy Policy" href="/legal/privacy" />
        <TextLink label="Terms of Service" href="/legal/terms" />
      </View>
    </Screen>
  );
}

function Name({ say }: { say: Say }) {
  const [name, setName] = useState('');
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
    if (stored) say('Name saved');
    else say('This device would not save your name.', true);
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
    </View>
  );
}

function Themes({ say }: { say: Say }) {
  const { colors } = useTheme();
  const { data, loading, reload, setData } = useLoad(() => storage.extraThemes());

  async function toggle(theme: Theme, on: boolean) {
    setData((all) => (on ? [...all, theme] : all.filter((t) => t !== theme)));
    const stored = await storage.setThemeEnabled(theme, on);
    if (stored) say(`${themeNames[theme]} theme ${on ? 'added to' : 'removed from'} new lists`);
    else say('This device would not save that choice.', true);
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
            <Toggle
              label={`${themeNames[theme]} theme`}
              value={data.includes(theme)}
              onChange={(on) => toggle(theme, on)}
            />
          </Pressable>
        ))
      )}
    </View>
  );
}

/** Works without universal links: copy the link anywhere, paste it here. */
function PasteLink({
  heading,
  label,
  hint,
  error,
  toRoute,
}: {
  heading: string;
  label: string;
  hint: string;
  error: string;
  toRoute: (text: string) => Href | null;
}) {
  const [text, setText] = useState('');
  const [message, setMessage] = useState<string | null>(null);

  function open() {
    const route = toRoute(text);
    if (!route) return setMessage(error);
    setText('');
    setMessage(null);
    router.push(route);
  }

  return (
    <View style={styles.section}>
      <T variant="heading">{heading}</T>
      <Field
        label={label}
        hint={hint}
        value={text}
        onChangeText={setText}
        onSubmitEditing={open}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        inputMode="url"
      />
      <Button label={`Open ${label.toLowerCase()}`} disabled={!text.trim()} onPress={open} />
      <Notice text={message} />
    </View>
  );
}

function OpenEditLink() {
  return (
    <PasteLink
      heading="Open an edit link"
      label="Edit link"
      hint="Paste a link from another device to edit that list here."
      error="Paste the whole edit link. It contains /e/ and a secret part after #."
      // The edit link screen asks before anything is added to this device.
      toRoute={(text) => {
        const link = parseEditLink(text);
        return link ? editRoute(link) : null;
      }}
    />
  );
}

function OpenShareLink() {
  return (
    <PasteLink
      heading="Open a friend's list"
      label="Share link"
      hint="Paste a friend's share link, then press Save list to keep it here."
      error="Paste the whole share link. It contains /l/ and the list's id."
      toRoute={(text) => {
        const id = parseShareLink(text, webOrigin());
        return id ? { pathname: '/l/[id]', params: { id } } : null;
      }}
    />
  );
}

function EditLinks({ say }: { say: Say }) {
  const { colors } = useTheme();
  const beside = useBeside();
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
    if (await copy(link)) say('Edit link copied');
    else say(`Copy and keep private: ${link}`, true);
  }

  const missing = data?.some((entry) => entry.title === null);

  return (
    <View style={styles.section}>
      <T variant="heading">Edit links</T>
      <T variant="small" muted>
        An edit link opens your list on another device. Anyone who has it can change the list, so
        keep it private.
      </T>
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
            <View
              key={id}
              style={[styles.row, !beside && styles.stacked, { backgroundColor: colors.card }]}
            >
              <T style={beside && styles.grow}>{title ?? `List ${id.slice(0, 6)}`}</T>
              {token ? (
                <Button
                  label="Copy edit link"
                  accessibilityLabel={`Copy edit link for ${title ?? id}`}
                  onPress={() => copyLink(editLink(id, token))}
                />
              ) : (
                <T variant="small" muted style={beside && styles.grow}>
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
