// Camada Leaflet que desenha as cartas ENRC (PDF do DECEA) georreferenciadas como fundo do mapa.
// O georreferenciamento (data/charts.json, gerado por tools/georef-charts.js) foi ajustado pelos símbolos
// vetoriais dos fixos e VOR de cada carta: página(x, y) = polinômio de 2º/3º grau em (lon, lat). Cada tile do mapa é desenhado com uma transformação
// afim local (em sub-células), suficiente para a curvatura da projeção da carta.
// Cada carta é renderizada UMA vez (página inteira) e reaproveitada em todos os zooms.
(function () {
  const touch = matchMedia('(pointer: coarse)').matches;
  const SCALE = touch ? 1.2 : 2;   // px por ponto do PDF (celular tem limite de tamanho de canvas)
  const KEEP = touch ? 1 : 3;      // cartas mantidas em memória
  const cache = new Map();         // id -> promise do canvas

  // polinômio de 2º grau (6 coeficientes) ou 3º grau (10 coeficientes)
  function poly(c, k, lon, lat) {
    const x = lon - c[0], y = lat - c[1];
    let v = k[0] + k[1] * x + k[2] * y + k[3] * x * x + k[4] * x * y + k[5] * y * y;
    if (k.length >= 10) v += k[6] * x * x * x + k[7] * x * x * y + k[8] * x * y * y + k[9] * y * y * y;
    return v;
  }
  const pageOf = (m, lat, lon) => [poly(m.c0, m.fx, lon, lat), poly(m.c0, m.fy, lon, lat)];

  function render(m) {
    if (cache.has(m.id)) { const p = cache.get(m.id); cache.delete(m.id); cache.set(m.id, p); return p; }
    const p = pdfjsLib.getDocument(m.file).promise
      .then((doc) => doc.getPage(1))
      .then((pg) => {
        const c = document.createElement('canvas');
        c.width = Math.ceil(m.w * SCALE); c.height = Math.ceil(m.h * SCALE);
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
        return pg.render({ canvasContext: ctx, viewport: pg.getViewport({ scale: SCALE }) }).promise
          .then(() => { pg.cleanup(); return c; });
      });
    p.catch(() => cache.delete(m.id));
    cache.set(m.id, p);
    while (cache.size > KEEP) cache.delete(cache.keys().next().value);
    return p;
  }

  L.ChartLayer = L.GridLayer.extend({
    options: { tileSize: 256, updateWhenZooming: false, keepBuffer: 1 },
    initialize(metas, options) {
      L.setOptions(this, options);
      this.metas = metas;
      this.onStatus = options.onStatus || (() => {});
      this.pending = 0;
    },
    setCharts(metas) { this.metas = metas; this.redraw(); },

    createTile(coords, done) {
      const tile = document.createElement('canvas');
      tile.width = tile.height = 256;
      const map = this._map, z = coords.z;
      const ll = (px, py) => map.unproject([coords.x * 256 + px, coords.y * 256 + py], z);
      const tb = L.latLngBounds(ll(256, 256), ll(0, 0));
      const hits = this.metas.filter((m) => {
        const b = m.bounds; // [latMin, lonMin, latMax, lonMax]
        return tb.intersects(L.latLngBounds([b[0], b[1]], [b[2], b[3]]));
      });
      if (!hits.length) { setTimeout(() => done(null, tile), 0); return tile; }

      this.pending++; this.onStatus(this.pending);
      const ctx = tile.getContext('2d');
      const N = z < 7 ? 4 : 2; // sub-células por lado
      Promise.all(hits.map((m) => render(m).then((img) => ({ m, img })))).then((list) => {
        for (const { m, img } of list) {
          const fr = m.frame;
          for (let sy = 0; sy < N; sy++) for (let sx = 0; sx < N; sx++) {
            const s = 256 / N, tx = sx * s, ty = sy * s;
            const p0 = ll(tx, ty), p1 = ll(tx + s, ty), p2 = ll(tx, ty + s);
            const P0 = pageOf(m, p0.lat, p0.lng), P1 = pageOf(m, p1.lat, p1.lng), P2 = pageOf(m, p2.lat, p2.lng);
            // matriz tile -> página; a inversa leva a página para o tile
            const inv = new DOMMatrix([(P1[0] - P0[0]) / s, (P1[1] - P0[1]) / s, (P2[0] - P0[0]) / s, (P2[1] - P0[1]) / s, P0[0], P0[1]])
              .multiply(new DOMMatrix([1, 0, 0, 1, -tx, -ty])).inverse();
            ctx.save();
            ctx.beginPath(); ctx.rect(tx, ty, s, s); ctx.clip();                // sub-célula
            ctx.setTransform(inv.a, inv.b, inv.c, inv.d, inv.e, inv.f);         // página -> tile
            ctx.beginPath(); ctx.rect(fr[0], fr[1], fr[2] - fr[0], fr[3] - fr[1]); ctx.clip(); // moldura
            ctx.drawImage(img, 0, 0, m.w, m.h);
            ctx.restore();
          }
        }
        done(null, tile);
      }).catch((e) => done(e, tile)).finally(() => { this.pending--; this.onStatus(this.pending); });
      return tile;
    },
  });
})();
