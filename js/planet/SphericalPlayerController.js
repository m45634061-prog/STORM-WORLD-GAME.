import * as THREE from 'three';
import { createTerrainHeightSampler } from './TerrainHeightSampler.js';

/**
 * Lightweight spherical first-person controller for Tempestas-4.
 * Movement is integrated in planet-local space so the surface and gravity
 * rotate together with the planet. Ground contact follows the same CPU
 * terrain-height function used to place vegetation and crystals.
 */
export class SphericalPlayerController {
  constructor({
    camera,
    planet,
    radius,
    gravity = 11.2815,
    geographyMask,
    orbitControls,
    tectonicMask = null,
    environmentProvider = null,
    noiseScale = 1.25,
    surfaceOffset = 0.12,
    eyeHeight = 1.65,
    moveAcceleration = 95,
    maxSpeed = 58,
    jumpSpeed = 54,
    viewElement = null
  }) {
    this.camera = camera;
    this.planet = planet;
    this.radius = radius;
    this.gravity = gravity;
    this.geographyMask = geographyMask;
    this.tectonicMask = typeof tectonicMask === 'number' ? null : tectonicMask;
    this.orbitControls = orbitControls;
    this.environmentProvider = environmentProvider;
    this.surfaceOffset = surfaceOffset;
    // Backward compatibility: the old second positional argument was noiseScale.
    if (typeof tectonicMask === 'number') noiseScale = tectonicMask;
    this.terrainSampler = createTerrainHeightSampler(geographyMask, this.tectonicMask, noiseScale);
    this.surfaceRadius = radius + surfaceOffset;
    this.eyeHeight = eyeHeight;
    this.moveAcceleration = moveAcceleration;
    this.maxSpeed = maxSpeed;
    this.jumpSpeed = jumpSpeed;
    this.viewElement = viewElement;
    this.pitch = 0;
    this.pointerId = null;
    this.lastPointer = new THREE.Vector2();
    this.active = false;
    this.grounded = true;
    this.energy = 100;
    this.position = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.up = new THREE.Vector3();
    this.heading = new THREE.Vector3();
    this.right = new THREE.Vector3();
    this.move = new THREE.Vector2();
    this.keys = new Set();
    this.jumpQueued = false;
    this._worldEye = new THREE.Vector3();
    this._worldForward = new THREE.Vector3();
    this._worldUp = new THREE.Vector3();
    this._localTarget = new THREE.Vector3();
    this._imageData = null;
    this._terrainSampleElapsed = 0;
    this.acidExposure = false;
    this._bindInput();
  }

  _terrainEnvironment() {
    return typeof this.environmentProvider === 'function'
      ? (this.environmentProvider() || {})
      : (this.environmentProvider || {});
  }

  _bindInput() {
    this._onKeyDown = event => {
      const key = event.key.toLowerCase();
      if (['w','a','s','d','arrowup','arrowdown','arrowleft','arrowright',' '].includes(key)) {
        event.preventDefault();
        this.keys.add(key);
        if (key === ' ') this.jumpQueued = true;
      }
    };
    this._onKeyUp = event => this.keys.delete(event.key.toLowerCase());
    this._onBlur = () => this.keys.clear();
    window.addEventListener('keydown', this._onKeyDown, { passive: false });
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('blur', this._onBlur);
    this._onPointerDown = event => {
      if (!this.active || event.button !== 0) return;
      this.pointerId = event.pointerId;
      this.lastPointer.set(event.clientX,event.clientY);
      this.viewElement?.setPointerCapture?.(event.pointerId);
    };
    this._onPointerMove = event => {
      if (!this.active || event.pointerId !== this.pointerId) return;
      const dx = event.clientX - this.lastPointer.x;
      const dy = event.clientY - this.lastPointer.y;
      this.lastPointer.set(event.clientX,event.clientY);
      this.heading.applyAxisAngle(this.up, -dx * 0.0045).normalize();
      this.pitch = Math.max(-0.85,Math.min(0.85,this.pitch - dy * 0.003));
    };
    this._onPointerUp = event => {
      if (event.pointerId === this.pointerId) this.pointerId = null;
    };
    this.viewElement?.addEventListener('pointerdown',this._onPointerDown);
    this.viewElement?.addEventListener('pointermove',this._onPointerMove);
    this.viewElement?.addEventListener('pointerup',this._onPointerUp);
    this.viewElement?.addEventListener('pointercancel',this._onPointerUp);

    this._moveButtonBindings = [];
    this._moveButtons = [...document.querySelectorAll('[data-move]')];
    this._moveButtons.forEach(button => {
      const direction = button.dataset.move;
      const press = event => {
        event.preventDefault();
        button.setPointerCapture?.(event.pointerId);
        this.keys.add('pad:' + direction);
      };
      const release = () => this.keys.delete('pad:' + direction);
      button.addEventListener('pointerdown', press);
      button.addEventListener('pointerup', release);
      button.addEventListener('pointercancel', release);
      button.addEventListener('lostpointercapture', release);
      this._moveButtonBindings.push({ button, press, release });
    });
    this._jumpButton = document.getElementById('jumpButton');
    this._onJumpPointerDown = event => {
      event.preventDefault();
      this.jumpQueued = true;
    };
    this._jumpButton?.addEventListener('pointerdown', this._onJumpPointerDown);
  }

