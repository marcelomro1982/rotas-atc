(function () {
  const { decodeRoute, progress } = window.RouteDecoder;
  const Source = window.FlightSource;
  const BR = /^S[BDIJNSW][A-Z]{2}$/; // indicadores de localidade do Brasil

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = (n) => String(n).padStart(2, '0');
  const hhmm = (d) => pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes());
  const secToHHMM = (s) => (s == null ? '--:--' : pad(Math.floor(s / 3600)) + ':' + pad(Math.floor((s % 3600) / 60)));

  // ---------- mapa
  const map = L.map('map', { zoomControl: false, worldCopyJump: true, preferCanvas: true }).setView([-14, -50], 5);
  L.control.zoom({ position: 'topright' }).addTo(map);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 12, className: 'darktiles',
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · Navegação: AIP Brasil/DECEA',
  }).addTo(map);
  map.createPane('awy'); map.getPane('awy').style.zIndex = 350;
  map.createPane('route'); map.getPane('route').style.zIndex = 450;
  const canvasAwy = L.canvas({ pane: 'awy' });
  const canvasRoute = L.canvas({ pane: 'route' });

  let nav = null;
  let flights = new Map();
  const markers = new Map();
  let selectedId = null;
  let selRoute = null; // { key, points, unresolved }
  const routeLayer = L.layerGroup().addTo(map);
  const awyLayer = L.layerGroup();
  const awyLabels = L.layerGroup();

  // ---------- aerovias
  function buildAirways() {
    for (const [id, pts] of Object.entries(nav.airways)) {
      L.polyline(pts.map((p) => [p[1], p[2]]), { renderer: canvasAwy, color: '#3b4a5e', weight: 1, interactive: false }).addTo(awyLayer);
    }
    refreshAwyLabels();
  }
  function refreshAwyLabels() {
    awyLabels.clearLayers();
    if (!$('showAwy').checked) return;
    const z = map.getZoom();
    if (z < 7) return;
    const b = map.getBounds().pad(0.1);
    const seenWpt = new Set();
    for (const [id, pts] of Object.entries(nav.airways)) {
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], c = pts[i + 1];
        const mid = [(a[1] + c[1]) / 2, (a[2] + c[2]) / 2];
        const px = map.latLngToContainerPoint([a[1], a[2]]).distanceTo(map.latLngToContainerPoint([c[1], c[2]]));
        if (px > 110 && b.contains(mid)) {
          L.tooltip({ permanent: true, direction: 'center', className: 'awylbl', interactive: false })
            .setLatLng(mid).setContent(esc(id)).addTo(awyLabels);
        }
      }
      for (const p of pts) {
        if (seenWpt.has(p[0]) || !b.contains([p[1], p[2]])) continue;
        seenWpt.add(p[0]);
        L.circleMarker([p[1], p[2]], { renderer: canvasAwy, radius: 2, color: '#6b7a8e', weight: 1, fillOpacity: 1, interactive: false }).addTo(awyLabels);
        if (z >= 8) {
          L.tooltip({ permanent: true, direction: 'right', offset: [4, 0], className: 'wptlbl', interactive: false })
            .setLatLng([p[1], p[2]]).setContent(esc(p[0])).addTo(awyLabels);
        }
      }
    }
  }
  function toggleAirways() {
    if ($('showAwy').checked) { awyLayer.addTo(map); awyLabels.addTo(map); refreshAwyLabels(); }
    else { map.removeLayer(awyLayer); map.removeLayer(awyLabels); }
  }
  map.on('moveend', refreshAwyLabels);
  $('showAwy').addEventListener('change', toggleAirways);

  // ---------- aeronaves
  const PLANE = '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 1.5c.8 0 1.4.9 1.4 2v5.6l8.1 4.6v2l-8.1-2.4v4.9l2.4 1.8v1.6L12 20.6l-3.8 1V20l2.4-1.8v-4.9L2.5 15.7v-2l8.1-4.6V3.5c0-1.1.6-2 1.4-2z"/></svg>';
  function icon(f, sel) {
    const color = sel ? 'var(--plane-sel)' : f.onGround ? '#94a3b8' : 'var(--plane)';
    const fl = f.onGround ? 'GND' : 'F' + pad(Math.round((f.alt || 0) / 100)).padStart(3, '0');
    return L.divIcon({
      className: 'ac',
      iconSize: [26, 26],
      iconAnchor: [13, 13],
      html: `<div style="transform:rotate(${f.hdg || 0}deg);color:${color}">${PLANE}</div>` +
        `<div class="ac-label" style="position:absolute;left:26px;top:-2px">${esc(f.callsign)}<br><small>${fl} ${esc(f.gs)}kt</small></div>`,
    });
  }
  const visible = (f) => !$('onlyBR').checked || BR.test(f.dep) || BR.test(f.arr);

  function renderMarkers() {
    const seen = new Set();
    for (const f of flights.values()) {
      if (!visible(f) && f.id !== selectedId) continue;
      seen.add(f.id);
      const sel = f.id === selectedId;
      let m = markers.get(f.id);
      if (!m) {
        m = L.marker([f.lat, f.lon], { icon: icon(f, sel), zIndexOffset: sel ? 1000 : 0 }).addTo(map);
        m.on('click', () => select(f.id, true));
        markers.set(f.id, m);
      } else {
        m.setLatLng([f.lat, f.lon]);
        m.setIcon(icon(f, sel));
        m.setZIndexOffset(sel ? 1000 : 0);
      }
    }
    for (const [id, m] of markers) if (!seen.has(id)) { map.removeLayer(m); markers.delete(id); }
  }

  // ---------- rota selecionada
  function select(id, fit) {
    selectedId = id;
    selRoute = null;
    renderMarkers();
    updateSelection(fit);
  }
  function clearSelection() {
    selectedId = null; selRoute = null; routeLayer.clearLayers();
    $('panel').classList.add('hidden');
    renderMarkers();
  }
  $('close').addEventListener('click', clearSelection);

  function updateSelection(fit) {
    const f = flights.get(selectedId);
    if (!f) {
      if (selectedId) $('panelBody').innerHTML = '<div class="sub">Aeronave desconectou.</div>';
      routeLayer.clearLayers();
      return;
    }
    const key = f.dep + '|' + f.arr + '|' + f.route;
    if (!selRoute || selRoute.key !== key) selRoute = Object.assign({ key }, decodeRoute(nav, f));
    const pts = selRoute.points;
    const pos = { lat: f.lat, lon: f.lon };
    const prog = progress(pts, pos);
    drawRoute(f, pts, prog);
    renderPanel(f, pts, prog, selRoute.unresolved);
    if (fit) fitRoute();
  }

  function drawRoute(f, pts, prog) {
    routeLayer.clearLayers();
    if (pts.length < 1) return;
    const ll = (p) => [p.lat, p.lon];
    const next = prog ? prog.next : 0;
    const passed = pts.slice(0, next).map(ll).concat([[f.lat, f.lon]]);
    const ahead = [[f.lat, f.lon]].concat(pts.slice(next).map(ll));
    if (passed.length > 1) L.polyline(passed, { renderer: canvasRoute, color: '#64748b', weight: 2, dashArray: '4 6', interactive: false }).addTo(routeLayer);
    if (ahead.length > 1) L.polyline(ahead, { renderer: canvasRoute, color: '#22d3ee', weight: 3, interactive: false }).addTo(routeLayer);
    pts.forEach((p, i) => {
      const isPassed = prog && i < next;
      L.circleMarker(ll(p), { renderer: canvasRoute, radius: p.kind === 'airport' ? 5 : 3.5, color: isPassed ? '#64748b' : '#22d3ee', fillColor: '#0d1117', fillOpacity: 1, weight: 2 })
        .bindTooltip(esc(p.name), { permanent: true, direction: 'top', offset: [0, -4], className: 'fixlbl' + (isPassed ? ' passed' : '') })
        .addTo(routeLayer);
    });
  }

  function fitRoute() {
    const f = flights.get(selectedId);
    if (!f || !selRoute) return;
    const b = L.latLngBounds(selRoute.points.map((p) => [p.lat, p.lon]).concat([[f.lat, f.lon]]));
    const wide = window.innerWidth > 700;
    map.fitBounds(b, { paddingTopLeft: [wide ? 410 : 20, 80], paddingBottomRight: [60, wide ? 50 : window.innerHeight * 0.55] });
  }

  function renderPanel(f, pts, prog, unresolved) {
    const apt = (icao) => {
      const a = nav.airports[icao];
      return a ? `<span title="${esc(a[2])}">${esc(icao)}</span>` : esc(icao || '----');
    };
    const now = new Date();
    let rows = '';
    pts.forEach((p, i) => {
      const passed = prog && i < prog.next;
      const isNext = prog && i === prog.next;
      const d = prog && prog.distTo[i];
      const eta = d != null && f.gs > 40 ? hhmm(new Date(now.getTime() + (d / f.gs) * 3600e3)) : '';
      rows += `<tr class="${passed ? 'passed' : isNext ? 'next' : ''}"><td>${esc(p.name)}</td><td>${esc(p.via)}</td>` +
        `<td class="r">${d != null && !passed ? Math.round(d) : ''}</td><td class="r">${passed ? '✓' : eta}</td></tr>`;
    });
    const off = prog && prog.offTrackNM > 15 ? `<div class="warn">Aeronave a ~${Math.round(prog.offTrackNM)} NM da rota planejada.</div>` : '';
    const unr = unresolved.length ? `<div class="warn">Não encontrado na base Brasil: ${unresolved.map(esc).join(', ')} (trecho desenhado em linha reta).</div>` : '';
    $('panelBody').innerHTML = `
      <div class="cs">${esc(f.callsign)}</div>
      <div class="sub">${esc(f.type)}${f.wake ? ' / ' + esc(f.wake) : ''} · ${f.rules === 'V' ? 'VFR' : f.rules === 'I' ? 'IFR' : esc(f.rules)} · ${esc(f.state || '')}</div>
      <div class="od">${apt(f.dep)} → ${apt(f.arr)} <span class="badge">ALTN ${esc(f.altn || '-')}</span></div>
      <div class="sec">Dados ao vivo</div>
      <div class="grid">
        <div class="cell"><b>${f.onGround ? 'GND' : esc(f.alt) + ' ft'}</b><span>Altitude</span></div>
        <div class="cell"><b>${esc(f.gs)} kt</b><span>GS</span></div>
        <div class="cell"><b>${pad(esc(f.hdg)).padStart(3, '0')}°</b><span>Proa</span></div>
        <div class="cell"><b>${esc(f.squawk)}</b><span>Squawk</span></div>
        <div class="cell"><b>${esc(f.level || '-')}</b><span>Nível PLN</span></div>
        <div class="cell"><b>${esc(f.speed || '-')}</b><span>Veloc. PLN</span></div>
        <div class="cell"><b>${secToHHMM(f.eobt)}</b><span>EOBT</span></div>
        <div class="cell"><b>${secToHHMM(f.eet)}</b><span>EET</span></div>
        <div class="cell"><b>${prog && prog.distTo[pts.length - 1] != null ? Math.round(prog.distTo[pts.length - 1]) + ' NM' : '-'}</b><span>Restante</span></div>
      </div>
      <div class="sec">Rota</div>
      <div class="mono">${esc(f.route || '(sem plano de voo)')}</div>
      ${unr}${off}
      <button id="fit" class="btn">Ver rota inteira</button>
      <div class="sec">Pontos da rota</div>
      <table class="fixes"><tr><th>Ponto</th><th>Via</th><th class="r">NM</th><th class="r">ETA</th></tr>${rows}</table>
      ${f.remarks ? `<div class="sec">Observações (RMK)</div><div class="mono">${esc(f.remarks)}</div>` : ''}`;
    $('fit').addEventListener('click', fitRoute);
    $('panel').classList.remove('hidden');
  }

  // ---------- busca
  $('search').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const q = e.target.value.trim().toUpperCase();
    if (!q) return;
    const list = [...flights.values()];
    const f = list.find((x) => x.callsign === q) || list.find((x) => x.callsign.startsWith(q));
    if (f) { select(f.id, true); } else { setStatus('Indicativo não encontrado: ' + q); }
  });
  $('onlyBR').addEventListener('change', renderMarkers);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') clearSelection(); });

  // ---------- ciclo de atualização
  function setStatus(t) { $('status').textContent = t; }
  async function refresh() {
    try {
      const d = await Source.fetchFlights();
      flights = new Map(d.flights.map((f) => [f.id, f]));
      $('src').textContent = d.sourceName + ' · ' + 'AIP AMDT ' + nav.amdt.replace(/^A /, '').split('_')[0].replace('-', '/');
      renderMarkers();
      if (selectedId) updateSelection(false);
      const n = [...flights.values()].filter(visible).length;
      setStatus(`${n} aeronaves · atualizado ${hhmm(new Date(d.updatedAt || Date.now()))}Z`);
    } catch (e) {
      setStatus('Falha ao atualizar: ' + e.message);
    }
  }
  setInterval(() => { $('clock').textContent = new Date().toISOString().slice(11, 19) + ' UTC'; }, 1000);

  (async function start() {
    setStatus('Carregando base de navegação…');
    nav = await (await fetch('data/navdata.json')).json();
    buildAirways();
    toggleAirways();
    await refresh();
    setInterval(refresh, Source.refreshMs);
  })().catch((e) => setStatus('Erro: ' + e.message));
})();
