import * as THREE from 'three';

/**
 * Newtonian gravity for a spherical planet.
 * surfaceGravity is the measured acceleration at planetRadius; using
 * mu = g_surface * R^2 gives the inverse-square field outside the planet.
 */
export function getPlanetGravity(
  position,
  planetCenter,
  surfaceGravity = 9.81,
  target = new THREE.Vector3(),
  planetRadius = 7645
) {
  target.subVectors(planetCenter, position);
  const distanceSq = Math.max(target.lengthSq(), 1);
  const radiusSq = planetRadius * planetRadius;
  const acceleration = surfaceGravity * radiusSq / distanceSq;
  return target.normalize().multiplyScalar(acceleration);
}

/** Atmospheric wind acceleration, faded smoothly outside the dense atmosphere. */
export function getAtmosphericWindAcceleration(
  position,
  planetCenter,
  windDirection,
  intensity = 1,
  atmosphereHeight = 900,
  target = new THREE.Vector3(),
  planetRadius = 7645
) {
  const altitude = Math.max(0, position.distanceTo(planetCenter) - planetRadius);
  const density = 1 - THREE.MathUtils.smoothstep(altitude, atmosphereHeight * 0.45, atmosphereHeight);
  if (density <= 0 || intensity <= 0) return target.set(0, 0, 0);
  return target.copy(windDirection).normalize().multiplyScalar(18 * density * intensity);
}

/**
 * Simplified cyclone pull for nearby craft/loose objects.
 * Tangential flow and inward pull increase near the vortex centre.
 */
export function getCycloneAcceleration(
  position,
  cycloneCenter,
  cycloneUp,
  strength = 1,
  radius = 1200,
  target = new THREE.Vector3()
) {
  const offset = target.subVectors(cycloneCenter, position);
  const distance = offset.length();
  if (distance >= radius || distance < 1) return target.set(0, 0, 0);
  const falloff = 1 - distance / radius;
  const inward = offset.normalize().multiplyScalar(24 * strength * falloff * falloff);
  const tangent = new THREE.Vector3().crossVectors(cycloneUp, offset.clone().negate()).normalize()
    .multiplyScalar(36 * strength * falloff);
  return inward.add(tangent);
}

/**
 * Lightweight proximity-based collider activation.
 * Supply entries as { object3D, createCollider, removeCollider }.
 * The actual rigid-body implementation can later be connected to Rapier or
 * another physics engine without changing the planet gravity interface.
 */
export class DynamicColliderManager {
  constructor({ activationRadius = 200, refreshInterval = 0.2 } = {}) {
    this.activationRadius = activationRadius;
    this.refreshInterval = refreshInterval;
    this.elapsed = 0;
    this.entries = new Set();
  }

  register(entry) {
    if (!entry?.object3D || typeof entry.createCollider !== 'function') {
      throw new Error('Collider entry needs object3D and createCollider().');
    }
    entry.active = false;
    this.entries.add(entry);
    return () => this.unregister(entry);
  }

  unregister(entry) {
    if (!this.entries.has(entry)) return;
    if (entry.active && typeof entry.removeCollider === 'function') entry.removeCollider();
    entry.active = false;
    this.entries.delete(entry);
  }

  update(deltaSeconds, playerPosition) {
    this.elapsed += deltaSeconds;
    if (this.elapsed < this.refreshInterval) return;
    this.elapsed = 0;
    const limitSq = this.activationRadius * this.activationRadius;
    for (const entry of this.entries) {
      const close = entry.object3D.getWorldPosition(_worldPosition)
        .distanceToSquared(playerPosition) <= limitSq;
      if (close && !entry.active) {
        entry.createCollider();
        entry.active = true;
      } else if (!close && entry.active) {
        if (typeof entry.removeCollider === 'function') entry.removeCollider();
        entry.active = false;
      }
    }
  }

  dispose() {
    for (const entry of [...this.entries]) this.unregister(entry);
  }
}

const _worldPosition = new THREE.Vector3();
