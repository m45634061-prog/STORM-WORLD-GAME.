import * as THREE from 'three';

export function getPlanetGravity(position, planetCenter, gravity = 9.81, target = new THREE.Vector3()) {
  target.subVectors(planetCenter, position);
  const distanceSq = Math.max(target.lengthSq(), 0.000001);
  return target.normalize().multiplyScalar(gravity);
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
