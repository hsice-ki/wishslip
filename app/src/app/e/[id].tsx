import { useLinkingURL } from 'expo-linking';
import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform, View } from 'react-native';

import { backLink, Button, ErrorState, Loading, Notice, Screen, styles, T } from '@/components/ui';
import { errorMessage } from '@/lib/api';
import { flash } from '@/lib/flash';
import { adoptList, checkEditLink, importMessage } from '@/lib/owner';
import type { Outcome } from '@/lib/owner';
import { routeToken } from '@/lib/share';
import type { List } from '@/lib/types';
import { useLoad } from '@/lib/useLoad';

export default function EditLinkRoute() {
  const { id, '#': hash } = useLocalSearchParams<{ id: string; '#'?: string }>();
  const linkingUrl = useLinkingURL();
  // Read once on web, before the secret is taken out of the address bar.
  const [webUrl] = useState(() => (Platform.OS === 'web' ? window.location.href : null));
  const found = routeToken(id, webUrl ?? linkingUrl, hash);
  const [kept, setKept] = useState<{ id: string; token: string } | null>(null);
  if (found && (kept?.id !== id || kept.token !== found)) setKept({ id, token: found });
  const token = found ?? (kept?.id === id ? kept.token : null);

  useEffect(() => {
    if (Platform.OS !== 'web' || !token || !window.location.hash) return;
    // Keeps the secret out of history and anything that reads the address.
    window.history.replaceState(window.history.state, '', `/e/${encodeURIComponent(id)}`);
  }, [id, token]);

  return <Importer key={`${id}${token}`} id={id} token={token} />;
}

function Importer({ id, token }: { id: string; token: string | null }) {
  const navigation = useNavigation();
  const [added, setAdded] = useState<Outcome | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  function open(result?: Outcome) {
    // Leaving while this ran wins over opening the list.
    if (!navigation.isFocused()) return;
    if (result) flash(id, result.message, !result.saved);
    router.replace({ pathname: '/l/[id]', params: { id } });
  }

  const { data, error, loading, reload } = useLoad(async () => {
    if (!token) return null;
    const link = await checkEditLink(id, token);
    // Nothing to ask about: this device already holds exactly this key.
    if (link.held && !added) open();
    return link;
  });

  async function store(list: List, asMain: boolean) {
    setBusy(true);
    setFailure(null);
    try {
      const result = await adoptList(list, token!, { asMain });
      setAdded(result);
      // A main wishlist needs a second answer, and an unsaved key needs to be read first.
      if (asMain ? result.saved : result.saved && !data?.couldBeMain) open(result);
    } catch (e) {
      setFailure(`The list was not added. ${errorMessage(e)}`);
    } finally {
      setBusy(false);
    }
  }

  let body;
  if (!token) {
    body = (
      <ErrorState
        page
        title="This edit link is incomplete"
        message="The secret part after # is missing. Copy the whole edit link and open it again."
      >
        <Button label="Go back" {...backLink()} />
      </ErrorState>
    );
  } else if (!data) {
    body =
      error && !loading ? (
        <ErrorState
          page
          title="The edit link did not open"
          message={importMessage(error)}
          onRetry={reload}
        />
      ) : (
        <Loading page label="Checking the edit link" />
      );
  } else if (!added) {
    body = (
      <View style={styles.section}>
        <T variant="title">Add this list to this device?</T>
        <T>You will be able to edit it: {data.list.title}</T>
        <T muted>Only add a list you made or were asked to help with.</T>
        <Notice text={failure} />
        <Button kind="primary" label="Add list" busy={busy} onPress={() => store(data.list, false)} />
        <Button label="Not now" disabled={busy} onPress={() => router.replace('/')} />
      </View>
    );
  } else if (data.couldBeMain) {
    body = (
      <View style={styles.section}>
        <T variant="title">Use it as your main wishlist?</T>
        <T>
          Links you share into Wishslip on this device would be saved to {data.list.title}. Say yes
          only if this wishlist is yours.
        </T>
        <Notice text={added.saved ? failure : added.message} />
        <Button
          kind="primary"
          label="Use as main wishlist"
          busy={busy}
          onPress={() => store(data.list, true)}
        />
        <Button label="No, just add it" disabled={busy} onPress={() => open(added)} />
      </View>
    );
  } else {
    body = (
      <View style={styles.section}>
        <T variant="title">{data.list.title}</T>
        <Notice text={added.message} />
        <Button
          kind="primary"
          label="Open list"
          href={{ pathname: '/l/[id]', params: { id } }}
          replace
          onPress={() => flash(id, added.message, !added.saved)}
        />
      </View>
    );
  }

  return <Screen documentTitle="Opening edit link · Wishslip">{body}</Screen>;
}
