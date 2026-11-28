import { api, ApiError } from './api';
import { storage } from './storage';

export type ClaimResult =
  | { status: 'claimed'; token: string; saved: boolean }
  /** 409: someone was first, or the list has ended. */
  | { status: 'taken' | 'ended' }
  | { status: 'failed'; error: unknown };

export async function claimWish(listId: string, wishId: string, name: string): Promise<ClaimResult> {
  try {
    const { claimToken } = await api.claim(listId, wishId, name || undefined);
    const saved = await storage.saveClaimToken(wishId, claimToken);
    if (name) await storage.setFirstName(name);
    return { status: 'claimed', token: claimToken, saved };
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== 'conflict') {
      return { status: 'failed', error };
    }
    const ended = await api.getList(listId).then(
      (d) => d.list.ended,
      () => false,
    );
    return { status: ended ? 'ended' : 'taken' };
  }
}

export type UndoResult = { status: 'undone' | 'elsewhere' } | { status: 'failed'; error: unknown };

export async function undoClaim(listId: string, wishId: string, token: string): Promise<UndoResult> {
  let status: 'undone' | 'elsewhere' = 'undone';
  try {
    await api.unclaim(listId, wishId, token);
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== 'forbidden') {
      return { status: 'failed', error };
    }
    // The server holds another claim now, so this token is useless.
    status = 'elsewhere';
  }
  await storage.removeClaimToken(wishId);
  return { status };
}
