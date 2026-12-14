const mod289 = value => value - Math.floor(value / 289) * 289;
const permute = value => mod289(((value * 34) + 1) * value);
const smoothstep = (a, b, value) => {
  const t = Math.max(0, Math.min(1, (value - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** CPU twin of the simplex noise used by HybridTerrainShader.js. */
export function simplexNoise3(point) {
  const skew = (point[0] + point[1] + point[2]) / 3;
  let ix = Math.floor(point[0] + skew);
  let iy = Math.floor(point[1] + skew);
  let iz = Math.floor(point[2] + skew);
  const unskew = (ix + iy + iz) / 6;
  const x0 = [point[0] - ix + unskew, point[1] - iy + unskew, point[2] - iz + unskew];

  const g = [x0[0] >= x0[1] ? 1 : 0, x0[1] >= x0[2] ? 1 : 0, x0[2] >= x0[0] ? 1 : 0];
  const l = [1 - g[0], 1 - g[1], 1 - g[2]];
  const i1 = [Math.min(g[0], l[2]), Math.min(g[1], l[0]), Math.min(g[2], l[1])];
  const i2 = [Math.max(g[0], l[2]), Math.max(g[1], l[0]), Math.max(g[2], l[1])];
  const x1 = [x0[0] - i1[0] + 1/6, x0[1] - i1[1] + 1/6, x0[2] - i1[2] + 1/6];
  const x2 = [x0[0] - i2[0] + 1/3, x0[1] - i2[1] + 1/3, x0[2] - i2[2] + 1/3];
  const x3 = [x0[0] - 0.5, x0[1] - 0.5, x0[2] - 0.5];

  ix = mod289(ix); iy = mod289(iy); iz = mod289(iz);
  const cx = [0, i1[0], i2[0], 1];
  const cy = [0, i1[1], i2[1], 1];
  const cz = [0, i1[2], i2[2], 1];
  const gradients = [];
  for (let k = 0; k < 4; k++) {
    const p = permute(permute(permute(iz + cz[k]) + iy + cy[k]) + ix + cx[k]);
    const j = p - 49 * Math.floor(p / 196);
    const xIndex = Math.floor(j / 14);
    const yIndex = Math.floor(j - 7 * xIndex);
    const gx = xIndex * (2/7) + 1/7;
    const gy = yIndex * (2/7) + 1/7;
    const h = 1 - Math.abs(gx) - Math.abs(gy);
    const sx = (Math.floor(gx) * 2 + 1) * (h <= 0 ? -1 : 0);
    const sy = (Math.floor(gy) * 2 + 1) * (h <= 0 ? -1 : 0);
    const px = gx + sx;
    const py = gy + sy;
    const inv = 1.79284291400159 - 0.85373472095314 * (px*px + py*py + h*h);
    gradients.push([px * inv, py * inv, h * inv]);
  }

  const corners = [x0, x1, x2, x3];
  let result = 0;
  for (let k = 0; k < 4; k++) {
    const m = Math.max(0.6 - dot3(corners[k], corners[k]), 0);
    const m2 = m * m;
    result += m2 * m2 * dot3(gradients[k], corners[k]);
  }
  return 42 * result;
}

function terrainFbm(point) {
  let value = 0;
  let amplitude = 0.58;
  let frequency = 1;
  for (let octave = 0; octave < 4; octave++) {
    const n = simplexNoise3([point[0]*frequency, point[1]*frequency, point[2]*frequency]);
    if (octave < 2) value += n * amplitude;
    else {
      const ridge = 1 - Math.abs(n);
      value += (ridge * ridge - 0.30) * amplitude * 0.55;
    }
    frequency *= 2;
    amplitude *= 0.5;
  }
  return value;
}

const noiseAt = (d, scale, offset = [0,0,0]) => simplexNoise3([
  d[0] * scale + offset[0],
  d[1] * scale + offset[1],
  d[2] * scale + offset[2]
]);

/** Match the terrain vertex shader's displacement closely enough for surface placement/collision. */
export function sampleTerrainHeight(direction, biome, noiseScale = 1.25) {
  const dLength = Math.hypot(direction.x ?? direction[0], direction.y ?? direction[1], direction.z ?? direction[2]) || 1;
  const d = [
    (direction.x ?? direction[0]) / dLength,
    (direction.y ?? direction[1]) / dLength,
    (direction.z ?? direction[2]) / dLength
  ];
  const landMask = biome[0];
  const plateauBiome = biome[2];

  // Keep this CPU calculation in lockstep with HybridTerrainShader.js.
  const warp = [
    noiseAt(d, 2.1, [4,1,7]),
    noiseAt(d, 2.4, [9,5,2]),
    noiseAt(d, 1.8, [3,8,6])
  ];
  const warped = [d[0]+warp[0]*0.052, d[1]+warp[1]*0.052, d[2]+warp[2]*0.052];
  const wl = Math.hypot(...warped) || 1;
  const p = warped.map(v => v / wl);
  const macro = terrainFbm(p.map(v => v * noiseScale));

  let fineDetail = 0;
  let detailAmplitude = 1;
  let detailFrequency = 2.5;
  for (let octave = 0; octave < 4; octave++) {
    fineDetail += noiseAt(p, noiseScale * detailFrequency) * detailAmplitude;
    detailFrequency *= 2;
    detailAmplitude *= 0.5;
  }

  const ridgeA = Math.pow(1 - Math.abs(noiseAt(p, noiseScale * 2.4)), 2.0);
  const ridgeB = Math.pow(1 - Math.abs(noiseAt(p, noiseScale * 4.6, [11,4,7])), 2.15);
  const ridgeC = Math.pow(1 - Math.abs(noiseAt(p, noiseScale * 7.0, [3,17,5])), 2.3);
  const continental = smoothstep(-0.18, 0.48, macro);
  const mountainBelts = smoothstep(0.16, 0.46, ridgeA + macro * 0.30);

  const ridgeRelief = ridgeA*24 + ridgeB*6 + ridgeC;
  let inlandRelief = continental*28 + mountainBelts*48 + ridgeRelief + fineDetail*0.35;

  const plateauField = noiseAt(p, 1.35, [21,8,14]);
  const plateauTop = 105 + plateauField*22 + noiseAt(p, 2.0, [5,19,2])*7;
  const plateauWeight = smoothstep(0.30, 0.76, plateauBiome)*0.82;
  inlandRelief += (Math.max(inlandRelief, plateauTop) - inlandRelief) * plateauWeight;

  const basinField = noiseAt(p, 2.15, [18,6,11]);
  const basin = smoothstep(0.50,0.78,basinField) * (1-smoothstep(0.76,0.94,plateauBiome));
  inlandRelief = Math.max(-22, Math.min(180, inlandRelief - basin*22));

  const coastalSlope = smoothstep(0.24,0.76,landMask);
  return -24 + coastalSlope*(30 + inlandRelief);
}

/** Cache the geography pixels once; sampling adds no per-frame canvas readback. */
export function createTerrainHeightSampler(geographyTexture, noiseScale = 1.25) {
  const canvas = geographyTexture?.image;
  if (!canvas?.getContext) throw new Error('Terrain height sampler needs the geography canvas.');
  const context = canvas.getContext('2d', { willReadFrequently: true });
  const pixels = context.getImageData(0,0,canvas.width,canvas.height).data;
  const width = canvas.width, height = canvas.height;
  const getBiome = direction => {
    const xDir = direction.x ?? direction[0];
    const yDir = direction.y ?? direction[1];
    const zDir = direction.z ?? direction[2];
    const lon = Math.atan2(zDir,xDir);
    const lat = Math.asin(Math.max(-1,Math.min(1,yDir)));
    const x = Math.max(0,Math.min(width-1,Math.floor((lon/(Math.PI*2)+0.5)*width)));
    const y = Math.max(0,Math.min(height-1,Math.floor((0.5-lat/Math.PI)*height)));
    const i = (y*width+x)*4;
    return [pixels[i]/255,pixels[i+1]/255,pixels[i+2]/255];
  };
  return {
    getBiome,
    getHeight(direction) {
      return sampleTerrainHeight(direction,getBiome(direction),noiseScale);
    }
  };
}
