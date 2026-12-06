import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Custom domain  -> VITE_BASE unset ('/')
// Project page   -> VITE_BASE=/your-repo-name/
export default defineConfig({
  base: process.env.VITE_BASE ?? '/',
  plugins: [react(), tailwindcss()],
  build: {
    // three.js is large by nature; keep the build output warning-clean.
    chunkSizeWarningLimit: 1600,
  },
});
