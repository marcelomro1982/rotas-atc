// Fonte de dados: rede IVAO (simulação). Normaliza para o formato que o app usa.
// Para trocar por tráfego real, crie outro arquivo com a mesma função fetchFlights().
(function () {
  const URL = 'https://api.ivao.aero/v2/tracker/whazzup';

  async function fetchFlights() {
    const r = await fetch(URL, { cache: 'no-store' });
    if (!r.ok) throw new Error('IVAO respondeu ' + r.status);
    const d = await r.json();
    const flights = (d.clients && d.clients.pilots || [])
      .filter((p) => p.lastTrack && typeof p.lastTrack.latitude === 'number')
      .map((p) => {
        const t = p.lastTrack, fp = p.flightPlan || {};
        return {
          id: String(p.id),
          callsign: p.callsign,
          lat: t.latitude,
          lon: t.longitude,
          alt: t.altitude,
          gs: t.groundSpeed,
          hdg: t.heading,
          squawk: t.transponder,
          onGround: t.onGround,
          state: t.state,
          dep: fp.departureId || '',
          arr: fp.arrivalId || '',
          altn: fp.alternativeId || '',
          type: (fp.aircraft && fp.aircraft.icaoCode) || fp.aircraftId || '',
          wake: (fp.aircraft && fp.aircraft.wakeTurbulence) || '',
          rules: fp.flightRules || '',
          level: fp.level || '',
          speed: fp.speed || '',
          route: fp.route || '',
          remarks: fp.remarks || '',
          eobt: fp.departureTime,
          eet: fp.eet,
        };
      });
    return { updatedAt: d.updatedAt, flights, sourceName: 'IVAO (simulação)' };
  }

  window.FlightSource = { fetchFlights, refreshMs: 15000 };
})();
