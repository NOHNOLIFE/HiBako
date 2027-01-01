import { readdirSync, readFileSync } from 'node:fs';
import { cp, readdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import type { Connect, Plugin } from 'vite';

export const outputDir = (mode: string) => (mode === 'test' ? 'build-test' : 'build');

const LAZY_SOURCE =
  /[\\/]node_modules[\\/]@?mediabunny[\\/]|^\0(?:rolldown\/runtime|vite\/browser-external)|^__vite-browser-external/;
interface ChunkInfo {
  type: string;
  fileName: string;
  isEntry?: boolean;
  imports?: string[];
  moduleIds?: string[];
}
export function lazyChunks(bundle: Record<string, ChunkInfo>): string[] {
  const chunks = Object.values(bundle).filter((c) => c.type === 'chunk'),
    byFile = new Map(chunks.map((c) => [c.fileName, c])),
    eager = new Set<string>(),
    lazy = new Set<string>(),
    walk = (file: string): void => {
      if (eager.has(file)) return;
      eager.add(file);
      for (const f of byFile.get(file)?.imports ?? []) walk(f);
    };
  for (const c of chunks) if (c.isEntry) walk(c.fileName);
  for (const c of chunks)
    if (!eager.has(c.fileName) && c.moduleIds?.length && c.moduleIds.every((id) => LAZY_SOURCE.test(id)))
      lazy.add(c.fileName);
  for (let again = true; again;) {
    again = false;
    for (const c of chunks) {
      const imports = c.imports ?? [];
      if (eager.has(c.fileName) || lazy.has(c.fileName) || c.moduleIds?.length || !imports.length) continue;
      if (imports.some((f) => lazy.has(f)) && imports.every((f) => lazy.has(f) || eager.has(f))) {
        lazy.add(c.fileName);
        again = true;
      }
    }
  }
  return [...lazy].sort();
}

const MIME_PDF: Record<string, string> = { mjs: 'text/javascript', wasm: 'application/wasm' };
export function pdfAssets(): { dir: string; files: [name: string, path: string][] } {
  const manifest = createRequire(import.meta.url).resolve('pdfjs-dist/package.json'),
    root = dirname(manifest),
    { version } = JSON.parse(readFileSync(manifest, 'utf8')) as { version: string };
  const files: [string, string][] = ['pdf.min.mjs', 'pdf.worker.min.mjs'].map((n) => [
    n,
    join(root, 'legacy/build', n),
  ]);
  files.push(['LICENSE', join(root, 'LICENSE')]);
  for (const sub of ['cmaps', 'iccs', 'standard_fonts', 'wasm'])
    for (const n of readdirSync(join(root, sub)))
      if (sub !== 'wasm' || /^(?!.*QUICKJS)LICENSE|^(?!quickjs).*\.wasm$/.test(n))
        files.push([sub + '/' + n, join(root, sub, n)]);
  files.sort(([a], [b]) => (a < b ? -1 : 1));
  return { dir: 'pdfjs/' + version.replaceAll('.', '_') + '/', files };
}

const NOTICES = 'THIRD-PARTY-NOTICES.txt';
export function thirdPartyNotices(files = pdfAssets().files): string {
  const read = (path: string) =>
      readFileSync(new URL('../node_modules/' + path, import.meta.url), 'utf8')
        .replaceAll('\r\n', '\n')
        .trim(),
    versionOf = (name: string) => (JSON.parse(read(name + '/package.json')) as { version: string }).version,
    tarball = (name: string) => `https://registry.npmjs.org/${name}/-/${name.split('/').pop()}-${versionOf(name)}.tgz`,
    section = (title: string, ...body: string[]) => '='.repeat(78) + '\n' + title + '\n\n' + body.join('\n\n'),
    codecs = ['@mediabunny/ac3', '@mediabunny/dts'],
    recipe = (name: string) => {
      const text = read(name + '/README.md'),
        at = text.indexOf('## Building and development');
      if (at < 0 || !text.includes('github.com/FFmpeg/FFmpeg/commit/'))
        throw Error(name + ': FFmpeg build notes not found');
      return text.slice(at);
    };
  const text = [
    `HiBako license and third-party notices

HiBako is open source under the GNU Affero General Public License, version 3 only. Source code:
https://github.com/NOHNOLIFE/HiBako

It includes the third-party components listed after its own license. Each remains under its own license.`,
    section('HiBako ' + versionOf('..'), read('../NOTICE.md'), read('../LICENSE')),
    section(
      'Mediabunny',
      ['mediabunny', ...codecs].map((n) => `${n} ${versionOf(n)}\n  Source code: ${tarball(n)}`).join('\n'),
      'Copyright (c) Vanilagy and contributors. Unmodified; licensed under the Mozilla Public License 2.0:',
      read('mediabunny/LICENSE'),
    ),
    section(
      'FFmpeg (libavcodec, libavutil)',
      `The AC-3 / E-AC-3 and DTS decoders (assets/mediabunny-ac3-*.js and assets/mediabunny-dts-*.js) contain
WebAssembly builds of FFmpeg (https://ffmpeg.org/), copyright (c) the FFmpeg developers. HiBako uses these
libraries under the GNU Lesser General Public License, version 2.1 or later.

You may modify HiBako and reverse engineer it to debug such modifications, as section 6 of that license
requires. To use a modified FFmpeg, rebuild the decoder package as described below, then
build HiBako with it ("npm run build") from https://github.com/NOHNOLIFE/HiBako, or replace the decoder file.

The FFmpeg commit, patches and build commands used for each package follow. The bridge code (src/bridge.c)
is in the source archives listed under Mediabunny. The Emscripten runtime compiled into these files is
under the MIT license: https://github.com/emscripten-core/emscripten/blob/main/LICENSE`,
      ...codecs.map((n) => `---- ${n} ${versionOf(n)} ----\n\n${recipe(n)}`),
      '---- @mediabunny/ac3: patches/ffmpeg-ac3-encoder-audio-frame-queue.patch ----',
      read('@mediabunny/ac3/patches/ffmpeg-ac3-encoder-audio-frame-queue.patch'),
      '---- GNU Lesser General Public License 2.1 ----',
      read('@mediabunny/ac3/licenses/ffmpeg/COPYING.LGPLv2.1'),
    ),
    section(
      'PDF.js ' + versionOf('pdfjs-dist'),
      `Copyright (c) Mozilla Foundation. Unmodified files from ${tarball('pdfjs-dist')}
(source code: https://github.com/mozilla/pdf.js), including polyfills from core-js (MIT license,
https://github.com/zloirock/core-js). The Liberation Sans fonts are separate, unmodified files under the
GNU General Public License 2 with font exceptions; their source code is at
https://github.com/liberationfonts/liberation-1.7-fonts

The license files of PDF.js and the components shipped with it follow.`,
      ...files
        .filter(([name]) => name.includes('LICENSE'))
        .map(([name, path]) => `---- ${name} ----\n\n${readFileSync(path, 'utf8').replaceAll('\r\n', '\n').trim()}`),
    ),
    section(
      'Vite ' + versionOf('vite') + ' (module preload helper)',
      read('vite/LICENSE.md').split('\n# Licenses of')[0].trim(),
    ),
    section('Rolldown ' + versionOf('rolldown') + ' (module runtime)', read('rolldown/LICENSE')),
  ];
  const out = text.join('\n\n') + '\n',
    { dependencies } = JSON.parse(read('../package.json')) as { dependencies: Record<string, string> },
    missing = Object.keys(dependencies).filter((n) => !out.includes('/' + n + '/-/'));
  if (missing.length) throw Error(NOTICES + ': not covered: ' + missing.join(', '));
  return String.fromCharCode(0xfeff) + out;
}

const skip = (p: string) => p === 'sw.js' || p.endsWith('.map') || p.endsWith('.DS_Store');

const visit: Connect.NextHandleFunction = (req, res, next) =>
  req.method === 'POST' && req.url === '/visit' ? void res.writeHead(204).end() : next();

export function mvPlugin(): Plugin {
  let outDir = '',
    test = false,
    lazy: string[] = [];
  const pdf = pdfAssets();
  return {
    name: 'mv',
    config: () => ({ define: { __MV_PDFJS__: JSON.stringify(pdf.dir) } }),
    configurePreviewServer: (server) => void server.middlewares.use(visit),
    configureServer(server) {
      server.middlewares.use(visit);
      const byUrl = new Map(pdf.files.map(([name, path]) => ['/' + pdf.dir + name, path]));
      server.middlewares.use((req, res, next) => {
        const url = (req.url ?? '').split('?')[0],
          path = byUrl.get(url);
        if (url === '/' + NOTICES) return void res.end(thirdPartyNotices(pdf.files));
        if (!path) return next();
        res.setHeader('Content-Type', MIME_PDF[url.split('.').pop() ?? ''] ?? 'application/octet-stream');
        readFile(path).then((data) => res.end(data), next);
      });
    },
    configResolved(config) {
      outDir = join(config.root, config.build.outDir);
      test = config.mode === 'test';
    },
    transformIndexHtml: {
      order: 'pre',
      handler(html, ctx) {
        if (!ctx.server) return html;
        const off =
          'navigator.serviceWorker?.getRegistrations().then(r=>r.forEach(x=>x.unregister()));caches?.keys().then(k=>k.forEach(x=>caches.delete(x)));';
        return html.replace('</head>', '<script>' + off + '</script></head>');
      },
    },
    generateBundle(_options, bundle) {
      if (!Object.values(bundle).some((c) => c.fileName === 'sw.js')) return;
      lazy = lazyChunks(bundle as unknown as Record<string, ChunkInfo>);
      for (const [name, path] of pdf.files)
        this.emitFile({ type: 'asset', fileName: pdf.dir + name, source: readFileSync(path) });
      this.emitFile({ type: 'asset', fileName: NOTICES, source: thirdPartyNotices(pdf.files) });
    },
    async closeBundle() {
      const file = join(outDir, 'sw.js');
      let code: string;
      try {
        code = await readFile(file, 'utf8');
      } catch {
        return;
      }
      const files = (await readdir(outDir, { recursive: true, withFileTypes: true }))
        .filter((e) => e.isFile())
        .map((e) =>
          join(e.parentPath, e.name)
            .slice(outDir.length + 1)
            .replaceAll('\\', '/'),
        )
        .filter((p) => !skip(p) && !lazy.includes(p) && !p.startsWith('pdfjs/'))
        .sort();
      if (!['__MV_BUILD__', '__MV_PRECACHE__', '__MV_LAZY__', '__MV_PDF__'].every((k) => code.includes(k)))
        throw Error('sw.js: __MV_BUILD__ / __MV_PRECACHE__ / __MV_LAZY__ / __MV_PDF__ placeholder not found');
      const build = createHash('sha256');
      for (const name of files) build.update(name + '\0').update(await readFile(join(outDir, name)));
      await writeFile(
        file,
        code
          .replaceAll('__MV_BUILD__', JSON.stringify(build.digest('hex').slice(0, 12)))
          .replaceAll(
            '__MV_PRECACHE__',
            JSON.stringify(
              files.map((p) => (p === 'index.html' ? './' : p)),
              null,
              2,
            ),
          )
          .replaceAll('__MV_LAZY__', JSON.stringify(lazy, null, 2))
          .replaceAll('__MV_PDF__', JSON.stringify(pdf.files.map(([name]) => pdf.dir + name))),
      );
      if (!test) await cp(new URL('../notices/notices.json', import.meta.url), join(outDir, 'notices/notices.json'));
    },
  };
}
