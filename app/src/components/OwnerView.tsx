import { router } from 'expo-router';
import { useState } from 'react';
import { Platform, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import type { AnimatedRef } from 'react-native-reanimated';
import type Animated from 'react-native-reanimated';
import Sortable from 'react-native-sortables';

import { ListHeader } from './ListHeader';
import { ListSettings } from './ListSettings';
import { useTheme } from './theming';
import { Button, ConfirmButton, Empty, Notice, Sheet, styles, T } from './ui';
import { columnsFor, GRID_GAP, WishCard } from './WishCard';
import { WishForm } from './WishForm';
import { api, errorMessage } from '@/lib/api';
import { flash } from '@/lib/flash';
import type { Say } from '@/lib/flash';
import { copy, editLink, shareList } from '@/lib/links';
import { deleteList, moveToMain } from '@/lib/owner';
import type { Outcome } from '@/lib/owner';
import { queued } from '@/lib/queue';
import type { Item, ItemInput, List, ListData } from '@/lib/types';
import { applyOrder, moveWish, ownerBanner, visibleItems } from '@/lib/wishes';

type Props = {
  data: ListData;
  token: string;
  setData: (change: (data: ListData) => ListData) => void;
  reload: () => void;
  say: Say;
  scrollRef: AnimatedRef<Animated.ScrollView>;
};

export function OwnerView({ data, token, setData, reload, say, scrollRef }: Props) {
  const { list } = data;
  const items = visibleItems(list, data.items, 'owner');
  const columns = columnsFor(useWindowDimensions().width);
  const ended = list.kind === 'occasion' && list.ended;
  const banner = ownerBanner(list);
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [endingOpen, setEndingOpen] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const editing = items.find((w) => w.id === editingId);

  const setItems = (change: (items: Item[]) => Item[]) =>
    setData((d) => ({ ...d, items: change(d.items) }));

  // One write at a time per list, so a slow request cannot overtake a newer one.
  const write = <R,>(task: () => Promise<R>) => queued(list.id, task);

  function failed(what: string, error: unknown) {
    say(`${what} ${errorMessage(error)}`, true);
    reload();
  }

  async function add(input: ItemInput) {
    const { item } = await write(() => api.addItem(list.id, token, input));
    setItems((all) => [...all, item]);
    setAdding(false);
    say('Wish added');
  }

  async function save(wishId: string, input: ItemInput) {
    const { item } = await write(() => api.updateItem(list.id, wishId, token, input));
    setItems((all) => all.map((w) => (w.id === wishId ? item : w)));
    setEditingId(null);
    say('Wish saved');
  }

  async function toggleStar(wish: Item) {
    const starred = !wish.starred;
    setItems((all) => all.map((w) => (w.id === wish.id ? { ...w, starred } : w)));
    try {
      await write(() => api.updateItem(list.id, wish.id, token, { starred }));
      say(starred ? 'Wish starred' : 'Star removed');
    } catch (error) {
      failed('The star was not saved.', error);
    }
  }

  async function reorder(next: Item[], done = 'Order saved') {
    setItems(() => next);
    try {
      const ids = next.map((w) => w.id);
      await write(() => api.reorder(list.id, token, ids));
      say(done);
    } catch (error) {
      failed('The new order was not saved.', error);
    }
  }

  function dragged(ordered: Item[]) {
    const next = applyOrder(ordered);
    const snapped = next.some((w, i) => w.id !== ordered[i].id);
    reorder(next, snapped ? 'Starred wishes stay first' : 'Order saved');
  }

  function move(wish: Item, step: -1 | 1) {
    const next = moveWish(items, wish.id, step);
    if (next) reorder(next);
  }

  async function remove(wish: Item) {
    await write(() => api.deleteItem(list.id, wish.id, token));
    setItems((all) => all.filter((w) => w.id !== wish.id));
    setEditingId(null);
    say('Wish deleted');
  }

  async function copyEditLink() {
    const link = editLink(list.id, token);
    if (await copy(link)) {
      say('Edit link copied. Keep it private: anyone with it can change this list.');
    } else {
      say(`Copy this edit link and keep it private: ${link}`, true);
    }
  }

  async function share() {
    const note = await shareList(list.id);
    say(note?.text ?? null, note?.keep);
  }

  const card = (wish: Item) => (
    <WishCard wish={wish}>
      <View style={own.actions}>
        <StarButton wish={wish} onPress={() => toggleStar(wish)} />
        {items.length > 1 ? (
          <DragHandle
            wish={wish}
            onMove={(step) => move(wish, step)}
            onOpen={() => setEditingId(wish.id)}
          />
        ) : null}
        <Button
          kind="quiet"
          label="Edit"
          accessibilityLabel={`Edit ${wish.title}`}
          onPress={() => setEditingId(wish.id)}
          style={own.edit}
        />
      </View>
    </WishCard>
  );

  return (
    <>
      <ListHeader
        list={list}
        count={items.length}
        action={
          <View style={own.header}>
            <Button label="Share list" onPress={share} />
            <Button label="List settings" onPress={() => setSettingsOpen(true)} />
          </View>
        }
      />
      {Platform.OS !== 'web' ? (
        <T variant="small" muted>
          Open your own list in this app, not from the link, to keep claims hidden.
        </T>
      ) : null}
      {banner ? (
        <Banner text={banner}>
          {ended ? (
            <Button label="Choose what happens" onPress={() => setEndingOpen(true)} />
          ) : null}
        </Banner>
      ) : null}

      {items.length === 0 ? (
        <Empty text="Paste a link to add your first wish.">
          <Button kind="primary" label="Add a wish" onPress={() => setAdding(true)} />
        </Empty>
      ) : (
        <>
          <View style={{ marginHorizontal: 0 }}>
            <Sortable.Grid
              columns={columns}
              data={items}
              keyExtractor={(wish) => wish.id}
              renderItem={({ item }) => card(item)}
              onDragEnd={({ data: ordered, fromIndex, toIndex }) => {
                if (fromIndex !== toIndex) dragged(ordered);
              }}
              rowGap={GRID_GAP}
              columnGap={GRID_GAP}
              customHandle
              scrollableRef={scrollRef}
              overDrag="vertical"
            />
          </View>
          <Button kind="primary" label="Add a wish" onPress={() => setAdding(true)} />
        </>
      )}

      <View style={styles.section}>
        <T variant="small" muted>
          Your edit link is the only way to change this list on another device. Keep it private.
        </T>
        <Button label="Copy edit link" onPress={copyEditLink} />
      </View>

      {adding ? (
        <Sheet title="Add a wish" onClose={() => setAdding(false)}>
          <WishForm submitLabel="Add a wish" onSubmit={add} />
        </Sheet>
      ) : null}

      {editing ? (
        <EditSheet
          wish={editing}
          canMove={(step) => !!moveWish(items, editing.id, step)}
          onMove={(step) => move(editing, step)}
          onSave={(input) => save(editing.id, input)}
          onDelete={() => remove(editing)}
          onClose={() => setEditingId(null)}
        />
      ) : null}

      {settingsOpen ? (
        <ListSettings
          list={list}
          token={token}
          onClose={() => setSettingsOpen(false)}
          onSaved={(saved) => {
            setData((d) => ({ ...d, list: saved }));
            setSettingsOpen(false);
            say('Changes saved');
            reload();
          }}
          onStale={reload}
        />
      ) : null}

      {ended && endingOpen && !adding && !editing && !settingsOpen ? (
        <EndingSheet
          list={list}
          items={items}
          token={token}
          onClose={() => setEndingOpen(false)}
          onChanged={(text, keep) => {
            say(text, keep);
            reload();
          }}
        />
      ) : null}
    </>
  );
}

function leave({ openId, message, saved }: Outcome) {
  if (!openId) return router.replace('/');
  flash(openId, message, !saved);
  router.replace({ pathname: '/l/[id]', params: { id: openId } });
}

function Banner({ text, children }: { text: string; children?: React.ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.notice, { borderColor: colors.mark, backgroundColor: colors.card }]}>
      <T>{text}</T>
      {children}
    </View>
  );
}

