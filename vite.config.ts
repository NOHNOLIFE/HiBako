import { readFileSync, readdirSync } from 'node:fs';
import { defineConfig } from 'vite';
import { mvPlugin } from './scripts/mv-plugin.ts';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

const allModules = () =>
  Object.fromEntries(
    readdirSync('src', { recursive: true, encoding: 'utf8' })
      .map((p) => 'src/' + p.replaceAll('\\', '/'))
      .filter((p) => p.endsWith('.ts') && !p.endsWith('.d.ts') && p !== 'src/sw.ts')
      .map((p) => [p.slice(0, -3), p]),
  );

export default defineConfig(({ mode }) => {
  const test = mode === 'test';
  return {
    base: './',
    publicDir: 'public',
    plugins: [mvPlugin(version)],
    define: { __MV_VERSION__: JSON.stringify(version) },
    server: { host: '127.0.0.1', port: 4175, strictPort: true, open: !process.env.MV_NO_BROWSER },
    preview: { host: '127.0.0.1', port: 4173, strictPort: true, open: !process.env.MV_NO_BROWSER },
    worker: { format: 'es' },
    build: {
      outDir: 'build',
      emptyOutDir: true,
      minify: !test,
      rolldownOptions: {
        ...(test ? { preserveEntrySignatures: 'strict' } : {}),
        input: { index: 'index.html', sw: 'src/sw.ts', ...(test ? allModules() : {}) },
        output: {
          entryFileNames: (chunk) =>
            chunk.name === 'sw' || chunk.facadeModuleId?.endsWith('/src/sw.ts')
              ? 'sw.js'
              : test
                ? '[name].ts'
                : 'assets/[name]-[hash].js',
          ...(test ? { preserveModules: true, preserveModulesRoot: '.' } : {}),
        },
      },
    },
  };
});
