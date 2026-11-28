import * as Clipboard from 'expo-clipboard';
import { Linking, Platform, Share } from 'react-native';

import { apiOrigin } from './api';
import type { Note } from './flash';
import { toHttpUrl } from './wishes';

export const webOrigin = () => (Platform.OS === 'web' ? window.location.origin : apiOrigin());

export const shareLink = (listId: string) => `${webOrigin()}/l/${listId}`;
export const editLink = (listId: string, token: string) => `${webOrigin()}/e/${listId}#${token}`;

export async function copy(text: string): Promise<boolean> {
  try {
    return await Clipboard.setStringAsync(text);
  } catch {
    return false;
  }
}

/** Returns a message to show, or null when the system share sheet handled it. */
export async function shareList(listId: string): Promise<Note | null> {
  const url = shareLink(listId);
  try {
    if (Platform.OS !== 'web') {
      await Share.share(Platform.OS === 'ios' ? { url } : { message: url });
      return null;
    }
    if (navigator.share) {
      await navigator.share({ url });
      return null;
    }
  } catch (error) {
    if ((error as Error).name === 'AbortError') return null;
  }
  if (await copy(url)) return { text: 'Share link copied' };
  return { text: `Copy this link to share it: ${url}`, keep: true };
}

export function openShop(value: string): void {
  const url = toHttpUrl(value);
  if (url) Linking.openURL(url).catch(() => undefined);
}
