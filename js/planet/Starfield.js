/**
 * Tempestas-4 sky renderer.
 *
 * Real nearby stars: HYG v4.1, recalculated from the Tempestas-4 observer origin.
 * Exactly 57 seasonal constellation patterns are selected from the compact HIP figure data.
 * Their lines use the same Tempestas-relative star vectors as the rendered stars.
 * Connections wider than 15 degrees are omitted to prevent misleading long links.
 *
 * HYG source: https://github.com/astronexus/HYG-Database
 * HYG v4.1 licence: CC BY-SA 4.0
 */

const GALACTIC_NORTH_POLE_EQUATORIAL = [-0.8676661490, -0.1980763734, 0.4559837762];
const SKY_RADIUS = 55800;
const MAX_CONSTELLATION_SEGMENT_ANGLE = 15 * Math.PI / 180;

const SEASONAL_CONSTELLATION_CODES = Object.freeze({
  "الشتاء": ["Ori","Tau","Gem","Aur","Per","CMa","Car","Lep","Eri","Pup","Col","Mon","Cnc","Lyn","Hyi"],
  "الربيع": ["Leo","Vir","Boo","UMa","LMi","Lib","Hor","Crv","Crt","Hya","Sex","Cha","Cen","Lup"],
  "الصيف": ["Sco","Sgr","Lyr","Cyg","Aql","Her","Oph","Ser","Del","Ara","Dra","Mus","Vel","Pav"],
  "الخريف": ["Peg","And","Psc","Aqr","Cap","Cet","Tri","Cep","Lac","Ari","Gru","Tuc","Phe","PsA"]
});
const CONSTELLATION_SEASON_BY_CODE = new Map(
  Object.entries(SEASONAL_CONSTELLATION_CODES).flatMap(([season, codes]) => codes.map(code => [code, season]))
);

// HYG uses equatorial Cartesian axes: +X at RA 0h, +Y at RA 6h,
// +Z at the north celestial pole. Three.js scene uses +Y as world-up.
// Rotate (do not reflect) the equatorial frame into the scene frame.
function equatorialToScene(THREE, x, y, z) {
  return new THREE.Vector3(x, z, -y);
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
    const direction = equatorialToScene(THREE, row.x, row.y, row.z).normalize();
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
      uGalacticPole: { value: equatorialToScene(THREE, ...GALACTIC_NORTH_POLE_EQUATORIAL).normalize() }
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

function addProceduralBackgroundStars(THREE, scene, count = 5000) {
  // Lightweight, deterministic Fibonacci-sphere filler. These are explicitly
  // background stars, not catalogued or named astronomical objects.
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  let seed = 0x51a7f00d;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let i = 0; i < count; i++) {
    const y = 1 - 2 * ((i + 0.5) / count);
    const ringRadius = Math.sqrt(Math.max(0, 1 - y * y));
    const angle = i * goldenAngle;
    const x = Math.cos(angle) * ringRadius;
    const z = Math.sin(angle) * ringRadius;
    positions[i * 3] = x * SKY_RADIUS;
    positions[i * 3 + 1] = y * SKY_RADIUS;
    positions[i * 3 + 2] = z * SKY_RADIUS;

    const brightness = 0.42 + random() * 0.34;
    const tint = random();
    colors[i * 3] = brightness * (0.88 + tint * 0.12);
    colors[i * 3 + 1] = brightness * (0.91 + (1 - tint) * 0.09);
    colors[i * 3 + 2] = brightness;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const points = new THREE.Points(geometry, new THREE.PointsMaterial({
    size: 1.15,
    sizeAttenuation: false,
    vertexColors: true,
    transparent: true,
    opacity: 0.58,
    depthTest: true,
    depthWrite: false,
    toneMapped: false,
    blending: THREE.AdditiveBlending
  }));
  points.name = 'Procedural background stars · uniformly distributed full-sky filler';
  points.frustumCulled = false;
  points.renderOrder = 2;
  scene.add(points);
  return count;
}

function createConstellationLabel(THREE, name) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.font = 'bold 54px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = '#38bdf8';
  ctx.shadowBlur = 5;
  ctx.fillStyle = 'rgba(186,230,253,0.78)';
  ctx.fillText(name, 256, 64);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: texture, transparent: true, depthTest: true,
    depthWrite: false, toneMapped: false
  }));
  sprite.scale.set(760, 190, 1);
  sprite.renderOrder = 8;
  sprite.visible = false;
  return sprite;
}