function StarButton({ wish, onPress }: { wish: Item; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      role="button"
      aria-label={`Most wanted: ${wish.title}`}
      aria-pressed={wish.starred}
      accessibilityState={{ selected: wish.starred }}
      onPress={onPress}
      style={({ pressed }) => [own.icon, { opacity: pressed ? 0.6 : 1 }]}
    >
      {/* Outline sits over the fill so a pale accent still has a visible edge. */}
      <View aria-hidden>
        <T style={[own.star, { color: wish.starred ? colors.accent : 'transparent' }]}>★</T>
        <T style={[own.star, own.outline, { color: colors.mark }]}>☆</T>
      </View>
    </Pressable>
  );
}

function DragHandle({
  wish,
  onMove,
  onOpen,
}: {
  wish: Item;
  onMove: (step: -1 | 1) => void;
  /** Opens the move buttons, for Enter, Space and screen reader activation. */
  onOpen: () => void;
}) {
  const { colors } = useTheme();
  const keys =
    Platform.OS === 'web'
      ? ({
          tabIndex: 0,
          onKeyDown: (event: { key: string; preventDefault: () => void }) => {
            const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
            if (!step) return;
            event.preventDefault();
            onMove(step as -1 | 1);
          },
          // Keyboard and screen reader clicks report detail 0. A mouse drag ends in detail 1.
          onClick: (event: { detail: number }) => {
            if (event.detail === 0) onOpen();
          },
        } as object)
      : { onAccessibilityTap: onOpen };
  return (
    <Sortable.Handle>
      <View
        accessible
        role="button"
        aria-label={`Reorder ${wish.title}. Drag, use arrow keys, or press for move buttons.`}
        {...keys}
        style={[own.icon, (Platform.OS === 'web' ? { cursor: 'grab' } : null) as object]}
      >
        {[0, 1, 2].map((i) => (
          <View key={i} style={[own.bar, { backgroundColor: colors.muted }]} />
        ))}
      </View>
    </Sortable.Handle>
  );
}

