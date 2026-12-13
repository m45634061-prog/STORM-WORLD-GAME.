/**
 * Tempestas-4 sky renderer.
 *
 * Real nearby stars: HYG v4.1, recalculated from the Tempestas-4 observer origin.
 * Faint background: deterministic procedural stars concentrated around the
 * Galactic plane. This background is a visual approximation, not a star catalogue.
 *
 * HYG source: https://github.com/astronexus/HYG-Database
 * HYG v4.1 licence: CC BY-SA 4.0
 */

const GALACTIC_TO_EQUATORIAL = [
  [-0.0548755604,  0.4941094279, -0.8676661490],
  [-0.8734370902, -0.4448296300, -0.1980763734],
  [-0.4838350155,  0.7469822445,  0.4559837762]
];

const GALACTIC_NORTH_POLE_EQUATORIAL = [-0.8676661490, -0.1980763734, 0.4559837762];
const SKY_RADIUS = 55800;

function seededRandomFactory(seed = 0x7a31c9e5) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function gaussian(random) {
  const u = Math.max(random(), 1e-9);
  const v = random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function galacticDirectionToEquatorial(THREE, longitude, latitude) {
  const cosLat = Math.cos(latitude);
  const gx = cosLat * Math.cos(longitude);
  const gy = cosLat * Math.sin(longitude);
  const gz = Math.sin(latitude);
  return new THREE.Vector3(
    GALACTIC_TO_EQUATORIAL[0][0] * gx + GALACTIC_TO_EQUATORIAL[1][0] * gy + GALACTIC_TO_EQUATORIAL[2][0] * gz,
    GALACTIC_TO_EQUATORIAL[0][1] * gx + GALACTIC_TO_EQUATORIAL[1][1] * gy + GALACTIC_TO_EQUATORIAL[2][1] * gz,
    GALACTIC_TO_EQUATORIAL[0][2] * gx + GALACTIC_TO_EQUATORIAL[1][2] * gy + GALACTIC_TO_EQUATORIAL[2][2] * gz
  ).normalize();
}

function colorFromBV(THREE, value) {
  const stops = [
    [-0.30, 0x91b8ff],
    [-0.05, 0xc8dcff],
    [ 0.25, 0xf1f3ff],
    [ 0.65, 0xffedc8],
    [ 1.10, 0xffc18e],
    [ 1.60, 0xff9877]
  ];
  if (!Number.isFinite(value)) return new THREE.Color(0xdce6ff);
  if (value <= stops[0][0]) return new THREE.Color(stops[0][1]);
  if (value >= stops[stops.length - 1][0]) return new THREE.Color(stops[stops.length - 1][1]);
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i], b = stops[i + 1];
    if (value >= a[0] && value <= b[0]) {
      const t = (value - a[0]) / (b[0] - a[0]);
      return new THREE.Color(a[1]).lerp(new THREE.Color(b[1]), t);
    }
  }
  return new THREE.Color(0xdce6ff);
}

function addPointLayer(THREE, scene, rows, options) {
  if (!rows.length) return null;
  const positions = new Float32Array(rows.length * 3);
  const colors = new Float32Array(rows.length * 3);
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const direction = new THREE.Vector3(row.x, row.y, row.z).normalize();
    direction.multiplyScalar(SKY_RADIUS);
    positions[i * 3] = direction.x;
    positions[i * 3 + 1] = direction.y;
    positions[i * 3 + 2] = direction.z;

    const color = options.colorFor ? options.colorFor(row) : new THREE.Color(0xdce6ff);
    const intensity = options.intensityFor ? options.intensityFor(row) : 1;
    color.multiplyScalar(intensity);
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const points = new THREE.Points(geometry, new THREE.PointsMaterial({
    size: options.size,
    sizeAttenuation: false,
    vertexColors: true,
    transparent: true,
    opacity: options.opacity,
    depthWrite: false,
    toneMapped: false,
    blending: THREE.AdditiveBlending
  }));
  points.name = options.name;
  points.frustumCulled = false;
  points.renderOrder = options.renderOrder ?? 2;
  scene.add(points);
  return points;
}

