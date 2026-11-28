import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { Button, Choices, Field, Notice, styles, T } from './ui';
import { WishPicture } from './WishCard';
import { api, ApiError, errorMessage } from '@/lib/api';
import type { Item, ItemInput } from '@/lib/types';
import { toHttpUrl } from '@/lib/wishes';

type Props = {
  initial?: Partial<Item>;
  submitLabel: string;
  /** Throws to keep the form open with an error. */
  onSubmit: (input: ItemInput) => Promise<void>;
};

export function WishForm({ initial, submitLabel, onSubmit }: Props) {
  const [url, setUrl] = useState(initial?.url ?? '');
  const [title, setTitle] = useState(initial?.title ?? '');
  const [imageUrl, setImageUrl] = useState(initial?.imageUrl ?? '');
  const [price, setPrice] = useState(initial?.price ?? '');
  const [siteName, setSiteName] = useState(initial?.siteName ?? '');
  const [siteIcon, setSiteIcon] = useState(initial?.siteIcon ?? '');
  const [note, setNote] = useState(initial?.note ?? '');
  const [starred, setStarred] = useState(initial?.starred ?? false);
  const [filling, setFilling] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  // The link the current details came from, so each link is looked up once.
  const filled = useRef(initial?.id ? (initial.url ?? '') : '');
  const latest = useRef('');
  // The link whose looked-up details are in the form now.
  const shown = useRef(initial?.id ? (initial.url ?? '') : '');

  async function fill(value: string) {
    const link = toHttpUrl(value);
    if (!link) {
      if (value.trim()) setMessage('That link does not look right. Paste a web address from a shop.');
      return;
    }
    if (link === filled.current) return;
    filled.current = link;
    latest.current = link;
    setUrl(link);
    setFilling(true);
    setMessage(null);
    try {
      const found = await api.unfurl(link);
      if (latest.current !== link) return;
      // Details from another link are cleared; anything typed by hand stays.
      const replacing = !!shown.current && shown.current !== link;
      shown.current = link;
      const next = (value: string | null, max: number) => (typed: string) =>
        value ? value.slice(0, max) : replacing ? '' : typed;
      if (found.title) setTitle(found.title.slice(0, 200));
      setImageUrl(next(found.imageUrl, 2048));
      setPrice(next(found.price, 100));
      setSiteName(next(found.siteName, 200));
      setSiteIcon(next(found.siteIcon, 2048));
      if (!found.title) setMessage('The shop did not share the details. Fill them in below.');
    } catch (error) {
      if (latest.current !== link) return;
      filled.current = '';
      const reason =
        error instanceof ApiError && error.code === 'bad_request'
          ? 'Wishslip cannot open that link.'
          : errorMessage(error);
      setMessage(`Could not read that page. ${reason} You can fill in the details below.`);
    } finally {
      if (latest.current === link) setFilling(false);
    }
  }

  useEffect(() => {
    if (!initial?.id && initial?.url) fill(initial.url);
    // Runs once for a link that arrived from the share sheet.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function submit() {
    const link = url.trim() ? toHttpUrl(url) : null;
    const image = imageUrl.trim() ? toHttpUrl(imageUrl) : null;
    const icon = siteIcon.trim() ? toHttpUrl(siteIcon) : null;
    if (url.trim() && !link) return setSaveError('The link must start with http or https.');
    if (imageUrl.trim() && !image) return setSaveError('The picture link must be a web address.');
    if (siteIcon.trim() && !icon) return setSaveError('The site icon link must be a web address.');
    if (!title.trim()) return setSaveError('Give the wish a title.');
    setSaving(true);
    setSaveError(null);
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
      const full =
        error instanceof ApiError && error.code === 'conflict' && /full/i.test(error.message);
      setSaveError(
        full
          ? 'This list is full. Delete a wish before adding another.'
          : `The wish was not saved. ${errorMessage(error)}`,
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <View style={{ gap: 12 }}>
      <Field
        label="Link"
        placeholder="Paste a shop link"
        value={url}
        onChangeText={(value) => {
          // A jump of many characters is a paste, so look it up right away.
          const pasted = value.length - url.length > 8;
          setUrl(value);
          if (pasted && toHttpUrl(value)) fill(value);
        }}
        onBlur={() => fill(url)}
        onSubmitEditing={() => fill(url)}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        inputMode="url"
      />
      <Button label="Fill in details" busy={filling} onPress={() => {
        filled.current = '';
        fill(url);
      }} disabled={!url.trim()} />
      <Notice text={message} />
      <Field label="Title" value={title} onChangeText={setTitle} maxLength={200} />
      <Field label="Price" value={price} onChangeText={setPrice} placeholder="As the shop shows it" maxLength={100} />
      <View style={{ width: 160 }}>
        <WishPicture wish={{ title, imageUrl, siteIcon, siteName }} />
      </View>
      <Field
        label="Picture link"
        hint={imageUrl ? undefined : 'Paste an image address to add a picture.'}
        value={imageUrl}
        onChangeText={setImageUrl}
        autoCapitalize="none"
        autoCorrect={false}
        inputMode="url"
      />
      <Field label="Shop name" value={siteName} onChangeText={setSiteName} maxLength={200} />
      <Field
        label="Site icon link"
        value={siteIcon}
        onChangeText={setSiteIcon}
        autoCapitalize="none"
        autoCorrect={false}
        inputMode="url"
      />
      <Field
        label="Note"
        placeholder="Size, colour, anything helpful"
        value={note}
        onChangeText={setNote}
        maxLength={500}
        multiline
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
      <View style={styles.section}>
        <Notice text={saveError} />
        <Button kind="primary" label={submitLabel} busy={saving} disabled={filling} onPress={submit} />
        {filling ? <T variant="small" muted>Reading the shop page…</T> : null}
      </View>
    </View>
  );
}
