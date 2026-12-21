// Kontrollerar att sidan går att installera som app: manifest, ikoner, länkar i index.html och service workerns beteende.
//   node tests/pwa.test.js
const fs = require('fs'), vm = require('vm'), path = require('path');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? '  PASS ' : '  FAIL ') + msg); if (!cond) fails++; };
const pngSize = f => { const b = fs.readFileSync(path.join(root, f)); return b.readUInt32BE(0) === 0x89504e47 ? [b.readUInt32BE(16), b.readUInt32BE(20)] : null; };

(async () => {
  console.log('\n== manifest och ikoner ==');
  const m = JSON.parse(read('manifest.webmanifest'));
  ok(m.name && m.short_name && m.short_name.length <= 12, `namn och kort namn (${m.short_name})`);
  ok(m.display === 'standalone', 'startar utan webbläsarens adressfält (display: standalone)');
  ok(m.start_url === './' && m.scope === './', 'start_url och scope är relativa, så det fungerar under /grid-tariff-client/');
  ok(m.background_color && m.theme_color && m.lang === 'sv', 'färger och språk angivna');
  for (const ic of m.icons) {
    const dim = pngSize(ic.src);
    ok(dim && `${dim[0]}x${dim[1]}` === ic.sizes, `${ic.src} finns och är ${ic.sizes} (${ic.purpose})`);
  }
  ok(m.icons.some(i => i.sizes === '192x192' && i.purpose === 'any') && m.icons.some(i => i.sizes === '512x512' && i.purpose === 'any'), 'ikoner i 192 och 512 px');
  ok(m.icons.some(i => i.purpose === 'maskable'), 'maskerbar ikon för Androids runda/formade ikoner');
  const apple = pngSize('icons/apple-touch-icon.png');
  ok(apple && apple[0] === 180 && apple[1] === 180, 'apple-touch-icon är 180x180');

  console.log('\n== index.html ==');
  const html = read('index.html');
  ok(html.includes('<link rel="manifest" href="manifest.webmanifest">'), 'länkar till manifestet (relativt)');
  ok(html.includes('rel="apple-touch-icon" href="icons/apple-touch-icon.png"') && html.includes('apple-mobile-web-app-capable'), 'iPhone: hemskärmsikon och helskärmsläge');
  ok(/name="theme-color"/.test(html) && /name="viewport"/.test(html), 'theme-color och viewport finns');
  ok(html.includes("serviceWorker.register('sw.js')") && fs.existsSync(path.join(root, 'sw.js')), 'registrerar sw.js (relativt)');
  ok(!/href="\//.test(html) && !/src="\//.test(html), 'inga rot-absoluta länkar (som skulle gå fel på GitHub Pages)');

  console.log('\n== service worker ==');
  const handlers = {}, store = new Map(), puts = [];
  class FakeResponse { constructor(body, ok = true) { this.body = body; this.ok = ok; } clone() { return new FakeResponse(this.body, this.ok); } static error() { return new FakeResponse('error', false); } }
  let online = true;
  const ctx = vm.createContext({
    URL, Promise, Response: FakeResponse,
    fetch: async url => { if (!online) throw new TypeError('Failed to fetch'); return new FakeResponse('net:' + (url.url || url)); },
    caches: {
      open: async () => ({ addAll: async () => {}, put: async (r, res) => { puts.push(r.url); } }),
      keys: async () => ['gammal-cache', 'elnatspriser-v1'], delete: async k => { store.set('deleted:' + k, true); },
      match: async (r, o) => { const key = typeof r === 'string' ? r : r.url; const n = k => (o && o.ignoreSearch ? k.split('?')[0] : k); for (const [k, v] of store) if (!k.startsWith('deleted:') && n(k) === n(key)) return v; },
    },
    self: { addEventListener: (t, f) => { handlers[t] = f; }, location: { origin: 'https://mapaq.github.io' }, skipWaiting: () => {}, clients: { claim: async () => {} } },
  });
  try { new vm.Script(read('sw.js')); vm.runInContext(read('sw.js'), ctx); ok(true, 'sw.js kan läsas in utan fel'); } catch (e) { ok(false, 'sw.js kan läsas in: ' + e.message); }
  ok(typeof handlers.install === 'function' && typeof handlers.activate === 'function' && typeof handlers.fetch === 'function', 'hanterar install, activate och fetch (krävs för installation)');

  const run = req => { let p = null; const ev = { request: req, respondWith: x => { p = x; } }; handlers.fetch(ev); return p; };
  ok(run({ method: 'GET', url: 'https://api.goteborgenergi.cloud/gridtariff/v0/tariffs', mode: 'cors' }) === null, 'API-anrop (annan origin) rörs inte av service workern');
  ok(run({ method: 'POST', url: 'https://mapaq.github.io/grid-tariff-client/', mode: 'cors' }) === null, 'andra metoder än GET rörs inte');
  const online1 = await run({ method: 'GET', url: 'https://mapaq.github.io/grid-tariff-client/index.html', mode: 'navigate' });
  ok(online1.body.startsWith('net:'), 'med nät: sidan hämtas från nätet (nya versioner syns direkt)');
  ok(puts.includes('https://mapaq.github.io/grid-tariff-client/index.html'), 'och sparas i cachen för offline-bruk');
  store.set('index.html', new FakeResponse('cached-index')); online = false;
  const off = await run({ method: 'GET', url: 'https://mapaq.github.io/grid-tariff-client/?env=uat', mode: 'navigate' });
  ok(off.body === 'cached-index', 'utan nät: appen öppnas från cachen (även med ?env=uat)');
  const offAsset = await run({ method: 'GET', url: 'https://mapaq.github.io/grid-tariff-client/okand.js', mode: 'no-cors' });
  ok(offAsset.ok === false, 'utan nät och utan cachad fil: vanligt fel, inte startsidan');
  await handlers.activate({ waitUntil: p => p });
  ok(store.get('deleted:gammal-cache') && !store.get('deleted:elnatspriser-v1'), 'gamla cacheversioner rensas vid uppdatering');

  console.log(fails ? `\n${fails} FAIL` : '\nAlla tester gick igenom');
  process.exit(fails ? 1 : 0);
})();
