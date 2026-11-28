import { mkdirSync } from 'node:fs';

// Dev only: a deploy without a built web app must keep failing instead of publishing an empty site.
if (process.env.WRANGLER_COMMAND === 'dev') {
  mkdirSync(new URL('../../app/dist', import.meta.url), { recursive: true });
}
