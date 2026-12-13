// One command for a local run: `npm run local` in api/. Extra arguments go to `wrangler dev`.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const api = fileURLToPath(new URL('../', import.meta.url));
const app = fileURLToPath(new URL('../../app/', import.meta.url));

function run(command, cwd) {
  // A shell, because npm and npx are .cmd files on Windows.
  const { status } = spawnSync(command, { cwd, stdio: 'inherit', shell: true });
  if (status !== 0) process.exit(status ?? 1);
}

for (const dir of [app, api]) if (!existsSync(`${dir}node_modules`)) run('npm ci', dir);
run('npm run export:web', app);
// An existing file is left alone: its secret may already be in use.
if (!existsSync(`${api}.dev.vars`)) {
  writeFileSync(`${api}.dev.vars`, `IP_HASH_SECRET=${randomBytes(32).toString('base64url')}\n`);
}
run('npm run db:migrate:local', api);
run(['npx wrangler dev', ...process.argv.slice(2)].join(' '), api);
