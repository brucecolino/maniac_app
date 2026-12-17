import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

// La Libreria è un pacchetto IIFE classico (niente moduli ES) perché
// index.html viene caricato da file:// e i moduli lì sono bloccati da CORS.
export default defineConfig({
  plugins: [svelte()],
  publicDir: false,
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: {
    outDir: 'src/library-dist',
    emptyOutDir: true,
    target: 'chrome140',
    sourcemap: false,
    reportCompressedSize: false,
    lib: {
      entry: 'src/library/main.ts',
      name: 'ManiacLibrary',
      formats: ['iife'],
      fileName: () => 'library.js',
      cssFileName: 'library',
    },
  },
});
