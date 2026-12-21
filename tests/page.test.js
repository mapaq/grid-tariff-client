// Kör index.html:s script i en Node-vm med en minimal DOM-stub och fixtures som speglar riktiga Prod-svar.
// Sidan anropar Göteborg Energis API direkt från webbläsaren; här mockas fetch mot de riktiga adresserna.
//   node tests/page.test.js
const fs = require('fs'), vm = require('vm'), path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const script = html.match(/<script>([\s\S]*)<\/script>/)[1];

/* ---------- fixtures ---------- */
const vp = (f, t) => ({ fromIncluding: f, toExcluding: t });
const price = ex => ({ priceExVat: ex, priceIncVat: +(ex * 1.25).toFixed(5), currency: 'SEK' });
const Y26 = vp('2026-01-01', '2027-01-01');
const energy = (name, ex, p = Y26) => ({ name, type: 'fixed', reference: 'main', validPeriod: p, price: price(ex), unit: 'kWh' });
const fixedFee = (ex, p = Y26) => ({ name: 'Fast avgift', type: 'public', reference: 'main', validPeriod: p, price: price(ex), pricedPeriod: 'P1Y' });
const allDay = [{ reference: 'main', frequency: 'P1D', activePeriods: [{ fromIncluding: '00:00:00', toExcluding: '00:00:00', calendarPatternReferences: { include: ['weekdays', 'weekends'], exclude: [] } }] }];
const peak = (name, ex, p, rps, n = 3) => ({ name, type: 'peak', reference: 'x', validPeriod: p, price: price(ex), unit: 'kW', url: null,
  peakIdentificationSettings: { numberOfPeaksForAverageCalculation: n }, recurringPeriods: rps });
const hi = [{ reference: 'main', frequency: 'P1D', activePeriods: [{ fromIncluding: '07:00:00', toExcluding: '20:00:00', calendarPatternReferences: { include: ['weekdays'], exclude: ['holidays'] } }] }];
const lo = [{ reference: 'main', frequency: 'P1D', activePeriods: [
  { fromIncluding: '00:00:00', toExcluding: '07:00:00', calendarPatternReferences: { include: ['weekdays'], exclude: ['holidays'] } },
  { fromIncluding: '20:00:00', toExcluding: '00:00:00', calendarPatternReferences: { include: ['weekdays'], exclude: ['holidays'] } },
  { fromIncluding: '00:00:00', toExcluding: '00:00:00', calendarPatternReferences: { include: ['weekends', 'holidays'], exclude: [] } }] }];
const base = (name, product, p, extra) => ({ id: product + p.fromIncluding, name, description: null, published: '2025-12-03T12:00:00+01:00', validPeriod: p,
  timeZone: 'Europe/Stockholm', product, direction: 'consumption', billingPeriod: 'P1M', ...extra });
const empty = { id: '0', name: null, components: [] };

