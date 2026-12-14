import * as THREE from 'three';

/**
 * Deterministic spherical plate model for Tempestas-4.
 * Plate velocities are expressed in km per million years (km/Myr).
 * This is a geological boundary model, not a real-time rigid-body simulation.
 */
export class TectonicEngine {
  constructor({ radiusKm = 5642, plateCount = 10, seed = 41027 } = {}) {
    this.radiusKm = radiusKm;
    this.plateCount = plateCount;
    let state = seed >>> 0;
    const random = () => {
      state = (state * 1664525 + 1013904223) >>> 0;
      return state / 4294967296;
    };
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    this.plates = Array.from({ length: plateCount }, (_, index) => {
      const y = 1 - 2 * ((index + 0.5) / plateCount);
      const radial = Math.sqrt(Math.max(0, 1 - y * y));
      const longitude = index * goldenAngle + (random() - 0.5) * 0.24;
      const center = new THREE.Vector3(
        Math.cos(longitude) * radial,
        y,
        Math.sin(longitude) * radial
      ).normalize();

      // Random rigid-plate Euler pole. Its magnitude yields a plausible
      // surface speed between 1.5 and 6.5 cm/year.
      const axisSeed = new THREE.Vector3(random() * 2 - 1, random() * 2 - 1, random() * 2 - 1).normalize();
      const speedKmPerMyr = 15 + random() * 50;
      const angularVelocity = axisSeed.multiplyScalar(speedKmPerMyr / radiusKm);
      return Object.freeze({
        id: index,
        center: center.toArray(),
        angularVelocity: angularVelocity.toArray(),
        speedCmPerYear: speedKmPerMyr / 10
      });
    });
    this._plateVectors = this.plates.map(plate => ({
      center: new THREE.Vector3(...plate.center),
      omega: new THREE.Vector3(...plate.angularVelocity)
    }));
    // Reusable scratch vectors avoid hundreds of thousands of allocations while baking the map.
    this._point = new THREE.Vector3();
    this._towardB = new THREE.Vector3();
    this._velocityA = new THREE.Vector3();
    this._velocityB = new THREE.Vector3();
    this._relative = new THREE.Vector3();
  }

  sampleDirection(direction) {
    const point = this._point;
    if (direction.isVector3) point.copy(direction).normalize();
    else point.set(direction[0], direction[1], direction[2]).normalize();
    let first = -1, second = -1;
    let firstDot = -Infinity, secondDot = -Infinity;
    for (let i = 0; i < this._plateVectors.length; i++) {
      const dot = point.dot(this._plateVectors[i].center);
      if (dot > firstDot) {
        second = first; secondDot = firstDot;
        first = i; firstDot = dot;
      } else if (dot > secondDot) {
        second = i; secondDot = dot;
      }
    }
    if (second < 0) return { plateId: first, convergence: 0, divergence: 0, shear: 0, boundary: 0 };

    const plateA = this._plateVectors[first];
    const plateB = this._plateVectors[second];
    const towardB = this._towardB.copy(plateB.center).addScaledVector(point, -plateB.center.dot(point));
    if (towardB.lengthSq() < 1e-10) {
      const useXAxis = Math.abs(point.x) < 0.8;
      towardB.set(useXAxis ? 1 : 0, useXAxis ? 0 : 1, 0).cross(point);
    }
    towardB.normalize();

    // v = omega x r; radius converts angular velocity to km/Myr.
    const velocityA = this._velocityA.copy(plateA.omega).cross(point).multiplyScalar(this.radiusKm);
    const velocityB = this._velocityB.copy(plateB.omega).cross(point).multiplyScalar(this.radiusKm);
    const relative = this._relative.subVectors(velocityA, velocityB);
    const normalSpeed = relative.dot(towardB);
    const shearSpeed = Math.sqrt(Math.max(0, relative.lengthSq() - normalSpeed * normalSpeed));
    const angularGap = Math.acos(THREE.MathUtils.clamp(secondDot, -1, 1))
                    - Math.acos(THREE.MathUtils.clamp(firstDot, -1, 1));
    const boundary = 1 - THREE.MathUtils.smoothstep(angularGap, 0.0015, 0.040);
    const convergence = boundary * THREE.MathUtils.clamp(normalSpeed / 85, 0, 1);
    const divergence = boundary * THREE.MathUtils.clamp(-normalSpeed / 85, 0, 1);
    const shear = boundary * THREE.MathUtils.clamp(shearSpeed / 85, 0, 1);
    return { plateId: first, neighborPlateId: second, convergence, divergence, shear, boundary };
  }

  createTexture(THREERef = THREE, width = 512, height = 256) {
    const data = new Uint8Array(width * height * 4);
    const direction = new THREERef.Vector3();
    for (let y = 0; y < height; y++) {
      const latitude = ((y + 0.5) / height - 0.5) * Math.PI;
      const cosLat = Math.cos(latitude);
      for (let x = 0; x < width; x++) {
        const longitude = ((x + 0.5) / width - 0.5) * Math.PI * 2;
        direction.set(cosLat * Math.cos(longitude), Math.sin(latitude), cosLat * Math.sin(longitude));
        const field = this.sampleDirection(direction);
        const offset = (y * width + x) * 4;
        data[offset] = Math.round(field.convergence * 255);
        data[offset + 1] = Math.round(field.divergence * 255);
        data[offset + 2] = Math.round(field.shear * 255);
        data[offset + 3] = 255;
      }
    }
    const texture = new THREERef.DataTexture(data, width, height, THREERef.RGBAFormat);
    texture.wrapS = THREERef.RepeatWrapping;
    texture.wrapT = THREERef.ClampToEdgeWrapping;
    texture.magFilter = THREERef.LinearFilter;
    texture.minFilter = THREERef.LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.colorSpace = THREERef.NoColorSpace;
    texture.needsUpdate = true;
    return texture;
  }

  getSummary() {
    return {
      plateCount: this.plates.length,
      plates: this.plates.map(({ id, speedCmPerYear }) => ({ id, speedCmPerYear: Number(speedCmPerYear.toFixed(2)) })),
      units: 'cm/year',
      model: 'spherical Voronoi cells with rigid-plate Euler-pole motion'
    };
  }
}

export function createTectonicEngine(options = {}) {
  return new TectonicEngine(options);
}
