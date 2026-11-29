import { spawnSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hasPlaceholderDatabaseId } from './deploy-guard.mjs';

const api = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const app = resolve(api, '..', 'app');

if (hasPlaceholderDatabaseId(readFileSync(join(api, 'wrangler.jsonc'), 'utf8'))) {
  console.error(
    'Refusing to deploy: api/wrangler.jsonc still has the all-zero database_id.\n' +
      'Run `npx wrangler d1 create wishslip` and paste the printed database_id into that file.',
  );
  process.exit(1);
}

// Each step runs only if the previous one succeeded. shell is required: npm scripts run under cmd.exe on Windows.
function run(command, cwd) {
  console.log(`> ${command}`);
  const { status } = spawnSync(command, { cwd, shell: true, stdio: 'inherit' });
  if (status !== 0) {
    console.error(`Deploy stopped: "${command}" failed.`);
    process.exit(status ?? 1);
  }
}

// Delete the old export first so a stale build can never ship.
rmSync(join(app, 'dist'), { recursive: true, force: true });
run('npm run export:web', app);
run('npm run db:migrate:remote', api);
run('npx wrangler deploy', api);
