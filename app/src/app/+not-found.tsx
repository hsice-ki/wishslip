import { router } from 'expo-router';

import { Button, ErrorState, Screen } from '@/components/ui';

export default function NotFound() {
  return (
    <Screen documentTitle="Page not found · Wishslip">
      <ErrorState title="Page not found" message="Check the link, or start from your lists.">
        <Button kind="primary" label="Go to my lists" onPress={() => router.replace('/')} />
      </ErrorState>
    </Screen>
  );
}
