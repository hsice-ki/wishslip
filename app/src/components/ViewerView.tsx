import { router } from 'expo-router';
import { useEffect, useState } from 'react';

import { ListHeader } from './ListHeader';
import { Button, Empty, Field, Notice, Sheet, T, TextLink } from './ui';
import { WishCard, WishGrid } from './WishCard';
import { api, ApiError, errorMessage } from '@/lib/api';
import { storage } from '@/lib/storage';
import type { Item, ListData } from '@/lib/types';
import { visibleItems } from '@/lib/wishes';

type Props = {
  data: ListData;
  setData: (change: (data: ListData) => ListData) => void;
  reload: () => void;
};

const PASSED = 'This occasion has passed, so wishes can no longer be claimed';

export function ViewerView({ data, setData, reload }: Props) {
  const { list } = data;
  const items = visibleItems(list, data.items, 'viewer');
  const [message, setMessage] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [mine, setMine] = useState<Record<string, string>>({});
  const [claiming, setClaiming] = useState<Item | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  // Main wishlist claims never reach the owner, so the promise differs by kind.
  const secrecy =
    list.kind === 'main' || !list.eventDate
      ? 'The list owner cannot see this.'
      : 'The list owner cannot see this until the date has passed.';

  useEffect(() => {
    let live = true;
    (async () => {
      const friends = await storage.friends();
      const isSaved = friends.some((f) => f.id === list.id);
      // Keeps the saved name current if the owner renamed the list.
      if (isSaved) await storage.saveFriend({ id: list.id, title: list.title });
      const tokens = await Promise.all(
        data.items.map(async (w) => [w.id, await storage.claimToken(w.id)] as const),
      );
      if (!live) return;
      setSaved(isSaved);
      setMine(Object.fromEntries(tokens.filter((t): t is [string, string] => !!t[1])));
    })();
    return () => {
      live = false;
    };
  }, [list.id, list.title, data.items]);

  const setClaim = (itemId: string, claim: Item['claim']) =>
    setData((d) => ({ ...d, items: d.items.map((w) => (w.id === itemId ? { ...w, claim } : w)) }));

  async function toggleSaved() {
    const next = !saved;
    const stored = next
      ? await storage.saveFriend({ id: list.id, title: list.title })
      : await storage.removeFriend(list.id);
    setSaved(next);
    if (!stored) setMessage('This device would not save that. It lasts until you close Wishslip.');
    else setMessage(next ? "List saved to friends' lists" : "List removed from friends' lists");
  }

  async function openClaim(wish: Item) {
    setName(await storage.firstName());
    setClaiming(wish);
  }

  async function claim(wish: Item) {
    if (busy) return;
    setBusy(wish.id);
    const given = name.trim();
    try {
      const { claimToken } = await api.claim(list.id, wish.id, given || undefined);
      const stored = await storage.saveClaimToken(wish.id, claimToken);
      if (given) await storage.setFirstName(given);
      setMine((m) => ({ ...m, [wish.id]: claimToken }));
      setClaim(wish.id, { taken: true, name: given || null });
      setMessage(
        stored
          ? `Marked as taken. ${secrecy}`
          : 'Marked as taken. This device would not save it, so undo is only possible now.',
      );
    } catch (error) {
      if (error instanceof ApiError && error.code === 'conflict') {
        // 409 means taken or ended, so ask which. An ended list shows its own notice.
        const ended = await api.getList(list.id).then(
          (d) => d.list.ended,
          () => false,
        );
        setMessage(ended ? null : 'Someone else just took this wish.');
        reload();
      } else setMessage(`The wish was not marked. ${errorMessage(error)}`);
    } finally {
      setBusy(null);
      setClaiming(null);
    }
  }

  async function undo(wish: Item) {
    setBusy(wish.id);
    try {
      await api.unclaim(list.id, wish.id, mine[wish.id]);
      await forget(wish.id);
      setClaim(wish.id, null);
      setMessage('Claim undone');
    } catch (error) {
      if (error instanceof ApiError && error.code === 'forbidden') {
        await forget(wish.id);
        reload();
        setMessage('This claim was made elsewhere, so it cannot be undone here.');
      } else setMessage(`The claim was not undone. ${errorMessage(error)}`);
    } finally {
      setBusy(null);
    }
  }

  async function forget(itemId: string) {
    await storage.removeClaimToken(itemId);
    setMine(({ [itemId]: _, ...rest }) => rest);
  }

  return (
    <>
      <ListHeader
        list={list}
        count={items.length}
        action={<Button label={saved ? 'Remove from saved' : 'Save list'} onPress={toggleSaved} />}
      />
      <Notice text={message} />
      {list.ended ? <T>{PASSED}</T> : null}
      {items.length === 0 ? (
        <Empty text="No wishes yet. Save this list and check back later." />
      ) : (
        <WishGrid
          items={items}
          render={(wish) => (
            <WishCard wish={wish}>
              {!wish.claim && !list.ended ? (
                <Button
                  kind="primary"
                  label="I'm getting this"
                  accessibilityLabel={`I'm getting this: ${wish.title}`}
                  busy={busy === wish.id}
                  onPress={() => openClaim(wish)}
                  style={{ marginHorizontal: 8, marginBottom: 4, paddingHorizontal: 8 }}
                />
              ) : mine[wish.id] ? (
                <Button
                  label="Undo claim"
                  accessibilityLabel={`Undo claim: ${wish.title}`}
                  busy={busy === wish.id}
                  onPress={() => undo(wish)}
                  style={{ marginHorizontal: 8, marginBottom: 4 }}
                />
              ) : null}
            </WishCard>
          )}
        />
      )}
      <TextLink label="Make your own wishlist" onPress={() => router.push('/')} />

      {claiming && !list.ended ? (
        <Sheet title={claiming.title} onClose={() => setClaiming(null)}>
          <T>Others will see this wish as taken. {secrecy}</T>
          <Field
            label="Your first name (optional)"
            value={name}
            onChangeText={setName}
            maxLength={40}
            autoComplete="given-name"
            onSubmitEditing={() => claim(claiming)}
          />
          <Button
            kind="primary"
            label="I'm getting this"
            busy={busy === claiming.id}
            onPress={() => claim(claiming)}
          />
        </Sheet>
      ) : null}
    </>
  );
}