function EditSheet({
  wish,
  canMove,
  onMove,
  onSave,
  onDelete,
  onClose,
}: {
  wish: Item;
  canMove: (step: -1 | 1) => boolean;
  onMove: (step: -1 | 1) => void;
  onSave: (input: ItemInput) => Promise<void>;
  onDelete: () => Promise<void>;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Sheet title="Edit wish" onClose={onClose}>
      <View style={own.row}>
        <Button label="Move earlier" disabled={!canMove(-1)} onPress={() => onMove(-1)} />
        <Button label="Move later" disabled={!canMove(1)} onPress={() => onMove(1)} />
      </View>
      <WishForm initial={wish} submitLabel="Save wish" onSubmit={onSave} />
      <Notice text={error} />
      <ConfirmButton
        label="Delete wish"
        question="Delete this wish? This cannot be undone."
        confirmLabel="Yes, delete wish"
        busy={busy}
        onConfirm={async () => {
          setBusy(true);
          try {
            await onDelete();
          } catch (e) {
            setError(`The wish was not deleted. ${errorMessage(e)}`);
            setBusy(false);
          }
        }}
      />
    </Sheet>
  );
}

type Choice = 'move' | 'keep' | 'delete';

const NOT_DONE: Record<Choice, string> = {
  move: 'The wishes were not moved.',
  keep: 'The list was not kept.',
  delete: 'The list was not deleted.',
};

function EndingSheet({
  list,
  items,
  token,
  onClose,
  onChanged,
}: {
  list: List;
  items: Item[];
  token: string;
  onClose: () => void;
  /** The list stays on screen and needs a fresh load. */
  onChanged: Say;
}) {
  const claimed = items.filter((w) => w.claim);
  const [busy, setBusy] = useState<Choice | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(choice: Choice, action: () => Promise<void>) {
    setBusy(choice);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(`${NOT_DONE[choice]} ${errorMessage(e)}`);
      setBusy(null);
    }
  }

  const move = () =>
    run('move', async () => {
      const result = await moveToMain(list.id, token);
      // Wishes that did not fit leave this list on screen.
      if (result.openId === list.id) {
        onClose();
        onChanged(result.message, true);
        return;
      }
      leave(result);
    });

  const keep = () =>
    run('keep', async () => {
      await api.keepList(list.id, token);
      onClose();
      onChanged('List kept. It has no date now.');
    });

  const destroy = () =>
    run('delete', async () => leave(await deleteList(list.id, token)));

  return (
    <Sheet title={`${list.title} has passed`} onClose={onClose}>
      <View style={styles.section}>
        <T variant="heading">Claimed wishes</T>
        {claimed.length === 0 ? (
          <T muted>No wishes were claimed.</T>
        ) : (
          claimed.map((wish) => (
            <T key={wish.id}>
              {wish.title}
              {wish.claim?.name ? `, from ${wish.claim.name}` : ''}
            </T>
          ))
        )}
      </View>
      <Notice text={error} />
      <Button
        kind="primary"
        label="Move unclaimed wishes to my wishlist"
        busy={busy === 'move'}
        disabled={!!busy}
        onPress={move}
      />
      <Button label="Keep this list" busy={busy === 'keep'} disabled={!!busy} onPress={keep} />
      <ConfirmButton
        label="Delete list"
        question="Delete this list and all its wishes? This cannot be undone."
        confirmLabel="Yes, delete list"
        busy={busy === 'delete'}
        disabled={!!busy}
        onConfirm={destroy}
      />
    </Sheet>
  );
}

const own = StyleSheet.create({
  header: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  actions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4 },
  icon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', gap: 4 },
  star: { fontSize: 24, lineHeight: 28 },
  outline: { position: 'absolute', left: 0, top: 0 },
  bar: { width: 18, height: 2, borderRadius: 1 },
  edit: { paddingHorizontal: 8 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
