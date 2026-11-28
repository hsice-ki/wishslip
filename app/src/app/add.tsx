import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { Choices, ErrorState, Loading, Screen, T } from '@/components/ui';
import { WishForm } from '@/components/WishForm';
import { api, errorMessage } from '@/lib/api';
import { ensureMainList } from '@/lib/owner';
import { storage } from '@/lib/storage';
import type { ItemInput } from '@/lib/types';
import { useLoad } from '@/lib/useLoad';
import { findUrl } from '@/lib/wishes';

/** Where a link shared from another app lands. */
export default function AddWish() {
  const params = useLocalSearchParams<{ url?: string; title?: string }>();
  const url = params.url ? (findUrl(params.url) ?? params.url) : '';
  return <Add key={url} url={url} title={params.title ?? ''} />;
}

function Add({ url, title }: { url: string; title: string }) {
  const [choice, setChoice] = useState<string | null>(null);
  const { data, error, loading, reload } = useLoad(async () => {
    let mainError: unknown = null;
    await ensureMainList().catch((e) => void (mainError = e));
    const ids = await storage.ownedListIds();
    const results = await Promise.allSettled(
      ids.map(async (id) => api.getList(id, await storage.editToken(id))),
    );
    const lists = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value.list] : []));
    if (!lists.length) {
      const failed = results.find((r) => r.status === 'rejected');
      throw mainError ?? failed?.reason;
    }
    return { lists: lists.sort((a) => (a.kind === 'main' ? -1 : 1)) };
  });

  const listId = choice ?? data?.lists[0]?.id;

  async function submit(input: ItemInput) {
    const token = await storage.editToken(listId!);
    await api.addItem(listId!, token!, input);
    router.replace({ pathname: '/l/[id]', params: { id: listId!, message: 'Wish added' } });
  }

  return (
    <Screen
      theme={data?.lists.find((l) => l.id === listId)?.theme}
      documentTitle="Add a wish · Wishslip"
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
            value={listId!}
            onChange={setChoice}
            options={data.lists.map((l) => ({ value: l.id, label: l.title }))}
          />
          <WishForm initial={{ url, title }} submitLabel="Add a wish" onSubmit={submit} />
        </>
      )}
    </Screen>
  );
}
