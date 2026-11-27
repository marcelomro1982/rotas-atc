// Gera data/navdata.json a partir da AIP Brasil (eAIP DECEA) + aeroportos OurAirports.
// Uso:  node tools/build-navdata.js
// Rode a cada novo ciclo AIRAC para atualizar fixos, auxílios e aerovias.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const CACHE = path.join(ROOT, 'tools', 'cache');
const EAIP = 'https://aisweb.decea.mil.br/eaip/';
const AIRPORTS_CSV = 'https://davidmegginson.github.io/ourairports-data/airports.csv';

const strip = (html) => html.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, ' ')
  .replace(/<[^>]*>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/[\s ]+/g, ' ');

// 223305S / 223305.12S -> graus decimais
function dms(s) {
  const m = s.match(/^(\d+(?:\.\d+)?)([NSEW])$/);
  const v = m[1]; const h = m[2];
  const lat = h === 'N' || h === 'S';
  const d = +v.slice(0, lat ? 2 : 3), mi = +v.slice(lat ? 2 : 3, lat ? 4 : 5), se = +v.slice(lat ? 4 : 5);
  const r = d + mi / 60 + se / 3600;
  return +(h === 'S' || h === 'W' ? -r : r).toFixed(5);
}
// remove o operador do auxílio anterior que vaza no texto ("... BOA VISTA Brasília" -> "Brasília")
const cleanName = (s) => s.replace(/^.*\b[A-Z]{2,}\b[ -]*/, '').replace(/^Brasil /, '').trim();
const COORD ='(\\d{6}(?:\\.\\d+)?[NS])\\s*(\\d{7}(?:\\.\\d+)?[EW])';

async function get(url, file) {
  const f = path.join(CACHE, file);
  if (fs.existsSync(f)) return fs.readFileSync(f, 'utf8');
  for (let t = 0; t < 3; t++) {
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error(r.status);
      const txt = await r.text();
      fs.writeFileSync(f, txt);
      return txt;
    } catch (e) { if (t === 2) throw new Error(url + ' ' + e.message); }
  }
}

async function currentAmdt() {
  const html = await (await fetch(EAIP)).text();
  const list = JSON.parse(html.match(/var amdts = (\[.*?\]);?\s*\n/)[1]);
  const today = new Date();
  const eff = (a) => new Date(`${a.effective.year}-${a.effective.month}-${a.effective.day}`);
  const pub = (a) => new Date(`${a.publication.year}-${a.publication.month}-${a.publication.day}`);
  // emenda mais recente já em vigor
  return list.filter((a) => eff(a) <= today)
    .sort((a, b) => eff(b) - eff(a) || pub(b) - pub(a))[0];
}

