import { useLinkingURL } from 'expo-linking';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Platform } from 'react-native';

import { Button, ErrorState, goBack, Loading, Screen } from '@/components/ui';
import { importEditLink, importMessage } from '@/lib/owner';
import { useLoad } from '@/lib/useLoad';
import { tokenFromUrl } from '@/lib/wishes';

export default function EditLinkRoute() {
  const params = useLocalSearchParams<{ id: string; '#'?: string }>();
  const linkingUrl = useLinkingURL();
  // Read once on web, before navigation can drop the fragment from the address bar.
  const [webUrl] = useState(() => (Platform.OS === 'web' ? window.location.href : null));
  const token =
    tokenFromUrl(webUrl ?? linkingUrl ?? '') ?? tokenFromUrl(`#${params['#'] ?? ''}`);
  return <Importer key={`${params.id}${token}`} id={params.id} token={token} />;
}

function Importer({ id, token }: { id: string; token: string | null }) {
  const [unsaved, setUnsaved] = useState(false);
  const open = () => router.replace({ pathname: '/l/[id]', params: { id } });
  const { error, loading, reload } = useLoad(async () => {
    if (!token) return null;
    const { saved } = await importEditLink(id, token);
    if (saved) open();
    else setUnsaved(true);
    return null;
  });

  return (
    <Screen documentTitle="Opening edit link · Wishslip">
      {!token ? (
        <ErrorState
          title="This edit link is incomplete"
          message="The secret part after # is missing. Copy the whole edit link and open it again."
        >
          <Button label="Go back" onPress={goBack} />
        </ErrorState>
      ) : unsaved ? (
        <ErrorState
          title="This device would not save the link"
          message="You can edit the list until you close Wishslip. Keep your edit link to get back in."
        >
          <Button kind="primary" label="Open list" onPress={open} />
        </ErrorState>
      ) : error && !loading ? (
        <ErrorState
          title="The edit link did not open"
          message={importMessage(error)}
          onRetry={reload}
        />
      ) : (
        <Loading label="Opening your list" />
      )}
    </Screen>
  );
}
