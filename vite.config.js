import { defineConfig, loadEnv } from 'vite';
import { PAGE_HEADERS } from './server/headers.js';
import { whileApiStarts } from './vite/api-proxy.js';
import { cleanUrls } from './vite/clean-urls.js';
import { docs } from './vite/docs/index.js';
import { meta } from './vite/meta.js';
import { NOT_FOUND, PAGES, PAGES_DIR } from './vite/pages.js';
import { partials } from './vite/partials.js';

export default defineConfig(({ mode }) => {
  // Set API_PORT in .env when something else on this computer already uses 3001.
  const { API_PORT = '3001' } = loadEnv(mode, import.meta.dirname, 'API_PORT');
  const proxy = { '/api': { target: `http://127.0.0.1:${API_PORT}`, configure: whileApiStarts } };

  return {
    // Unknown addresses are a 404 here, never a copy of the home page.
    appType: 'mpa',
    plugins: [docs(), partials(), meta(), cleanUrls()],
    // Fixed ports: wallets and sign-in are tied to the exact address in VITE_SITE_URL.
    server: { port: 5173, strictPort: true, proxy },
    // The built site gets the same headers here as on Vercel, so that a broken rule shows up early.
    preview: { port: 4173, strictPort: true, proxy, headers: PAGE_HEADERS },
    build: {
      // Kept apart from public/assets, because only these names change with their content.
      assetsDir: 'static',
      rolldownOptions: {
        input: [...Object.values(PAGES), NOT_FOUND].map((file) => `${PAGES_DIR}/${file}`),
      },
    },
  };
});
