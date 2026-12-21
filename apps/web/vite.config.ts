import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const __dirname = import.meta.dirname;
const API = process.env.AIDC_API ?? 'http://localhost:8787';

function projectNotices(): Plugin {
  const documents = new Map(['LICENSE', 'NOTICE'].map(name => [`${name}.txt`, resolve(__dirname, '../..', name)]));
  return {
    name: 'aidc-project-notices',
    configureServer(server) {
      const urls = new Map([...documents].map(([name, path]) => [`${server.config.base}${name}`, path]));
      server.middlewares.use((req, res, next) => {
        const path = urls.get(req.url?.split('?')[0] ?? '');
        if (!path || (req.method !== 'GET' && req.method !== 'HEAD')) return next();
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.end(readFileSync(path));
      });
    },
    generateBundle() {
      for (const [fileName, path] of documents) {
        this.addWatchFile(path);
        this.emitFile({ type: 'asset', fileName, source: readFileSync(path) });
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), projectNotices()],
  resolve: {
    alias: {
      '@aidc/core': resolve(__dirname, '../../packages/core/src/index.ts'),
      '@aidc/thermal': resolve(__dirname, '../../packages/thermal/src/index.ts'),
    },
  },
  optimizeDeps: { exclude: ['@aidc/core', '@aidc/thermal'] },
  worker: { format: 'es' },
  server: {
    host: '127.0.0.1',
    port: 5173,
    // Preserve the browser's authority for the assistant's same-origin check.
    proxy: { '/api': { target: API } },
  },
  preview: { host: '127.0.0.1' },
  build: {
    outDir: 'dist',
    chunkSizeWarningLimit: 4000,
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        viewer: resolve(__dirname, 'viewer-harness.html'),
        assets: resolve(__dirname, 'asset-lab.html'),
        mi355xCooling: resolve(__dirname, 'mi355x-cooling.html'),
      },
    },
  },
});
