import { build } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
await build({
  root,
  cacheDir: './.vite-cache',
  configFile: false,
  plugins: [react()],
  resolve: { alias: { '@': path.resolve(root, './src') } },
  build: { outDir: 'dist', emptyOutDir: true },
  logLevel: 'info',
});