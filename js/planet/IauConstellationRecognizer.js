/**
 * Official IAU constellation lookup for a camera direction.
 * Uses the J2000 Delporte boundary polylines already stored in the project.
 * This module does not modify or draw any stars or constellation lines.
 */
const TAU = Math.PI * 2;

function endpointKey(point) {
  const ra = ((point[0] % 24) + 24) % 24;
  return Math.round(ra * 3600) + ":" + Math.round(point[1] * 3600);
}

function makeRings(boundaries, code) {
  const chains = boundaries
    .filter(item => item.constellations.split(/\\s+/).includes(code))
    .map(item => item.points.map(point => [point[0], point[1]]));
  const used = new Set();
  const rings = [];

  for (let seed = 0; seed < chains.length; seed++) {
    if (used.has(seed)) continue;
    let ring = chains[seed].slice();
    used.add(seed);
    let guard = 0;
    while (guard++ < chains.length + 2) {
      const startKey = endpointKey(ring[0]);
      const endKey = endpointKey(ring[ring.length - 1]);
      if (startKey === endKey) break;
      let found = -1;
      let reverse = false;
      for (let i = 0; i < chains.length; i++) {
        if (used.has(i)) continue;
        const first = endpointKey(chains[i][0]);
        const last = endpointKey(chains[i][chains[i].length - 1]);
        if (endKey === first) { found = i; break; }
        if (endKey === last) { found = i; reverse = true; break; }
      }
      if (found < 0) break;
      const next = reverse ? chains[found].slice().reverse() : chains[found];
      ring = ring.concat(next.slice(1));
      used.add(found);
    }
    if (ring.length >= 4 && endpointKey(ring[0]) === endpointKey(ring[ring.length - 1])) {
      rings.push(ring);
    }
  }
  return rings;
}

function containsDirection(rings, raHours, decDegrees) {
  const ra0 = raHours * Math.PI / 12;
  const dec0 = decDegrees * Math.PI / 180;
  const centre = [
    Math.cos(dec0) * Math.cos(ra0),
    Math.cos(dec0) * Math.sin(ra0),
    Math.sin(dec0)
  ];
  const east = [-Math.sin(ra0), Math.cos(ra0), 0];
  const north = [
    -Math.sin(dec0) * Math.cos(ra0),
    -Math.sin(dec0) * Math.sin(ra0),
    Math.cos(dec0)
  ];
  for (const ring of rings) {
    const projected = [];
    let valid = true;
    for (const point of ring) {
      const ra = point[0] * Math.PI / 12;
      const dec = point[1] * Math.PI / 180;
      const v = [Math.cos(dec)*Math.cos(ra), Math.cos(dec)*Math.sin(ra), Math.sin(dec)];
      const denominator = v[0]*centre[0] + v[1]*centre[1] + v[2]*centre[2];
      if (denominator <= 1e-8) { valid = false; break; }
      projected.push([
        (v[0]*east[0] + v[1]*east[1] + v[2]*east[2]) / denominator,
        (v[0]*north[0] + v[1]*north[1] + v[2]*north[2]) / denominator
      ]);
    }
    if (!valid) continue;
    let inside = false;
    for (let i = 0, j = projected.length - 1; i < projected.length; j = i++) {
      const a = projected[i], b = projected[j];
      if ((a[1] > 0) !== (b[1] > 0) &&
          0 < (b[0] - a[0]) * (0 - a[1]) / (b[1] - a[1]) + a[0]) {
        inside = !inside;
      }
    }
    if (inside) return true;
  }
  return false;
}

export async function createIauConstellationRecognizer() {
  const response = await fetch('./js/planet/data/iau-constellation-boundaries-j2000.json', { cache: 'force-cache' });
  if (!response.ok) throw new Error('IAU constellation boundaries request failed: ' + response.status);
  const data = await response.json();
  const regions = Object.entries(data.names).map(([code, name]) => ({
    code, name, rings: makeRings(data.boundaries, code)
  })).filter(region => region.rings.length);
  return {
    epoch: data.boundaryEpoch,
    count: regions.length,
    identify(raHours, decDegrees) {
      for (const region of regions) {
        if (containsDirection(region.rings, raHours, decDegrees)) return region;
      }
      return null;
    }
  };
}
