// Georreferenciamento das cartas ENRC (L1–L9, H1–H9) pelos SÍMBOLOS vetoriais dos fixos e auxílios.
//
// Como usar (quando sair uma edição nova das cartas):
//   1. node tools/serve.js  e abra http://localhost:8080 (o app carrega o pdf.js)
//   2. No console do navegador (F12), cole o conteúdo deste arquivo e rode:
//        const out = await georefAll();  copy(JSON.stringify(out.charts))
//   3. Cole o resultado em data/charts.json.
//
// Os PDFs do DECEA têm camadas (Optional Content) com nomes como "Waypoint RNAV R", "VORDME" etc.
// Os centros dos triângulos dos fixos (4–5 pt) e das rosas dos VOR (círculo de ~45 pt) são
// casados com as coordenadas da AIP (data/navdata.json) e ajustados por um polinômio
// página(x, y) = f(lon − c0, lat − c0) de 2º ou 3º grau. Erro típico: < 1 pt (≈ 0,4 NM).
(function (root) {
  const T = (k, x, y) => (k === 1 ? [1, x, y] : k === 2 ? [1, x, y, x * x, x * y, y * y]
    : [1, x, y, x * x, x * y, y * y, x * x * x, x * x * y, x * y * y, y * y * y]);
  const evalP = (k, c, x, y) => T(k, x, y).reduce((s, t, i) => s + t * (c[i] || 0), 0);

  function fitLS(rows, deg) {
    const n = T(deg, 0, 0).length;
    const A = Array.from({ length: n }, () => Array(n + 1).fill(0));
    for (const r of rows) {
      const t = T(deg, r.x, r.y);
      for (let i = 0; i < n; i++) { A[i][n] += t[i] * r.u; for (let j = 0; j < n; j++) A[i][j] += t[i] * t[j]; }
    }
    for (let c = 0; c < n; c++) {
      let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
      [A[c], A[p]] = [A[p], A[c]];
      for (let r = 0; r < n; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let k = c; k <= n; k++) A[r][k] -= f * A[c][k]; }
    }
    return A.map((r, i) => r[n] / r[i]);
  }

  // percorre o PDF e devolve as caixas de cada sub-caminho, por camada
  async function extract(file) {
    const d = await pdfjsLib.getDocument(file).promise;
    const groups = (await d.getOptionalContentConfig()).getGroups() || {};
    const name = {}; for (const [id, g] of Object.entries(groups)) name[id] = String(g.name).trim();
    const pg = await d.getPage(1); const vp = pg.getViewport({ scale: 1 });
    const ol = await pg.getOperatorList(); const O = pdfjsLib.OPS;
    const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
    const ap = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
    let ctm = vp.transform.slice(); const st = [], mc = [], out = {};
    for (let i = 0; i < ol.fnArray.length; i++) {
      const f = ol.fnArray[i], a = ol.argsArray[i];
      if (f === O.save) st.push(ctm); else if (f === O.restore) ctm = st.pop() || ctm;
      else if (f === O.transform) ctm = mul(ctm, a);
      else if (f === O.beginMarkedContentProps) mc.push(a[0] === 'OC' && a[1] && a[1].id ? name[a[1].id] : null);
      else if (f === O.beginMarkedContent) mc.push(null);
      else if (f === O.endMarkedContent) mc.pop();
      else if (f === O.constructPath) {
        const layer = [...mc].reverse().find((x) => x); if (!layer) continue;
        const subs = []; let cur = null, k = 0;
        for (const op of a[0]) {
          if (op === O.rectangle) { const x = a[1][k], y = a[1][k + 1]; subs.push([ap(ctm, x, y), ap(ctm, x + a[1][k + 2], y + a[1][k + 3])]); cur = null; k += 4; continue; }
          const n = op === O.moveTo || op === O.lineTo ? 2 : op === O.curveTo ? 6 : (op === O.curveTo2 || op === O.curveTo3) ? 4 : 0;
          if (op === O.moveTo) { cur = []; subs.push(cur); }
          if (n) { if (!cur) { cur = []; subs.push(cur); } for (let q = 0; q < n; q += 2) cur.push(ap(ctm, a[1][k + q], a[1][k + q + 1])); }
          k += n;
        }
        for (const s of subs) {
          if (!s.length) continue;
          const xs = s.map((p) => p[0]), ys = s.map((p) => p[1]);
          (out[layer] = out[layer] || []).push([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]);
        }
      }
    }
    return out;
  }

  // símbolos: triângulos de fixo (3,5–7 pt) e círculo da rosa dos VOR (40–50 pt)
  function symbols(out) {
    const fam = { fix: [], nav: [] };
    for (const [L, arr] of Object.entries(out)) {
      const f = /^Waypoin/i.test(L) ? 'fix' : /^(VOR|VORDME|NDB|DME)$/.test(L) ? 'nav' : null;
      if (!f) continue;
      for (const b of arr) {
        const w = b[2] - b[0], h = b[3] - b[1], s = Math.max(w, h);
        if (f === 'fix' ? (s < 3.5 || s > 7) : (s < 40 || s > 50 || Math.abs(w - h) > 2)) continue;
        fam[f].push([(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]);
      }
    }
    const med = (a) => { a = [...a].sort((x, y) => x - y); return a[a.length >> 1]; };
    const res = {};
    for (const [f, pts] of Object.entries(fam)) {
      const cl = [];
      for (const p of pts) {
        const c = cl.find((c) => Math.hypot(c.x - p[0], c.y - p[1]) < 3);
        if (c) { c.xs.push(p[0]); c.ys.push(p[1]); } else cl.push({ x: p[0], y: p[1], xs: [p[0]], ys: [p[1]] });
      }
      res[f] = cl.map((c) => ({ x: med(c.xs), y: med(c.ys) }));
    }
    return res;
  }

  // m: entrada atual de charts.json (usada como chute inicial); nav: navdata.json
  async function georef(m, nav, useShift) {
    const S = symbols(await extract(m.file));
    const fr = m.frame, inF = (P) => P[0] > fr[0] && P[0] < fr[2] && P[1] > fr[1] && P[1] < fr[3];
    const pts = [];
    for (const [n, a] of Object.entries(nav.fixes)) for (const v of a) pts.push({ n, lat: v[0], lon: v[1], f: 'fix' });
    for (const [n, a] of Object.entries(nav.navaids)) for (const v of a) pts.push({ n, lat: v[0], lon: v[1], f: 'nav' });
    const c0 = m.c0;
    let model = { deg: m.fx.length === 10 ? 3 : 2, fx: m.fx.slice(), fy: m.fy.slice() };
    const pred = (p) => [evalP(model.deg, model.fx, p.lon - c0[0], p.lat - c0[1]), evalP(model.deg, model.fy, p.lon - c0[0], p.lat - c0[1])];
    if (useShift) { // deslocamento global por votação
      const votes = new Map();
      for (const p of pts) {
        const P = pred(p); if (!inF(P)) continue;
        for (const s of S[p.f]) {
          const dx = s.x - P[0], dy = s.y - P[1]; if (Math.abs(dx) > 120 || Math.abs(dy) > 120) continue;
          const k = Math.round(dx / 3) + ',' + Math.round(dy / 3); votes.set(k, (votes.get(k) || 0) + 1);
        }
      }
      let bk = [0, 0], bv = 0;
      for (const [k, v] of votes) {
        const [a, b] = k.split(',').map(Number); let s = v;
        for (const [da, db] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) s += 0.5 * (votes.get((a + da) + ',' + (b + db)) || 0);
        if (s > bv) { bv = s; bk = [a * 3, b * 3]; }
      }
      model.fx[0] += bk[0]; model.fy[0] += bk[1];
    }
    let matches = [];
    for (const [tol, dg, ratio] of [[30, 1, 1.5], [20, 1, 1.6], [14, 2, 1.8], [9, 2, 1.8], [6, 0, 1.8], [5, 0, 1.8], [5, 0, 1.8]]) {
      const mt = [];
      for (const p of pts) {
        const P = pred(p); if (!inF(P)) continue;
        let best = null, bd = tol, second = 1e9;
        for (const s of S[p.f]) { const d = Math.hypot(s.x - P[0], s.y - P[1]); if (d < bd) { second = bd; bd = d; best = s; } else if (d < second) second = d; }
        if (best && second > bd * ratio) mt.push({ p, s: best });
      }
      const deg = dg || (mt.length >= 70 ? 3 : 2);
      if (mt.length < T(deg, 0, 0).length + 4) break;
      matches = mt;
      const rows = mt.map((o) => ({ x: o.p.lon - c0[0], y: o.p.lat - c0[1] }));
      const fx = fitLS(rows.map((r, i) => ({ ...r, u: mt[i].s.x })), deg);
      const fy = fitLS(rows.map((r, i) => ({ ...r, u: mt[i].s.y })), deg);
      if (deg === 1) { fx.push(0, 0, 0); fy.push(0, 0, 0); }
      model = { deg: deg === 1 ? 2 : deg, fx, fy };
    }
    const res = matches.map((o) => { const P = pred(o.p); return Math.hypot(P[0] - o.s.x, P[1] - o.s.y); }).sort((a, b) => a - b);
    const cells = new Set(matches.map((o) => Math.min(3, Math.floor((o.s.x - fr[0]) / (fr[2] - fr[0]) * 4)) + ',' + Math.min(3, Math.floor((o.s.y - fr[1]) / (fr[3] - fr[1]) * 4))));
    return { n: matches.length, med: res[res.length >> 1] || 0, p90: res[Math.floor(res.length * 0.9)] || 0, cells: cells.size, model, matches };
  }

  async function georefAll(ids) {
    const charts = await (await fetch('data/charts.json')).json();
    const nav = await (await fetch('data/navdata.json')).json();
    const report = [];
    for (const m of charts) {
      if (ids && !ids.includes(m.id)) continue;
      const a = await georef(m, nav, false), b = await georef(m, nav, true);
      const g = b.n > a.n ? b : a;
      report.push({ id: m.id, n: g.n, med: +g.med.toFixed(2), p90: +g.p90.toFixed(2), deg: g.model.deg, cells: g.cells });
      if (g.n >= 12 && g.med < 1.5) {
        const r6 = (v) => +v.toPrecision(10);
        m.fx = g.model.fx.map(r6); m.fy = g.model.fy.map(r6);
        m.ctrl = g.n; m.medErr = +g.med.toFixed(2); m.method = 'symbols';
      }
    }
    return { charts, report };
  }

  Object.assign(root, { georefAll, georefChart: georef, extractChart: extract, chartSymbols: symbols, evalChartPoly: evalP });
})(typeof window !== 'undefined' ? window : globalThis);