const tariffs = [
  base('Småhus och företag, Max 63A', 'GNM63', vp('2025-01-01', '2026-01-01'), { fixedPrice: { components: [fixedFee(1776, vp('2025-01-01', '2026-01-01'))] }, energyPrice: { components: [] }, powerPrice: { components: [] } }),
  base('Småhus och företag, Max 63A', 'GNM63', Y26, {
    fixedPrice: { components: [fixedFee(1968)] },
    energyPrice: { components: [energy('Elöverföringsavgift', 0.184), energy('Energiskatt', 0.36)] },
    powerPrice: { components: [peak('Effektavgift', 39.2, Y26, allDay)] } }),
  base('Tidsindelad 6 kW, Max 63A', 'GN6KW', Y26, {
    fixedPrice: { components: [fixedFee(1920)] },
    energyPrice: { components: [energy('Elöverföringsavgift', 0.052), energy('Energiskatt', 0.36)] },
    powerPrice: { components: [
      peak('Tidsindelad, effektavgift hög', 108, vp('2026-01-01', '2026-04-01'), hi),
      peak('Tidsindelad, effektavgift låg', 0, vp('2026-01-01', '2026-04-01'), lo),
      peak('Tidsindelad, effektavgift låg', 0, vp('2026-04-01', '2026-11-01'), allDay),
      peak('Tidsindelad, effektavgift hög', 108, vp('2026-11-01', '2027-01-01'), hi),
      peak('Tidsindelad, effektavgift låg', 0, vp('2026-11-01', '2027-01-01'), lo)] } }),
  base('Småhus timpris 6 kW', 'GN6KWST', vp('2026-12-01', '2028-01-01'), { billingPeriod: null,
    fixedPrice: { components: [fixedFee(1853, vp('2026-12-01', '2028-01-01'))] },
    energyPrice: { components: [energy('Elöverföringsavgift', 0.048, vp('2026-12-01', '2028-01-01'))] },
    powerPrice: { components: [{ name: 'Timpris, effektavgift', type: 'dynamic', reference: 'hourly', validPeriod: vp('2026-12-01', '2028-01-01'), price: null, unit: 'kW', url: '/prices?product=GN6KWST', recurringPeriods: null }] } }),
  base('Inmatning Småskalig timpris, Avgift', 'GNSPAT', vp('2026-12-01', '2028-01-01'), { direction: 'production', billingPeriod: null,
    fixedPrice: { components: [{ name: 'Mätavgift', type: 'public', validPeriod: vp('2026-12-01', '2028-01-01'), price: price(743), pricedPeriod: 'P1Y' }] },
    energyPrice: empty, powerPrice: empty }),
];
// extra tariffer för historiktesterna (läggs bara till när withHistory är på, så övriga tester påverkas inte)
const dyn = (name, product, p) => ({ name, type: 'dynamic', reference: 'hourly', validPeriod: p, price: null, unit: 'kW', url: '/prices?product=' + product, recurringPeriods: null });
const histTariff = (name, product, comps) => base(name, product, vp('2026-01-01', '2028-01-01'), { billingPeriod: null, fixedPrice: { components: [] }, energyPrice: empty, powerPrice: { components: comps } });
const histTariffs = [
  histTariff('Hist A: två perioder', 'GNHIST', [dyn('Timpris gammal', 'GNHIST', vp('2026-01-01', '2026-12-01')), dyn('Timpris ny', 'GNHIST', vp('2026-12-01', '2028-01-01'))]),
  histTariff('Hist B: komponent börjar senare', 'GNLATE', [dyn('Timpris sent', 'GNLATE', vp('2026-11-25', '2028-01-01'))]),
  histTariff('Hist C: date-anrop ger fel, standardperioden har dagen', 'GNDEF', [dyn('Timpris standardperiod', 'GNDEF', vp('2026-01-01', '2028-01-01'))]),
  histTariff('Hist D: date-anrop ger fel, standardperioden saknar dagen', 'GNERR', [dyn('Timpris fel', 'GNERR', vp('2026-01-01', '2028-01-01'))]),
  histTariff('Hist E: API:t svarar 429', 'GN429', [dyn('Timpris 429', 'GN429', vp('2026-01-01', '2028-01-01'))]),
  ...[1, 2, 3, 4, 5].map(i => histTariff(`Hist K${i}: många kort`, 'GNCONC' + i, [dyn('Timpris ' + i, 'GNCONC' + i, vp('2026-01-01', '2028-01-01'))])),
];
const calendarPatterns = [
  { reference: 'weekdays', frequency: 'P1W', days: [1, 2, 3, 4, 5], dates: [] },
  { reference: 'weekends', frequency: 'P1W', days: [6, 7], dates: [] },
  { reference: 'holidays', frequency: 'P1Y', days: [], dates: ['2026-12-24', '2026-12-25', '2027-01-01'] }];
const info = { name: 'Grid Tariff API', apiVersion: '0.3.2', implementationVersion: '0.5.1', tariffDataLastUpdated: '2026-10-19T16:08:31+00:00', operator: 'Göteborg Energi Nät AB', timeZone: 'Europe/Stockholm' };
const PROD = 'https://api.goteborgenergi.cloud/gridtariff/v0/', UAT = 'https://api.uat.goteborgenergi.cloud/gridtariff/v0/';

// /prices-fixture: gissat format (timvisa punkter med validPeriod + price) – tolkningen är tolerant
function pricesFor(date, shape) {
  const pts = [];
  if (shape === 'neg-mixed' || shape === 'neg-all') {
    // riktigt format från inmatningstariffer: platta punkter med start/end/priceExVat/priceIncVat, negativa priser
    for (let h = 0; h < 24; h++) {
      const iso = x => `${date}T${String(x % 24).padStart(2, '0')}:00:00+01:00`;
      let ex = shape === 'neg-all' ? -(0.0002 + h * 0.0001) : (h >= 12 && h <= 20 ? 0.0006 : 0.0001);
      if (shape === 'neg-mixed' && h === 6) ex = -0.0002388;
      if (shape === 'neg-mixed' && h === 7) ex = -0.0011919;
      pts.push({ created: '2026-10-22T14:00:02.946828+02:00', start: iso(h), end: iso(h + 1), priceExVat: ex, priceIncVat: +(ex * 1.25).toFixed(7) });
    }
    return pts;
  }
  for (let h = 0; h < 24; h++) {
    const from = `${date}T${String(h).padStart(2, '0')}:00:00+01:00`;
    const to = h === 23 ? `${date}T23:59:59+01:00` : `${date}T${String(h + 1).padStart(2, '0')}:00:00+01:00`;
    const ex = 0.1 + (h >= 17 && h <= 20 ? 0.5 : 0) + h * 0.001;
    const kind = h < 14 ? 'actual' : 'preview';
    if (shape === 'typed') pts.push({ componentId: 'c', priceType: kind, validPeriod: { fromIncluding: from, toExcluding: to }, price: price(ex) });
    else if (shape === 'grouped') pts.push({ kind, pt: { validPeriod: { fromIncluding: from, toExcluding: to }, price: price(ex) } });
    else if (shape === 'flat') pts.push({ fromIncluding: from, toExcluding: to, price: { priceExVat: ex, priceIncVat: ex * 1.25 } });
    else pts.push({ componentId: 'c', validPeriod: { fromIncluding: from, toExcluding: to }, price: price(ex) });
  }
  if (shape === 'grouped') return { actual: pts.filter(x => x.kind === 'actual').map(x => x.pt), preview: pts.filter(x => x.kind === 'preview').map(x => x.pt) };
  return shape === 'flat' ? pts : { prices: pts };
}

