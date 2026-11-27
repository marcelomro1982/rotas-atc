// Radial e distância a partir de um VOR (padrão: SMA) para fixos, auxílios e aeródromos publicados.
(function () {
  const G = window.Geo;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const VOR_ID = (new URLSearchParams(location.search).get('vor') || 'SMA').toUpperCase();
  const RINGS = [10, 25, 50, 100, 150, 200, 250];
  const BR = /^S[BDIJNSW][A-Z]{2}$/;
  const KIND = { fix: 'Fixo', nav: 'Auxílio', apt: 'Aeródromo', map: 'Ponto no mapa' };

  let nav, vor, decl, points = [], byName = new Map(), awyOf = new Map();

  // ---------- mapa
  const map = L.map('map', { zoomControl: false, preferCanvas: true });
  L.control.zoom({ position: 'topright' }).addTo(map);
  L.control.scale({ position: 'bottomright', metric: false, imperial: false, maxWidth: 150 }).addTo(map);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 13, className: 'darktiles',
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · AIP Brasil/DECEA',
  }).addTo(map);
  const base = L.layerGroup().addTo(map);
  const awyLayer = L.layerGroup().addTo(map);
  const fixLayer = L.layerGroup().addTo(map);
  const selLayer = L.layerGroup().addTo(map);

  const radialMag = (p) => G.toMag(G.trueBearing(vor, p), decl);

  // ---------- fundo: cartas ENRC L / H (PDF do DECEA) ou mapa
  let charts = [], chartLayer = null, bgMode = 'L';
  const onChart = () => bgMode !== 'map';
  const selColor = () => (onChart() ? '#d6008f' : '#22d3ee');
  function setStatus(n) { $('bgStatus').textContent = n > 0 ? 'desenhando a carta…' : ''; }
  function setBackground(mode) {
    bgMode = mode;
    try { localStorage.setItem('radial.bg', mode); } catch (e) { /* ok */ }
    document.body.classList.toggle('chart', onChart());
    if (onChart() && charts.length) {
      const sel = charts.filter((c) => c.type === mode);
      if (!chartLayer) chartLayer = new L.ChartLayer(sel, { zIndex: 5, onStatus: setStatus }).addTo(map);
      else { chartLayer.setCharts(sel); if (!map.hasLayer(chartLayer)) chartLayer.addTo(map); }
    } else if (chartLayer) { map.removeLayer(chartLayer); setStatus(0); }
    if (onChart()) map.removeLayer(awyLayer); else awyLayer.addTo(map);
    if (vor) { drawPoints(); if (selected) select(selected); }
  }
  $('bg').addEventListener('change', () => setBackground($('bg').value));

  // ---------- dados
  function buildIndex() {
    const near = (arr) => arr.reduce((b, v) => (G.distNM(vor, { lat: v[0], lon: v[1] }) < G.distNM(vor, { lat: b[0], lon: b[1] }) ? v : b));
    for (const [n, arr] of Object.entries(nav.fixes)) { const v = near(arr); points.push({ name: n, lat: v[0], lon: v[1], kind: 'fix' }); }
    for (const [n, arr] of Object.entries(nav.navaids)) {
      const v = near(arr);
      points.push({ name: n, lat: v[0], lon: v[1], kind: 'nav', type: v[2], label: v[3], freq: v[5] });
    }
    for (const [n, a] of Object.entries(nav.airports)) {
      const p = { name: n, lat: a[0], lon: a[1], kind: 'apt', label: a[2] };
      if (BR.test(n) || G.distNM(vor, p) <= 300) points.push(p);
    }
    for (const p of points) {
      p.dist = G.distNM(vor, p);
      p.rad = radialMag(p);
      if (!byName.has(p.name) || p.kind !== 'apt') byName.set(p.name, p);
    }
    for (const [id, pts] of Object.entries(nav.airways)) for (const w of pts) {
      if (!awyOf.has(w[0])) awyOf.set(w[0], []);
      awyOf.get(w[0]).push(id);
    }
    $('names').innerHTML = points.filter((p) => p.dist <= 250).sort((a, b) => a.name.localeCompare(b.name))
      .map((p) => `<option value="${esc(p.name)}">${esc(KIND[p.kind] + (p.label ? ' · ' + p.label : ''))}</option>`).join('');
  }

  // ---------- desenho base: rosa de radiais, anéis de distância, aerovias
  function drawBase() {
    base.clearLayers();
    const V = [vor.lat, vor.lon];
    for (const nm of RINGS) {
      const ring = [];
      for (let t = 0; t <= 360; t += 3) { const q = G.destination(vor, t, nm); ring.push([q.lat, q.lon]); }
      L.polyline(ring, { color: '#3b4a5e', weight: 1, dashArray: nm % 50 ? '2 6' : null, interactive: false }).addTo(base);
      const lblPt = G.destination(vor, G.norm(360 + decl), nm); // sobre a R-360
      L.tooltip({ permanent: true, direction: 'right', offset: [3, 0], className: 'lbl-ring' }).setLatLng([lblPt.lat, lblPt.lon]).setContent(nm + ' NM').addTo(base);
    }
    for (let m = 30; m <= 360; m += 30) {
      const t = G.norm(m + decl); // magnético -> verdadeiro
      const a = G.destination(vor, t, 5), b = G.destination(vor, t, RINGS[RINGS.length - 1]);
      L.polyline([[a.lat, a.lon], [b.lat, b.lon]], { color: '#4c3f7a', weight: 1, interactive: false }).addTo(base);
      const lp = G.destination(vor, t, 262);
      L.tooltip({ permanent: true, direction: 'center', className: 'lbl-rad' }).setLatLng([lp.lat, lp.lon]).setContent(G.fmt3(m)).addTo(base);
    }
    awyLayer.clearLayers();
    for (const pts of Object.values(nav.airways)) {
      L.polyline(pts.map((w) => [w[1], w[2]]), { color: '#2f3d50', weight: 1, interactive: false }).addTo(awyLayer);
    }
    // símbolo do VOR (hexágono)
    const hex = [];
    for (let i = 0; i < 6; i++) { const q = G.destination(vor, i * 60 + 30, 2.2); hex.push([q.lat, q.lon]); }
    L.polygon(hex, { color: '#a78bfa', weight: 2, fillOpacity: 0.15 }).addTo(base);
    L.circleMarker(V, { radius: 2, color: '#a78bfa', fillOpacity: 1 }).addTo(base)
      .bindTooltip(esc(VOR_ID), { permanent: true, direction: 'top', offset: [0, -8], className: 'lbl-sel' });
  }

  // ---------- lista e marcadores dos pontos no raio escolhido
  let selected = null;
  function visiblePoints() {
    const R = +$('range').value;
    const ok = { fix: $('tFix').checked, nav: $('tNav').checked, apt: $('tApt').checked };
    return points.filter((p) => p.dist <= R && ok[p.kind] && p.name !== VOR_ID).sort((a, b) => a.dist - b.dist);
  }
  function drawPoints() {
    fixLayer.clearLayers();
    const list = visiblePoints();
    // sobre a carta os nomes já estão impressos: rótulo só ao passar o mouse
    const showLbl = !onChart() && (map.getZoom() >= 8 || list.length < 60);
    for (const p of list) {
      const color = p.kind === 'apt' ? '#f59e0b' : p.kind === 'nav' ? '#a78bfa' : '#94a3b8';
      const m = L.circleMarker([p.lat, p.lon], { radius: p.kind === 'fix' ? 3 : 4, color, weight: 1.5, fillColor: '#0d1117', fillOpacity: 1 })
        .on('click', (e) => { L.DomEvent.stopPropagation(e); select(p); })
        .addTo(fixLayer);
      if (showLbl) m.bindTooltip(esc(p.name), { permanent: true, direction: 'right', offset: [4, 0], className: 'lbl-fix' });
      else m.bindTooltip(esc(p.name), { direction: 'right', offset: [4, 0], className: 'lbl-fix' });
    }
    $('list').tBodies[0].innerHTML = list.map((p) =>
      `<tr data-n="${esc(p.name)}" class="${selected && selected.name === p.name ? 'sel' : ''}"><td>${esc(p.name)}<span class="k">${p.kind === 'fix' ? '' : esc(p.kind === 'apt' ? 'AD' : p.type)}</span></td>` +
      `<td class="r">R-${G.fmt3(p.rad)}</td><td class="r">${p.dist.toFixed(1)}</td></tr>`).join('') ||
      '<tr><td colspan="3" class="muted">Nenhum ponto neste raio.</td></tr>';
  }
  $('list').addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-n]');
    if (tr) select(byName.get(tr.dataset.n), true);
  });
  ['range', 'tFix', 'tNav', 'tApt'].forEach((id) => $(id).addEventListener('change', drawPoints));
  map.on('zoomend', drawPoints);

  // ---------- seleção: radial e distância do VOR até o ponto
  function select(p, pan) {
    selected = p;
    selLayer.clearLayers();
    const rad = radialMag(p), dist = G.distNM(vor, p), tru = G.trueBearing(vor, p);
    L.polyline([[vor.lat, vor.lon], [p.lat, p.lon]], { color: selColor(), weight: onChart() ? 3 : 2.5 }).addTo(selLayer);
    L.circleMarker([p.lat, p.lon], { radius: 7, color: selColor(), weight: 2.5, fillOpacity: 0 }).addTo(selLayer);
    const mid = G.destination(vor, tru, dist / 2);
    L.tooltip({ permanent: true, direction: 'center', className: 'lbl-sel' }).setLatLng([mid.lat, mid.lon])
      .setContent(`${esc(p.name)} R-${G.fmt3(rad)} / ${dist.toFixed(1)} NM`).addTo(selLayer);

    const awys = awyOf.get(p.name);
    $('result').classList.remove('hidden');
    $('result').innerHTML = `
      <div class="name">${esc(p.name)} <span class="muted">${esc(KIND[p.kind])}${p.type ? ' ' + esc(p.type) : ''}${p.label ? ' · ' + esc(p.label) : ''}</span></div>
      <div class="big">R-${G.fmt3(rad)} <small>/</small> ${dist.toFixed(1)} <small>NM</small></div>
      <div class="grid">
        <span>Rumo para o ${esc(VOR_ID)}</span><span class="mono">${G.fmt3(rad + 180)}° MAG</span>
        <span>Radial verdadeira</span><span class="mono">${G.fmt3(tru)}° V</span>
        <span>Coordenadas</span><span class="mono">${G.fmtDMS(p.lat, true)} ${G.fmtDMS(p.lon, false)}</span>
        ${p.freq ? `<span>Frequência</span><span class="mono">${esc(p.freq)}</span>` : ''}
        ${awys ? `<span>Aerovias</span><span class="mono">${esc([...new Set(awys)].join(' '))}</span>` : ''}
      </div>`;
    if (p.kind !== 'map') { $('q').value = p.name; try { history.replaceState(null, '', '#' + p.name); } catch (e) { /* ok */ } }
    if (pan) map.fitBounds(L.latLngBounds([[vor.lat, vor.lon], [p.lat, p.lon]]).pad(0.3), { maxZoom: 9 });
    [...$('list').tBodies[0].rows].forEach((r) => r.classList.toggle('sel', r.dataset.n === p.name));
  }

  function find(name) {
    const n = String(name || '').trim().toUpperCase();
    return n ? byName.get(n) : null;
  }
  function doSearch() {
    const p = find($('q').value);
    if (p) select(p, true);
    else if ($('q').value.trim()) {
      $('result').classList.remove('hidden');
      $('result').innerHTML = `<div class="err">"${esc($('q').value.trim().toUpperCase())}" não está na base (ENR 4.4, ENR 4.1, aerovias e aeródromos).</div>`;
    }
  }
  $('go').addEventListener('click', doSearch);
  $('q').addEventListener('keydown', (e) => { if (e.key === 'Enter') doSearch(); });
  $('q').addEventListener('change', () => { if (find($('q').value)) doSearch(); });

  // limpar: apaga seleção, resultados, campos e linhas desenhadas
  function clearAll() {
    selected = null;
    selLayer.clearLayers();
    ['result', 'leg'].forEach((id) => { $(id).classList.add('hidden'); $(id).innerHTML = ''; });
    $('q').value = ''; $('to').value = ''; $('from').value = VOR_ID;
    [...$('list').tBodies[0].rows].forEach((r) => r.classList.remove('sel'));
    try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* ok */ }
    map.setView([vor.lat, vor.lon], 8);
    $('q').focus();
  }
  $('clear').addEventListener('click', clearAll);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') clearAll(); });

  // clique no mapa: radial/distância de qualquer ponto
  map.on('click', (e) => select({ name: 'PONTO', lat: e.latlng.lat, lon: e.latlng.lng, kind: 'map' }));

  // ---------- rumo entre dois pontos (magnético com a declinação do VOR de referência)
  function calcLeg() {
    const a = find($('from').value), b = find($('to').value);
    $('leg').classList.remove('hidden');
    if (!a || !b) {
      $('leg').innerHTML = `<div class="err">Informe dois pontos da base.</div>`;
      return;
    }
    const crs = G.toMag(G.trueBearing(a, b), decl), back = G.toMag(G.trueBearing(b, a), decl), d = G.distNM(a, b);
    $('leg').innerHTML = `
      <div class="name">${esc(a.name)} → ${esc(b.name)}</div>
      <div class="big">${G.fmt3(crs)}° <small>MAG /</small> ${d.toFixed(1)} <small>NM</small></div>
      <div class="grid">
        <span>Rumo de volta</span><span class="mono">${G.fmt3(back)}° MAG</span>
        <span>Declinação usada</span><span class="mono">${Math.abs(decl)}° ${decl < 0 ? 'W' : 'E'} (${esc(VOR_ID)})</span>
      </div>`;
    selLayer.clearLayers();
    L.polyline([[a.lat, a.lon], [b.lat, b.lon]], { color: onChart() ? '#0050d0' : '#f472b6', weight: 3, dashArray: '6 5' }).addTo(selLayer);
    const mid = G.destination(a, G.trueBearing(a, b), d / 2);
    L.tooltip({ permanent: true, direction: 'center', className: 'lbl-sel' }).setLatLng([mid.lat, mid.lon])
      .setContent(`${G.fmt3(crs)}° / ${d.toFixed(1)} NM`).addTo(selLayer);
    map.fitBounds(L.latLngBounds([[a.lat, a.lon], [b.lat, b.lon]]).pad(0.3), { maxZoom: 9 });
  }
  $('calc').addEventListener('click', calcLeg);
  ['from', 'to'].forEach((id) => $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') calcLeg(); }));

  // ---------- início
  (async function start() {
    nav = await (await fetch('data/navdata.json')).json();
    const v = nav.navaids[VOR_ID] && nav.navaids[VOR_ID][0];
    if (!v) { $('vorInfo').textContent = `Auxílio ${VOR_ID} não encontrado na base.`; return; }
    vor = { lat: v[0], lon: v[1] };
    decl = v[4] != null ? v[4] : 0;
    $('vorId').textContent = VOR_ID;
    document.title = 'Radial ' + VOR_ID;
    $('vorInfo').innerHTML = `${esc(v[3])} ${esc(v[2])} · ${esc(v[5] || '')}<br>` +
      `<span class="mono">${G.fmtDMS(vor.lat, true)} ${G.fmtDMS(vor.lon, false)}</span> · declinação ${Math.abs(decl)}° ${decl < 0 ? 'W' : 'E'}`;
    $('amdt').textContent = 'AMDT ' + nav.amdt.replace(/^A /, '').split('_')[0].replace('-', '/');
    $('from').value = VOR_ID;
    buildIndex();
    drawBase();
    try { charts = await (await fetch('data/charts.json')).json(); } catch (e) { charts = []; }
    let saved = null; try { saved = localStorage.getItem('radial.bg'); } catch (e) { /* ok */ }
    if (!window.pdfjsLib || !charts.length) saved = 'map';
    $('bg').value = saved && ['L', 'H', 'map'].includes(saved) ? saved : 'L';
    setBackground($('bg').value);
    map.setView([vor.lat, vor.lon], 8);
    drawPoints();
    const fromHash = () => { const p = find(decodeURIComponent(location.hash.slice(1))); if (p && p !== selected) select(p, true); };
    window.addEventListener('hashchange', fromHash);
    fromHash();
  })().catch((e) => { $('vorInfo').textContent = 'Erro: ' + e.message; });
})();