function addGalacticGlow(THREE, scene) {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uGalacticPole: { value: new THREE.Vector3(...GALACTIC_NORTH_POLE_EQUATORIAL).normalize() }
    },
    vertexShader: `
      varying vec3 vDirection;
      void main() {
        vDirection = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vDirection;
      uniform vec3 uGalacticPole;
      float hash(vec3 p) {
        p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }
      float noise3(vec3 p) {
        vec3 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x),
              mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
          mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
              mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
      }
      void main() {
        vec3 d = normalize(vDirection);
        float galacticLatitude = abs(dot(d, normalize(uGalacticPole)));
        float band = 1.0 - smoothstep(0.035, 0.34, galacticLatitude);
        float clouds = 0.25 + 0.75 * noise3(d * 18.0 + vec3(2.0, 5.0, 1.0));
        float structure = 0.45 + 0.55 * noise3(d * 43.0);
        float glow = band * clouds * structure;
        vec3 color = vec3(0.20, 0.24, 0.34) * glow;
        gl_FragColor = vec4(color, glow * 0.105);
      }
    `,
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false
  });
  const shell = new THREE.Mesh(new THREE.SphereGeometry(SKY_RADIUS - 35, 96, 64), material);
  shell.name = 'Procedural Milky Way diffuse band (galactic-plane approximation)';
  shell.frustumCulled = false;
  shell.renderOrder = 0;
  scene.add(shell);
}

function createProceduralBackground(THREE, scene, count = 6000) {
  const random = seededRandomFactory();
  const rows = [];
  const palette = [0xb9d1ff, 0xe2eaff, 0xfff0d2, 0xffc69e, 0xffa58c];
  for (let i = 0; i < count; i++) {
    const nearPlane = i < Math.round(count * 0.65);
    const longitude = random() * Math.PI * 2;
    let latitude;
    if (nearPlane) {
      latitude = THREE.MathUtils.clamp(gaussian(random) * 0.115, -0.48, 0.48);
    } else {
      latitude = Math.asin(random() * 2 - 1);
    }
    const direction = galacticDirectionToEquatorial(THREE, longitude, latitude);
    const palettePick = random();
    const colorIndex = palettePick < 0.24 ? 0 : palettePick < 0.72 ? 1 : palettePick < 0.90 ? 2 : palettePick < 0.97 ? 3 : 4;
    const color = new THREE.Color(palette[colorIndex]);
    color.multiplyScalar(0.28 + random() * 0.42);
    rows.push({ x: direction.x, y: direction.y, z: direction.z, color });
  }

  const positions = new Float32Array(rows.length * 3);
  const colors = new Float32Array(rows.length * 3);
  for (let i = 0; i < rows.length; i++) {
    positions[i * 3] = rows[i].x * SKY_RADIUS;
    positions[i * 3 + 1] = rows[i].y * SKY_RADIUS;
    positions[i * 3 + 2] = rows[i].z * SKY_RADIUS;
    colors[i * 3] = rows[i].color.r;
    colors[i * 3 + 1] = rows[i].color.g;
    colors[i * 3 + 2] = rows[i].color.b;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const points = new THREE.Points(geometry, new THREE.PointsMaterial({
    size: 0.95,
    sizeAttenuation: false,
    vertexColors: true,
    transparent: true,
    opacity: 0.38,
    depthWrite: false,
    toneMapped: false,
    blending: THREE.AdditiveBlending
  }));
  points.name = '6000 procedural faint background stars (65% galactic-plane weighted)';
  points.frustumCulled = false;
  points.renderOrder = 1;
  scene.add(points);
}


/**
 * Traditional stick-figure outlines for four familiar constellations.
 * HIP identifiers are matched against the HYG records; line geometry is
 * derived from the real star directions seen by the Tempestas-4 observer.
 * These are illustrative IAU-style connection patterns, not constellation
 * boundary polygons.
 */
const CONSTELLATION_PATTERNS = [
  {
    name: 'Orion',
    hips: ['27989','25336','25930','26311','26727','27366','24436'],
    edges: [[0,1],[0,2],[1,2],[2,3],[3,4],[4,5],[5,6],[6,2]]
  },
  {
    name: 'Ursa Major',
    hips: ['54061','53910','58001','59774','62956','65378','67301'],
    edges: [[0,1],[1,2],[2,3],[3,0],[3,4],[4,5],[5,6]]
  },
  {
    name: 'Gemini',
    hips: ['36850','37826','32246','31681','30343'],
    edges: [[0,1],[0,2],[2,4],[1,3],[3,4]]
  },
  {
    name: 'Leo',
    hips: ['49669','50583','54872','57632','54879'],
    edges: [[0,1],[1,2],[2,3],[3,4],[4,0]]
  }
];

function addConstellationLines(THREE, scene, records) {
  const byHip = new Map(records.filter(row => row.hip).map(row => [String(row.hip), row]));
  let added = 0;
  for (const pattern of CONSTELLATION_PATTERNS) {
    const vertices = [];
    for (const [from, to] of pattern.edges) {
      const a = byHip.get(pattern.hips[from]);
      const b = byHip.get(pattern.hips[to]);
      if (!a || !b) continue;
      const da = new THREE.Vector3(a.x, a.y, a.z).normalize().multiplyScalar(SKY_RADIUS * 0.996);
      const db = new THREE.Vector3(b.x, b.y, b.z).normalize().multiplyScalar(SKY_RADIUS * 0.996);
      vertices.push(da.x, da.y, da.z, db.x, db.y, db.z);
    }
    if (!vertices.length) continue;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    const lines = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({
      color: 0x8eb8d8,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
      toneMapped: false
    }));
    lines.name = `Constellation · ${pattern.name} · HYG/HIP stars`;
    lines.frustumCulled = false;
    lines.renderOrder = 2;
    scene.add(lines);
    added++;
  }
  return added;
}

