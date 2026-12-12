import { networkInterfaces } from 'node:os';
import { cloudflare } from '@cloudflare/vite-plugin';
import { defineConfig, type Plugin } from 'vite';

// When the dev server listens on the LAN (`npm run dev -- --host`), tell the page which LAN
// addresses phones can use, so the join link and QR code never point at localhost.
function lanAddresses(): Plugin {
  let exposed = false;
  let port = 5173;
  return {
    name: 'nightfall-lan-addresses',
    apply: 'serve',
    configResolved(config) {
      const host = config.server.host;
      exposed = host === true || (typeof host === 'string' && host !== 'localhost' && host !== '127.0.0.1');
      port = config.server.port ?? 5173;
    },
    transformIndexHtml() {
      const addresses = exposed
        ? Object.values(networkInterfaces()).flat().filter((entry) => entry && entry.family === 'IPv4' && !entry.internal).map((entry) => `http://${entry!.address}:${port}`)
        : [];
      return [{ tag: 'script', children: `window.__LAN__=${JSON.stringify(addresses)}`, injectTo: 'head' }];
    },
  };
}

export default defineConfig(({ command, isPreview }) => {
  process.env.WRANGLER_LOG_PATH ??= '.wrangler/vite.log';
  const e2e = process.env.CLOUDFLARE_ENV === 'e2e';
  const dev = command === 'serve' && !isPreview;
  return {
    plugins: [
      lanAddresses(),
      cloudflare({
        configPath: dev ? 'wrangler.dev.jsonc' : 'wrangler.jsonc',
        ...(e2e ? { persistState: false, inspectorPort: false } : {}),
      }),
    ],
  };
});