async function main() {
  const amdt = await currentAmdt();
  const base = EAIP + encodeURIComponent(amdt.dir) + '/eAIP/';
  const effective = `${amdt.effective.year}-${amdt.effective.month}-${amdt.effective.day}`;
  console.log('Emenda em vigor:', amdt.dir);
  fs.mkdirSync(path.join(CACHE, amdt.dir), { recursive: true });
  const c = (n) => path.join(amdt.dir, n.replace(/ /g, '_'));

  const menu = await get(base + 'menu.html', c('menu.html'));
  const pages = [...new Set(menu.match(/ENR 3\.[0-9]+ [A-Z0-9]+-en-GB\.html/g))];
  console.log('Aerovias encontradas no menu:', pages.length);

  // --- Fixos (ENR 4.4)
  const fixes = {};
  const add = (obj, k, v) => { (obj[k] = obj[k] || []).push(v); };
  const t44 = strip(await get(base + encodeURIComponent('ENR 4.4-en-GB.html'), c('ENR 4.4.html')));
  for (const m of t44.matchAll(new RegExp('\\b([A-Z]{5}) ' + COORD, 'g'))) add(fixes, m[1], [dms(m[2]), dms(m[3])]);

  // --- Auxílios (ENR 4.1)
  const navaids = {};
  const t41 = strip(await get(base + encodeURIComponent('ENR 4.1-en-GB.html'), c('ENR 4.1.html')));
  const re41 = new RegExp('([A-Za-zÀ-ÿ\'. -]{2,40}?) (DVOR/DME|VOR/DME|DVOR|VORTAC|VOR|DME|NDB|TACAN) (?:\\((\\d+(?:\\.\\d+)?)° ?([EW])\\) )?([A-Z]{2,3}) (\\d{2,4}(?:\\.\\d+)?) ?(MHZ|KHZ).{0,80}?' + COORD, 'g');
  // [lat, lon, tipo, nome, declinação da estação (graus, leste +), frequência]
  for (const m of t41.matchAll(re41)) {
    const decl = m[3] ? (m[4] === 'W' ? -m[3] : +m[3]) : null;
    add(navaids, m[5], [dms(m[8]), dms(m[9]), m[2], cleanName(m[1]), decl, m[6] + ' ' + m[7]]);
  }

  // --- Aerovias (ENR 3.x)
  const airways = {};
  let i = 0;
  async function worker() {
    while (i < pages.length) {
      const p = pages[i++];
      const id = p.match(/ENR 3\.\d+ ([A-Z0-9]+)-/)[1];
      const t = strip(await get(base + encodeURIComponent(p), c(p)));
      const pts = [];
      for (const m of t.matchAll(new RegExp('\\b([A-Z][A-Z0-9]{1,4}) (?:\\([^)]*\\) )?' + COORD, 'g'))) {
        const pt = [m[1], dms(m[2]), dms(m[3])];
        const last = pts[pts.length - 1];
        if (!last || last[0] !== pt[0]) pts.push(pt);
      }
      if (pts.length >= 2) airways[id] = pts;
      else console.log('  sem pontos:', id);
    }
  }
  await Promise.all([...Array(6)].map(worker));

  // pontos de aerovia que não estão no ENR 4.4/4.1 entram como fixos
  for (const pts of Object.values(airways)) for (const [n, la, lo] of pts) {
    if (!fixes[n] && !navaids[n]) add(fixes, n, [la, lo]);
  }

  // --- Aeroportos (OurAirports, domínio público)
  const csv = await get(AIRPORTS_CSV, 'airports.csv');
  const airports = {};
  const parseRow = (line) => { const out = []; let cur = '', q = false;
    for (const ch of line) { if (ch === '"') q = !q; else if (ch === ',' && !q) { out.push(cur); cur = ''; } else cur += ch; }
    out.push(cur); return out; };
  const rows = csv.split('\n');
  const h = parseRow(rows[0]);
  const ix = (n) => h.indexOf(n);
  for (const line of rows.slice(1)) {
    if (!line) continue;
    const r = parseRow(line);
    const type = r[ix('type')];
    if (!/airport/.test(type) || type === 'closed') continue;
    const icao = r[ix('icao_code')] || r[ix('gps_code')];
    if (!/^[A-Z]{4}$/.test(icao)) continue;
    const br = r[ix('iso_country')] === 'BR';
    if (!br && type === 'small_airport') continue;
    airports[icao] = [+(+r[ix('latitude_deg')]).toFixed(4), +(+r[ix('longitude_deg')]).toFixed(4), r[ix('name')]];
  }

  const out = { effective, amdt: amdt.dir, source: 'AIP Brasil (DECEA) + OurAirports', fixes, navaids, airways, airports };
  fs.mkdirSync(path.join(ROOT, 'data'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'data', 'navdata.json'), JSON.stringify(out));
  console.log(`Fixos: ${Object.keys(fixes).length}  Auxílios: ${Object.keys(navaids).length}  Aerovias: ${Object.keys(airways).length}  Aeroportos: ${Object.keys(airports).length}`);
}

fs.mkdirSync(CACHE, { recursive: true });
main().catch((e) => { console.error('ERRO:', e.message); process.exit(1); });
