function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
}

const random = (length: number) => base64url(crypto.getRandomValues(new Uint8Array(length)));

export const newId = () => random(16);
export const newToken = () => random(32);

const utf8 = (text: string) => new TextEncoder().encode(text);

export async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', utf8(token));
  return base64url(new Uint8Array(digest));
}

// Constant time, so response timing says nothing about a stored hash.
export function sameHash(hash: string, stored: string | null): boolean {
  if (stored === null) return false;
  const [a, b] = [utf8(hash), utf8(stored)];
  return a.byteLength === b.byteLength && crypto.subtle.timingSafeEqual(a, b);
}

export async function hmac(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', utf8(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return base64url(new Uint8Array(await crypto.subtle.sign('HMAC', key, utf8(message))));
}
