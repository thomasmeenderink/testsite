// GitHub runs this every half hour (.github/workflows/share-pages.yml): it serves the site locally,
// opens it in Chrome and runs make-share.js, which writes the share pages of the empty legs.
// Needs puppeteer-core and CHROME_PATH (the workflow installs and sets both).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const ROOT = path.resolve(process.argv[2] || '.');
const PORT = 8090;
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'application/javascript', '.mjs': 'application/javascript',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };

// like the local test server (tools/serve.ps1): static files, /contact -> contact.html, and
// POST /__upload/<path> to save share pages and photos (only in these folders)
const server = http.createServer((req, res) => {
  const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/+/, '');
  if (req.method === 'POST') {
    const m = /^__upload\/((?:images\/share\/|deal\/|en\/deal\/)[A-Za-z0-9_.-]+)$/.exec(rel);
    if (!m) { res.writeHead(403).end(); return; }
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      const target = path.join(ROOT, m[1]);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, Buffer.concat(chunks));
      res.writeHead(204).end();
    });
    return;
  }
  let file = path.join(ROOT, rel === '' || rel.endsWith('/') ? rel + 'index.html' : rel);
  if (!fs.existsSync(file) && fs.existsSync(file + '.html')) file += '.html';
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  if (req.method === 'HEAD') { res.end(); return; }
  fs.createReadStream(file).pipe(res);
});
await new Promise(r => server.listen(PORT, r));

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH,
  headless: true,
  // photos given as a full https:// link in the sheet may come from another site: allow drawing them
  args: ['--no-sandbox', '--disable-web-security'],
  env: { ...process.env, TZ: process.env.TZ || 'Europe/Amsterdam' }
});
let failed = false;
try {
  const page = await browser.newPage();
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.log('page:', m.text()); });
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'load' });
  const result = await page.evaluate(async () => (await import('/.github/share/make-share.js?' + Date.now())).result);
  console.log('Share pages for:', result || '(no flights)');
} catch (err) {
  console.error('Share pages not made:', err.message || err);
  failed = true;
} finally {
  await browser.close();
  server.close();
}
process.exit(failed ? 1 : 0);
