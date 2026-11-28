import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import { useMemo, useState } from 'react';

import {
  Button,
  Choices,
  ErrorState,
  Loading,
  Screen,
  T,
  Toast,
  useToast,
} from '@/components/ui';
import { WishForm } from '@/components/WishForm';
import { api, errorMessage } from '@/lib/api';
import { flash } from '@/lib/flash';
import type { Note } from '@/lib/flash';
import { loadAddChoices } from '@/lib/home';
import { queued } from '@/lib/queue';
import { storage } from '@/lib/storage';
import type { ItemInput } from '@/lib/types';
import { useLoad } from '@/lib/useLoad';
import { findUrl, homeTitle } from '@/lib/wishes';

/** Where a link shared from another app lands. */
export default function AddWish() {
  const params = useLocalSearchParams<{ url?: string; title?: string }>();
  const url = params.url ? (findUrl(params.url) ?? params.url) : '';
  return <Add key={url} url={url} title={params.title ?? ''} />;
}

function Add({ url, title }: { url: string; title: string }) {
  const navigation = useNavigation();
  const [choice, setChoice] = useState<string | null>(null);
  const { data, error, loading, reload } = useLoad(loadAddChoices);

  const { note, say, toast } = useToast();
  // What this device or the load got wrong, until dismissed.
  const warning = useMemo<Note | null>(() => {
    const text = data?.unsaved
      ? 'This device would not save your edit rights. Open your wishlist and copy the edit link now.'
      : data?.problem
        ? `Some lists did not load. ${errorMessage(data.problem)}`
        : null;
    return text ? { text, keep: true } : null;
  }, [data]);
  const [dismissed, setDismissed] = useState<Note | null>(null);

  const listId = choice ?? data?.preselected ?? null;
  // A main wishlist that failed to load still counts, so another one keeps its label.
  const missing = data?.mainId && !data.preselected ? 1 : 0;
  const mains = (data?.lists.filter((l) => l.kind === 'main').length ?? 0) + missing;

  async function submit(input: ItemInput) {
    const id = listId!;
    const token = await storage.editToken(id);
    await queued(id, () => api.addItem(id, token!, input));
    if (!navigation.isFocused()) return;
    flash(id, 'Wish added');
    router.replace({ pathname: '/l/[id]', params: { id } });
  }

  return (
    <Screen
      theme={data?.lists.find((l) => l.id === listId)?.theme}
      documentTitle="Add a wish · Wishslip"
      toast={
        <>
          {toast}
          <Toast
            note={note || warning === dismissed ? null : warning}
            onDismiss={() => setDismissed(warning)}
          >
            {data?.problem ? <Button label="Try again" onPress={reload} /> : null}
          </Toast>
        </>
      }
    >
      <T variant="title">Add a wish</T>
      {!data ? (
        loading ? (
          <Loading label="Loading your lists" />
        ) : (
          <ErrorState title="Your lists did not load" message={errorMessage(error)} onRetry={reload} />
        )
      ) : (
        <>
          <Choices
            label="Add to"
            value={listId ?? ''}
            onChange={setChoice}
            options={data.lists.map((l) => ({
              value: l.id,
              label: homeTitle(l, data.ownMainId ?? data.mainId, mains),
            }))}
          />
          {listId ? null : <T>Choose a list for this wish.</T>}
          <WishForm
            initial={{ url, title }}
            submitLabel="Add a wish"
            onSubmit={submit}
            blocked={!listId}
            say={say}
          />
        </>
      )}
    </Screen>
  );
}
