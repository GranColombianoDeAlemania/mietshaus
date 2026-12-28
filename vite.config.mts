import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';
import { readFileSync, readdirSync } from 'node:fs';

// The version the user interface was built as – shown in the settings beside the server's (a cached older interface
// is seen at once).
const { version } = JSON.parse(readFileSync(resolve(__dirname, 'package.json'), 'utf8'));

// In development (npm run dev) the Mac app's embedded server listens on MIETSHAUS_PORT; Vite forwards the server's paths.
const api = `http://127.0.0.1:${process.env.MIETSHAUS_PORT ?? 8790}`;

// What pdf.js loads only when a PDF needs it (src/pdfbau.ts): decoders for scanned pages, fonts and character tables.
const pdfBeiwerk = {
  name: 'pdf-beiwerk',
  generateBundle(this: { emitFile: (f: { type: 'asset'; fileName: string; source: Uint8Array }) => unknown }) {
    const quelle = resolve(__dirname, 'node_modules/pdfjs-dist');
    for (const [ordner, welche] of [['wasm', /_nowasm_fallback\.js$/], ['standard_fonts', /\.(pfb|ttf)$/], ['cmaps', /\.bcmap$/]] as const)
      for (const f of readdirSync(resolve(quelle, ordner))) if (welche.test(f)) this.emitFile({ type: 'asset', fileName: `pdfjs/${ordner}/${f}`, source: readFileSync(resolve(quelle, ordner, f)) });
  },
};

export default defineConfig({
  plugins: [react(), pdfBeiwerk],
  define: { __OBERFLAECHE__: JSON.stringify(version) },
  base: '/',
  server: { proxy: { '/api': api, '/dateien': api, '/lokal': api } },
  build: {
    rollupOptions: {
      input: { index: resolve(__dirname, 'index.html') },
    },
  },
});
