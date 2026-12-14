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
    const xIndex = Math.floor(j / 7);
    const yIndex = Math.floor(j - 7 * xIndex);
    // GLSL ns.y = (0.5/7) - 1.0; keep the simplex gradient lattice identical.
    const gx = xIndex * (2/7) - 13/14;
    const gy = yIndex * (2/7) - 13/14;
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
export function sampleTerrainHeight(direction, biome, noiseScale = 1.25, tectonic = [0,0,0], environment = {}) {
  const dLength = Math.hypot(direction.x ?? direction[0], direction.y ?? direction[1], direction.z ?? direction[2]) || 1;
  const d = [
    (direction.x ?? direction[0]) / dLength,
    (direction.y ?? direction[1]) / dLength,
    (direction.z ?? direction[2]) / dLength
  ];
  const baseLandMask = biome[0];
  const convergence = tectonic.convergence ?? tectonic[0] ?? 0;
  const divergence = tectonic.divergence ?? tectonic[1] ?? 0;
  const tectonicIslandArc = smoothstep(0.70,0.98,convergence)*(1-baseLandMask)*0.58;
  const landMask = Math.max(baseLandMask,tectonicIslandArc);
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
  const valleySignal = 1-Math.abs(noiseAt(p,3.15,[12,23,5]));
  const valleyNetwork = smoothstep(0.76,0.94,valleySignal)
    *smoothstep(45,180,inlandRelief)*smoothstep(0.48,0.78,landMask);
  const convergenceBelt = smoothstep(0.10,0.90,convergence);
  const divergenceBelt = smoothstep(0.12,0.90,divergence);
  const tectonicUplift = convergenceBelt*smoothstep(0.28,0.72,landMask)*170;
  const tectonicRift = divergenceBelt*95;
  inlandRelief = Math.max(-420,Math.min(1450,inlandRelief-basin*22-valleyNetwork*18+tectonicUplift-tectonicRift));
  const coastalSlope = smoothstep(0.18,0.82,landMask);
  const rawHeight = -24 + coastalSlope*(30+inlandRelief);
  const moon = environment.moonDirection || [1,0,0];
  const moonX = moon.x ?? moon[0] ?? 1;
  const moonY = moon.y ?? moon[1] ?? 0;
  const moonZ = moon.z ?? moon[2] ?? 0;
  const moonLength = Math.hypot(moonX,moonY,moonZ) || 1;
  const moonDot = d[0]*moonX/moonLength+d[1]*moonY/moonLength+d[2]*moonZ/moonLength;
  const tidalShape = 0.5*(3*moonDot*moonDot-1);
  const localSeaLevel = (environment.seaLevel || 0) + tidalShape*(environment.tidalAmplitude ?? 2);
  const shorelineDelta = rawHeight-localSeaLevel;
  const smoothLandRise = 0.5*(shorelineDelta+Math.sqrt(shorelineDelta*shorelineDelta+64))-4;
  return { rawHeight, localSeaLevel, surfaceHeight:localSeaLevel+smoothLandRise, landMask, underwater:rawHeight<localSeaLevel };
}

/** CPU texture sampler matching the shader's equirectangular UV mapping. */
export function createTerrainHeightSampler(geographyTexture, tectonicTexture, noiseScale = 1.25) {
  const canvas = geographyTexture?.image;
  if (!canvas?.getContext) throw new Error('Terrain height sampler needs the geography canvas.');
  const context = canvas.getContext('2d', { willReadFrequently: true });
  const geography = context.getImageData(0,0,canvas.width,canvas.height);
  // Prefer the deterministic tectonic engine directly. This avoids relying on
  // Three.js DataTexture.image internals, which vary across Three.js builds.
  const tectonicSampler = typeof tectonicTexture?.sampleDirection === 'function' ? tectonicTexture : null;
  const tectonicImage = tectonicTexture?.image ?? tectonicTexture?.source?.data;
  const tectonicData = tectonicImage?.data;
  const hasTectonicTexture = !!(tectonicData && tectonicImage?.width && tectonicImage?.height);
  const sample = (data,width,height,u,v,flipY) => {
    const x=u*width-0.5;
    const y=(flipY ? 1-v : v)*height-0.5;
    const x0=Math.floor(x), y0=Math.floor(y), tx=x-x0, ty=y-y0;
    const wrap=n=>((n%width)+width)%width;
    const clamp=(n,max)=>Math.max(0,Math.min(max-1,n));
    const read=(ix,iy,c)=>data[(clamp(iy,height)*width+wrap(ix))*4+c]/255;
    const values=[];
    for(let c=0;c<3;c++){
      const a=read(x0,y0,c)*(1-tx)+read(x0+1,y0,c)*tx;
      const b=read(x0,y0+1,c)*(1-tx)+read(x0+1,y0+1,c)*tx;
      values.push(a*(1-ty)+b*ty);
    }
    return values;
  };
  const uv = direction => {
    const x=direction.x??direction[0], y=direction.y??direction[1], z=direction.z??direction[2];
    const length=Math.hypot(x,y,z)||1, dx=x/length, dy=y/length, dz=z/length;
    return {u:Math.atan2(dz,dx)/(Math.PI*2)+0.5,v:Math.asin(Math.max(-1,Math.min(1,dy)))/Math.PI+0.5};
  };
  const getBiome = direction => { const q=uv(direction); return sample(geography.data,geography.width,geography.height,q.u,q.v,true); };
  const getTectonics = direction => {
    if (tectonicSampler) return tectonicSampler.sampleDirection(direction);
    // Older cached page builds may still pass the DataTexture rather than the engine.
    // If that texture is not CPU-readable, keep exploration running with neutral tectonic relief.
    if (!hasTectonicTexture) return [0,0,0];
    const q=uv(direction);
    return sample(tectonicData,tectonicImage.width,tectonicImage.height,q.u,q.v,false);
  };
  return {
    getBiome, getTectonics,
    getSurface(direction,environment={}) {
      return sampleTerrainHeight(direction,getBiome(direction),noiseScale,getTectonics(direction),environment);
    },
    getHeight(direction,environment={}) { return this.getSurface(direction,environment).surfaceHeight; }
  };
}
