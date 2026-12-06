// Share pages for the empty legs, so a shared link shows the photo of that aircraft in WhatsApp,
// LinkedIn etc. (those apps only read the page itself, they do not run the site's scripts).
//
// Runs in a browser on a local copy of the site that accepts POST /__upload/<path>:
//   - every half hour on GitHub (.github/workflows/share-pages.yml with .github/share/run.mjs), and
//   - by hand on the local test server: await import('/.github/share/make-share.js')
//
// For every flight in the Google Sheet it writes
//   images/share/<slug>.jpg   the first photo of the card, cropped to 1200x630
//   deal/<slug>.html          Dutch share page (title, price, photo)
//   en/deal/<slug>.html       English share page
// Both pages send the visitor on to the flight on the empty legs page.
// The photo is only made again when the flight got another first photo, so nothing changes
// (and nothing is committed) as long as the sheet stays the same.
const BASE = 'https://www.dutchjet.nl/';
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const put = (path, body) => fetch('/__upload/' + path, { method: 'POST', body }).then(r => { if (r.status !== 204) throw new Error('upload ' + path + ': ' + r.status); });
const frame = src => new Promise(res => {
  const f = document.createElement('iframe'); f.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
  f.onload = () => res(f); f.src = src + '?share=' + Math.random(); document.body.appendChild(f);
});
const load = src => new Promise((r, j) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => r(i); i.onerror = () => j(new Error('photo ' + src)); i.src = src; });
const current = path => fetch('/' + path + '?' + Math.random()).then(r => r.ok ? r.text() : '').catch(() => '');
const hasFile = path => fetch('/' + path + '?' + Math.random(), { method: 'HEAD' }).then(r => r.ok).catch(() => false);

async function photo(src, slug){
  const img = await load(src), W = 1200, H = 630;
  const c = new OffscreenCanvas(W, H), g = c.getContext('2d');
  const s = Math.max(W / img.width, H / img.height), w = img.width * s, h = img.height * s;
  // portrait photos: keep the lower part, where the aircraft is (like the cards)
  g.drawImage(img, (W - w) / 2, (H - h) * (img.height > img.width ? 0.68 : 0.5), w, h);
  await put('images/share/' + slug + '.jpg', await c.convertToBlob({ type: 'image/jpeg', quality: 0.85 }));
}

function page(w, l, lang, src){
  const t = w.t;
  const title = `${l.from} → ${l.to} · ${l.price}`;
  const desc = [l.when, l.plane, t('upToPax', { n: l.seats }), l.seats ? t('ppCard', { price: w.euro(l.priceNum / l.seats) }) : '']
    .filter(Boolean).join(' · ') + (l.oldPrice ? ' (' + t('normally', { price: l.oldPrice }) + ')' : '');
  const url = BASE + (lang === 'en' ? 'en/' : '') + 'deal/' + l.slug;
  const target = '../empty-legs#deal=' + l.slug;
  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(title)} · Dutch Jet</title>
<meta name="description" content="${esc(desc)}">
<meta name="robots" content="noindex">
<meta name="dj-photo" content="${esc(src)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Dutch Jet">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${BASE}images/share/${l.slug}.jpg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:locale" content="${lang === 'nl' ? 'nl_NL' : 'en_GB'}">
<meta name="twitter:card" content="summary_large_image">
<script>location.replace('${target}');</script>
</head>
<body>
<p><a href="${target}">${esc(title)}</a></p>
</body>
</html>
`;
}

const [en, nl] = [await frame('/en/'), await frame('/')];
try {
  // only from the Google Sheet: if it cannot be read, change nothing (no pages from the back-up list)
  await en.contentWindow.eval('fetchCsv(SHEET_FLIGHTS)');
  await Promise.all([en, nl].map(f => f.contentWindow.eval('DEALS_READY')));
  const enLegs = en.contentWindow.eval('LEGS'), nlLegs = nl.contentWindow.eval('LEGS');
  const done = [];
  for (const [i, l] of enLegs.entries()) {
    const src = l.images[0] || l.img;
    const old = (/<meta name="dj-photo" content="([^"]*)"/.exec(await current('deal/' + l.slug + '.html')) || [])[1];
    if (old !== esc(src) || !(await hasFile('images/share/' + l.slug + '.jpg'))) await photo(src, l.slug);
    await put('en/deal/' + l.slug + '.html', page(en.contentWindow, l, 'en', src));
    await put('deal/' + l.slug + '.html', page(nl.contentWindow, nlLegs[i], 'nl', src));
    done.push(l.slug);
  }
  window.__shareResult = done.join(', ');
} finally {
  en.remove(); nl.remove();
}
export const result = window.__shareResult;