export async function createTempestasStarfield(THREE, scene, planetConfig) {
  addGalacticGlow(THREE, scene);
  createProceduralBackground(THREE, scene, 6000);

  let catalogCount = 0;
  let solIncluded = false;
  try {
    const response = await fetch('./js/planet/data/tempestas-hyg-stars.json', { cache: 'force-cache' });
    if (!response.ok) throw new Error(`HYG catalogue request failed: ${response.status}`);
    const catalog = await response.json();
    const expected = planetConfig?.coordinatesLY;
    const stored = catalog.observer?.galacticCartesianLY;
    if (!expected || !stored ||
        Math.abs(expected.x - stored.x) > 0.001 ||
        Math.abs(expected.y - stored.y) > 0.001 ||
        Math.abs(expected.z - stored.z) > 0.001) {
      throw new Error('HYG star data does not match the active Tempestas-4 coordinates in planet-config.js');
    }
    const records = [...(catalog.stars || []), ...(catalog.specialStars || [])].map(row => ({
      id: row[0], x: row[1], y: row[2], z: row[3],
      magnitude: row[4], colorIndex: row[5], name: row[6] || '',
      hip: row[7] || ''
    })).filter(row => [row.x, row.y, row.z, row.magnitude].every(Number.isFinite));

    const constellationCount = addConstellationLines(THREE, scene, records);\n\n    const bins = [
      { max: 1.5, size: 3.0, opacity: 0.96, name: 'HYG real stars · brightest' },
      { max: 3.5, size: 2.15, opacity: 0.88, name: 'HYG real stars · bright' },
      { max: 5.0, size: 1.55, opacity: 0.78, name: 'HYG real stars · medium' },
      { max: Infinity, size: 1.05, opacity: 0.66, name: 'HYG real stars · faint' }
    ];
    for (let binIndex = 0; binIndex < bins.length; binIndex++) {
      const bin = bins[binIndex];
      const minimumMagnitude = binIndex === 0 ? -Infinity : bins[binIndex - 1].max;
      const group = records.filter(row => row.magnitude > minimumMagnitude && row.magnitude <= bin.max);
      addPointLayer(THREE, scene, group, {
        size: bin.size,
        opacity: bin.opacity,
        name: bin.name,
        colorFor: row => colorFromBV(THREE, row.colorIndex),
        intensityFor: row => THREE.MathUtils.clamp(1.12 - Math.max(0, row.magnitude) * 0.055, 0.62, 1.12),
        renderOrder: 3
      });
    }
    catalogCount = (catalog.stars || []).length;
    solIncluded = (catalog.specialStars || []).some(row => row[6] === 'Sol');
    return { catalogCount, solIncluded, proceduralCount: 6000, constellationCount, source: catalog.source };
  } catch (error) {
    console.error('Tempestas-4 HYG sky catalogue could not be loaded:', error);
    return { catalogCount: 0, solIncluded: false, proceduralCount: 6000, constellationCount: 0, error: String(error) };
  }
}
