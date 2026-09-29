/**
 * Local dev API: serves public/ with PHP's built-in server.
 *
 * A launcher rather than a bare npm script so the document root resolves
 * correctly regardless of the working directory, and because this repo's path
 * contains spaces.
 *
 *   npm run dev:api                 # port 8099
 *   npm run dev:api -- --port 9000  # another port
 *
 * Credentials come from private/.env (gitignored). Without it, config.php
 * answers "not configured" rather than connecting with placeholders.
 */

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const portArg = args.indexOf('--port');
const port = portArg >= 0 ? args[portArg + 1] : '8099';

const phpArgs = ['-S', `127.0.0.1:${port}`, '-t', join(ROOT, 'public')];

if (!existsSync(join(ROOT, 'private', '.env'))) {
  console.warn('private/.env not found — the API will report "not configured"');
}

console.log(`dev API on http://127.0.0.1:${port} (docroot: public/)`);
const php = spawn('php', phpArgs, { cwd: ROOT, stdio: 'inherit' });
php.on('error', (err) => {
  console.error('Could not start PHP. Is it on PATH?', err.message);
  process.exit(1);
});
php.on('exit', (code) => process.exit(code ?? 0));
