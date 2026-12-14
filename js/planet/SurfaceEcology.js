import * as THREE from 'three';
import { createTerrainHeightSampler } from './TerrainHeightSampler.js';

/**
 * Lightweight surface-life layer for Tempestas-4.
 * All vegetation, fruit, crystals and ocean gas bubbles use InstancedMesh.
 * The layer is disabled at orbital distance and becomes visible near the surface.
 */
export function createSurfaceEcology(THREERef, planetGroup, radius, geographyTexture) {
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
  const terrainSampler = createTerrainHeightSampler(geographyTexture, 1.25);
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
      material.userData.ecologyShader = shader;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <common>',
        '#include <common>\nuniform float uEcologyTime;'
      );
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n#ifdef USE_INSTANCING\ntransformed.x += sin(uEcologyTime * 1.7 + instanceMatrix[3].x * 0.0015 + position.y * 2.0) * position.y * 0.10;\n#endif'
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

  let grassCount = 0, fruitCount = 0, crystalCount = 0, bubbleCount = 0;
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

  for (const mesh of [grass, fruits, crystals, bubbles]) {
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

  const counts = { grass: grassCount, fruits: fruitCount, crystals: crystalCount, bubbles: bubbleCount };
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
      fruitMaterial.emissiveIntensity = 1.65 + (1 - daylight) * 1.8 + stormIntensity * 0.85;
      crystalStormCharge = stormIntensity > 0.72
        ? Math.min(1, crystalStormCharge + delta * 0.24)
        : crystalStormCharge * Math.exp(-delta * 0.035);
      crystalMaterial.emissiveIntensity = 1.35 + stormIntensity * 3.4 + crystalStormCharge * 2.8;
      crystalMaterial.emissive.set(stormIntensity > 0.55 ? 0x9b16ff : 0x1689d8);
      // Flora is not switched off at orbital distance: the planet should retain
      // visible life while approaching. Collectibles and ocean bubbles remain local.
      const cameraDistance = camera.position.length();
      const nearSurface = cameraDistance < radius + 12000;
      grass.visible = true;
      fruits.visible = nearSurface;
      crystals.visible = nearSurface;
      bubbles.visible = nearSurface;
      if (grassMaterial.userData.ecologyShader) {
        grassMaterial.userData.ecologyShader.uniforms.uEcologyTime.value = time;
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
      for (const mesh of [grass, fruits, crystals, bubbles]) {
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
