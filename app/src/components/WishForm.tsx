import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Choices, Field, Notice, styles, T } from './ui';
import { WishPicture } from './WishCard';
import { api, briefReason, errorMessage } from '@/lib/api';
import type { Say } from '@/lib/flash';
import { webOrigin } from '@/lib/links';
import {
  createLookup,
  filledIn,
  lookupFailure,
  lookupProblem,
  relinked,
  startDraft,
  typed,
} from '@/lib/lookup';
import type { Field as DraftField } from '@/lib/lookup';
import type { Item, ItemInput } from '@/lib/types';
import { isEditLink, toHttpUrl } from '@/lib/wishes';

const EDIT_LINK =
  'That is an edit link. Anyone who sees it could change your list, so it cannot go on a wish. To open it, go to the home screen, press New list, then Add a list from a link.';

type Props = {
  initial?: Partial<Item>;
  submitLabel: string;
  /** Holds the button until the screen is ready to save. */
  blocked?: boolean;
  /** Throws to keep the form open with an error. */
  onSubmit: (input: ItemInput) => Promise<void>;
  /** A full screen shows a failed save as a toast. Without it the error sits by the button. */
  say?: Say;
  /** Places the fields and the main action, so a sheet can pin the action. */
  frame?: (fields: ReactNode, action: ReactNode) => ReactNode;
};

