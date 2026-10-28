/**
 * Keep credentials and dev-only endpoints out of every build artifact.
 *
 * Vite copies everything under publicDir into the build verbatim, and the
 * legacy api/config.local.php lives there — so every build has been bundling
 * the production database and SMTP passwords into dist/. PHP executes that
 * file rather than serving it, so exposure needs a misconfigured server, but a
 * build artifact is passed around, zipped, and uploaded, and a credential in
 * one is a credential you cannot get back.
 *
 * This removes those files AFTER the build, from whichever outDir the build
 * used (`dist`, `.staging-build`, …), so the source tree and local development
 * are untouched.
 *
 * The runtime does not need them: utils/db_config.php reads the private .env
 * first and only falls back to config.local.php, so a server with
 * private/.env (outside the web root) is fully configured without it.
 */

import { rmSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

/** Build-relative paths (forward slashes) that must never ship. */
const SECRET_PATHS = new Set(['api/dev-login.php', 'api/bkash/debug.php']);
/** Directories that must never ship (the app writes logs at runtime). */
const SECRET_DIRS = new Set(['logs']);
/** File names that must never ship, matched anywhere under the build. */
const SECRET_NAME = /^(config\.local.*\.php|\.env($|\..*)|.*\.env)$/i;

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

export default function stripSecrets() {
  let outDir = 'dist';
  let root = process.cwd();
  return {
    name: 'strip-secrets-from-build',
    apply: 'build',
    configResolved(config) {
      // Vite 5 has no this.environment; the resolved config is the one source of truth for outDir.
      outDir = config.build?.outDir ?? outDir;
      root = config.root ?? root;
    },
    closeBundle() {
      const dist = resolve(root, process.env.VITE_OUT_DIR ?? outDir);
      if (!existsSync(dist)) return;

      const removed = [];
      for (const dir of SECRET_DIRS) {
        const full = join(dist, dir);
        if (existsSync(full)) {
          rmSync(full, { recursive: true, force: true });
          removed.push(dir + '/');
        }
      }
      for (const file of walk(dist)) {
        const rel = relative(dist, file).split(/[\\/]/).join('/');
        const name = rel.split('/').pop() ?? '';
        if (SECRET_PATHS.has(rel) || SECRET_NAME.test(name)) {
          rmSync(file, { force: true });
          removed.push(rel);
        }
      }

      if (removed.length > 0) {
        // Loud on purpose: the deployed server must supply these another way.
        console.log(
          `\n[strip-secrets] removed from ${relative(root, dist) || dist}: ${removed.join(', ')}` +
          `\n[strip-secrets] the server must provide credentials via private/.env (outside the web root).\n`,
        );
      }
    },
  };
}
