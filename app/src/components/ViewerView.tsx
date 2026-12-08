import { useEffect, useState } from 'react';

import { ListHeader } from './ListHeader';
import { Button, Empty, Field, Sheet, T, TextLink } from './ui';
import { WishCard, WishGrid } from './WishCard';
import { briefReason } from '@/lib/api';
import { claimWish, settleClaims, undoClaim } from '@/lib/claims';
import type { Say } from '@/lib/flash';
import { storage } from '@/lib/storage';
import type { Item, ListData } from '@/lib/types';
import { viewerIntro, visibleItems } from '@/lib/wishes';

type Props = {
  data: ListData;
  setData: (change: (data: ListData) => ListData) => void;
  reload: () => void;
  say: Say;
};

const PASSED = 'This occasion has passed, so wishes can no longer be claimed.';

export function ViewerView({ data, setData, reload, say }: Props) {
  const { list } = data;
  const items = visibleItems(list, data.items, 'viewer');
  const [saved, setSaved] = useState(false);
  const [mine, setMine] = useState<Record<string, string>>({});
  const [claiming, setClaiming] = useState<Item | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  // Main wishlist claims never reach the owner, so the promise differs by kind.
  const forever = list.kind === 'main' || !list.eventDate;
  const secrecy = forever
    ? 'The list owner cannot see this.'
    : 'The list owner cannot see this until the date has passed.';

  useEffect(() => {
    let live = true;
    (async () => {
      const friends = await storage.friends();
      const isSaved = friends.some((f) => f.id === list.id);
      // Keeps the saved name current if the owner renamed the list.
      if (isSaved) await storage.saveFriend({ id: list.id, title: list.title });
      await settleClaims(
        list.id,
        data.items.filter((w) => w.claim).map((w) => w.id),
      );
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
    if (!stored) say('Not saved after you close Wishslip.', true);
    else say(next ? "List saved to friends' lists" : 'Removed from saved');
  }

  async function openClaim(wish: Item) {
    setName(await storage.firstName());
    setClaiming(wish);
  }

  async function claim(wish: Item) {
    if (busy) return;
    setBusy(wish.id);
    const given = name.trim();
    const result = await claimWish(list.id, wish.id, given);
    if (result.status === 'claimed') {
      setMine((m) => ({ ...m, [wish.id]: result.token }));
      setClaim(wish.id, { taken: true, name: given || null });
      const hidden = forever ? 'Hidden from the owner.' : 'Hidden until the date.';
      if (result.saved) say(`You're getting this. ${hidden}`);
      else say("You're getting this. Undo only works now.", true);
    } else if (result.status === 'failed') {
      say(`Not saved. ${briefReason(result.error)}`, true);
    } else {
      // An ended list shows its own notice.
      say(result.status === 'ended' ? null : 'Someone else is already getting this.', true);
      reload();
    }
    setBusy(null);
    setClaiming(null);
  }

  async function undo(wish: Item) {
    setBusy(wish.id);
    const result = await undoClaim(list.id, wish.id, mine[wish.id]);
    if (result.status === 'failed') {
      say(`Undo failed. ${briefReason(result.error)}`, true);
    } else {
      setMine(({ [wish.id]: _, ...rest }) => rest);
      if (result.status === 'undone') {
        setClaim(wish.id, null);
        say("Undone. You're no longer getting this.");
      } else {
        reload();
        say('Claimed elsewhere. You cannot undo it.', true);
      }
    }
    setBusy(null);
  }

  return (
    <>
      <ListHeader
        list={list}
        count={items.length}
        action={<Button label={saved ? 'Remove from saved' : 'Save list'} onPress={toggleSaved} />}
      />
      {list.ended ? <T>{PASSED}</T> : null}
      {!list.ended && items.length ? <T>{viewerIntro(list)}</T> : null}
      {items.length === 0 ? (
        <Empty text="No wishes yet. Save this list and check back later." />
      ) : (
        <WishGrid
          items={items}
          render={(wish) => (
            <WishCard wish={wish} forViewer>
              {!wish.claim && !list.ended ? (
                <Button
                  label="I'm getting this"
                  accessibilityLabel={`I'm getting this: ${wish.title}`}
                  busy={busy === wish.id}
                  onPress={() => openClaim(wish)}
                  style={{ marginHorizontal: 8, marginBottom: 4, paddingHorizontal: 8 }}
                />
              ) : mine[wish.id] ? (
                <Button
                  label="Undo"
                  accessibilityLabel={`Undo: ${wish.title}`}
                  busy={busy === wish.id}
                  onPress={() => undo(wish)}
                  style={{ marginHorizontal: 8, marginBottom: 4 }}
                />
              ) : null}
            </WishCard>
          )}
        />
      )}
      <TextLink label="Make your own wishlist" href="/" />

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
