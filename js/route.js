// Decodifica a string de rota ICAO (campo 15) em pontos com coordenadas,
// usando a base de navegação gerada da AIP Brasil.
(function () {
  const R_NM = 3440.065;
  const rad = (d) => (d * Math.PI) / 180;

  function distNM(a, b) {
    const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
    return 2 * R_NM * Math.asin(Math.sqrt(h));
  }

  // 15S045W, 1530S04500W, 153000S0450000W
  function parseLatLon(tok) {
    const m = tok.match(/^(\d{2})(\d{2})?(\d{2})?([NS])(\d{3})(\d{2})?(\d{2})?([EW])$/);
    if (!m) return null;
    let lat = +m[1] + (+(m[2] || 0)) / 60 + (+(m[3] || 0)) / 3600;
    let lon = +m[5] + (+(m[6] || 0)) / 60 + (+(m[7] || 0)) / 3600;
    if (m[4] === 'S') lat = -lat;
    if (m[8] === 'W') lon = -lon;
    return { lat, lon };
  }

  function makeResolver(nav) {
    // candidatos para um identificador; escolhe o mais próximo da posição anterior
    function lookup(name, near) {
      const c = [];
      (nav.fixes[name] || []).forEach((v) => c.push({ name, lat: v[0], lon: v[1], kind: 'fix' }));
      (nav.navaids[name] || []).forEach((v) => c.push({ name, lat: v[0], lon: v[1], kind: 'navaid', type: v[2], label: v[3] }));
      if (nav.airports[name]) { const a = nav.airports[name]; c.push({ name, lat: a[0], lon: a[1], kind: 'airport', label: a[2] }); }
      if (!c.length) return null;
      if (!near || c.length === 1) return c[0];
      return c.reduce((best, p) => (distNM(near, p) < distNM(near, best) ? p : best));
    }
    return lookup;
  }

  /**
   * @returns {{points: Array, unresolved: string[], legs: Array}}
   * points: [{name, lat, lon, kind, via}]
   */
  function decodeRoute(nav, fp) {
    const lookup = makeResolver(nav);
    const points = [];
    const unresolved = [];
    const push = (p, via) => {
      const last = points[points.length - 1];
      if (last && last.name === p.name && distNM(last, p) < 1) return;
      points.push(Object.assign({}, p, { via: via || 'DCT' }));
    };

    if (fp.dep) {
      const a = lookup(fp.dep);
      if (a && a.kind === 'airport') push(a, 'DEP');
    }

    const raw = (fp.route || '').toUpperCase().replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
    const toks = raw.map((t) => t.split('/')[0]).filter((t) => t && !['DCT', 'VFR', 'IFR', 'REA', 'REH'].includes(t) &&!/^[NKM]\d{3,4}([FAS]\d{3,4}|VFR)?$/.test(t));

    let pendingAirway = null;
    for (let i = 0; i < toks.length; i++) {
      const t = toks[i];
      const prev = points[points.length - 1];

      if (nav.airways[t]) { pendingAirway = t; continue; }

      const ll = parseLatLon(t);
      let p = ll ? { name: t, lat: ll.lat, lon: ll.lon, kind: 'coord' } : lookup(t, prev);

      if (!p) {
        // SID/STAR (ex.: LARLO4A, UKBEV1A) ou ponto fora do Brasil
        if (!/^[A-Z]{2,5}\d[A-Z]?$/.test(t)) unresolved.push(t);
        else if (pendingAirway) unresolved.push(t);
        if (pendingAirway) { unresolved.push(pendingAirway); pendingAirway = null; }
        continue;
      }

      if (pendingAirway && prev) {
        const awy = nav.airways[pendingAirway];
        let iOut = awy.findIndex((w) => w[0] === p.name);
        let iIn = awy.findIndex((w) => w[0] === prev.name);
        if (iIn < 0 && iOut >= 0) {
          // entrada não está na aerovia: usa o ponto da aerovia mais próximo
          let bd = Infinity;
          awy.forEach((w, k) => { const d = distNM(prev, { lat: w[1], lon: w[2] }); if (d < bd) { bd = d; iIn = k; } });
        }
        if (iIn >= 0 && iOut >= 0 && iIn !== iOut) {
          const step = iOut > iIn ? 1 : -1;
          for (let k = iIn + step; k !== iOut; k += step) {
            const w = awy[k];
            push({ name: w[0], lat: w[1], lon: w[2], kind: nav.navaids[w[0]] ? 'navaid' : 'fix' }, pendingAirway);
          }
        } else if (iIn !== iOut) {
          unresolved.push(pendingAirway);
        }
        push(p, pendingAirway);
        pendingAirway = null;
        continue;
      }
      push(p, pendingAirway || 'DCT');
      pendingAirway = null;
    }

    if (fp.arr) {
      const a = lookup(fp.arr, points[points.length - 1]);
      if (a && a.kind === 'airport') push(a, 'ARR');
    }

    return { points, unresolved: [...new Set(unresolved)] };
  }

  // Projeção da aeronave sobre a rota: índice do próximo ponto e distâncias restantes
  function progress(points, pos) {
    if (points.length < 2) return null;
    let best = { d: Infinity, seg: 0, frac: 0 };
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i], b = points[i + 1];
      // aproximação plana local (suficiente para escolher o segmento)
      const kx = Math.cos(rad((a.lat + b.lat) / 2));
      const ax = a.lon * kx, ay = a.lat, bx = b.lon * kx, by = b.lat, px = pos.lon * kx, py = pos.lat;
      const vx = bx - ax, vy = by - ay;
      const L = vx * vx + vy * vy || 1e-12;
      let f = ((px - ax) * vx + (py - ay) * vy) / L;
      f = Math.max(0, Math.min(1, f));
      const d = Math.hypot(px - (ax + f * vx), py - (ay + f * vy));
      if (d < best.d) best = { d, seg: i, frac: f };
    }
    const next = best.frac >= 0.999 ? best.seg + 2 : best.seg + 1;
    const cum = [];
    let acc = 0, prevPt = pos;
    for (let i = next; i < points.length; i++) { acc += distNM(prevPt, points[i]); cum[i] = acc; prevPt = points[i]; }
    return { next: Math.min(next, points.length), distTo: cum, offTrackNM: best.d * 60 };
  }

  window.RouteDecoder = { decodeRoute, progress, distNM };
})();
