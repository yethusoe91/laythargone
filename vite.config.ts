import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

function stampServiceWorker(): Plugin {
  return {
    name: 'stamp-sw',
    apply: 'build',
    closeBundle() {
      const dist = join(import.meta.dirname, 'dist');
      const hash = createHash('sha256');
      for (const f of readdirSync(join(dist, 'assets')).sort()) hash.update(f);
      hash.update(readFileSync(join(dist, 'index.html')));
      const sw = join(dist, 'sw.js');
      writeFileSync(sw, readFileSync(sw, 'utf8').replace('__BUILD__', hash.digest('hex').slice(0, 10)));
    },
  };
}

export default defineConfig({
  root: 'client',
  build: { outDir: '../dist', emptyOutDir: true },
  plugins: [stampServiceWorker()],
  server: {
    host: true,
    port: 5173,
    proxy: { '/ws': { target: 'ws://localhost:7460', ws: true }, '/info': 'http://localhost:7460' },
  },
});
