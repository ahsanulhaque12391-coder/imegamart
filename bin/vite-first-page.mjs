/**
 * The built index.html, made ready for boot.php.
 *
 * - The app's files are taken out of the head and written into the script at the end of index.html,
 *   which loads them once the first screen has been painted.
 * - assets/pages.json says which files each page needs besides the app itself, so that boot.php can
 *   name those of the page it sends. Without that a phone asks for them only after the app has started.
 * - Comments go and the inline scripts and styles are minified: this file is sent on every visit.
 */
import { basename } from 'node:path';
import { transformWithEsbuild } from 'vite';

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
        if (!/\/src\/pages\/[^/]+\.tsx$/.test(chunk.facadeModuleId ?? '')) continue;
        pages[basename(chunk.facadeModuleId, '.tsx')] = [...withImports(chunk, bundle)].filter((name) => !app.has(name)).map((name) => `/${name}`);
      }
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
