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

const GALACTIC_NORTH_POLE_EQUATORIAL = [-0.8676661490, -0.1980763734, 0.4559837762];
const SKY_RADIUS = 55800;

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

function createConstellationLabel(THREE, name) {
  const canvas = document.createElement('canvas'); canvas.width = 384; canvas.height = 96;
  const ctx = canvas.getContext('2d'); ctx.font = 'bold 42px Arial, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.shadowColor = '#d8e8ff';
  ctx.shadowBlur = 8; ctx.fillStyle = '#ffffff'; ctx.fillText(name, 192, 48);
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({map:texture,transparent:true,depthTest:true,depthWrite:false,toneMapped:false}));
  sprite.scale.set(560, 140, 1); sprite.renderOrder = 8; sprite.visible = false; return sprite;
}

/** IAU boundaries form a directional reference grid; real stars are independently projected from Tempestas-4. */
function addConstellationBoundaries(THREE, scene, data) {
  const root = new THREE.Group(); root.name = 'IAU Constellation Boundaries · J2000 reference grid'; scene.add(root);
  const lineRadius = SKY_RADIUS * 0.996, vertices = [], centres = new Map(); let segmentCount = 0;
  for (const border of data.boundaries || []) {
    const pair = String(border.constellations || '').trim().split(' ');
    const directions = (border.points || []).map(([raHours, decDegrees]) => {
      const ra = raHours * Math.PI / 12, dec = THREE.MathUtils.degToRad(decDegrees);
      return new THREE.Vector3(Math.cos(dec)*Math.cos(ra), Math.cos(dec)*Math.sin(ra), Math.sin(dec));
    });
    for(let i=0;i<directions.length-1;i++){
      const a=directions[i].clone().multiplyScalar(lineRadius), b=directions[i+1].clone().multiplyScalar(lineRadius);
      vertices.push(a.x,a.y,a.z,b.x,b.y,b.z); segmentCount++;
    }
    for(const abbr of pair){ if(!centres.has(abbr)) centres.set(abbr,new THREE.Vector3()); const sum=centres.get(abbr); for(const d of directions) sum.add(d); }
  }
  if(vertices.length){
    const geometry=new THREE.BufferGeometry(); geometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
    const lines=new THREE.LineSegments(geometry,new THREE.LineBasicMaterial({color:0x70a9d8,transparent:true,opacity:0.22,depthTest:true,depthWrite:false,toneMapped:false}));
    lines.name='Official IAU constellation region boundaries'; lines.frustumCulled=false; lines.renderOrder=3; root.add(lines);
  }
  const tracked=[];
  for(const [abbr,sum] of centres){ const name=data.names?.[abbr]; if(!name||sum.lengthSq()<1e-10) continue;
    const direction=sum.normalize(), label=createConstellationLabel(THREE,name);
    label.position.copy(direction.multiplyScalar(lineRadius*0.985)); root.add(label); tracked.push({label,position:label.position.clone()});
  }
  const frustum=new THREE.Frustum(), viewProjection=new THREE.Matrix4();
  function updateVisibility(camera){ camera.updateMatrixWorld(true); camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    viewProjection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse); frustum.setFromProjectionMatrix(viewProjection);
    for(const item of tracked) item.label.visible=frustum.containsPoint(item.position);
  }
  return {count:tracked.length,segments:segmentCount,group:root,updateVisibility};
}
export async function createTempestasStarfield(THREE, scene, planetConfig) {
  addGalacticGlow(THREE, scene);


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

    const boundaryResponse = await fetch('./js/planet/data/iau-constellation-boundaries-j2000.json', { cache: 'force-cache' });
    if (!boundaryResponse.ok) throw new Error(`IAU boundary data request failed: ${boundaryResponse.status}`);
    const boundaryData = await boundaryResponse.json();
    const constellationStats = addConstellationBoundaries(THREE, scene, boundaryData);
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
    catalogCount = (catalog.stars || []).length;
    solIncluded = (catalog.specialStars || []).some(row => row[6] === 'Sol');
    return { catalogCount, solIncluded, proceduralCount: 0, constellationCount, constellationSegments: constellationStats.segments, constellationGroup: constellationStats.group, updateConstellationVisibility: constellationStats.updateVisibility, source: catalog.source };
  } catch (error) {
    console.error('Tempestas-4 HYG sky catalogue could not be loaded:', error);
    return { catalogCount: 0, solIncluded: false, proceduralCount: 0, constellationCount: 0, constellationGroup: null, error: String(error) };
  }
}
