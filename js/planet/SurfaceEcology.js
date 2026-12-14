import * as THREE from 'three';
import { createTerrainHeightSampler } from './TerrainHeightSampler.js';

/**
 * Lightweight surface-life layer for Tempestas-4.
 * All vegetation, fruit, crystals and ocean gas bubbles use InstancedMesh.
 * The layer is disabled at orbital distance and becomes visible near the surface.
 */
export function createSurfaceEcology(THREERef, planetGroup, radius, geographyTexture, tectonics = null) {
  const canvas = geographyTexture?.image;
  if (!canvas || !canvas.getContext) {
    console.warn('Tempestas-4 ecology: geography canvas unavailable; surface life skipped.');
    return { update() {}, dispose() {} };
  }

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  const width = canvas.width;
  const height = canvas.height;
  const dummy = new THREERef.Object3D();
  const up = new THREERef.Vector3(0, 1, 0);
  const tempNormal = new THREERef.Vector3();
  const terrainSampler = createTerrainHeightSampler(geographyTexture, tectonics, 1.25);
  let seed = 741903;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const sampleBiome = (lon, lat) => {
    const x = Math.max(0, Math.min(width - 1, Math.floor((lon / (Math.PI * 2) + 0.5) * width)));
    const y = Math.max(0, Math.min(height - 1, Math.floor((0.5 - lat / Math.PI) * height)));
    const index = (y * width + x) * 4;
    return [pixels[index] / 255, pixels[index + 1] / 255, pixels[index + 2] / 255];
  };

  const surfacePoint = (lon, lat, altitude) => new THREERef.Vector3(
    Math.cos(lat) * Math.cos(lon),
    Math.sin(lat),
    Math.cos(lat) * Math.sin(lon)
  ).multiplyScalar(radius + altitude);

  const makeBladeGeometry = () => {
    const geometry = new THREERef.BufferGeometry();
    const positions = new Float32Array([
      -0.42,0,0, 0,1.0,0, 0.05,0,0,
      -0.05,0,0, 0.12,0.82,0.08, 0.35,0,0,
      -0.22,0,0.05, -0.18,0.68,-0.10, 0.18,0,0.05
    ]);
    geometry.setAttribute('position', new THREERef.Float32BufferAttribute(positions, 3));
    geometry.computeVertexNormals();
    return geometry;
  };

  const makeWindMaterial = () => {
    const material = new THREERef.MeshStandardMaterial({
      color: 0x315f52, roughness: 0.88, side: THREERef.DoubleSide
    });
    material.onBeforeCompile = shader => {
      shader.uniforms.uEcologyTime = { value: 0 };
      shader.uniforms.uWindStrength = { value: 0.35 };
      material.userData.ecologyShader = shader;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <common>',
        '#include <common>\nuniform float uEcologyTime;\nuniform float uWindStrength;'
      );
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n#ifdef USE_INSTANCING\nfloat windPhase = uEcologyTime * (1.7 + uWindStrength * 1.8) + instanceMatrix[3].x * 0.0015 + position.y * 2.0;\ntransformed.x += sin(windPhase) * position.y * (0.045 + uWindStrength * 0.12);\ntransformed.z += cos(windPhase * 0.73) * position.y * uWindStrength * 0.035;\n#endif'
      );
    };
    return material;
  };

  const grassMaterial = makeWindMaterial();
  const grassGeometry = makeBladeGeometry();
  const grass = new THREERef.InstancedMesh(grassGeometry, grassMaterial, 9000);
  grass.name = 'Tempestas-4 Instanced Alien Flora';
  grass.instanceMatrix.setUsage(THREERef.DynamicDrawUsage);

  const fruitGeometry = new THREERef.IcosahedronGeometry(1, 2);
  const fruitMaterial = new THREERef.MeshStandardMaterial({
    color: 0x48205f, roughness: 0.34, metalness: 0.04,
    emissive: 0xb000ff, emissiveIntensity: 1.65
  });
  const fruits = new THREERef.InstancedMesh(fruitGeometry, fruitMaterial, 88);
  fruits.name = 'Bioluminescent Tuber-Melon';

  const crystalGeometry = new THREERef.OctahedronGeometry(1, 0);
  const crystalMaterial = new THREERef.MeshStandardMaterial({
    color: 0x8edfff, roughness: 0.2, metalness: 0.58,
    emissive: 0x1689d8, emissiveIntensity: 1.35
  });
  const crystals = new THREERef.InstancedMesh(crystalGeometry, crystalMaterial, 110);
  crystals.name = 'Rare Resonance Crystals';

  const bubbleGeometry = new THREERef.SphereGeometry(1, 7, 6);
  const bubbleMaterial = new THREERef.MeshBasicMaterial({
    color: 0x78d9e8, transparent: true, opacity: 0.32,
    depthWrite: false, blending: THREERef.AdditiveBlending
  });
  const bubbles = new THREERef.InstancedMesh(bubbleGeometry, bubbleMaterial, 180);
  bubbles.name = 'Acidic Ocean Gas Bubbles';
  const bubbleDirections = [];
  const bubblePhases = [];

  // Additional native lifeforms: umbrella fungi and radiant ground flowers.
  const fungusStemGeometry = new THREERef.CylinderGeometry(2.2, 3.2, 34, 6);
  const fungusStemMaterial = new THREERef.MeshStandardMaterial({
    color: 0x8b6a9f, roughness: 0.72, emissive: 0x241033, emissiveIntensity: 0.35
  });
  const fungusStems = new THREERef.InstancedMesh(fungusStemGeometry, fungusStemMaterial, 150);
  fungusStems.name = 'Tempestas-4 Violet Spore Fungus Stems';
  const fungusCapGeometry = new THREERef.SphereGeometry(1, 10, 7);
  const fungusCapMaterial = new THREERef.MeshStandardMaterial({
    color: 0x9b4dc2, roughness: 0.42, emissive: 0x4d0d70, emissiveIntensity: 1.1
  });
  const fungusCaps = new THREERef.InstancedMesh(fungusCapGeometry, fungusCapMaterial, 150);
  fungusCaps.name = 'Tempestas-4 Violet Spore Fungus Caps';
  const flowerGeometry = new THREERef.DodecahedronGeometry(1, 0);
  const flowerMaterial = new THREERef.MeshStandardMaterial({
    color: 0x75d9b2, roughness: 0.3, emissive: 0x168b78, emissiveIntensity: 1.25
  });
  const flowers = new THREERef.InstancedMesh(flowerGeometry, flowerMaterial, 260);
  flowers.name = 'Tempestas-4 Luminous Ground Flowers';

  // Native silicon-armoured flora: plate trees, lightning bulbs and creeping vein moss.
  const plateTrunkGeometry = new THREERef.CylinderGeometry(0.6, 1.8, 7, 7);
  const plateTrunkMaterial = new THREERef.MeshStandardMaterial({
    color: 0x3e362e, roughness: 0.9, metalness: 0.3, flatShading: true
  });
  const plateTrunks = new THREERef.InstancedMesh(plateTrunkGeometry, plateTrunkMaterial, 140);
  plateTrunks.name = 'Weeping Plate-Trees — Armoured Silicon Trunks';
  const plateRootGeometry = new THREERef.CylinderGeometry(0.15, 0.4, 3.5, 5);
  const plateRootMaterial = new THREERef.MeshStandardMaterial({
    color: 0x22252a, metalness: 0.7, roughness: 0.4, flatShading: true
  });
  const plateRoots = new THREERef.InstancedMesh(plateRootGeometry, plateRootMaterial, 560);
  plateRoots.name = 'Weeping Plate-Trees — Metallic Lightning Roots';
  const plateCrownGeometry = new THREERef.DodecahedronGeometry(1, 0);
  const plateCrownMaterial = new THREERef.MeshStandardMaterial({
    color: 0x1e241b, roughness: 0.5, flatShading: true
  });
  const plateCrowns = new THREERef.InstancedMesh(plateCrownGeometry, plateCrownMaterial, 140);
  plateCrowns.name = 'Weeping Plate-Trees — Wind-Swept Armour Canopies';

  const bulbGeometry = new THREERef.SphereGeometry(1, 10, 8);
  const bulbMaterial = new THREERef.MeshStandardMaterial({
    color: 0x3a1c38, emissive: 0x1a0826, emissiveIntensity: 0.8,
    roughness: 0.3, metalness: 0.1
  });
  const lightningBulbs = new THREERef.InstancedMesh(bulbGeometry, bulbMaterial, 260);
  lightningBulbs.name = 'Fleshy Lightning-Bulbs';
  const bulbHomes = [];

  const veinMossGeometry = new THREERef.TorusKnotGeometry(1.5, 0.08, 32, 6, 2, 3);
  veinMossGeometry.rotateX(Math.PI / 2);
  veinMossGeometry.scale(1, 0.2, 1);
  const veinMossMaterial = new THREERef.MeshStandardMaterial({
    color: 0x1b3b4b, emissive: 0x004466, emissiveIntensity: 0.7, roughness: 0.4
  });
  const veinMoss = new THREERef.InstancedMesh(veinMossGeometry, veinMossMaterial, 420);
  veinMoss.name = 'Vein-Moss — Creeping Electric Blue Networks';

  // Local rock families unique to Tempestas-4: oxidised basalt and silicon shards.
  const nativeRockGeometry = new THREERef.DodecahedronGeometry(1, 0);
  const nativeRockMaterial = new THREERef.MeshStandardMaterial({
    color: 0x514b45, roughness: 0.96, metalness: 0.18, flatShading: true
  });
  const nativeRocks = new THREERef.InstancedMesh(nativeRockGeometry, nativeRockMaterial, 1500);
  nativeRocks.name = 'Tempestas-4 Native Oxidised Basalt Boulders';
  const siliconShardGeometry = new THREERef.OctahedronGeometry(1, 0);
  const siliconShardMaterial = new THREERef.MeshStandardMaterial({
    color: 0x718b91, roughness: 0.32, metalness: 0.62,
    emissive: 0x102d36, emissiveIntensity: 0.35, flatShading: true
  });
  const siliconShards = new THREERef.InstancedMesh(siliconShardGeometry, siliconShardMaterial, 420);
  siliconShards.name = 'Tempestas-4 Silicon Outcrop Shards';

  // Distinct regional landmarks: caves, acid wetlands, rift vents and silicon groves.
  const caveInteriorGeometry = new THREERef.CircleGeometry(1, 18);
  caveInteriorGeometry.rotateX(-Math.PI / 2);
  const caveInteriorMaterial = new THREERef.MeshBasicMaterial({color:0x03060b,side:THREERef.DoubleSide});
  const caveInteriors = new THREERef.InstancedMesh(caveInteriorGeometry,caveInteriorMaterial,22);
  caveInteriors.name = 'Tempestas-4 · Deep basalt cave mouths';
  const caveRimGeometry = new THREERef.TorusGeometry(1,0.22,8,18);
  caveRimGeometry.rotateX(-Math.PI / 2);
  const caveRimMaterial = new THREERef.MeshStandardMaterial({color:0x343a40,roughness:0.92,metalness:0.22});
  const caveRims = new THREERef.InstancedMesh(caveRimGeometry,caveRimMaterial,22);
  caveRims.name = 'Tempestas-4 · Fractured cave rims';
  const caveCrystalGeometry = new THREERef.ConeGeometry(1,1,6);
  const caveCrystalMaterial = new THREERef.MeshStandardMaterial({
    color:0x3e9bdf,emissive:0x1559ff,emissiveIntensity:1.15,
    metalness:0.62,roughness:0.22
  });
  const caveCrystals = new THREERef.InstancedMesh(caveCrystalGeometry,caveCrystalMaterial,110);
  caveCrystals.name = 'Tempestas-4 · Luminous crystals inside cave systems';

  const toxicPoolGeometry = new THREERef.CircleGeometry(1,24);
  toxicPoolGeometry.rotateX(-Math.PI / 2);
  const toxicPoolMaterial = new THREERef.MeshStandardMaterial({
    color:0x6b9d32,emissive:0x28c915,emissiveIntensity:0.9,
    roughness:0.22,metalness:0.08,transparent:true,opacity:0.86,side:THREERef.DoubleSide
  });
  const toxicPools = new THREERef.InstancedMesh(toxicPoolGeometry,toxicPoolMaterial,96);
  toxicPools.name = 'Tempestas-4 · Toxic acid marsh pools';
  const toxicRimGeometry = new THREERef.RingGeometry(0.82,1,24);
  toxicRimGeometry.rotateX(-Math.PI / 2);
  const toxicRimMaterial = new THREERef.MeshStandardMaterial({
    color:0x9be94b,emissive:0x4cff28,emissiveIntensity:0.65,
    roughness:0.3,transparent:true,opacity:0.72,side:THREERef.DoubleSide
  });
  const toxicRims = new THREERef.InstancedMesh(toxicRimGeometry,toxicRimMaterial,96);
  const toxicGasGeometry = new THREERef.SphereGeometry(1,8,6);
  const toxicGasMaterial = new THREERef.MeshBasicMaterial({
    color:0xc8ff72,transparent:true,opacity:0.42,depthWrite:false,
    blending:THREERef.AdditiveBlending
  });
  const toxicGas = new THREERef.InstancedMesh(toxicGasGeometry,toxicGasMaterial,192);
  toxicGas.name = 'Tempestas-4 · Bubbling toxic marsh gas';
  const toxicGasHomes=[];

  const ventGeometry = new THREERef.ConeGeometry(1,1,6);
  const ventMaterial = new THREERef.MeshStandardMaterial({
    color:0x53362e,emissive:0xff4a0b,emissiveIntensity:1.25,roughness:0.72,metalness:0.18
  });
  const thermalVents = new THREERef.InstancedMesh(ventGeometry,ventMaterial,58);
  thermalVents.name = 'Tempestas-4 · Active tectonic thermal vents';
  const ventGlowGeometry = new THREERef.RingGeometry(0.7,1,18);
  ventGlowGeometry.rotateX(-Math.PI / 2);
  const ventGlowMaterial = new THREERef.MeshBasicMaterial({
    color:0xff6b1a,transparent:true,opacity:0.62,blending:THREERef.AdditiveBlending,
    depthWrite:false,side:THREERef.DoubleSide
  });
  const ventGlows = new THREERef.InstancedMesh(ventGlowGeometry,ventGlowMaterial,58);

  const carnivoreGeometry = new THREERef.IcosahedronGeometry(1,1);
  const carnivoreMaterial = new THREERef.MeshStandardMaterial({
    color:0x64264e,emissive:0xa80c5e,emissiveIntensity:0.82,roughness:0.38,metalness:0.12
  });
  const carnivorousPlants = new THREERef.InstancedMesh(carnivoreGeometry,carnivoreMaterial,180);
  carnivorousPlants.name = 'Tempestas-4 · Snap-jaw carnivorous flora';

  const siliconForestGeometry = new THREERef.ConeGeometry(1,1,7);
  const siliconForestMaterial = new THREERef.MeshStandardMaterial({
    color:0x38656a,metalness:0.72,roughness:0.26,emissive:0x0b5361,emissiveIntensity:0.52
  });
  const siliconForest = new THREERef.InstancedMesh(siliconForestGeometry,siliconForestMaterial,64);
  siliconForest.name = 'Tempestas-4 · Tall crystalline silicon forest';

  const monolithGeometry = new THREERef.OctahedronGeometry(1,0);
  const monolithMaterial = new THREERef.MeshStandardMaterial({
    color:0x242b3a,metalness:0.78,roughness:0.28,emissive:0x2925a8,emissiveIntensity:0.72
  });
  const discoveryMonoliths = new THREERef.InstancedMesh(monolithGeometry,monolithMaterial,10);
  discoveryMonoliths.name = 'Tempestas-4 · Rare remote discovery monoliths';

  const valleyFogGeometry = new THREERef.SphereGeometry(1,8,6);
  const valleyFogMaterial = new THREERef.MeshBasicMaterial({
    color:0xb7d6df,transparent:true,opacity:0.075,depthWrite:false,side:THREERef.DoubleSide
  });
  const valleyFogBanks = new THREERef.InstancedMesh(valleyFogGeometry,valleyFogMaterial,28);
  valleyFogBanks.name = 'Tempestas-4 · Low fog valley banks';

  let grassCount = 0, fruitCount = 0, crystalCount = 0, bubbleCount = 0;
  let fungusCount = 0, flowerCount = 0;
  let plateTreeCount = 0, plateRootCount = 0, bulbCount = 0, veinMossCount = 0;
  let nativeRockCount = 0, siliconShardCount = 0;
  let caveCount=0,caveCrystalCount=0,toxicPoolCount=0,toxicGasCount=0,ventCount=0,carnivoreCount=0,siliconForestCount=0,monolithCount=0,fogBankCount=0;
  const collectedFruits = new Uint8Array(88);
  const fruitMatrix = new THREERef.Matrix4();
  const fruitPosition = new THREERef.Vector3();
  const fruitQuaternion = new THREERef.Quaternion();
  const fruitScale = new THREERef.Vector3();
  const place = (mesh, index, lon, lat, altitude, scale, yaw = 0) => {
    const normal = tempNormal.set(
      Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon)
    ).normalize();
    dummy.position.copy(surfacePoint(lon, lat, altitude));
    dummy.quaternion.setFromUnitVectors(up, normal);
    dummy.rotateY(yaw);
    dummy.scale.set(scale[0], scale[1], scale[2]);
    dummy.updateMatrix();
    mesh.setMatrixAt(index, dummy.matrix);
  };

  // Deterministic spherical distribution. Biome channels are sampled from the same
  // mask used by the terrain shader, so life appears on land rather than over water.
  let attempts = 0;
  while (grassCount < 9000 && attempts < 140000) {
    attempts++;
    const lon = (random() - 0.5) * Math.PI * 2;
    const lat = Math.asin(random() * 2 - 1);
    const biome = sampleBiome(lon, lat);
    // Use the actual land mask as the primary test. The green biome channel is
    // only a visual sub-biome and must not suppress almost all surface life.
    if (biome[0] < 0.68) continue;
    const direction = new THREERef.Vector3(Math.cos(lat)*Math.cos(lon),Math.sin(lat),Math.cos(lat)*Math.sin(lon));
    const groundHeight = terrainSampler.getHeight(direction);
    if (groundHeight < 2) continue;
    // Taller, broader alien fronds remain readable at ordinary exploration distance.
    const plantHeight = 24 + random() * 42;
    const plantWidth = 1.8 + random() * 3.8;
    place(grass, grassCount, lon, lat, groundHeight + 3,
      [plantWidth, plantHeight, plantWidth], random() * Math.PI * 2);
    const hue = random() < 0.58 ? 0.43 + random() * 0.12 : 0.48 + random() * 0.18;
    const saturation = 0.48 + random() * 0.42;
    const lightness = 0.18 + random() * 0.22;
    grass.setColorAt(grassCount, new THREERef.Color().setHSL(hue, saturation, lightness));
    grassCount++;
  }

  attempts = 0;
  while (fruitCount < 88 && attempts < 12000) {
    attempts++;
    const lon = (random() - 0.5) * Math.PI * 2;
    const lat = Math.asin(random() * 2 - 1);
    const biome = sampleBiome(lon, lat);
    if (biome[0] < 0.78 || biome[1] < 0.48) continue;
    const direction = new THREERef.Vector3(Math.cos(lat)*Math.cos(lon),Math.sin(lat),Math.cos(lat)*Math.sin(lon));
    const groundHeight = terrainSampler.getHeight(direction);
    if (groundHeight < 12) continue;
    place(fruits, fruitCount++, lon, lat, groundHeight + 17,
      [15 + random() * 8, 11 + random() * 7, 12 + random() * 8], random() * Math.PI);
  }

  attempts = 0;
  while (crystalCount < 110 && attempts < 14000) {
    attempts++;
    const lon = (random() - 0.5) * Math.PI * 2;
    const lat = Math.asin(random() * 2 - 1);
    const biome = sampleBiome(lon, lat);
    if (biome[0] < 0.78 || biome[2] < 0.43) continue;
    const direction = new THREERef.Vector3(Math.cos(lat)*Math.cos(lon),Math.sin(lat),Math.cos(lat)*Math.sin(lon));
    const groundHeight = terrainSampler.getHeight(direction);
    if (groundHeight < 12) continue;
    place(crystals, crystalCount++, lon, lat, groundHeight + 12,
      [5 + random() * 4, 15 + random() * 16, 5 + random() * 4], random() * Math.PI);
  }

  // Alien fungi prefer humid green plains; their caps sit above short flexible stems.
  attempts = 0;
  while (fungusCount < 150 && attempts < 18000) {
    attempts++;
    const lon = (random() - 0.5) * Math.PI * 2;
    const lat = Math.asin(random() * 2 - 1);
    const biome = sampleBiome(lon, lat);
    if (biome[0] < 0.78 || biome[1] < 0.42) continue;
    const direction = new THREERef.Vector3(Math.cos(lat)*Math.cos(lon),Math.sin(lat),Math.cos(lat)*Math.sin(lon));
    const groundHeight = terrainSampler.getHeight(direction);
    if (groundHeight < 18) continue;
    const stemHeight = 26 + random() * 22;
    place(fungusStems, fungusCount, lon, lat, groundHeight + stemHeight * 0.5,
      [0.8 + random() * 0.5, stemHeight / 34, 0.8 + random() * 0.5], random() * Math.PI);
    place(fungusCaps, fungusCount, lon, lat, groundHeight + stemHeight + 5,
      [10 + random() * 10, 4 + random() * 4, 10 + random() * 10], random() * Math.PI);
    fungusCount++;
  }

  // Small faceted flowers grow in scattered colonies instead of a uniform carpet.
  attempts = 0;
  while (flowerCount < 260 && attempts < 24000) {
    attempts++;
    const lon = (random() - 0.5) * Math.PI * 2;
    const lat = Math.asin(random() * 2 - 1);
    const biome = sampleBiome(lon, lat);
    if (biome[0] < 0.72 || biome[1] < 0.38) continue;
    const direction = new THREERef.Vector3(Math.cos(lat)*Math.cos(lon),Math.sin(lat),Math.cos(lat)*Math.sin(lon));
    const groundHeight = terrainSampler.getHeight(direction);
    if (groundHeight < 8) continue;
    place(flowers, flowerCount++, lon, lat, groundHeight + 9,
      [3.5 + random() * 3.5, 4 + random() * 5, 3.5 + random() * 3.5], random() * Math.PI);
    flowers.setColorAt(flowerCount - 1, new THREERef.Color().setHSL(0.42 + random() * 0.28, 0.72, 0.48 + random() * 0.18));
  }

  // Southern shield forests: broad, low, wind-bent trees with four metallic roots.
  attempts = 0;
  while (plateTreeCount < 140 && attempts < 36000) {
    attempts++;
    const lon = (random() - 0.5) * Math.PI * 2;
    const lat = -0.22 - random() * 0.95;
    const biome = sampleBiome(lon, lat);
    if (biome[0] < 0.72 || biome[1] < 0.22) continue;
    const direction = new THREERef.Vector3(Math.cos(lat)*Math.cos(lon),Math.sin(lat),Math.cos(lat)*Math.sin(lon));
    const groundHeight = terrainSampler.getHeight(direction);
    if (groundHeight < 8 || groundHeight > 420) continue;
    const yaw = random() * Math.PI * 2;
    const lean = (random() - 0.5) * 0.34;
    place(plateTrunks, plateTreeCount, lon, lat, groundHeight + 8.5,
      [2.4 + random() * 1.0, 2.5 + random() * 0.7, 2.4 + random() * 1.0], yaw);
    place(plateCrowns, plateTreeCount, lon, lat, groundHeight + 20 + random() * 3,
      [18 + random() * 8, 6 + random() * 3, 15 + random() * 7], yaw + lean);
    for (let root = 0; root < 4; root++) {
      const angle = yaw + root * Math.PI * 0.5;
      const rootLon = lon + Math.cos(angle) * 0.0018;
      const rootLat = THREERef.MathUtils.clamp(lat + Math.sin(angle) * 0.0018, -1.48, 1.48);
      place(plateRoots, plateRootCount++, rootLon, rootLat, groundHeight + 2.2,
        [1.3, 0.9, 1.3], angle);
    }
    plateTreeCount++;
  }

  // Acidic lowland wetlands: pulsing fleshy capacitors and blue conductive moss.
  attempts = 0;
  while (bulbCount < 260 && attempts < 30000) {
    attempts++;
    const lon = (random() - 0.5) * Math.PI * 2;
    const lat = (random() - 0.5) * 1.45;
    const biome = sampleBiome(lon, lat);
    if (biome[0] < 0.74 || biome[1] < 0.28) continue;
    const direction = new THREERef.Vector3(Math.cos(lat)*Math.cos(lon),Math.sin(lat),Math.cos(lat)*Math.sin(lon));
    const groundHeight = terrainSampler.getHeight(direction);
    if (groundHeight < 3 || groundHeight > 115) continue;
    const scale = 0.85 + random() * 0.65;
    place(lightningBulbs, bulbCount, lon, lat, groundHeight + 9,
      [10 * scale, 8 * scale, 10 * scale], random() * Math.PI * 2);
    bulbHomes.push({lon,lat,height:groundHeight + 9,scale,phase:random()*Math.PI*2});
    bulbCount++;
  }

  attempts = 0;
  while (veinMossCount < 420 && attempts < 42000) {
    attempts++;
    const lon = (random() - 0.5) * Math.PI * 2;
    const lat = (random() - 0.5) * 1.5;
    const biome = sampleBiome(lon, lat);
    if (biome[0] < 0.70 || biome[1] < 0.25) continue;
    const direction = new THREERef.Vector3(Math.cos(lat)*Math.cos(lon),Math.sin(lat),Math.cos(lat)*Math.sin(lon));
    const groundHeight = terrainSampler.getHeight(direction);
    if (groundHeight < 2 || groundHeight > 160) continue;
    const scale = 3.5 + random() * 3.5;
    place(veinMoss, veinMossCount++, lon, lat, groundHeight + 2.5,
      [scale, scale * 0.22, scale], random() * Math.PI * 2);
  }

  // Rocks cover exposed land; sharp silicon shards favour elevated rocky terrain.
  attempts = 0;
  while (nativeRockCount < 1500 && attempts < 52000) {
    attempts++;
    const lon = (random() - 0.5) * Math.PI * 2;
    const lat = Math.asin(random() * 2 - 1);
    const biome = sampleBiome(lon, lat);
    if (biome[0] < 0.70) continue;
    const direction = new THREERef.Vector3(Math.cos(lat)*Math.cos(lon),Math.sin(lat),Math.cos(lat)*Math.sin(lon));
    const groundHeight = terrainSampler.getHeight(direction);
    if (groundHeight < 4) continue;
    const size = 3 + Math.pow(random(), 2.2) * 18;
    place(nativeRocks, nativeRockCount, lon, lat, groundHeight + size * 0.38,
      [size * (0.8 + random()*0.5), size * (0.55 + random()*0.7), size * (0.8 + random()*0.5)], random()*Math.PI);
    nativeRocks.setColorAt(nativeRockCount, new THREERef.Color().setHSL(0.07 + random()*0.08, 0.10 + random()*0.16, 0.22 + random()*0.16));
    nativeRockCount++;
  }

  attempts = 0;
  while (siliconShardCount < 420 && attempts < 26000) {
    attempts++;
    const lon = (random() - 0.5) * Math.PI * 2;
    const lat = Math.asin(random() * 2 - 1);
    const biome = sampleBiome(lon, lat);
    if (biome[0] < 0.76 || biome[2] < 0.34) continue;
    const direction = new THREERef.Vector3(Math.cos(lat)*Math.cos(lon),Math.sin(lat),Math.cos(lat)*Math.sin(lon));
    const groundHeight = terrainSampler.getHeight(direction);
    if (groundHeight < 55) continue;
    const size = 5 + random() * 13;
    place(siliconShards, siliconShardCount, lon, lat, groundHeight + size * 0.55,
      [size * 0.48, size * (1.2 + random()*0.8), size * 0.48], random()*Math.PI);
    siliconShards.setColorAt(siliconShardCount, new THREERef.Color().setHSL(0.48 + random()*0.08, 0.16 + random()*0.24, 0.38 + random()*0.18));
    siliconShardCount++;
  }

  // Cave mouths cluster on raised, fractured plate boundaries instead of appearing everywhere.
  attempts=0;
  while(caveCount<22 && attempts<22000){
    attempts++;
    const lon=(random()-0.5)*Math.PI*2,lat=Math.asin(random()*2-1);
    const biome=sampleBiome(lon,lat);
    if(biome[0]<0.78 || biome[2]<0.38)continue;
    const direction=new THREERef.Vector3(Math.cos(lat)*Math.cos(lon),Math.sin(lat),Math.cos(lat)*Math.sin(lon));
    const tectonic=terrainSampler.getTectonics(direction);
    if((tectonic.convergence+tectonic.shear)<0.58)continue;
    const groundHeight=terrainSampler.getHeight(direction);
    if(groundHeight<90 || groundHeight>900)continue;
    const radius=18+random()*15,yaw=random()*Math.PI*2;
    place(caveInteriors,caveCount,lon,lat,groundHeight+0.7,[radius*0.82,radius*0.82,radius*0.82],yaw);
    place(caveRims,caveCount,lon,lat,groundHeight+2.2,[radius,radius*0.9,radius],yaw);
    caveCount++;
    for(let shard=0;shard<5;shard++){
      const angle=yaw+shard/5*Math.PI*2;
      const crystalLon=lon+Math.cos(angle)*0.000012/Math.max(0.22,Math.cos(lat));
      const crystalLat=THREERef.MathUtils.clamp(lat+Math.sin(angle)*0.000012,-1.48,1.48);
      const crystalHeight=12+random()*14,crystalScale=4+random()*7;
      place(caveCrystals,caveCrystalCount++,crystalLon,crystalLat,groundHeight+crystalHeight*0.5,
        [crystalScale,crystalHeight,crystalScale],angle);
    }
  }

  // Acid pools occupy humid low basins; their luminous rims make the hazard readable.
  attempts=0;
  while(toxicPoolCount<96 && attempts<22000){
    attempts++;
    const lon=(random()-0.5)*Math.PI*2,lat=Math.asin(random()*2-1);
    const biome=sampleBiome(lon,lat);
    if(biome[0]<0.76 || biome[1]<0.26 || biome[1]>0.70 || biome[2]>0.52)continue;
    const direction=new THREERef.Vector3(Math.cos(lat)*Math.cos(lon),Math.sin(lat),Math.cos(lat)*Math.sin(lon));
    const groundHeight=terrainSampler.getHeight(direction);
    if(groundHeight<2 || groundHeight>125)continue;
    const radius=18+random()*48;
    place(toxicPools,toxicPoolCount,lon,lat,groundHeight+0.45,[radius,1,radius*(0.62+random()*0.5)],random()*Math.PI);
    place(toxicRims,toxicPoolCount,lon,lat,groundHeight+0.8,[radius*1.08,1,radius*1.08],random()*Math.PI);
    toxicPoolCount++;
    for(let bubble=0;bubble<2;bubble++){
      const gasLon=lon+(random()-0.5)*0.000008;
      const gasLat=THREERef.MathUtils.clamp(lat+(random()-0.5)*0.000008,-1.48,1.48);
      const gasScale=1.8+random()*2.8;
      const gasHome={lon:gasLon,lat:gasLat,groundHeight,phase:random()*Math.PI*2,scale:gasScale};
      toxicGasHomes.push(gasHome);
      place(toxicGas,toxicGasCount++,gasLon,gasLat,groundHeight+12,[gasScale,gasScale*1.6,gasScale]);
    }
  }

  // Thermal chimneys follow divergent rifts and active plate boundaries.
  attempts=0;
  while(ventCount<58 && attempts<24000){
    attempts++;
    const lon=(random()-0.5)*Math.PI*2,lat=Math.asin(random()*2-1);
    const biome=sampleBiome(lon,lat);
    if(biome[0]<0.66)continue;
    const direction=new THREERef.Vector3(Math.cos(lat)*Math.cos(lon),Math.sin(lat),Math.cos(lat)*Math.sin(lon));
    const tectonic=terrainSampler.getTectonics(direction);
    if(tectonic.divergence<0.28 && tectonic.boundary<0.62)continue;
    const groundHeight=terrainSampler.getHeight(direction);
    if(groundHeight<0 || groundHeight>720)continue;
    const height=32+random()*74,radius=8+random()*15;
    place(thermalVents,ventCount,lon,lat,groundHeight+height*0.5,[radius,height,radius],random()*Math.PI);
    place(ventGlows,ventCount,lon,lat,groundHeight+1.2,[radius*1.65,1,radius*1.65],random()*Math.PI);
    ventCount++;
  }

  // Carnivorous snap-jaw growths form dense colonies in the wettest lowland pockets.
  attempts=0;
  while(carnivoreCount<180 && attempts<18000){
    attempts++;
    const lon=(random()-0.5)*Math.PI*2,lat=Math.asin(random()*2-1);
    const biome=sampleBiome(lon,lat);
    if(biome[0]<0.80 || biome[1]<0.54)continue;
    const direction=new THREERef.Vector3(Math.cos(lat)*Math.cos(lon),Math.sin(lat),Math.cos(lat)*Math.sin(lon));
    const groundHeight=terrainSampler.getHeight(direction);
    if(groundHeight<8 || groundHeight>175)continue;
    const size=10+random()*16;
    place(carnivorousPlants,carnivoreCount++,lon,lat,groundHeight+size*0.775,[size,size*1.55,size],random()*Math.PI*2);
  }

  // Metallic spire forests are restricted to high plateaus, not spread across the plains.
  attempts=0;
  while(siliconForestCount<64 && attempts<22000){
    attempts++;
    const lon=(random()-0.5)*Math.PI*2,lat=Math.asin(random()*2-1);
    const biome=sampleBiome(lon,lat);
    if(biome[0]<0.80 || biome[2]<0.58)continue;
    const direction=new THREERef.Vector3(Math.cos(lat)*Math.cos(lon),Math.sin(lat),Math.cos(lat)*Math.sin(lon));
    const groundHeight=terrainSampler.getHeight(direction);
    if(groundHeight<115)continue;
    const height=95+random()*150,radius=13+random()*16;
    place(siliconForest,siliconForestCount++,lon,lat,groundHeight+height*0.5,[radius,height,radius],random()*Math.PI*2);
  }

  // Only a handful of remote shear-boundary sites carry discoverable monoliths.
  attempts=0;
  while(monolithCount<10 && attempts<18000){
    attempts++;
    const lon=(random()-0.5)*Math.PI*2,lat=Math.asin(random()*2-1);
    const biome=sampleBiome(lon,lat);
    if(biome[0]<0.86)continue;
    const direction=new THREERef.Vector3(Math.cos(lat)*Math.cos(lon),Math.sin(lat),Math.cos(lat)*Math.sin(lon));
    const tectonic=terrainSampler.getTectonics(direction);
    if(tectonic.shear<0.62)continue;
    const groundHeight=terrainSampler.getHeight(direction);
    if(groundHeight<140)continue;
    place(discoveryMonoliths,monolithCount++,lon,lat,groundHeight+48,[18,96,18],random()*Math.PI*2);
  }

  // Cool fog banks hover only in low, humid valleys.
  attempts=0;
  while(fogBankCount<28 && attempts<16000){
    attempts++;
    const lon=(random()-0.5)*Math.PI*2,lat=Math.asin(random()*2-1);
    const biome=sampleBiome(lon,lat);
    if(biome[0]<0.80 || biome[1]<0.48)continue;
    const direction=new THREERef.Vector3(Math.cos(lat)*Math.cos(lon),Math.sin(lat),Math.cos(lat)*Math.sin(lon));
    const groundHeight=terrainSampler.getHeight(direction);
    if(groundHeight<8 || groundHeight>85)continue;
    place(valleyFogBanks,fogBankCount++,lon,lat,groundHeight+48,[180+random()*160,24+random()*22,95+random()*100],random()*Math.PI*2);
  }

  attempts = 0;
  while (bubbleCount < 180 && attempts < 20000) {
    attempts++;
    const lon = (random() - 0.5) * Math.PI * 2;
    const lat = Math.asin(random() * 2 - 1);
    const biome = sampleBiome(lon, lat);
    if (biome[0] > 0.12) continue;
    const direction = new THREERef.Vector3(
      Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon)
    ).normalize();
    bubbleDirections.push(direction);
    bubblePhases.push(random() * Math.PI * 2);
    place(bubbles, bubbleCount++, lon, lat, 13, [2.5 + random() * 2.8, 3 + random() * 5, 2.5 + random() * 2.8]);
  }

  // Floating spores drift above green land and are rendered as one lightweight point cloud.
  const sporeCount = 320;
  const sporePositions = new Float32Array(sporeCount * 3);
  const sporeHomes = [];
  const sporePhases = [];
  let sporePlaced = 0;
  attempts = 0;
  while (sporePlaced < sporeCount && attempts < 30000) {
    attempts++;
    const lon = (random() - 0.5) * Math.PI * 2;
    const lat = Math.asin(random() * 2 - 1);
    const biome = sampleBiome(lon, lat);
    if (biome[0] < 0.76 || biome[1] < 0.35) continue;
    const direction = new THREERef.Vector3(Math.cos(lat)*Math.cos(lon),Math.sin(lat),Math.cos(lat)*Math.sin(lon));
    const groundHeight = terrainSampler.getHeight(direction);
    if (groundHeight < 5) continue;
    const home = surfacePoint(lon, lat, groundHeight + 70 + random() * 210);
    sporeHomes.push(home);
    sporePhases.push(random() * Math.PI * 2);
    sporePositions.set([home.x, home.y, home.z], sporePlaced * 3);
    sporePlaced++;
  }
  const sporeGeometry = new THREERef.BufferGeometry();
  sporeGeometry.setAttribute('position', new THREERef.BufferAttribute(sporePositions, 3));
  sporeGeometry.setDrawRange(0, sporePlaced);
  const sporeMaterial = new THREERef.PointsMaterial({
    color: 0x9effd4, size: 7, transparent: true, opacity: 0.72,
    depthWrite: false, blending: THREERef.AdditiveBlending, sizeAttenuation: true
  });
  const spores = new THREERef.Points(sporeGeometry, sporeMaterial);
  spores.name = 'Tempestas-4 Floating Bioluminescent Spores';

  // Upload the deterministic instance transforms and per-instance colour palettes once.
  caveInteriors.count=caveCount;
  caveRims.count=caveCount;
  caveCrystals.count=caveCrystalCount;
  toxicPools.count=toxicPoolCount;
  toxicRims.count=toxicPoolCount;
  toxicGas.count=toxicGasCount;
  thermalVents.count=ventCount;
  ventGlows.count=ventCount;
  carnivorousPlants.count=carnivoreCount;
  siliconForest.count=siliconForestCount;
  discoveryMonoliths.count=monolithCount;
  valleyFogBanks.count=fogBankCount;

  for (const mesh of [grass, fruits, crystals, bubbles, fungusStems, fungusCaps, flowers,
    plateTrunks, plateRoots, plateCrowns, lightningBulbs, veinMoss, nativeRocks, siliconShards,
    caveInteriors,caveRims,caveCrystals,toxicPools,toxicRims,toxicGas,thermalVents,ventGlows,carnivorousPlants,
    siliconForest,discoveryMonoliths,valleyFogBanks]) {
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  for (const mesh of [grass, fruits, crystals, bubbles, fungusStems, fungusCaps, flowers,
    plateTrunks, plateRoots, plateCrowns, lightningBulbs, veinMoss, nativeRocks, siliconShards, spores,
    caveInteriors,caveRims,caveCrystals,toxicPools,toxicRims,toxicGas,thermalVents,ventGlows,carnivorousPlants,
    siliconForest,discoveryMonoliths,valleyFogBanks]) {
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    planetGroup.add(mesh);
  }

  // Four compact lightning filaments flash above volcanic/highland regions.
  const lightningMaterial = new THREERef.LineBasicMaterial({
    color: 0x38f5ff, transparent: true, opacity: 0, blending: THREERef.AdditiveBlending
  });
  const lightningGroups = [];
  for (let n = 0; n < 4; n++) {
    const lon = -2.5 + n * 1.27;
    const lat = -0.30 + (n % 2) * 0.62;
    const lightningDirection = new THREERef.Vector3(Math.cos(lat)*Math.cos(lon),Math.sin(lat),Math.cos(lat)*Math.sin(lon));
    const base = surfacePoint(lon, lat, terrainSampler.getHeight(lightningDirection) + 170);
    const normal = base.clone().normalize();
    const tangentA = new THREERef.Vector3().crossVectors(normal, new THREERef.Vector3(0,1,0)).normalize();
    if (tangentA.lengthSq() < 0.001) tangentA.set(1,0,0);
    const tangentB = new THREERef.Vector3().crossVectors(normal, tangentA).normalize();
    const points = [];
    let current = base.clone();
    for (let step = 0; step < 7; step++) {
      const next = current.clone()
        .addScaledVector(normal, 24 + random() * 22)
        .addScaledVector(tangentA, (random() - 0.5) * 34)
        .addScaledVector(tangentB, (random() - 0.5) * 34);
      points.push(current, next);
      current = next;
    }
    const geometry = new THREERef.BufferGeometry().setFromPoints(points);
    const line = new THREERef.LineSegments(geometry, lightningMaterial.clone());
    line.visible = false;
    planetGroup.add(line);
    lightningGroups.push(line);
  }

  const counts = {
    grass: grassCount, fruits: fruitCount, crystals: crystalCount, bubbles: bubbleCount,
    fungi: fungusCount, flowers: flowerCount, spores: sporePlaced,
    plateTrees: plateTreeCount, lightningBulbs: bulbCount, veinMoss: veinMossCount,
    nativeRocks: nativeRockCount, siliconShards: siliconShardCount,
    caveEntrances:caveCount,caveCrystals:caveCrystalCount,toxicPools:toxicPoolCount,toxicGasBubbles:toxicGasCount,thermalVents:ventCount,
    carnivorousPlants:carnivoreCount,siliconForest:siliconForestCount,
    discoveryMonoliths:monolithCount,valleyFogBanks:fogBankCount
  };
  let time = 0;
  let bubbleElapsed = 0;
  let crystalStormCharge = 0;
  return {
    counts,
    collectFruit(localPlayerPosition, collectRadius = 55) {
      let collected = 0;
      const radiusSq = collectRadius * collectRadius;
      for (let i = 0; i < fruitCount; i++) {
        if (collectedFruits[i]) continue;
        fruits.getMatrixAt(i, fruitMatrix);
        fruitMatrix.decompose(fruitPosition, fruitQuaternion, fruitScale);
        if (fruitPosition.distanceToSquared(localPlayerPosition) > radiusSq) continue;
        collectedFruits[i] = 1;
        dummy.position.copy(fruitPosition);
        dummy.quaternion.copy(fruitQuaternion);
        dummy.scale.set(0,0,0);
        dummy.updateMatrix();
        fruits.setMatrixAt(i, dummy.matrix);
        collected++;
      }
      if (collected) fruits.instanceMatrix.needsUpdate = true;
      return collected;
    },
    update(delta, camera, stormIntensity = 0, tideLevel = 3.2, daylight = 1) {
      time += delta;
      // Night-blooming fruit pulses softly; storms briefly intensify its glow.
      fruitMaterial.emissiveIntensity = 1.35 + (1 - daylight) * 1.6
        + stormIntensity * 0.85 + (0.5 + 0.5 * Math.sin(time * 1.7)) * 0.42;
      crystalStormCharge = stormIntensity > 0.72
        ? Math.min(1, crystalStormCharge + delta * 0.24)
        : crystalStormCharge * Math.exp(-delta * 0.035);
      // Resonance crystals charge during storms and breathe with a slow light pulse.
      crystalMaterial.emissiveIntensity = 1.0 + stormIntensity * 3.4
        + crystalStormCharge * 2.8 + (0.5 + 0.5 * Math.sin(time * 1.15)) * 0.55;
      crystalMaterial.emissive.set(stormIntensity > 0.55 ? 0x9b16ff : 0x1689d8);
      // Flora is not switched off at orbital distance: the planet should retain
      // visible life while approaching. Collectibles and ocean bubbles remain local.
      const cameraDistance = camera.position.length();
      const nearSurface = cameraDistance < radius + 12000;
      grass.visible = true;
      fruits.visible = nearSurface;
      crystals.visible = nearSurface;
      bubbles.visible = nearSurface;
      fungusStems.visible = nearSurface;
      fungusCaps.visible = nearSurface;
      flowers.visible = nearSurface;
      plateTrunks.visible = nearSurface;
      plateRoots.visible = nearSurface;
      plateCrowns.visible = nearSurface;
      lightningBulbs.visible = nearSurface;
      veinMoss.visible = nearSurface;
      nativeRocks.visible = nearSurface;
      siliconShards.visible = nearSurface;
      spores.visible = nearSurface;
       caveInteriors.visible = nearSurface;
       caveRims.visible = nearSurface;
       caveCrystals.visible = nearSurface;
       caveCrystalMaterial.emissiveIntensity=0.92+(1-daylight)*0.72+stormIntensity*0.8;
       toxicPools.visible = nearSurface;
       toxicRims.visible = nearSurface;
       toxicGas.visible = nearSurface;
       thermalVents.visible = nearSurface;
       ventGlows.visible = nearSurface;
       carnivorousPlants.visible = nearSurface;
       siliconForest.visible = nearSurface;
       discoveryMonoliths.visible = nearSurface;
       valleyFogBanks.visible = nearSurface;
       toxicPoolMaterial.emissiveIntensity=0.72+(0.5+0.5*Math.sin(time*1.1))*0.38+stormIntensity*0.45;
       ventMaterial.emissiveIntensity=0.95+(0.5+0.5*Math.sin(time*2.8))*0.75+stormIntensity*0.65;
       carnivoreMaterial.emissiveIntensity=0.62+(0.5+0.5*Math.sin(time*1.6))*0.48;
       if(nearSurface && toxicGasCount){
         for(let i=0;i<toxicGasCount;i++){
           const home=toxicGasHomes[i];
           const rise=8+(0.5+0.5*Math.sin(time*1.9+home.phase))*22;
           const pulse=home.scale*(0.78+0.22*Math.sin(time*2.4+home.phase));
           place(toxicGas,i,home.lon,home.lat,home.groundHeight+rise,[pulse,pulse*1.6,pulse]);
         }
         toxicGas.instanceMatrix.needsUpdate=true;
         toxicGasMaterial.opacity=0.30+(0.5+0.5*Math.sin(time*1.5))*0.22;
       }
      // Slow biological pulse; update only the small bulb population.
      for (let i = 0; i < bulbCount; i++) {
        const home = bulbHomes[i];
        const pulse = home.scale * (1 + Math.sin(time * 3 + home.phase) * 0.08);
        place(lightningBulbs, i, home.lon, home.lat, home.height,
          [10 * pulse, 8 * pulse, 10 * pulse], home.phase);
      }
      if (bulbCount) lightningBulbs.instanceMatrix.needsUpdate = true;
      bulbMaterial.emissiveIntensity = 0.55 + (1 - daylight) * 0.9 + stormIntensity * 1.1
        + (0.5 + 0.5 * Math.sin(time * 2.4)) * 0.35;
      veinMossMaterial.emissiveIntensity = 0.35 + (1 - daylight) * 1.2 + stormIntensity * 0.8;
      fungusCapMaterial.emissiveIntensity = 0.65 + (1 - daylight) * 1.25 + stormIntensity * 0.7;
      flowerMaterial.emissiveIntensity = 0.8 + (1 - daylight) * 1.6 + stormIntensity * 0.55;
      if (grassMaterial.userData.ecologyShader) {
        grassMaterial.userData.ecologyShader.uniforms.uEcologyTime.value = time;
        grassMaterial.userData.ecologyShader.uniforms.uWindStrength.value = 0.22 + stormIntensity * 1.65;
      }
      // Spore motes bob vertically and drift tangentially over their native habitat.
      if (nearSurface) {
        const positions = sporeGeometry.attributes.position.array;
        for (let i = 0; i < sporePlaced; i++) {
          const home = sporeHomes[i];
          const phase = time * 0.34 + sporePhases[i];
          const radial = home.clone().normalize();
          const tangent = new THREERef.Vector3().crossVectors(radial, up);
          if (tangent.lengthSq() < 0.001) tangent.set(1,0,0);
          tangent.normalize();
          const drift = Math.sin(phase * 0.7) * 18;
          const bob = Math.sin(phase) * 12;
          const p = home.clone().addScaledVector(tangent, drift).addScaledVector(radial, bob);
          positions[i * 3] = p.x;
          positions[i * 3 + 1] = p.y;
          positions[i * 3 + 2] = p.z;
        }
        sporeGeometry.attributes.position.needsUpdate = true;
        sporeMaterial.opacity = 0.42 + (0.5 + 0.5 * Math.sin(time * 1.3)) * 0.34 + stormIntensity * 0.12;
      }
      bubbleElapsed += delta;
      if (bubbleElapsed > 0.10) {
        bubbleElapsed = 0;
        for (let i = 0; i < bubbleCount; i++) {
          const direction = bubbleDirections[i];
          const phase = bubblePhases[i] + time * 0.8;
          const altitude = tideLevel + 13 + (phase % 1) * 30;
          dummy.position.copy(direction).multiplyScalar(radius + altitude);
          dummy.quaternion.setFromUnitVectors(up, direction);
          const scale = 2.0 + (0.5 + 0.5 * Math.sin(phase * Math.PI * 2)) * 2.5;
          dummy.scale.set(scale, scale * 1.25, scale);
          dummy.updateMatrix();
          bubbles.setMatrixAt(i, dummy.matrix);
        }
        bubbles.instanceMatrix.needsUpdate = true;
      }
      lightningGroups.forEach((line, index) => {
        const flash = Math.max(0, Math.sin(time * (2.2 + index * 0.37) + index * 1.9));
        line.visible = nearSurface && stormIntensity > 0.42 && flash > 0.86;
        line.material.opacity = line.visible ? Math.min(1, (0.55 + flash * 0.85) * stormIntensity) : 0;
      });
    },
    dispose() {
      for (const mesh of [grass, fruits, crystals, bubbles, fungusStems, fungusCaps, flowers,
        plateTrunks, plateRoots, plateCrowns, lightningBulbs, veinMoss, nativeRocks, siliconShards, spores,
        caveInteriors,caveRims,caveCrystals,toxicPools,toxicRims,toxicGas,thermalVents,ventGlows,carnivorousPlants,
        siliconForest,discoveryMonoliths,valleyFogBanks]) {
        planetGroup.remove(mesh);
        mesh.dispose?.();
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
      for (const line of lightningGroups) {
        planetGroup.remove(line);
        line.geometry.dispose();
        line.material.dispose();
      }
    }
  };
}
