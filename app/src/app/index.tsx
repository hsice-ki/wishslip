import { type Href, router } from 'expo-router';
import { useState } from 'react';
import { Platform, View } from 'react-native';

import { NewListSheet } from '@/components/NewListSheet';
import { ThemeMark } from '@/components/ThemeMark';
import { useTheme } from '@/components/theming';
import {
  Button,
  Empty,
  ErrorState,
  Header,
  hoverable,
  Loading,
  Notice,
  Screen,
  Sheet,
  styles,
  T,
  Tap,
} from '@/components/ui';
import { ApiError, errorMessage, isGone, isRefused } from '@/lib/api';
import { groupFailures, loadHome, needsOwnRow } from '@/lib/home';
import type { Owned } from '@/lib/home';
import { forgetList, isEditKeyError, MAIN_ELSEWHERE } from '@/lib/owner';
import type { SavedList } from '@/lib/storage';
import type { Theme } from '@/lib/types';
import { useLoad } from '@/lib/useLoad';
import { formatDate, homeTitle, wishCount } from '@/lib/wishes';

export default function Home() {
  return (
    <Screen back={false} documentTitle="Wishslip">
      <HomeBody />
    </Screen>
  );
}

function HomeBody() {
  const { data, error, loading, reload } = useLoad(loadHome);
  const [adding, setAdding] = useState<'choose' | 'link' | null>(null);
  const openEditLink = () => setAdding('link');

  const header = (
    <Header>
      <View style={styles.between}>
        <T variant="title">Wishslip</T>
        <HomeMenu />
      </View>
    </Header>
  );

  if (!data) {
    return (
      <>
        {header}
        {loading ? (
          <Loading label="Loading your lists" />
        ) : (
          <ErrorState
            title="Your lists did not load"
            message={errorMessage(error)}
            onRetry={reload}
          />
        )}
      </>
    );
  }

  const isMain = (o: Owned) => o.id === data.mainId || o.data?.list.kind === 'main';
  const mains = data.owned.filter(isMain);
  const occasions = data.owned.filter((o) => !isMain(o));
  const elsewhere = data.mainError instanceof ApiError && data.mainError.code === 'conflict';
  const failures = groupFailures(data);
  // Lists covered by the one notice have no row of their own.
  const rows = (all: Owned[]) =>
    failures ? all.filter((o) => o.data || needsOwnRow(o.error)) : all;
  // A failed main wishlist row already says what went wrong.
  const mainBlock =
    !!data.mainError &&
    (elsewhere || (!failures && !mains.some((o) => !o.data)));

  return (
    <>
      {header}
      <Notice
        text={
          data.unsaved
            ? 'This device would not save your edit rights. Open your wishlist, then List settings, and copy the edit link now.'
            : null
        }
      />
      {failures ? (
        <ErrorState title={failures.title} message={failures.message} onRetry={reload}>
          {failures.needsEditLink ? <OpenEditLink onPress={openEditLink} /> : null}
        </ErrorState>
      ) : null}
      {rows(mains).length || mainBlock ? (
        <View style={styles.section}>
          <T variant="heading">Main wishlist</T>
          {rows(mains).map((o) => (
            <OwnedRow
              key={o.id}
              owned={o}
              onRetry={reload}
              onEditLink={openEditLink}
              title={
                o.data
                  ? homeTitle(o.data.list, data.ownMainId ?? data.mainId, mains.length)
                  : undefined
              }
            />
          ))}
          {mainBlock ? (
            <ErrorState
              title={elsewhere ? MAIN_ELSEWHERE : 'Your wishlist was not set up'}
              message={
                elsewhere
                  ? 'It was made on another device or in another browser. Your edit link brings it here.'
                  : errorMessage(data.mainError)
              }
              onRetry={elsewhere ? undefined : reload}
            >
              {elsewhere || isEditKeyError(data.mainError) ? (
                <OpenEditLink onPress={openEditLink} />
              ) : null}
            </ErrorState>
          ) : null}
        </View>
      ) : null}
      <View style={styles.section}>
        <T variant="heading">Occasion lists</T>
        {occasions.length === 0 ? (
          <Empty text="Make a list for a birthday, Christmas or another day." />
        ) : (
          rows(occasions).map((o) => (
            <OwnedRow key={o.id} owned={o} onRetry={reload} onEditLink={openEditLink} />
          ))
        )}
        <Button kind="primary" label="New list" onPress={() => setAdding('choose')} />
      </View>
      <View style={styles.section}>
        <T variant="heading">Friends&apos; lists</T>
        {data.friends.length === 0 ? (
          <Empty
            text={
              // A phone can also receive a share link from another app.
              Platform.OS === 'web'
                ? "To keep a friend's list here, press New list and paste their link, then press Save list."
                : "To keep a friend's list here, press New list and paste their link, or share it to Wishslip. Then press Save list."
            }
          />
        ) : (
          data.friends.map((friend: SavedList) => (
            <Row
              key={friend.id}
              title={friend.title}
              label={`Open ${friend.title}`}
              href={listHref(friend.id)}
            />
          ))
        )}
      </View>
      {adding ? <NewListSheet start={adding} onClose={() => setAdding(null)} /> : null}
    </>
  );
}

