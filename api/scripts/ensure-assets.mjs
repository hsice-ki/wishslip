import { copyFileSync, existsSync, mkdirSync } from 'node:fs';

const dist = new URL('../../app/dist/', import.meta.url);

if (process.env.WRANGLER_COMMAND === 'dev') {
  mkdirSync(dist, { recursive: true });
} else if (!existsSync(new URL('index.html', dist))) {
  // An empty folder left by dev must not publish an empty site.
  throw new Error('Build the web app into app/dist before deploying');
}

// Static files bypass the Worker, so their headers have to ship inside the assets folder.
copyFileSync(new URL('../assets/_headers', import.meta.url), new URL('_headers', dist));
