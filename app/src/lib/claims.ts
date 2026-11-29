import { api, ApiError } from './api';
import { storage } from './storage';

export type ClaimResult =
  | { status: 'claimed'; token: string; saved: boolean }
  /** 409: someone was first, or the list has ended. */
  | { status: 'taken' | 'ended' }
  | { status: 'failed'; error: unknown };

async function refusedStatus(listId: string): Promise<'taken' | 'ended'> {
  const ended = await api.getList(listId).then(
    (d) => d.list.ended,
    () => false,
  );
  return ended ? 'ended' : 'taken';
}

export async function claimWish(listId: string, wishId: string, name: string): Promise<ClaimResult> {
  let token: string;
  try {
    token = await storage.savePendingClaim(wishId, name);
  } catch (error) {
    return { status: 'failed', error };
  }
  try {
    await api.claim(listId, wishId, token, name || undefined);
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== 'conflict') {
      return { status: 'failed', error };
    }
    // A 409 means another claim holds the wish, so this token is useless.
    await storage.dropPendingClaim(wishId);
    return { status: await refusedStatus(listId) };
  }
  if (name) await storage.setFirstName(name);
  return { status: 'claimed', token, saved: await storage.promoteClaim(wishId, token) };
}

/**
 * Resends the unconfirmed claim for each wish that shows as taken, so a lost reply is settled
 * on load. A 201 makes it this device's; a 409 drops it; a network failure leaves it pending.
 */
export async function settleClaims(listId: string, takenIds: string[]): Promise<void> {
  for (const wishId of takenIds) {
    const pending = await storage.pendingClaim(wishId);
    if (!pending) continue;
    try {
      await api.claim(listId, wishId, pending.token, pending.name ?? undefined);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'conflict') {
        await storage.dropPendingClaim(wishId);
        // A stored copy of the same token is not the claim either.
        if ((await storage.claimToken(wishId)) === pending.token) await storage.removeClaimToken(wishId);
      }
      continue;
    }
    await storage.promoteClaim(wishId, pending.token);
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