/** Three lines that open a small drop-down. */
function HomeMenu() {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Tap
        accessibilityRole="button"
        accessibilityLabel="Menu"
        aria-expanded={open}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [styles.menuButton, { opacity: pressed ? 0.6 : 1 }]}
        {...hoverable}
      >
        {[0, 1, 2].map((line) => (
          <View key={line} style={[styles.menuLine, { backgroundColor: colors.ink }]} />
        ))}
      </Tap>
      {open ? (
        <Sheet menu dismissOutside title="Menu" onClose={() => setOpen(false)}>
          <Button kind="quiet" label="Settings" href="/settings" onPress={() => setOpen(false)} />
        </Sheet>
      ) : null}
    </>
  );
}

const listHref = (id: string): Href => ({ pathname: '/l/[id]', params: { id } });

function OpenEditLink({ onPress }: { onPress: () => void }) {
  return <Button label="Open an edit link" onPress={onPress} />;
}

function OwnedRow({
  owned,
  onRetry,
  onEditLink,
  title,
}: {
  owned: Owned;
  onRetry: () => void;
  onEditLink: () => void;
  title?: string;
}) {
  const { data, error, id, name = 'A list' } = owned;
  if (!data) {
    const gone = isGone(error);
    const refused = isRefused(error);
    return (
      <ErrorState
        title={gone ? `${name} is gone` : `${name} did not load`}
        message={gone ? 'It was deleted or has expired.' : errorMessage(error)}
        onRetry={needsOwnRow(error) ? undefined : onRetry}
      >
        {refused || isEditKeyError(error) ? <OpenEditLink onPress={onEditLink} /> : null}
        {needsOwnRow(error) ? (
          <Button
            label={refused ? 'Remove edit link from this device' : 'Remove from this device'}
            onPress={async () => {
              await forgetList(id);
              onRetry();
            }}
          />
        ) : null}
      </ErrorState>
    );
  }
  const { list, items } = data;
  const meta = [
    list.eventDate ? formatDate(list.eventDate) : null,
    wishCount(items.length),
    list.ended ? 'Needs your choice' : null,
  ];
  return (
    <Row
      theme={list.theme}
      title={title ?? list.title}
      meta={meta.filter(Boolean).join(' · ')}
      label={`Open ${title ?? list.title}`}
      href={listHref(id)}
    />
  );
}

function Row({
  theme,
  title,
  meta,
  label,
  href,
}: {
  theme?: Theme;
  title: string;
  meta?: string;
  label: string;
  href: Href;
}) {
  const { colors } = useTheme();
  return (
    <Tap
      accessibilityRole="link"
      accessibilityLabel={meta ? `${label}. ${meta}` : label}
      href={href}
      style={({ pressed }) => [
        styles.row,
        { backgroundColor: colors.card, opacity: pressed ? 0.7 : 1 },
      ]}
    >
      {theme ? <ThemeMark theme={theme} /> : null}
      <View style={styles.grow}>
        <T variant="wish">{title}</T>
        {meta ? (
          <T variant="small" muted>
            {meta}
          </T>
        ) : null}
      </View>
    </Tap>
  );
}