/* ---------- testkörning per läge ---------- */
const DAY = '2026-11-20';   // priser finns publicerade för en dag FÖRE tariffens start (2026-12-01)
const sleep = ms => new Promise(r => setTimeout(r, ms));
const count = (s, re) => (s.match(re) || []).length;
const cardOf = (listHtml, product) => listHtml.split('<article').find(c => c.includes(`>${product}<`)) || '';
const nbsp = s => s.replace(/ /g, ' ');   // sv-SE använder hårt mellanslag som tusentalsavgränsare
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? '  PASS ' : '  FAIL ') + msg); if (!cond) fails++; };

async function suite() {
  const els = {}, fetchLog = [];
  let uatFailure = 'cors', withHistory = false;
  let ioAuto = true, ioInstance = null; const ioObserved = [];                      // IntersectionObserver-attrapp (utlöses direkt om ioAuto)
  let inflight = 0, maxInflight = 0, calls429 = 0, mode429 = 'off';
  let NOW = Date.parse('2026-10-26T12:00:00+01:00');   // fast klocka: "idag" är 2026-10-26
  class FakeDate extends Date { constructor(...a) { if (a.length) super(...a); else super(NOW); } static now() { return NOW; } }
  const listeners = {};
  const el = () => ({ innerHTML: '', className: '', value: '', style: {}, isConnected: true, dataset: {}, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } });
  const get = k => els[k] || (els[k] = Object.assign(el(), { id: k.startsWith('#') ? k.slice(1) : '' }));
  let pricesShape = 'nested';
  const reply = (status, obj) => ({ ok: status < 400, status, text: async () => JSON.stringify(obj), json: async () => obj });
  const ctx = vm.createContext({
    console, URL, URLSearchParams, Intl, Date: FakeDate, Math, JSON, Object, Array, String, Number, Promise, setTimeout, clearTimeout, isNaN,
    document: { body: { className: '' }, querySelector: s => get(s), querySelectorAll: () => [], getElementById: id => get('#' + id) },
    localStorage: { getItem: () => null, setItem() {} },
    location: { protocol: 'http:', search: '' },
    scrollY: 0,
    IntersectionObserver: class { constructor(cb) { this.cb = cb; ioInstance = this; } observe(el) { ioObserved.push(el.id); if (ioAuto) setTimeout(() => this.cb([{ isIntersecting: true, target: el }]), 0); } unobserve() {} },
    addEventListener: (t, f) => { listeners[t] = f; },
    fetch: async url => {
      fetchLog.push(url);
      if (url.startsWith(UAT)) {
        if (uatFailure === 'cors') throw new TypeError('Failed to fetch');   // så ser CORS-blockering ut för sidan
        return reply(503, { detail: 'Service Unavailable' });
      }
      if (url === PROD + 'tariffs') return reply(200, { tariffs: withHistory ? [...tariffs, ...histTariffs] : tariffs, calendarPatterns });
      if (url === PROD + 'info') return reply(200, info);
      if (url.startsWith(PROD + 'prices?')) {
        const q = new URLSearchParams(url.split('?')[1]);
        const prod = q.get('product');
        inflight++; maxInflight = Math.max(maxInflight, inflight); await sleep(10); inflight--;
        if (prod === 'GN429') {
          calls429++;
          if (mode429 === 'always' || (mode429 === 'twice' && calls429 <= 2)) return reply(429, { detail: 'Too Many Requests' });
        }
        const from = q.get('fromIncluding'), to = q.get('toExcluding');
        if (prod === 'GNDEF' || prod === 'GNERR') {   // API:t vill inte svara på periodanrop, men standardperioden finns
          if (from || q.get('date')) return reply(400, { detail: 'Datum utanför tillåtet intervall' });
          return reply(200, prod === 'GNDEF' ? pricesFor(DAY, pricesShape) : { prices: [] });
        }
        if (prod === 'GNIGN') return reply(200, pricesFor(q.get('date') || DAY, pricesShape));   // struntar i perioden
        // priser finns bara för dygnet DAY
        const hit = from ? from.slice(0, 10) <= DAY && DAY < to.slice(0, 10) : !q.get('date') || q.get('date') === DAY;
        return reply(200, hit ? pricesFor(DAY, pricesShape) : { prices: [] });
      }
      return reply(404, { error: 'nope' });
    },
  });
  const run = code => vm.runInContext(code, ctx);
  // snabba tester: ingen paus före prishämtning och korta omförsök. Paus, kö och omförsök testas separat nedan.
  vm.runInContext(script.replace('let HYDRATE_DELAY_MS = 350', 'let HYDRATE_DELAY_MS = 0').replace('let RETRY_WAIT_S = [3, 8]', 'let RETRY_WAIT_S = [0.02, 0.02]'), ctx); await sleep(200);
  // standard: föregående och innevarande månad samt allt framåt (preview), för alla prislistor direkt vid start
  const range = (f, fo, t, to) => 'fromIncluding=' + encodeURIComponent(`${f}T00:00:00${fo}`) + '&toExcluding=' + encodeURIComponent(`${t}T00:00:00${to}`);
  const DEF = range('2026-09-01', '+02:00', '2027-10-01', '+02:00');
  ok(fetchLog.filter(u => u.includes('/prices?')).join() === PROD + 'prices?product=GN6KWST&' + DEF, 'vid start hämtas prislistan en gång: föregående månad och framåt, även för hopfällt kort');
  run(`setDate('2026-10-26')`); await sleep(200);
  run(`setDate('2026-09-01')`); await sleep(100);
  ok(fetchLog.filter(u => u.includes('/prices?')).length === 1, 'datum inom standardperioden ger inga nya anrop');
  run(`setDate('2026-03-15')`); await sleep(200);
  ok(fetchLog.includes(PROD + 'prices?product=GN6KWST&' + range('2026-03-01', '+01:00', '2026-04-01', '+02:00')), 'äldre datum: bara den månaden hämtas (rätt offset över sommartidsskiftet)');
  const n = fetchLog.length;
  run(`setDate('2026-03-02')`); await sleep(100);
  ok(fetchLog.length === n, 'annan dag i samma månad använder cachen');
  run(`setDate('2026-10-26')`); await sleep(100);

  let list = get('#list').innerHTML;
  ok(!list.includes('1 776'), 'utgången 2025-tariff döljs i standardfiltret');
  ok(!list.includes('class="group"') && count(list, /class="grid"/g) === 1, 'inga grupprubriker: ett enda rutnät');
  ok(cardOf(list, 'GNM63').includes('>Förbrukning</span>') && cardOf(list, 'GN6KW').includes('>Förbrukning</span>') && cardOf(list, 'GNSPAT').includes('>Inmatning</span>'), 'varje kort har en etikett för förbrukning/inmatning');
  ok(list.indexOf('>GNSPAT<') > list.indexOf('>GN6KWST<') && list.indexOf('>GNSPAT<') > list.indexOf('>GNM63<'), 'inmatning sorteras sist, även om den inte är sist på namn/status');
  const gnm = cardOf(list, 'GNM63');
  ok(count(list, /<details class="tariff"/g) === count(list, /<article/g) && !/<details class="tariff"[^>]* open/.test(list), 'alla tariffkort är hopfällda från start');
  ok(/<summary><h3>[^<]*<\/h3>\s*<div class="badges">.*<\/div><\/summary>/.test(gnm), 'det hopfällda kortet visar rubrik och etiketter');
  run(`openCards.add(cardKey(cache.prod.tariffs[1])); render()`);
  ok(/<details class="tariff"[^>]* open/.test(cardOf(get('#list').innerHTML, 'GNM63')), 'ett utfällt kort förblir öppet när listan ritas om');
  run(`openCards.clear(); render()`); await sleep(100);
  ok(nbsp(gnm).includes('2 460 kr/år') && gnm.includes('205 kr/mån'), 'fast avgift inkl moms: 2 460 kr/år (205 kr/mån)');
  ok(gnm.includes('23 öre/kWh') && gnm.includes('68 öre/kWh'), 'energi 23 öre + summa 68 öre/kWh');
  ok(gnm.includes('49 kr/kW/mån') && !gnm.includes('class="chart"'), 'platt effektavgift 49 kr/kW/mån utan diagram');
  // rådata för tariffobjektet (/tariffs) med tydlig källa
  const how = 'Hämtad direkt från API:t i webbläsaren kl ';
  ok(gnm.includes('Rådata · tariffobjekt (från /tariffs)') && gnm.includes('GET ' + PROD + 'tariffs') && gnm.includes('tariffs[1]') && gnm.includes(how), 'tariffkortet har rådatavy med källa (anrop, objektindex, hämtningstid)');
  ok(!gnm.includes('data/prod') && !gnm.includes('server.py') && !gnm.includes('Snapshot'), 'ingen hänvisning till filer eller server');
  ok(gnm.includes('&quot;product&quot;: &quot;GNM63&quot;') && gnm.includes('&quot;validPeriod&quot;'), 'rådatat är hela tariffobjektet som JSON');
  ok(count(list, /Rådata · tariffobjekt/g) === count(list, /<article/g), 'varje tariffkort har en rådatavy');
  const st = cardOf(list, 'GN6KWST');
  ok(st.includes('Kommande') && st.includes('avgifterna visas för 2026-12-01') && st.includes('Tariffen börjar gälla 2026-12-01'), 'timpris-tariff markeras Kommande, avgifter klampas till 2026-12-01 och timpriser visas för valt datum');
  let d0 = get('#dyn-0').innerHTML;
  ok(d0.includes('Inga timpriser för 2026-10-26') && d0.includes('Servern har priser för 2026-11-20') && d0.includes('data-goto="2026-11-20"'), 'datum utan priser: tydligt meddelande + hopp till dagen som har priser');
  get('#list').onclick({ target: { closest: sel => sel === '[data-goto]' ? { dataset: { goto: '2026-11-20' } } : null } }); await sleep(200);
  ok(run('state.date') === DAY, 'hoppknappen går till första dagen med priser');
  d0 = get('#dyn-0').innerHTML;
  ok(count(d0, /class="bar /g) === 24 && d0.includes('Högst'), 'timpris-diagram visas för dag före tariffens start (24 staplar + statistik)');
  ok(cardOf(get('#list').innerHTML, 'GN6KWST').includes('Tariffen börjar gälla 2026-12-01') && cardOf(get('#list').innerHTML, 'GN6KWST').includes('gäller alltså inte än'), 'kortet säger tydligt att tariffen inte börjat gälla');
  const rawP = get('#dyn-0').innerHTML;
  ok(rawP.includes('Rådata · timpriser (från /prices)') && rawP.includes('GET ' + PROD + 'prices?product=GN6KWST&amp;' + DEF.replace('&', '&amp;')) && rawP.includes(how), 'timpris-rådatat anger källa (/prices-anrop med period, hämtningstid)');
  const wantUrl = `${PROD}prices?product=GN6KWST&${DEF}`;
  ok(fetchLog.includes(wantUrl), `hämtar ${wantUrl}`);
  ok(fetchLog.every(u => u.startsWith('https://api.')), 'alla anrop går direkt till API:t (inga filer, ingen proxy)');
  run(`setDate('2026-10-26')`); await sleep(100);
  ok(get('#infoSum').innerHTML.includes('Live från API:t · hämtad kl ') && get('#infoSum').innerHTML.includes('PROD') && get('#info').innerHTML.includes('Göteborg Energi Nät AB'), 'infon: en sammanfattningsrad (miljö, värd, hämtningstid) och detaljerna i den hopfällda delen');
  let g6 = cardOf(list, 'GN6KW');
  ok(!g6.includes('class="chart"') && g6.includes('0 kr/kW/mån'), 'sommar (okt): enbart "låg" 0 kr/kW, inget diagram');

  run(`setDate('2026-01-15')`); await sleep(100);
  g6 = cardOf(get('#list').innerHTML, 'GN6KW');
  ok(count(g6, /--h:100%/g) === 13, 'torsdag jan: 13 högprisstaplar (07–20)');
  ok(g6.includes('135 kr/kW/mån'), 'högpris 135 kr/kW/mån inkl moms');
  run(`setDate('2026-01-17')`); await sleep(100);
  g6 = cardOf(get('#list').innerHTML, 'GN6KW');
  ok(count(g6, /--h:100%/g) === 0 && count(g6, /class="bar zero/g) >= 24, 'lördag: allt lågpris (0)');
  run(`setDate('2026-12-24')`); await sleep(100);
  g6 = cardOf(get('#list').innerHTML, 'GN6KW');
  ok(g6.includes('helgdag') && count(g6, /--h:100%/g) === 0, '24 dec (helgdag, torsdag): lågpris hela dygnet');

  run(`state.vat='ex'; setDate('2026-10-26')`); await sleep(100);
  ok(nbsp(cardOf(get('#list').innerHTML, 'GNM63')).includes('1 968 kr/år'), 'exkl moms: 1 968 kr/år');
  run(`state.vat='inc'`);

  run(`setDate('${DAY}')`); pricesShape = 'flat'; run(`priceCache.clear(); render()`); await sleep(200);
  ok(count(get('#dyn-0').innerHTML, /class="bar /g) === 24, 'tolkar även platt lista med punkter');
  run(`setDate('2026-11-25')`); await sleep(200);
  ok(get('#dyn-0').innerHTML.includes('Inga timpriser för 2026-11-25'), 'dag efter publicerade priser => tydligt meddelande');

  // actual (beslutat) vs preview (prognos)
  run(`setDate('${DAY}')`); pricesShape = 'nested'; run(`priceCache.clear(); render()`); await sleep(200);
  let d1 = get('#dyn-0').innerHTML;
  ok(!d1.includes('class="legend"') && d1.includes('anger inte om priserna är actual eller preview'), 'utan typ i svaret: ingen färgsättning, tydlig notis');
  for (const shape of ['typed', 'grouped']) {
    pricesShape = shape; run(`priceCache.clear(); setDate('${DAY}')`); await sleep(200);
    d1 = get('#dyn-0').innerHTML;
    ok(count(d1, /class="bar [^"]*\bactual\b/g) === 14 && count(d1, /class="bar [^"]*\bpreview\b/g) === 10, `${shape}: 14 timmar actual + 10 timmar preview`);
    ok(d1.includes('class="legend"') && d1.includes('Actual – faktiskt satt, beslutat pris') && d1.includes('Preview – prognos, kan ändras') && d1.includes('14 tim') && d1.includes('10 tim'), `${shape}: teckenruta med förklaring och antal timmar`);
    ok(d1.includes('Preview (prognos)') && d1.includes('Actual (beslutat pris)'), `${shape}: tooltip anger typ per timme`);
  }
  // negativa priser (inmatning): nollinje, staplar nedåt och tillräckligt med decimaler
  pricesShape = 'neg-mixed'; run(`priceCache.clear(); setDate('${DAY}')`); await sleep(200);
  let dn = get('#dyn-0').innerHTML;
  ok(count(dn, /class="bar [^"]*\bneg\b/g) === 2 && dn.includes('class="chart signed"') && dn.includes('class="zline"') && dn.includes('Negativa priser visas under nollinjen'), 'blandade priser: 2 negativa staplar, nollinje och förklaring');
  ok(dn.includes('06:00–07:00 · −0,000299 kr/kW'), 'små negativa värden avrundas inte till 0 (−0,0002985 → −0,000299)');
  ok(dn.includes('07:00–08:00 · −0,00149 kr/kW'), 'timmen 07 (ur exemplet): −0,0014899 visas som −0,00149');
  const zm = +dn.match(/--z:([\d.]+)%/)[1];
  ok(zm > 0 && zm < 100, `nollinjen ligger mellan botten och toppen (${zm.toFixed(1)} %)`);
  ok(dn.includes('Lägst −0,00149 (kl 07)'), 'statistiken visar lägsta (negativa) pris');
  pricesShape = 'neg-all'; run(`priceCache.clear(); setDate('${DAY}')`); await sleep(200);
  dn = get('#dyn-0').innerHTML;
  ok(count(dn, /class="bar [^"]*\bneg\b/g) === 24 && dn.includes('--z:100%') && dn.includes('Alla priser är negativa') && dn.includes('--h:100%;--b:0%'), 'bara negativa priser: alla 24 staplar hänger från nollinjen och den lägsta fyller höjden');
  pricesShape = 'nested'; run(`priceCache.clear(); setDate('${DAY}')`); await sleep(200);
  ok(!get('#dyn-0').innerHTML.includes('class="chart signed"') && !get('#dyn-0').innerHTML.includes('nollinjen'), 'utan negativa priser: oförändrat diagram utan nollinje-förklaring');

  // datumet styrs bara från huvudet: kortets timpris visar vilket dygn det gäller, men har inga egna datumknappar
  const card1 = cardOf(get('#list').innerHTML, 'GN6KWST');
  ok(!card1.includes('data-step') && !card1.includes('Förra dagen') && !card1.includes('Nästa dag') && card1.includes('Timpris') && card1.includes('fre 20 nov. 2026'), 'timpriskortet har inga egna datumknappar men visar vilket dygn det gäller');
  get('#next').onclick(); await sleep(200);
  ok(run('state.date') === '2026-11-21' && cardOf(get('#list').innerHTML, 'GN6KWST').includes('lör 21 nov. 2026'), 'datumknappen i huvudet byter dag för hela sidan, och kortet följer med');
  ctx.document.onkeydown({ key: 'ArrowLeft', target: { tagName: 'BODY' } }); await sleep(100);
  ok(run('state.date') === DAY, 'piltangent vänster går bakåt ett dygn');
  ctx.document.onkeydown({ key: 'ArrowRight', target: { tagName: 'INPUT' } });
  ok(run('state.date') === DAY, 'piltangenter ignoreras i inmatningsfält');

  // filterpanelen (mobil) och märket på Filter-knappen
  ok(get('#filters').className === 'panel' && get('#filterCnt').hidden === true, 'filterpanelen är hopfälld och märket dolt som standard');
  get('#filterBtn').onclick();
  ok(get('#filters').className === 'panel open' && get('#filterBtn').attrs['aria-expanded'] === 'true', 'Filter-knappen fäller ut panelen (aria-expanded=true)');
  get('#filterBtn').onclick();
  ok(get('#filters').className === 'panel' && get('#filterBtn').attrs['aria-expanded'] === 'false', 'och fäller ihop den igen (aria-expanded=false)');
  get('#filterBtn').onclick(); ctx.document.onkeydown({ key: 'Escape', target: { tagName: 'BODY' } });
  ok(get('#filters').className === 'panel', 'Escape stänger panelen');
  get('#filterBtn').onclick(); run('scrollY = 20'); listeners.scroll();
  ok(get('#filters').className === 'panel open', 'litet scroll (under 40 px) stänger inte panelen');
  run('scrollY = 120'); listeners.scroll();
  ok(get('#filters').className === 'panel', 'scroll över 40 px stänger panelen');
  run('scrollY = 0');
  get('#filterBtn').onclick(); get('#list').onclick({ target: { closest: () => null } });
  ok(get('#filters').className === 'panel', 'klick på listan stänger panelen');
  get('#filterBtn').onclick(); let blurred = 0; get('#q').onkeydown({ key: 'Enter', target: { blur: () => blurred++ } });
  ok(get('#filters').className === 'panel' && blurred === 1, 'Enter i sökfältet stänger panelen och döljer tangentbordet');
  get('#filter').onchange({ target: { value: 'all' } });
  ok(get('#filterCnt').hidden === false && get('#filterCnt').textContent === '1', 'märket visar 1 när "Visa" avviker från standard');
  get('#q').oninput({ target: { value: 'timpris' } }); await sleep(250);
  ok(get('#filterCnt').textContent === '2', 'märket visar 2 när även sökningen används');
  get('#filter').onchange({ target: { value: 'active' } }); get('#q').oninput({ target: { value: '' } }); await sleep(250);
  ok(get('#filterCnt').hidden === true, 'märket försvinner när filtren är tillbaka på standard');

  // historik: timpriser visas även när komponentens period inte omfattar valt datum
  withHistory = true; run(`setDate('${DAY}')`); run('load(true)'); await sleep(400);
  const Lh = get('#list').innerHTML;
  const dynHtml = prod => { const c = cardOf(Lh, prod); const m = c.match(/id="(dyn-\d+)"/); return { card: c, chart: m ? get('#' + m[1]).innerHTML : '' }; };
  const hA = dynHtml('GNHIST');
  ok(count(hA.card, /id="dyn-/g) === 1 && hA.card.includes('<b>Timpris gammal</b>') && !hA.card.includes('<b>Timpris ny</b>') && count(hA.chart, /class="bar /g) === 24, 'två komponenter med samma prisanrop ger ett diagram, med den period som gäller valt datum');
  const hB = dynHtml('GNLATE');
  ok(hB.card.includes('<b>Timpris sent</b>') && count(hB.chart, /class="bar /g) === 24, 'komponent som börjar efter valt datum: diagrammet visas ändå (historik)');
  ok(hB.card.includes('Timpriset börjar gälla 2026-11-25. Priserna för 2026-11-20 gäller alltså inte än.'), 'framtida start: notis "börjar gälla … inte än"');
  NOW = Date.parse('2026-12-21T10:00:00+01:00'); run('render()'); await sleep(300);
  const hB2 = cardOf(get('#list').innerHTML, 'GNLATE');
  ok(hB2.includes('Timpriset började gälla 2026-11-25. Priserna för 2026-11-20 ligger före det.') && !hB2.includes('inte än'), 'start som redan har passerat: notis "började gälla … före det"');
  NOW = Date.parse('2026-10-26T12:00:00+01:00');
  const hC = dynHtml('GNDEF');
  ok(count(hC.chart, /class="bar /g) === 24 && hC.chart.includes('kommer från ett reservanrop') && hC.chart.includes('GET ' + PROD + 'prices?product=GNDEF</code>'), 'date-anropet ger fel men standardperioden har dagen: diagram + förklaring + rätt källa i rådatat');
  const hD = dynHtml('GNERR');
  ok(!hD.chart.includes('class="bar ') && hD.chart.includes('Inga timpriser för 2026-11-20') && hD.chart.includes('Anropet för perioden gav ett fel: Datum utanför tillåtet intervall'), 'båda vägarna utan data: tydligt meddelande med API:ts eget felmeddelande');

  run(`cache.prod.tariffs.push({ id: 'ign', name: 'Ign', product: 'GNIGN', validPeriod: {}, powerPrice: { components: [{ name: 'T', type: 'dynamic', url: '/prices?product=GNIGN' }] } }); setDate('2026-03-15')`); await sleep(300);
  const ig = cardOf(get('#list').innerHTML, 'GNIGN').match(/id="(dyn-\d+)"/)[1];
  ok(count(get('#' + ig).innerHTML, /class="bar /g) === 24 && fetchLog.includes(PROD + 'prices?product=GNIGN&date=2026-03-15'), 'API som struntar i perioden: date-anrop som reserv');
  run(`cache.prod.tariffs.pop(); setDate('${DAY}')`); await sleep(100);

  // antal anrop: kö, 429, paus och lat hämtning (skyddar mot API:ts gräns för antal anrop)
  const allDynIds = [...Lh.matchAll(/id="(dyn-\d+)"/g)].map(m => m[1]);
  ok(allDynIds.length >= 11 && maxInflight <= 2, `högst 2 samtidiga prisanrop trots ${allDynIds.length} timpriskort (mätt: ${maxInflight})`);
  const idOf = prod => cardOf(get('#list').innerHTML, prod).match(/id="(dyn-\d+)"/)[1];
  const dynOf = prod => get('#' + idOf(prod)).innerHTML;
  const calls = prod => fetchLog.filter(u => u.includes('prices?product=' + prod)).length;
  const reloadAll = async ms => { run('load(true)'); await sleep(ms); };

  mode429 = 'twice'; calls429 = 0; fetchLog.length = 0; await reloadAll(600);
  ok(count(dynOf('GN429'), /class="bar /g) === 24 && calls429 === 3, `HTTP 429 två gånger: sidan väntar och försöker igen tills det går (${calls429} anrop)`);
  ok(!fetchLog.some(u => u.includes('prices?product=GN429') && !u.includes('fromIncluding=')), 'vid 429 provas inte standardperioden (det skulle ge fler anrop)');
  mode429 = 'always'; calls429 = 0; fetchLog.length = 0; await reloadAll(800);
  const e429 = dynOf('GN429');
  ok(e429.includes('begränsar antalet anrop just nu (HTTP 429)') && e429.includes('data-retry="') && calls429 === 3, `HTTP 429 hela tiden: tydligt meddelande med "Försök igen" efter 3 anrop (${calls429})`);
  ok(!fetchLog.some(u => u.includes('prices?product=GN429') && !u.includes('fromIncluding=')), 'inte heller då provas standardperioden');
  mode429 = 'off'; calls429 = 0;
  get('#list').onclick({ target: { closest: sel => sel === '[data-retry]' ? { dataset: { retry: idOf('GN429') } } : null } }); await sleep(300);
  ok(count(dynOf('GN429'), /class="bar /g) === 24, '"Försök igen" hämtar om och visar diagrammet');

  // paus efter datumbyte + hämtning först när kortet närmar sig skärmen
  // datum före standardperioden, så att en ny månad behöver hämtas
  run('HYDRATE_DELAY_MS = 150'); ioAuto = false; ioObserved.length = 0;
  const before = fetchLog.length;
  run(`setDate('2026-06-21')`); run(`setDate('2026-05-22')`); run(`setDate('2026-04-23')`); await sleep(60);
  ok(fetchLog.length === before, 'snabb bläddring bland datum skickar inga anrop under pausen');
  await sleep(300);
  ok(ioObserved.length >= 11 && fetchLog.length === before, 'efter pausen väntar korten på att komma nära skärmen (inga anrop än)');
  ioInstance.cb([{ isIntersecting: true, target: { id: ioObserved[0] } }]); await sleep(200);
  const newPrice = fetchLog.slice(before).filter(u => u.includes('/prices?'));
  ok(newPrice.filter(u => u.includes('fromIncluding=2026-04-01')).length === 1 && !newPrice.some(u => /fromIncluding=2026-0[56]/.test(u)), 'bara det synliga kortet hämtar, och bara den slutliga månaden');
  run('HYDRATE_DELAY_MS = 0'); ioAuto = true;
  withHistory = false; run(`setDate('${DAY}')`); run('load(true)'); await sleep(300);

  // installera som app: knappen visas bara när webbläsaren erbjuder installation
  ok(get('#install').hidden !== false && typeof listeners.beforeinstallprompt === 'function', 'installationsknappen är dold tills webbläsaren erbjuder installation');
  let prompted = 0, prevented = 0;
  listeners.beforeinstallprompt({ preventDefault: () => prevented++, prompt: async () => { prompted++; } });
  ok(get('#install').hidden === false && prevented === 1, 'knappen "Installera appen" visas när beforeinstallprompt kommer');
  await get('#install').onclick();
  ok(prompted === 1 && get('#install').hidden === true, 'klick öppnar webbläsarens installationsdialog och döljer knappen');
  listeners.beforeinstallprompt({ preventDefault() {}, prompt: async () => {} }); listeners.appinstalled();
  ok(get('#install').hidden === true, 'knappen döljs när appen har installerats');

  // fel mot UAT: nätverks-/CORS-fel och HTTP-fel ger tydliga meddelanden och en "Försök igen"-knapp
  run(`state.env='uat'; load()`); await sleep(200);
  let le = get('#list').innerHTML;
  ok(le.includes('Kunde inte hämta tariffer (UAT)') && le.includes('api.uat.goteborgenergi.cloud nådde inte fram') && le.includes('CORS') && le.includes('Försök igen'), 'CORS-/nätverksfel: tydligt felmeddelande med värdnamn');
  uatFailure = 'http'; run(`load(true)`); await sleep(200);
  le = get('#list').innerHTML;
  ok(le.includes('Kunde inte hämta tariffer (UAT)') && le.includes('Service Unavailable'), 'HTTP-fel från API:t visas');
}

// ?date= i adressen väljer startdatum; ogiltiga värden ger dagens datum
function urlDate() {
  const start = search => {
    const node = () => ({ style: {}, dataset: {}, setAttribute() {} });
    const ctx = vm.createContext({ console, URL, URLSearchParams, Intl, Date, setTimeout, clearTimeout,
      document: { body: {}, querySelector: node, querySelectorAll: () => [], getElementById: node },
      localStorage: { getItem: () => null, setItem() {} }, location: { protocol: 'http:', search },
      fetch: () => new Promise(() => {}) });
    vm.runInContext(script, ctx);
    return vm.runInContext('[state.date, today()]', ctx);
  };
  ok(start('?date=2026-12-24')[0] === '2026-12-24', '?date= öppnar sidan på angiven dag');
  for (const bad of ['2026-02-30', '2026-13-01', 'igår', '']) {
    const [date, now] = start('?date=' + encodeURIComponent(bad));
    ok(date === now, `ogiltigt datum "${bad}" ger dagens datum`);
  }
}

(async () => {
  await suite();
  urlDate();
  console.log(fails ? `\n${fails} FAIL` : '\nAlla tester gick igenom');
  process.exit(fails ? 1 : 0);
})();
