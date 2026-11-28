import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { useAnimatedRef } from 'react-native-reanimated';
import type Animated from 'react-native-reanimated';

import { OwnerView } from '@/components/OwnerView';
import { Button, ErrorState, Loading, Screen, Toast } from '@/components/ui';
import { ViewerView } from '@/components/ViewerView';
import { errorMessage, isGone, isRefused } from '@/lib/api';
import { takeFlash } from '@/lib/flash';
import type { Note, Say } from '@/lib/flash';
import { forgetList, isEditKeyError, loadList } from '@/lib/owner';
import { useLoad } from '@/lib/useLoad';

export default function ListRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ListScreen key={id} id={id} />;
}

function ListScreen({ id }: { id: string }) {
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const { data, error, loading, reload, setData } = useLoad(() => loadList(id));
  const [note, setNote] = useState<Note | null>(() => takeFlash(id));
  const say = useCallback<Say>((text, keep) => setNote(text ? { text, keep } : null), []);
  // A failed refresh of a list already on screen.
  const stale = useMemo<Note | null>(
    () => (error ? { text: `Could not refresh. ${errorMessage(error)}`, keep: true } : null),
    [error],
  );
  const [dismissed, setDismissed] = useState<Note | null>(null);

  const badToken = isRefused(error);
  const gone = isGone(error);
  const lostKey = isEditKeyError(error);

  async function forget() {
    await forgetList(id);
    router.replace('/');
  }

  const failed = !data || gone || badToken || lostKey;
  const errorTitle = gone
    ? 'This list is gone'
    : lostKey
      ? 'Edit key unreadable'
      : badToken
        ? 'Edit link does not match'
        : 'The list did not load';
  const heading = !failed ? data.list.title : loading ? 'Loading list' : errorTitle;

  return (
    <Screen
      theme={data?.list.theme}
      documentTitle={`${heading} · Wishslip`}
      scrollRef={scrollRef}
      toast={
        <>
          <Toast note={failed ? null : note} onDismiss={() => say(null)} />
          {/* One at a time, so a phone is not covered: this one waits for the other to go. */}
          <Toast
            note={failed || note || stale === dismissed ? null : stale}
            onDismiss={() => setDismissed(stale)}
          >
            <Button label="Try again" onPress={reload} />
          </Toast>
        </>
      }
    >
      {failed ? (
        loading ? (
          <Loading page label="Loading list" />
        ) : (
          <ErrorState
            page
            title={errorTitle}
            message={
              gone
                ? 'It was deleted or has expired. Check the link with the person who sent it.'
                : errorMessage(error)
            }
            // Trying again cannot fix a link that no longer matches.
            onRetry={gone || badToken ? undefined : reload}
          >
            {gone ? <Button label="Remove from this device" onPress={forget} /> : null}
            {lostKey || badToken ? (
              <Button kind="primary" label="Open an edit link" href="/settings" />
            ) : null}
            {badToken ? <Button label="Remove edit link from this device" onPress={forget} /> : null}
          </ErrorState>
        )
      ) : data.token ? (
        <OwnerView
          data={data}
          token={data.token}
          setData={(change) => setData((d) => ({ ...d, ...change(d) }))}
          reload={reload}
          say={say}
          scrollRef={scrollRef}
        />
      ) : (
        <ViewerView
          data={data}
          setData={(change) => setData((d) => ({ ...d, ...change(d) }))}
          reload={reload}
          say={say}
        />
      )}
    </Screen>
  );
}
