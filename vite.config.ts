import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { createKtApiPlugin } from './server/apiMiddleware.ts';

export default defineConfig({
  base: './',
  plugins: [react(), createKtApiPlugin()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    allowedHosts: true,
  },
  preview: {
    host: '0.0.0.0',
    port: 5173,
    allowedHosts: true,
  },
});
