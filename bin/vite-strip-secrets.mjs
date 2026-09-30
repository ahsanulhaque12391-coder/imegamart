/**
 * Keep credentials out of the deploy artifact.
 *
 * Vite copies everything under publicDir into the build verbatim, and the
 * legacy api/config.local.php lives there — so every build has been bundling
 * the production database and SMTP passwords into dist/. PHP executes that
 * file rather than serving it, so exposure needs a misconfigured server, but a
 * build artifact is passed around, zipped, and uploaded, and a credential in
 * one is a credential you cannot get back.
 *
 * This removes those files from dist/ AFTER the build, so the source tree and
 * local development are untouched.
 *
 * The runtime does not need them: utils/db_config.php reads the private .env
 * first and only falls back to config.local.php, so a server with
 * private/.env (outside the web root) is fully configured without it.
 */

import { rmSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

/** Files that must never appear in a build, matched anywhere under dist/. */
const SECRET_FILES = new Set(['config.local.php']);
/** Any dotenv file, whatever it is called. */
const SECRET_PATTERN = /(^\.env$|^\.env\.|\.env$)/i;

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

export default function stripSecrets() {
  return {
    name: 'strip-secrets-from-build',
    apply: 'build',
    closeBundle() {
      const dist = this.environment?.config?.build?.outDir
        ?? process.env.VITE_OUT_DIR
        ?? 'dist';
      if (!existsSync(dist)) return;

      const removed = [];
      for (const file of walk(dist)) {
        const name = file.split(/[\\/]/).pop() ?? '';
        if (SECRET_FILES.has(name) || SECRET_PATTERN.test(name)) {
          rmSync(file, { force: true });
          removed.push(relative(dist, file));
        }
      }

      if (removed.length > 0) {
        // Loud on purpose: the deployed server must supply these another way.
        console.log(
          `\n[strip-secrets] removed from ${dist}: ${removed.join(', ')}` +
          `\n[strip-secrets] the server must provide credentials via private/.env (outside the web root).\n`,
        );
      }
    },
  };
}
