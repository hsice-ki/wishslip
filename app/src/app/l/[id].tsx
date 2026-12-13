import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useAnimatedRef } from 'react-native-reanimated';
import type Animated from 'react-native-reanimated';

import { NewListSheet } from '@/components/NewListSheet';
import { OwnerView } from '@/components/OwnerView';
import { Button, ErrorState, Loading, Screen, Toast, useToast } from '@/components/ui';
import { ViewerView } from '@/components/ViewerView';
import { briefReason, errorMessage, isGone, isRefused } from '@/lib/api';
import { takeFlash } from '@/lib/flash';
import type { Note } from '@/lib/flash';
import { forgetList, isEditKeyError, loadList } from '@/lib/owner';
import { useLoad } from '@/lib/useLoad';

export default function ListRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ListScreen key={id} id={id} />;
}

function ListScreen({ id }: { id: string }) {
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const { data, error, loading, reload, setData } = useLoad(() => loadList(id));
  const { note, say } = useToast(() => takeFlash(id));
  // A failed refresh of a list already on screen.
  const stale = useMemo<Note | null>(
    () => (error ? { text: `Could not refresh. ${briefReason(error)}`, keep: true } : null),
    [error],
  );
  const [dismissed, setDismissed] = useState<Note | null>(null);
  const [pasting, setPasting] = useState(false);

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

  const screen = (page: ReactNode, bar?: ReactNode) => (
    <Screen
      theme={data?.list.theme}
      documentTitle={`${heading} · Wishslip`}
      scrollRef={scrollRef}
      bar={bar}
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
      {page}
    </Screen>
  );

  if (!failed && data.token) {
    return (
      <OwnerView
        data={data}
        token={data.token}
        setData={(change) => setData((d) => ({ ...d, ...change(d) }))}
        reload={reload}
        say={say}
        scrollRef={scrollRef}
        frame={screen}
      />
    );
  }

  return screen(
    failed ? (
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
            <Button kind="primary" label="Open an edit link" onPress={() => setPasting(true)} />
          ) : null}
          {badToken ? <Button label="Remove edit link from this device" onPress={forget} /> : null}
          {pasting ? <NewListSheet start="link" onClose={() => setPasting(false)} /> : null}
        </ErrorState>
      )
    ) : (
      <ViewerView
        data={data}
        setData={(change) => setData((d) => ({ ...d, ...change(d) }))}
        reload={reload}
        say={say}
      />
    ),
  );
}