  _findGreenLandDirection() {
    const canvas = this.geographyMask?.image;
    if (!canvas?.getContext) return new THREE.Vector3(1, 0, 0);
    const context = canvas.getContext('2d', { willReadFrequently: true });
    const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
    const width = canvas.width;
    const height = canvas.height;
    // Camera coordinates are world-space; convert them to planet-local space
    // before comparing against directions sampled from the geography mask.
    this.planet.updateMatrixWorld(true);
    const preferred = this.planet.worldToLocal(
      this.camera.getWorldPosition(new THREE.Vector3())
    ).normalize();
    let bestScore = -Infinity;
    let best = new THREE.Vector3(1, 0, 0);

    // Sparse one-time scan: prefer humid lowland land near the initial view.
    for (let y = 2; y < height; y += 3) {
      for (let x = 2; x < width; x += 3) {
        const i = (y * width + x) * 4;
        const land = data[i] / 255;
        const green = data[i + 1] / 255;
        if (land < 0.78 || green < 0.22) continue;
        const lon = ((x / width) - 0.5) * Math.PI * 2;
        const lat = (0.5 - y / height) * Math.PI;
        const candidate = new THREE.Vector3(
          Math.cos(lat) * Math.cos(lon),
          Math.sin(lat),
          Math.cos(lat) * Math.sin(lon)
        );
        const proximity = candidate.dot(preferred);
        const score = proximity * 0.72 + green * 0.28;
        if (score > bestScore) {
          bestScore = score;
          best.copy(candidate);
        }
      }
    }
    return best;
  }

  start() {
    if (this.active) return;
    const spawnDirection = this._findGreenLandDirection();
    this.surfaceRadius = this.radius + Math.max(this.terrainSampler.getHeight(spawnDirection, this._terrainEnvironment()), 3.2) + this.surfaceOffset;
    this.position.copy(spawnDirection).multiplyScalar(this.surfaceRadius);
    this.up.copy(spawnDirection);
    this.heading.set(0, 0, -1).addScaledVector(this.up, this.up.z);
    if (this.heading.lengthSq() < 0.0001) {
      this.heading.set(1, 0, 0).addScaledVector(this.up, -this.up.x);
    }
    this.heading.normalize();
    this.pitch = 0;
    this.velocity.set(0, 0, 0);
    this.grounded = true;
    this.active = true;
    this.keys.clear();
    if (this.orbitControls) this.orbitControls.enabled = false;
    this._updateCamera();
    document.body.classList.add('player-active');
    const tag = document.getElementById('playerTag');
    if (tag) tag.textContent = 'المستكشف · وضع الاستكشاف · 1.15 g';
  }

  stop() {
    if (!this.active) return;
    this.active = false;
    this.keys.clear();
    if (this.orbitControls) {
      this.orbitControls.enabled = true;
      this.orbitControls.target.set(0, 0, 0);
    }
    const direction = this.position.clone().normalize();
    const localCameraPosition = direction.clone().multiplyScalar(this.radius + 2200);
    const worldCameraPosition = this.planet.localToWorld(localCameraPosition);
    const worldCenter = this.planet.localToWorld(new THREE.Vector3(0,0,0));
    const worldUp = worldCameraPosition.clone().sub(worldCenter).normalize();
    this.camera.position.copy(worldCameraPosition);
    this.camera.up.copy(worldUp);
    this.camera.lookAt(worldCenter);
    this.orbitControls?.target.copy(worldCenter);
    this.camera.updateMatrixWorld();
    this.orbitControls?.update();
    document.body.classList.remove('player-active');
    const tag = document.getElementById('playerTag');
    if (tag) tag.textContent = 'المستكشف · وضع المشاهدة';
  }

  _readMovement() {
    const forward = this.keys.has('w') || this.keys.has('arrowup') || this.keys.has('pad:forward');
    const backward = this.keys.has('s') || this.keys.has('arrowdown') || this.keys.has('pad:back');
    const left = this.keys.has('a') || this.keys.has('arrowleft') || this.keys.has('pad:left');
    const right = this.keys.has('d') || this.keys.has('arrowright') || this.keys.has('pad:right');
    this.move.set((right ? 1 : 0) - (left ? 1 : 0), (forward ? 1 : 0) - (backward ? 1 : 0));
    if (this.move.lengthSq() > 1) this.move.normalize();
  }

