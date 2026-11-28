import { router } from 'expo-router';
import { Pressable, View } from 'react-native';

import { ThemeMark } from '@/components/ThemeMark';
import { useTheme } from '@/components/theming';
import { Button, Empty, ErrorState, Loading, pointer, Screen, styles, T } from '@/components/ui';
import { api, ApiError, errorMessage, isGone } from '@/lib/api';
import { ensureMainList, MAIN_ELSEWHERE } from '@/lib/owner';
import { EditKeyError, storage } from '@/lib/storage';
import type { SavedList } from '@/lib/storage';
import type { ListData, Theme } from '@/lib/types';
import { useLoad } from '@/lib/useLoad';
import { formatDate, homeTitle, wishCount } from '@/lib/wishes';

type Owned = { id: string; data?: ListData; error?: unknown };

async function loadOwned(): Promise<Owned[]> {
  const ids = await storage.ownedListIds();
  return Promise.all(
    ids.map(async (id) => {
      try {
        // Fetching with the token also counts as activity, so lists in use do not expire.
        return { id, data: await api.getList(id, await storage.editToken(id)) };
      } catch (error) {
        return { id, error };
      }
    }),
  );
}

async function loadHome() {
  let mainError: unknown = null;
  const ensure = () => ensureMainList().catch((error) => void (mainError = error));
  await ensure();
  let owned = await loadOwned();
  const mainId = await storage.mainListId();
  if (owned.some((o) => o.id === mainId && isGone(o.error))) {
    await storage.forgetList(mainId!);
    await ensure();
    owned = await loadOwned();
  }
  return { owned, friends: await storage.friends(), mainId: await storage.mainListId(), mainError };
}

export default function Home() {
  return (
    <Screen back={false} documentTitle="Wishslip">
      <HomeBody />
    </Screen>
  );
}

function HomeBody() {
  const { data, error, loading, reload } = useLoad(loadHome);

  const header = (
    <View style={styles.between}>
      <T variant="title">Wishslip</T>
      <Button label="Settings" onPress={() => router.push('/settings')} />
    </View>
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

  return (
    <>
      {header}
      <View style={styles.section}>
        <T variant="heading">Main wishlist</T>
        {mains.map((o) => (
          <OwnedRow
            key={o.id}
            owned={o}
            onRetry={reload}
            title={o.data ? homeTitle(o.data.list, data.mainId, mains.length) : undefined}
          />
        ))}
        {data.mainError ? (
          <ErrorState
            title={elsewhere ? MAIN_ELSEWHERE : 'Your wishlist was not set up'}
            message={
              elsewhere
                ? 'It was made on another device or in another browser. Your edit link brings it here.'
                : errorMessage(data.mainError)
            }
            onRetry={elsewhere ? undefined : reload}
          >
            {elsewhere || data.mainError instanceof EditKeyError ? <OpenEditLink /> : null}
          </ErrorState>
        ) : null}
      </View>
      <View style={styles.section}>
        <T variant="heading">Occasion lists</T>
        {occasions.length === 0 ? (
          <Empty text="Make a list for a birthday, Christmas or another day." />
        ) : (
          occasions.map((o) => <OwnedRow key={o.id} owned={o} onRetry={reload} />)
        )}
        <Button kind="primary" label="New list" onPress={() => router.push('/new')} />
      </View>
      <View style={styles.section}>
        <T variant="heading">Friends&apos; lists</T>
        {data.friends.length === 0 ? (
          <Empty text="Open a friend's share link and press Save list to keep it here." />
        ) : (
          data.friends.map((friend: SavedList) => (
            <Row
              key={friend.id}
              title={friend.title}
              label={`Open ${friend.title}`}
              onPress={() => open(friend.id)}
            />
          ))
        )}
      </View>
    </>
  );
}

const open = (id: string) => router.push({ pathname: '/l/[id]', params: { id } });

function OpenEditLink() {
  return <Button label="Open an edit link" onPress={() => router.push('/settings')} />;
}

function OwnedRow({
  owned,
  onRetry,
  title,
}: {
  owned: Owned;
  onRetry: () => void;
  title?: string;
}) {
  const { data, error, id } = owned;
  if (!data) {
    const gone = isGone(error);
    return (
      <ErrorState
        title={gone ? 'A list is gone' : 'A list did not load'}
        message={gone ? 'It was deleted or has expired.' : errorMessage(error)}
        onRetry={gone ? undefined : onRetry}
      >
        {gone ? (
          <Button
            label="Remove from this device"
            onPress={async () => {
              await storage.forgetList(id);
              onRetry();
            }}
          />
        ) : null}
        {error instanceof EditKeyError ? <OpenEditLink /> : null}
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
      onPress={() => open(id)}
    />
  );
}

function Row({
  theme,
  title,
  meta,
  label,
  onPress,
}: {
  theme?: Theme;
  title: string;
  meta?: string;
  label: string;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={meta ? `${label}. ${meta}` : label}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        pointer,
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
    </Pressable>
  );
}
