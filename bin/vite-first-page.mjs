/**
 * The built index.html, made ready for boot.php.
 *
 * - The app's files are taken out of the head and written into the script at the end of index.html,
 *   which loads them once the first screen has been painted.
 * - assets/pages.json says which files each page needs besides the app itself, so that boot.php can
 *   name those of the page it sends. Without that a phone asks for them only after the app has started.
 * - Comments go and the inline scripts and styles are minified: this file is sent on every visit.
 */
import { readdirSync } from 'node:fs';
import { basename } from 'node:path';
import { transformWithEsbuild } from 'vite';

/** Every module `id` brings with it by ordinary imports, itself included. */
function withModules(id, info, seen = new Set()) {
  if (!seen.has(id)) {
    seen.add(id);
    for (const next of info(id)?.importedIds ?? []) withModules(next, info, seen);
  }
  return seen;
}

/**
 * The file a module goes into (rollup's manualChunks), where the bundler's own choice makes too many.
 *
 * Left to itself it makes one of every icon and every small part that two pages share: a product page
 * asked for 35 files, and the footer and the bottom menu for 20 more. What several parts of the shop use
 * goes into one, `shop`, and so does what every page has around it. The big ones (the list of districts,
 * the texts of the policies) stay on their own, and so does the admin.
 */
export function shopFile() {
  let app;
  const uses = new Map(); // module → how many parts of the shop, each loaded when it is needed, use it
  const admin = /\/src\/(?:(?:pages|components)\/admin\/|components\/home\/(?:SectionEditor|SortableSections)\.)/;

  return (id, { getModuleIds, getModuleInfo }) => {
    if (!app) {
      app = withModules([...getModuleIds()].find((module) => getModuleInfo(module).isEntry), getModuleInfo);
      const parts = new Set();
      const look = (modules) => {
        for (const module of modules) {
          for (const part of getModuleInfo(module)?.dynamicallyImportedIds ?? []) {
            if (parts.has(part) || app.has(part) || admin.test(part)) continue;
            parts.add(part);
            const brings = withModules(part, getModuleInfo);
            for (const one of brings) if (!app.has(one)) uses.set(one, (uses.get(one) ?? 0) + 1);
            look(brings);
          }
        }
      };
      look(app);
    }
    if (id.includes('commonjsHelpers')) return 'vendor'; // React needs them, and React comes first
    // Named too, or the bundler would move what the app and `shop` both use into `shop`.
    if (app.has(id)) return id.includes('/node_modules/') || id.startsWith('\0') ? undefined : 'index';
    if (/\/src\/components\/layout\//.test(id)) return 'shop';
    return (uses.get(id) ?? 0) > 1 && (getModuleInfo(id).code?.length ?? 0) < 12_000 ? 'shop' : undefined;
  };
}

/** Every file `chunk` brings with it, itself included. */
function withImports(chunk, bundle, seen = new Set()) {
  if (chunk && !seen.has(chunk.fileName)) {
    seen.add(chunk.fileName);
    for (const name of chunk.imports) withImports(bundle[name], bundle, seen);
  }
  return seen;
}

const minify = async (code, loader) => (await transformWithEsbuild(code, `inline.${loader}`, { loader, minify: true, target: 'es2015', sourcemap: false, legalComments: 'none' })).code.trim();

async function replaceAsync(text, pattern, make) {
  const made = await Promise.all([...text.matchAll(pattern)].map((m) => make(...m)));
  return text.replace(pattern, () => made.shift());
}

export default function firstPage() {
  return {
    name: 'first-page',
    apply: 'build',
    generateBundle(_, bundle) {
      const chunks = Object.values(bundle).filter((file) => file.type === 'chunk');
      const app = withImports(chunks.find((chunk) => chunk.isEntry), bundle);
      const pages = {};
      for (const chunk of chunks) {
        for (const module of chunk.moduleIds.filter((id) => /\/src\/pages\/[^/]+\.tsx$/.test(id))) {
          pages[basename(module, '.tsx')] = [...withImports(chunk, bundle)].filter((name) => !app.has(name)).map((name) => `/${name}`);
        }
      }
      const missing = readdirSync('src/pages').filter((file) => file.endsWith('.tsx') && !pages[basename(file, '.tsx')]);
      if (missing.length) throw new Error(`first-page: no built file for ${missing.join(', ')}`);
      this.emitFile({ type: 'asset', fileName: 'assets/pages.json', source: JSON.stringify(pages) });
    },
    transformIndexHtml: {
      order: 'post',
      async handler(html) {
        const files = { css: [], js: [], main: [] };
        const take = (kind) => (_, file) => { files[kind].push(file); return ''; };
        html = html
          .replace(/<link rel="stylesheet"[^>]* href="(\/assets\/[^"]+)"[^>]*>/g, take('css'))
          .replace(/<link rel="modulepreload"[^>]* href="(\/assets\/[^"]+)"[^>]*>/g, take('js'))
          .replace(/<script type="module"[^>]* src="(\/assets\/[^"]+)"[^>]*><\/script>/g, take('main'));
        if (files.main.length !== 1 || files.css.length !== 1 || !html.includes('/*app*/')) {
          throw new Error(`first-page: expected one script and one stylesheet, found ${JSON.stringify(files)}`);
        }
        html = html.replace('/*app*/', () => `,${JSON.stringify([...files.css, ...files.js, ...files.main]).slice(1, -1)}`);

        html = html.replace(/<!--(?!\/?(?:boot|page)-->)[\s\S]*?-->/g, '');
        html = await replaceAsync(html, /<style>([\s\S]*?)<\/style>/g, async (_, css) => `<style>${await minify(css, 'css')}</style>`);
        html = await replaceAsync(html, /<script>([\s\S]*?)<\/script>/g, async (_, js) => `<script>${await minify(js, 'js')}</script>`);
        return html.replace(/\s*\n\s*/g, '\n');
      },
    },
  };
}