  update(delta, tideLevel = 3.2) {
    if (!this.active) return;
    const dt = Math.min(delta, 0.033);
    this.up.copy(this.position).normalize();
    this._readMovement();

    // Keep heading tangent to the local spherical surface.
    this.heading.addScaledVector(this.up, -this.heading.dot(this.up)).normalize();
    this.right.crossVectors(this.heading, this.up).normalize();
    const moveDirection = new THREE.Vector3()
      .addScaledVector(this.heading, this.move.y)
      .addScaledVector(this.right, this.move.x);
    if (moveDirection.lengthSq() > 0) {
      this.velocity.addScaledVector(moveDirection.normalize(), this.moveAcceleration * dt);
    }

    const radialSpeed = this.velocity.dot(this.up);
    const tangentVelocity = this.velocity.clone().addScaledVector(this.up, -radialSpeed);
    tangentVelocity.multiplyScalar(Math.exp(-4.2 * dt));
    if (tangentVelocity.length() > this.maxSpeed) tangentVelocity.setLength(this.maxSpeed);
    this.velocity.copy(tangentVelocity).addScaledVector(this.up, radialSpeed);

    if (this.jumpQueued && this.grounded) {
      this.velocity.addScaledVector(this.up, this.jumpSpeed);
      this.grounded = false;
    }
    this.jumpQueued = false;

    // Correct inverse-square gravity, using the configured 5.642 km planetary radius.
    const distance = Math.max(this.position.length(), this.radius);
    const gravityNow = this.gravity * (this.radius * this.radius) / (distance * distance);
    this.velocity.addScaledVector(this.up, -gravityNow * dt);
    this.position.addScaledVector(this.velocity, dt);

    const surfaceDirection = this.position.clone().normalize();
    this._terrainSampleElapsed += dt;
    if (this._terrainSampleElapsed >= 0.08) {
      const terrainHeight = this.terrainSampler.getHeight(surfaceDirection, this._terrainEnvironment());
      const biome = this.terrainSampler.getBiome(surfaceDirection);
      this.acidExposure = biome[0] < 0.30 || terrainHeight < tideLevel;
      const terrainDelta = this._terrainSampleElapsed;
      this.surfaceRadius = this.radius + Math.max(terrainHeight, tideLevel) + this.surfaceOffset;
      this.energy = this.acidExposure
        ? Math.max(0, this.energy - terrainDelta * 8)
        : Math.min(100, this.energy + terrainDelta * 0.35);
      this._terrainSampleElapsed = 0;
    }
    const newRadius = this.position.length();
    if (newRadius <= this.surfaceRadius) {
      this.position.setLength(this.surfaceRadius);
      this.up.copy(this.position).normalize();
      const inwardSpeed = this.velocity.dot(this.up);
      if (inwardSpeed < 0) this.velocity.addScaledVector(this.up, -inwardSpeed);
      this.grounded = true;
    } else {
      this.grounded = false;
    }
    this._updateCamera();
  }

  _updateCamera() {
    this.planet.updateMatrixWorld(true);
    this.up.copy(this.position).normalize();
    this.heading.addScaledVector(this.up, -this.heading.dot(this.up)).normalize();
    this._localTarget.copy(this.position).addScaledVector(this.up, this.eyeHeight);
    this._worldEye.copy(this.planet.localToWorld(this._localTarget.clone()));
    const lookDirection = this.heading.clone().multiplyScalar(Math.cos(this.pitch))
      .addScaledVector(this.up, Math.sin(this.pitch)).normalize();
    const worldForwardPoint = this.planet.localToWorld(
      this._localTarget.clone().add(lookDirection)
    );
    const worldUpPoint = this.planet.localToWorld(
      this._localTarget.clone().add(this.up)
    );
    this._worldForward.copy(worldForwardPoint).sub(this._worldEye).normalize();
    this._worldUp.copy(worldUpPoint).sub(this._worldEye).normalize();
    this.camera.position.copy(this._worldEye);
    this.camera.up.copy(this._worldUp);
    this.camera.lookAt(this._worldEye.clone().addScaledVector(this._worldForward, 100));
    this.camera.updateMatrixWorld();
  }

  dispose() {
    this.stop();
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('blur', this._onBlur);
    this.viewElement?.removeEventListener('pointerdown',this._onPointerDown);
    this.viewElement?.removeEventListener('pointermove',this._onPointerMove);
    this.viewElement?.removeEventListener('pointerup',this._onPointerUp);
    this.viewElement?.removeEventListener('pointercancel',this._onPointerUp);
    for (const binding of this._moveButtonBindings || []) {
      binding.button.removeEventListener('pointerdown', binding.press);
      binding.button.removeEventListener('pointerup', binding.release);
      binding.button.removeEventListener('pointercancel', binding.release);
      binding.button.removeEventListener('lostpointercapture', binding.release);
    }
    this._jumpButton?.removeEventListener('pointerdown', this._onJumpPointerDown);
  }
}
