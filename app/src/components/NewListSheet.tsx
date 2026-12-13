import { router } from 'expo-router';
import { useState } from 'react';

import { Button, Field, Notice, Sheet } from './ui';
import { linkRoute } from '@/lib/share';

const WRONG_LINK =
  'Paste a whole share link (it contains /l/) or a whole edit link (it contains /e/ and a secret part after #).';

/** Make a list, or bring one in from a link. `start="link"` goes straight to the paste field. */
export function NewListSheet({
  start,
  onClose,
}: {
  start: 'choose' | 'link';
  onClose: () => void;
}) {
  const [step, setStep] = useState(start);
  const [text, setText] = useState('');
  const [message, setMessage] = useState<string | null>(null);

  function add() {
    const route = linkRoute(text);
    if (!route) return setMessage(WRONG_LINK);
    onClose();
    router.push(route);
  }

  return (
    <Sheet
      title={step === 'choose' ? 'New list' : 'Add a list from a link'}
      onClose={onClose}
      dismissOutside
    >
      {step === 'choose' ? (
        <>
          <Button kind="primary" label="Make a new list" href="/new" onPress={onClose} />
          <Button label="Add a list from a link" onPress={() => setStep('link')} />
        </>
      ) : (
        <>
          <Field
            label="Link"
            hint="A friend's share link, or an edit link from another device."
            value={text}
            onChangeText={(value) => {
              setText(value);
              setMessage(null);
            }}
            onSubmitEditing={add}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
            inputMode="url"
          />
          <Notice text={message} />
          <Button kind="primary" label="Add" disabled={!text.trim()} onPress={add} />
        </>
      )}
    </Sheet>
  );
}
