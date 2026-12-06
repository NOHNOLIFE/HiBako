import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Plugin } from 'vite';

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

const skip = (p: string) => p === 'sw.js' || p.startsWith('dist/') || p.endsWith('.map') || p.endsWith('.DS_Store');

export function mvPlugin(version: string): Plugin {
  let outDir = '',
    lazy: string[] = [];
  return {
    name: 'mv',
    configResolved(config) {
      outDir = join(config.root, config.build.outDir);
    },
    transformIndexHtml: {
      order: 'pre',
      handler(html, ctx) {
        html = html.replaceAll('__MV_VERSION__', version);
        if (!ctx.server) return html;
        const off =
          'navigator.serviceWorker?.getRegistrations().then(r=>r.forEach(x=>x.unregister()));caches?.keys().then(k=>k.forEach(x=>caches.delete(x)));';
        return html.replace('</head>', '<script>' + off + '</script></head>');
      },
    },
    generateBundle(_options, bundle) {
      if (Object.values(bundle).some((c) => c.fileName === 'sw.js'))
        lazy = lazyChunks(bundle as unknown as Record<string, ChunkInfo>);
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
        .filter((p) => !skip(p) && !lazy.includes(p))
        .sort();
      if (!code.includes('__MV_PRECACHE__') || !code.includes('__MV_LAZY__'))
        throw Error('sw.js: __MV_PRECACHE__ / __MV_LAZY__ placeholder not found');
      await writeFile(
        file,
        code
          .replaceAll('__MV_PRECACHE__', JSON.stringify(files, null, 2))
          .replaceAll('__MV_LAZY__', JSON.stringify(lazy, null, 2)),
      );
    },
  };
}
