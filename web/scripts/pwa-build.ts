import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';

export function pwaBuild(): Plugin {
  return {
    name: 'plan-platform-offline-shell', enforce: 'post', apply: 'build',
    generateBundle(_options, bundle) {
      const assets = Object.keys(bundle).filter(name => /\.(js|css)$/.test(name)).sort();
      const branding = ['/manifest.webmanifest','/icon.svg','/icon-180.png','/icon-192.png','/icon-512.png','/icon-maskable-512.png'];
      const shell = ['/', '/index.html', ...branding, ...assets.map(name => `/${name}`)];
      const template = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
      const fingerprint = createHash('sha256').update(template).update(JSON.stringify(assets));
      for (const asset of branding) fingerprint.update(asset).update(readFileSync(new URL(`../public${asset}`, import.meta.url)));
      const version = fingerprint.digest('hex').slice(0, 16);
      const source = template.replace("'plan-platform-shell-dev'", `'plan-platform-shell-${version}'`)
        .replace(/const SHELL = \[[^;]*\];/, `const SHELL = ${JSON.stringify(shell)};`);
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}