function addConstellationLines(THREE, scene, records, figureData) {
  const root = new THREE.Group();
  root.name = 'Tempestas-4 · 57 seasonal constellation patterns';
  scene.add(root);

  const byHip = new Map();
  for (const row of records) {
    if (row.hip !== undefined && row.hip !== null && row.hip !== '') {
      byHip.set(String(row.hip), row);
    }
  }

  const tracked = [];
  let segmentCount = 0;
  const lineRadius = SKY_RADIUS * 0.999;
  const selectedDefinitions = (figureData.constellations || []).filter(definition => CONSTELLATION_SEASON_BY_CODE.has(definition.code));
  for (const definition of selectedDefinitions) {
    const group = new THREE.Group();
    group.name = 'Tempestas constellation · ' + definition.name + ' (' + definition.code + ') · ' + CONSTELLATION_SEASON_BY_CODE.get(definition.code);
    group.visible = false;
    root.add(group);

    const vertices = [];
    const centre = new THREE.Vector3();
    let endpointCount = 0;
    let groupSegments = 0;

    for (const pair of definition.segments || []) {
      const starA = byHip.get(String(pair[0]));
      const starB = byHip.get(String(pair[1]));
      if (!starA || !starB) continue;

      // Draw from the real star vectors measured at Tempestas-4, matching the star points.
      const startDirection = equatorialToScene(THREE, starA.x, starA.y, starA.z).normalize();
      const endDirection = equatorialToScene(THREE, starB.x, starB.y, starB.z).normalize();
      const angle = startDirection.angleTo(endDirection);
      if (!Number.isFinite(angle) || angle < 1e-7 || angle > MAX_CONSTELLATION_SEGMENT_ANGLE) continue;

      const steps = Math.max(2, Math.ceil(angle / THREE.MathUtils.degToRad(1.5)));
      for (let step = 0; step < steps; step++) {
        const p1 = startDirection.clone().lerp(endDirection, step / steps).normalize().multiplyScalar(lineRadius);
        const p2 = startDirection.clone().lerp(endDirection, (step + 1) / steps).normalize().multiplyScalar(lineRadius);
        vertices.push(p1.x, p1.y, p1.z, p2.x, p2.y, p2.z);
      }

      centre.add(startDirection).add(endDirection);
      endpointCount += 2;
      groupSegments++;
    }

    if (!groupSegments) {
      root.remove(group);
      continue;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    // Each constellation owns its material so its brightness can change independently.
    const lineMaterial = new THREE.LineDashedMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.16,
      dashSize: 125,
      gapSize: 90,
      scale: 1,
      depthTest: true,
      depthWrite: false,
      toneMapped: false
    });
    const lines = new THREE.LineSegments(geometry, lineMaterial);
    lines.computeLineDistances();
    lines.name = 'Tempestas-4 observer-view constellation · dashed';
    lines.frustumCulled = false;
    lines.renderOrder = 3;
    group.add(lines);

    centre.multiplyScalar(1 / endpointCount).normalize();
    const label = createConstellationLabel(THREE, definition.name);
    label.position.copy(centre).multiplyScalar(lineRadius * 0.985);
    group.add(label);

    tracked.push({ group, label, centre, lineMaterial, code: definition.code, name: definition.name, season: CONSTELLATION_SEASON_BY_CODE.get(definition.code) });
    segmentCount += groupSegments;
  }

  const solRow = records.find(row => row.name === 'Sol');
  let sunLabel = null;
  if (solRow) {
    const solDirection = equatorialToScene(THREE, solRow.x, solRow.y, solRow.z).normalize();
    sunLabel = createConstellationLabel(THREE, 'SUN · Sol');
    sunLabel.position.copy(solDirection).multiplyScalar(lineRadius * 0.985);
    root.add(sunLabel);
  }

  const frustum = new THREE.Frustum();
  const viewProjection = new THREE.Matrix4();
  const cameraDirection = new THREE.Vector3();

  function identifyConstellation(camera) {
    camera.updateMatrixWorld(true);
    camera.getWorldDirection(cameraDirection);
    let nearest = null;
    let nearestAngle = Infinity;
    for (const item of tracked) {
      const direction = item.centre.clone().multiplyScalar(lineRadius).sub(camera.position).normalize();
      const angle = direction.angleTo(cameraDirection);
      if (angle < nearestAngle) { nearestAngle = angle; nearest = item; }
    }
    const halfVertical = THREE.MathUtils.degToRad(camera.fov * 0.5);
    const halfHorizontal = Math.atan(Math.tan(halfVertical) * camera.aspect);
    const selectionLimit = Math.max(halfVertical, halfHorizontal) * 0.82;
    if (sunLabel) {
      const sunDirection = sunLabel.position.clone().sub(camera.position).normalize();
      const sunAngle = sunDirection.angleTo(cameraDirection);
      if (sunAngle <= selectionLimit && sunAngle < nearestAngle) {
        return { code: 'SUN', name: 'SUN · Sol', season: 'النجم المركزي', isSun: true };
      }
    }
    if (!nearest || nearestAngle > selectionLimit) return null;
    return { code: nearest.code, name: nearest.name, season: nearest.season, isSun: false };
  }

  function updateVisibility(camera, enabled = true, activeCode = '') {
    root.visible = enabled;
    if (!enabled) return;
    camera.updateMatrixWorld(true);
    camera.getWorldDirection(cameraDirection);
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(viewProjection);
    const activeItem = tracked.find(item => item.code === activeCode);
    if (sunLabel) sunLabel.visible = activeCode === 'SUN' && frustum.containsPoint(sunLabel.position);
    for (const item of tracked) {
      const isActive = item === activeItem;
      item.group.visible = isActive;
      item.lineMaterial.opacity = isActive ? 0.82 : 0;
      item.label.visible = isActive && frustum.containsPoint(item.label.position);
    }
  }

  return {
    count: tracked.length,
    segments: segmentCount,
    group: root,
    updateVisibility,
    identifyConstellation,
    missingConstellations: selectedDefinitions.filter(definition =>
      !tracked.some(item => item.code === definition.code)
    ).map(definition => definition.code)
  };
}
export async function createTempestasStarfield(THREE, scene, planetConfig) {
  addGalacticGlow(THREE, scene);


  let catalogCount = 0;
  let solIncluded = false;
  try {
    const [response, figureResponse] = await Promise.all([
      fetch('./js/planet/data/tempestas-hyg-stars.json', { cache: 'no-store' }),
      fetch('./js/planet/data/iau-constellation-stick-figures.json', { cache: 'no-store' })
    ]);
    if (!response.ok) throw new Error(`HYG catalogue request failed: ${response.status}`);
    if (!figureResponse.ok) throw new Error(`Constellation stick-figure data request failed: ${figureResponse.status}`);
    const catalog = await response.json();
    const figureData = await figureResponse.json();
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

    const observer = catalog.observer?.equatorialCartesianPC;
    if (!Array.isArray(observer) || observer.length !== 3 || !observer.every(Number.isFinite)) {
      throw new Error('Tempestas-4 observer equatorial coordinates are missing from the HYG catalogue');
    }
    if (!Array.isArray(figureData.constellations)) throw new Error('Constellation stick-figure definitions are missing');
    if (CONSTELLATION_SEASON_BY_CODE.size !== 57) throw new Error('Seasonal configuration must contain exactly 57 unique constellations');
    const selectedDefinitions = figureData.constellations.filter(definition => CONSTELLATION_SEASON_BY_CODE.has(definition.code));
    if (selectedDefinitions.length !== 57) throw new Error('Expected exactly 57 available seasonal constellation definitions; found ' + selectedDefinitions.length);
    const existingHip = new Set(records.map(row => String(row.hip || '')));
    const supplementaryStars = (figureData.supplementaryStars || [])
      .filter(star => !existingHip.has(String(star.hip)))
      .map(star => {
        const distanceFromSolPc = 1000 / star.parallaxMas;
        const ra = star.raHours * Math.PI / 12;
        const dec = star.decDegrees * Math.PI / 180;
        const xFromSol = distanceFromSolPc * Math.cos(dec) * Math.cos(ra);
        const yFromSol = distanceFromSolPc * Math.cos(dec) * Math.sin(ra);
        const zFromSol = distanceFromSolPc * Math.sin(dec);
        const x = xFromSol - observer[0];
        const y = yFromSol - observer[1];
        const z = zFromSol - observer[2];
        const distanceFromTempestasPc = Math.hypot(x, y, z);
        const absoluteMagnitude = star.earthMagnitude - 5 * Math.log10(distanceFromSolPc) + 5;
        const apparentMagnitude = absoluteMagnitude + 5 * Math.log10(distanceFromTempestasPc) - 5;
        return {
          id: 'supplemental-HIP-' + star.hip,
          x, y, z,
          magnitude: apparentMagnitude,
          colorIndex: null,
          name: star.name,
          hip: String(star.hip)
        };
      });
    records.push(...supplementaryStars);

    const seasonalFigureData = { ...figureData, constellations: selectedDefinitions };
    const constellationStats = addConstellationLines(THREE, scene, records, seasonalFigureData);
    if (constellationStats.count !== 57) {
      console.warn('Tempestas seasonal constellation patterns loaded:', constellationStats.count,
        'of 57; missing:', constellationStats.missingConstellations);
    }
    const constellationCount = constellationStats.count;

    const bins = [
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
    catalogCount = (catalog.stars || []).length + supplementaryStars.length;
    solIncluded = (catalog.specialStars || []).some(row => row[6] === 'Sol');
    const proceduralCount = addProceduralBackgroundStars(THREE, scene, 5000);
    return {
      catalogCount,
      solIncluded,
      proceduralCount,
      constellationCount,
      constellationSegments: constellationStats.segments,
      constellationGroup: constellationStats.group,
      updateConstellationVisibility: constellationStats.updateVisibility,
      identifyConstellation: constellationStats.identifyConstellation,
      source: catalog.source
    };
  } catch (error) {
    console.error('Tempestas-4 HYG sky catalogue could not be loaded:', error);
    return { catalogCount: 0, solIncluded: false, proceduralCount: 0, constellationCount: 0, constellationGroup: null, error: String(error) };
  }
}
