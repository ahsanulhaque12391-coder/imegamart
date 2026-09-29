/**
 * Local dev API: serves public/ with PHP's built-in server.
 *
 * A launcher rather than a bare npm script because auto_prepend_file must be an
 * ABSOLUTE path (`-t public` moves the document root, so a relative one is
 * resolved against the request, not the launch directory), and this repo's path
 * contains spaces.
 *
 *   npm run dev:api                 # port 8099, private/dev-bootstrap.php
 *   npm run dev:api -- --port 9000  # another port
 *
 * Needs private/dev-bootstrap.php (gitignored) to supply DB credentials, or a
 * private/.env. Without either, config.php answers "not configured" rather than
 * connecting with placeholders.
 */

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const portArg = args.indexOf('--port');
const port = portArg >= 0 ? args[portArg + 1] : '8099';

const bootstrap = join(ROOT, 'private', 'dev-bootstrap.php');
const phpArgs = ['-S', `127.0.0.1:${port}`, '-t', join(ROOT, 'public')];

if (existsSync(bootstrap)) {
  phpArgs.push('-d', `auto_prepend_file=${bootstrap}`);
} else {
  console.warn('private/dev-bootstrap.php not found — relying on private/.env or api/config.local.php');
}

console.log(`dev API on http://127.0.0.1:${port} (docroot: public/)`);
const php = spawn('php', phpArgs, { cwd: ROOT, stdio: 'inherit' });
php.on('error', (err) => {
  console.error('Could not start PHP. Is it on PATH?', err.message);
  process.exit(1);
});
php.on('exit', (code) => process.exit(code ?? 0));
