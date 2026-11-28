import { router, useLocalSearchParams } from 'expo-router';
import { useAnimatedRef } from 'react-native-reanimated';
import type Animated from 'react-native-reanimated';

import { OwnerView } from '@/components/OwnerView';
import { Button, ErrorState, Loading, Notice, Screen } from '@/components/ui';
import { ViewerView } from '@/components/ViewerView';
import { ApiError, errorMessage, isGone } from '@/lib/api';
import { forgetList, isEditKeyError, loadList } from '@/lib/owner';
import { useLoad } from '@/lib/useLoad';

export default function ListRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ListScreen key={id} id={id} />;
}

function ListScreen({ id }: { id: string }) {
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const { data, error, loading, reload, setData } = useLoad(() => loadList(id));

  const badToken =
    error instanceof ApiError && (error.code === 'unauthorized' || error.code === 'forbidden');
  const gone = isGone(error);
  const lostKey = isEditKeyError(error);

  async function forget() {
    await forgetList(id);
    router.replace('/');
  }

  return (
    <Screen
      theme={data?.list.theme}
      documentTitle={data ? `${data.list.title} · Wishslip` : 'Wishslip'}
      scrollRef={scrollRef}
    >
      {!data || gone || badToken || lostKey ? (
        loading ? (
          <Loading label="Loading list" />
        ) : (
          <ErrorState
            title={
              gone ? 'This list is gone' : lostKey ? 'Edit key unreadable' : 'The list did not load'
            }
            message={
              gone
                ? 'It was deleted or has expired. Check the link with the person who sent it.'
                : errorMessage(error)
            }
            onRetry={gone ? undefined : reload}
          >
            {gone ? <Button label="Remove from this device" onPress={forget} /> : null}
            {badToken ? <Button label="Remove edit link from this device" onPress={forget} /> : null}
            {lostKey ? (
              <Button
                kind="primary"
                label="Open an edit link"
                onPress={() => router.push('/settings')}
              />
            ) : null}
          </ErrorState>
        )
      ) : (
        <>
          <Notice text={error ? `Could not refresh. ${errorMessage(error)}` : null}>
            <Button label="Try again" onPress={reload} />
          </Notice>
          {data.token ? (
            <OwnerView
              data={data}
              token={data.token}
              setData={(change) => setData((d) => ({ ...d, ...change(d) }))}
              reload={reload}
              scrollRef={scrollRef}
            />
          ) : (
            <ViewerView
              data={data}
              setData={(change) => setData((d) => ({ ...d, ...change(d) }))}
              reload={reload}
            />
          )}
        </>
      )}
    </Screen>
  );
}
