// Génère l'icône de l'application (resources/icon.png, 1024 px) et celle de la console, à partir du logo.
//   node tools/icone.mjs
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'resources');
fs.mkdirSync(OUT, { recursive: true });

// même tracé que l'icône « logo » de l'interface (liste + coche), sur un carré bleu arrondi
const glyph = {
  client: '<path d="M4 7h16M4 12h9M4 17h5"/><path d="m14.5 16.5 2.5 2.5 4.5-5"/>',
  console: '<circle cx="8" cy="15" r="4"/><path d="m10.85 12.15 8.65-8.65M17 6l2.5 2.5M14.5 8.5 16 10"/>',
};
const page = (g, c1, c2) => `<!DOCTYPE html><html><body style="margin:0;background:transparent">
<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient>
    <linearGradient id="h" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".22"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/></linearGradient>
  </defs>
  <rect x="64" y="64" width="896" height="896" rx="208" fill="url(#g)"/>
  <rect x="64" y="64" width="896" height="896" rx="208" fill="url(#h)"/>
  <g transform="translate(212 212) scale(25)" fill="none" stroke="#fff" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">${g}</g>
</svg></body></html>`;

// navigateur de Playwright ; sinon PPI_CHROME=/chemin/vers/chrome
const browser = await chromium.launch(process.env.PPI_CHROME ? { executablePath: process.env.PPI_CHROME } : {});
const p = await browser.newPage({ viewport: { width: 1024, height: 1024 } });
for (const [name, g, c1, c2] of [['icon', glyph.client, '#3b6ff0', '#1d3fa6'], ['icon-console', glyph.console, '#475569', '#0f172a']]) {
  await p.setContent(page(g, c1, c2));
  await p.screenshot({ path: path.join(OUT, `${name}.png`), omitBackground: true, clip: { x: 0, y: 0, width: 1024, height: 1024 } });
  console.log('›', path.join('resources', `${name}.png`));
}
await browser.close();
