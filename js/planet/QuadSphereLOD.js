import * as THREE from 'three';

/**
 * Cube-sphere patch geometry. Face coordinates are projected onto a sphere,
 * avoiding the severe UV/pole distortion of a latitude-longitude grid.
 */
function cubeFaceDirection(face, u, v, radius) {
  let p;
  switch (face) {
    case 0: p = new THREE.Vector3(1, v, -u); break;
    case 1: p = new THREE.Vector3(-1, v, u); break;
    case 2: p = new THREE.Vector3(u, 1, -v); break;
    case 3: p = new THREE.Vector3(u, -1, v); break;
    case 4: p = new THREE.Vector3(u, v, 1); break;
    default: p = new THREE.Vector3(-u, v, -1); break;
  }
  return p.normalize().multiplyScalar(radius);
}

export function createQuadSpherePatch(face, u0, v0, size, radius, segments = 16) {
  const positions = [];
  const indices = [];
  for (let y = 0; y <= segments; y++) {
    for (let x = 0; x <= segments; x++) {
      const u = u0 + (x / segments) * size;
      const v = v0 + (y / segments) * size;
      const p = cubeFaceDirection(face, u, v, radius);
      positions.push(p.x, p.y, p.z);
    }
  }

  for (let y = 0; y < segments; y++) {
    for (let x = 0; x < segments; x++) {
      const a = y * (segments + 1) + x;
      const b = a + 1;
      const c = a + segments + 1;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export class PlanetLODManager {
  constructor(planetGroup, {
    radius,
    segments = 16,
    maxDepth = 6,
    splitDistance = 900,
    minimumSplitDistance = 4,
    mergeFactor = 1.35,
    material
  }) {
    if (!planetGroup || !radius || !material) {
      throw new Error('PlanetLODManager requires planetGroup, radius and material.');
    }
    this.group = planetGroup;
    this.radius = radius;
    this.segments = segments;
    this.maxDepth = maxDepth;
    this.splitDistance = splitDistance;
    this.minimumSplitDistance = Math.max(0.5, minimumSplitDistance);
    this.mergeFactor = mergeFactor;
    this.material = material;
    this.roots = [];
    this.disposed = false;
    for (let face = 0; face < 6; face++) {
      const patch = this.#makePatch(face, -1, -1, 2, 0);
      this.roots.push(patch);
      this.group.add(patch.mesh);
    }
  }

  #makePatch(face, u, v, size, depth) {
    // Keep the full-resolution base mesh for the distant hemisphere, but use
    // lighter child patches. Their smaller surface area still increases local
    // geometric detail as LOD subdivides, without multiplying vertex counts.
    // Coastlines are displaced on mesh vertices, not in a fragment-only pass.
    // Keep a dense base grid so small islands and coves do not become angular tiles.
    const patchSegments = depth === 0
      ? Math.max(this.segments, 128)
      : Math.max(64, Math.floor(this.segments / 2));
    const mesh = new THREE.Mesh(
      createQuadSpherePatch(face, u, v, size, this.radius, patchSegments),
      this.material
    );
    // Estimate a conservative bounding sphere from the patch corners. LOD
    // decisions must use distance to the patch surface, not only its center;
    // otherwise large planet-scale units can prevent near-side refinement.
    const patchCenter = cubeFaceDirection(face, u + size / 2, v + size / 2, this.radius);
    const centerDirection = patchCenter.clone().normalize();
    let angularRadius = 0;
    for (const corner of [
      cubeFaceDirection(face, u, v, this.radius),
      cubeFaceDirection(face, u + size, v, this.radius),
      cubeFaceDirection(face, u, v + size, this.radius),
      cubeFaceDirection(face, u + size, v + size, this.radius)
    ]) {
      const cornerDirection = corner.normalize();
      angularRadius = Math.max(
        angularRadius,
        Math.acos(THREE.MathUtils.clamp(centerDirection.dot(cornerDirection), -1, 1))
      );
    }
    mesh.frustumCulled = true;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.userData.patch = { face, u, v, size, depth };
    mesh.userData.children = null;
    return { mesh, face, u, v, size, depth, centerDirection, angularRadius, children: null };
  }

  #split(patch) {
    if (patch.children || patch.depth >= this.maxDepth) return;
    this.group.remove(patch.mesh);
    patch.mesh.geometry.dispose();
    const half = patch.size / 2;
    patch.children = [
      this.#makePatch(patch.face, patch.u, patch.v, half, patch.depth + 1),
      this.#makePatch(patch.face, patch.u + half, patch.v, half, patch.depth + 1),
      this.#makePatch(patch.face, patch.u, patch.v + half, half, patch.depth + 1),
      this.#makePatch(patch.face, patch.u + half, patch.v + half, half, patch.depth + 1)
    ];
    for (const child of patch.children) this.group.add(child.mesh);
  }

  #merge(patch) {
    if (!patch.children) return;
    for (const child of patch.children) {
      this.#merge(child);
      this.group.remove(child.mesh);
      child.mesh.geometry.dispose();
    }
    patch.children = null;
    this.group.add(patch.mesh);
  }

  #updatePatch(patch, cameraRadius, cameraDirection) {
    // Measure the camera against the patch's spherical angular bounds.
    // Camera radius and direction are shared by the whole traversal; computing
    // them once avoids a Vector3 clone/normalization for every active patch.
    const centerAngle = Math.acos(THREE.MathUtils.clamp(
      cameraDirection.dot(patch.centerDirection), -1, 1
    ));
    const outsideAngle = Math.max(0, centerAngle - patch.angularRadius);
    const distance = Math.sqrt(
      (cameraRadius - this.radius) ** 2 +
      2 * cameraRadius * this.radius * (1 - Math.cos(outsideAngle))
    );
    // Keep a small near-ground threshold floor. Without it the geometric
    // threshold shrinks below the camera's height above ground, preventing
    // deeper patches from ever loading even when the explorer is stationary.
    const threshold = Math.max(
      this.minimumSplitDistance,
      this.splitDistance / Math.pow(1.8, patch.depth)
    );
    if (patch.depth < this.maxDepth && distance < threshold) this.#split(patch);
    else if (patch.children && distance > threshold * this.mergeFactor) this.#merge(patch);
    if (patch.children) {
      for (const child of patch.children) {
        this.#updatePatch(child, cameraRadius, cameraDirection);
      }
    }
  }

  update(cameraWorldPosition) {
    if (this.disposed) return;
    // Deep LOD can visit thousands of patches. Normalize the camera once per
    // update instead of allocating and normalizing a vector for every patch.
    const cameraRadius = cameraWorldPosition.length();
    const cameraDirection = cameraWorldPosition.clone().normalize();
    for (const root of this.roots) {
      this.#updatePatch(root, cameraRadius, cameraDirection);
    }
  }

  dispose() {
    if (this.disposed) return;
    for (const root of this.roots) {
      this.#merge(root);
      this.group.remove(root.mesh);
      root.mesh.geometry.dispose();
    }
    this.roots.length = 0;
    this.disposed = true;
  }
}
