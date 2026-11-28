export class BlockedUrl extends Error {}

const BLOCKED_V4: [string, number][] = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 3],
];

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

const toNumber = (ip: string) => ip.split('.').reduce((sum, part) => sum * 256 + Number(part), 0);

export function isPublicAddress(address: string): boolean {
  if (IPV4.test(address)) {
    const ip = toNumber(address);
    return !BLOCKED_V4.some(([base, bits]) => {
      const size = 2 ** (32 - bits);
      return Math.floor(ip / size) === Math.floor(toNumber(base) / size);
    });
  }
  // Allow only IPv6 global unicast, minus the special and tunnelling ranges inside it.
  const [first, second] = address.split(':').map((part) => parseInt(part || '0', 16));
  if (!(first >= 0x2000 && first <= 0x3fff)) return false;
  if (first === 0x2002) return false;
  if (first === 0x3fff && second < 0x1000) return false;
  return !(first === 0x2001 && (second < 0x200 || second === 0xdb8));
}

async function resolve(host: string, signal: AbortSignal): Promise<string[]> {
  const answers = await Promise.all(
    ['A', 'AAAA'].map(async (type) => {
      const response = await fetch(
        `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=${type}`,
        { headers: { accept: 'application/dns-json' }, signal },
      );
      if (!response.ok) throw new Error(`DNS lookup failed with ${response.status}`);
      const body = await response.json<{ Answer?: { type: number; data: string }[] }>();
      // Types 1 and 28 are address records; CNAME entries are skipped.
      return (body.Answer ?? []).filter((a) => a.type === 1 || a.type === 28).map((a) => a.data);
    }),
  );
  return answers.flat();
}

// shortcut: checks DNS before fetch, so rebinding can race it; Workers egress has no private network to reach.
export async function assertPublicUrl(url: URL, signal: AbortSignal): Promise<void> {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new BlockedUrl('Only http and https links work');
  if (url.username || url.password) throw new BlockedUrl('Links with a username or password are not allowed');
  // The parser empties the port when it is the scheme's default.
  if (url.port) throw new BlockedUrl('Only the default web ports are allowed');

  const host = url.hostname.replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  const refused = new BlockedUrl('This address is not allowed');

  // The URL parser has already turned hex, octal and integer hosts into dotted IPv4.
  if (IPV4.test(host) || host.includes(':')) {
    if (!isPublicAddress(host)) throw refused;
    return;
  }
  if (!host.includes('.') || /\.(localhost|local|internal|home\.arpa)$/.test(host)) throw refused;

  const addresses = await resolve(host, signal);
  if (addresses.length === 0) throw new Error('Host does not resolve');
  if (!addresses.every(isPublicAddress)) throw refused;
}
