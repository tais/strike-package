import { defineConfig } from 'vite';

// A relative base lets the build run from any folder or web address.
export default defineConfig({
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 2500 },
});
