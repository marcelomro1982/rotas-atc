// Cálculos de navegação: distância (NM) e rumo inicial pelo círculo máximo, conversão para magnético.
(function (root) {
  const R_NM = 3440.065;
  const rad = (d) => (d * Math.PI) / 180;
  const deg = (r) => (r * 180) / Math.PI;
  const norm = (x) => ((x % 360) + 360) % 360;

  function distNM(a, b) {
    const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
    return 2 * R_NM * Math.asin(Math.sqrt(h));
  }

  // rumo verdadeiro inicial de a para b
  function trueBearing(a, b) {
    const f1 = rad(a.lat), f2 = rad(b.lat), dl = rad(b.lon - a.lon);
    const y = Math.sin(dl) * Math.cos(f2);
    const x = Math.cos(f1) * Math.sin(f2) - Math.sin(f1) * Math.cos(f2) * Math.cos(dl);
    return norm(deg(Math.atan2(y, x)));
  }

  // declinação leste positiva (16° W = -16): MAG = VERD - declinação
  const toMag = (trueDeg, decl) => norm(trueDeg - decl);

  // ponto a partir de radial verdadeira e distância
  function destination(a, trueDeg, nm) {
    const d = nm / R_NM, t = rad(trueDeg), f1 = rad(a.lat), l1 = rad(a.lon);
    const f2 = Math.asin(Math.sin(f1) * Math.cos(d) + Math.cos(f1) * Math.sin(d) * Math.cos(t));
    const l2 = l1 + Math.atan2(Math.sin(t) * Math.sin(d) * Math.cos(f1), Math.cos(d) - Math.sin(f1) * Math.sin(f2));
    return { lat: deg(f2), lon: ((deg(l2) + 540) % 360) - 180 };
  }

  // 360 em vez de 000, como em radial/rumo aeronáutico
  const fmt3 = (x) => { const v = Math.round(norm(x)); return String(v === 0 ? 360 : v).padStart(3, '0'); };

  // coordenada no formato da AIP: 294235S 0534246W
  function fmtDMS(v, isLat) {
    const h = isLat ? (v < 0 ? 'S' : 'N') : (v < 0 ? 'W' : 'E');
    let a = Math.abs(v), d = Math.floor(a), m = Math.floor((a - d) * 60), s = Math.round(((a - d) * 60 - m) * 60);
    if (s === 60) { s = 0; m++; } if (m === 60) { m = 0; d++; }
    return String(d).padStart(isLat ? 2 : 3, '0') + String(m).padStart(2, '0') + String(s).padStart(2, '0') + h;
  }

  root.Geo = { distNM, trueBearing, toMag, destination, fmt3, fmtDMS, norm };
})(typeof window !== 'undefined' ? window : globalThis);