export function WishForm({ initial, submitLabel, onSubmit, blocked, say, frame }: Props) {
  const [url, setUrl] = useState(initial?.url ?? '');
  const [draft, setDraft] = useState(() => startDraft(initial ?? {}));
  const { title, imageUrl, price, siteName, siteIcon } = draft.values;
  const set = (field: DraftField) => (value: string) => setDraft((d) => typed(d, field, value));
  const [note, setNote] = useState(initial?.note ?? '');
  const [starred, setStarred] = useState(initial?.starred ?? false);
  const [filling, setFilling] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  // A new wish starts as one link field. A saved one opens with its details.
  const [details, setDetails] = useState(!!initial?.id);
  const [looked, setLooked] = useState(false);
  // The link already looked up, so each one is asked for once.
  const filled = useRef(initial?.id ? (toHttpUrl(initial.url ?? '') ?? '') : '');
  const requests = useRef(0);
  const [lookup] = useState(() => createLookup(api.unfurl));

  function changeUrl(value: string) {
    setUrl(value);
    lookup.changed(value);
    setDraft((d) => relinked(d, value));
    if ((toHttpUrl(value) ?? value) !== filled.current) {
      filled.current = '';
      setLooked(false);
    }
  }

  async function fill(value: string) {
    // Checked first, so the secret never leaves the device.
    if (isEditLink(value, webOrigin())) return setMessage(EDIT_LINK);
    const link = toHttpUrl(value);
    if (!link) {
      if (value.trim()) setMessage('That link does not look right. Paste a web address from a shop.');
      return;
    }
    if (link === filled.current) return;
    filled.current = link;
    setUrl(link);
    setDraft((d) => relinked(d, link));
    const mine = ++requests.current;
    setFilling(true);
    setMessage(null);
    const result = await lookup.run(link);
    if (mine === requests.current) setFilling(false);
    if (!result) return;
    setLooked(true);
    if ('found' in result) {
      setDraft((d) => filledIn(d, result.found));
      setMessage(lookupProblem(result.found));
      // Without a title the person has something to type.
      if (!result.found.title) setDetails(true);
      return;
    }
    filled.current = '';
    setDetails(true);
    setMessage(lookupFailure(result.error));
  }

  useEffect(() => {
    if (!initial?.id && initial?.url) fill(initial.url);
    // Runs once for a link that arrived from the share sheet.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function submit() {
    const entered = [url, title, price, imageUrl, siteName, siteIcon, note];
    if (entered.some((value) => isEditLink(value, webOrigin()))) return setSaveError(EDIT_LINK);
    const link = url.trim() ? toHttpUrl(url) : null;
    const image = imageUrl.trim() ? toHttpUrl(imageUrl) : null;
    const icon = siteIcon.trim() ? toHttpUrl(siteIcon) : null;
    if (url.trim() && !link) return setSaveError('The link must start with http or https.');
    if (imageUrl.trim() && !image) return setSaveError('The picture link must be a web address.');
    if (!title.trim()) {
      setDetails(true);
      return setSaveError('Give the wish a title.');
    }
    setSaving(true);
    setSaveError(null);
    say?.(null);
    try {
      await onSubmit({
        url: link,
        title: title.trim(),
        imageUrl: image,
        siteName: siteName.trim() || null,
        siteIcon: icon,
        price: price.trim() || null,
        note: note.trim() || null,
        starred,
      });
    } catch (error) {
      const verb = initial?.id ? 'saved' : 'added';
      if (say) say(`Wish not ${verb}. ${briefReason(error)}`, true);
      else setSaveError(`The wish was not ${verb}. ${errorMessage(error)}`);
    } finally {
      setSaving(false);
    }
  }

  const shown = looked || details;
  const lookAgain = () => {
    filled.current = '';
    fill(url);
  };

  const fields = (
    <View style={{ gap: 12 }}>
      <Field
        label="Link"
        placeholder="Paste a shop link"
        value={url}
        onChangeText={(value) => {
          // A jump of many characters is a paste, so look it up right away.
          const pasted = value.length - url.length > 8;
          changeUrl(value);
          if (pasted && (toHttpUrl(value) || isEditLink(value, webOrigin()))) fill(value);
        }}
        onBlur={() => fill(url)}
        onSubmitEditing={() => fill(url)}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        inputMode="url"
      />
      {/* One live region by the link, for the progress and then the result. */}
      <Notice text={filling ? 'Reading the shop page…' : message} />
      {shown ? (
        <View style={form.preview}>
          <View style={form.picture}>
            <WishPicture wish={{ title, imageUrl, siteIcon, siteName }} />
          </View>
          <View style={styles.grow}>
            <T variant="wish" numberOfLines={3}>
              {title || 'No title yet'}
            </T>
            {price || siteName ? (
              <T variant="small" muted>
                {[price, siteName].filter(Boolean).join(' · ')}
              </T>
            ) : null}
          </View>
        </View>
      ) : null}
      {details ? (
        <>
          {url.trim() ? <Button label="Fill in details" busy={filling} onPress={lookAgain} /> : null}
          <Field label="Title" value={title} onChangeText={set('title')} maxLength={200} />
          <Field label="Price" value={price} onChangeText={set('price')} placeholder="As the shop shows it" maxLength={100} />
          <Field
            label="Note"
            placeholder="Size, colour, anything helpful"
            value={note}
            onChangeText={setNote}
            maxLength={500}
            multiline
          />
          <Field
            label="Picture link"
            hint={imageUrl ? undefined : 'Paste an image address to add a picture.'}
            value={imageUrl}
            onChangeText={set('imageUrl')}
            autoCapitalize="none"
            autoCorrect={false}
            inputMode="url"
          />
          <Choices
            label="Most wanted"
            value={starred ? 'yes' : 'no'}
            onChange={(v) => setStarred(v === 'yes')}
            options={[
              { value: 'no', label: 'No' },
              { value: 'yes', label: 'Yes, star it' },
            ]}
          />
        </>
      ) : (
        <Button
          kind="quiet"
          label={looked ? 'Edit details' : 'Add without a link'}
          onPress={() => setDetails(true)}
        />
      )}
    </View>
  );

  const action = (
    <View style={styles.section}>
      <Notice text={saveError} />
      {shown ? (
        <Button kind="primary" label={submitLabel} busy={saving} disabled={filling || blocked} onPress={submit} />
      ) : (
        <Button kind="primary" label="Fill in details" busy={filling} disabled={!url.trim()} onPress={lookAgain} />
      )}
    </View>
  );

  return frame ? (
    frame(fields, action)
  ) : (
    <View style={{ gap: 12 }}>
      {fields}
      {action}
    </View>
  );
}

const form = StyleSheet.create({
  preview: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  picture: { width: 96 },
});
