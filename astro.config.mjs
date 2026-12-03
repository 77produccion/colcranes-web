// @ts-check
import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';
import contactAPIPlugin from './scripts/dev-contact-api.mjs';

// https://astro.build/config
export default defineConfig({
  site: 'https://colcranes.com',
  vite: {
    plugins: [tailwindcss(), contactAPIPlugin()],
    // Inline small per-page styles, while keeping the shared stylesheet cacheable.
    build: { assetsInlineLimit: 8192 },
  },
});
