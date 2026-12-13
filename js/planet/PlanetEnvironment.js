import * as THREE from 'three';

/**
 * Tempestas-4 local solar day: 24 real minutes per full day.
 * The axis tilt is applied to the apparent sun path, not to the planet's
 * story geography.
 */
export class PlanetaryClock {
  constructor({ secondsPerGameHour = 60, startHour = 8, axialTiltDegrees = 23.8 } = {}) {
    this.secondsPerGameHour = secondsPerGameHour;
    this.gameHour = ((startHour % 24) + 24) % 24;
    this.axialTilt = THREE.MathUtils.degToRad(axialTiltDegrees);
    this.elapsed = 0;
  }

  update(deltaSeconds) {
    this.elapsed += deltaSeconds;
    this.gameHour = (this.gameHour + deltaSeconds / this.secondsPerGameHour) % 24;
    return this.snapshot();
  }

  snapshot() {
    const hourAngle = ((this.gameHour - 12) / 24) * Math.PI * 2;
    const sunDirection = new THREE.Vector3(
      Math.sin(hourAngle) * Math.cos(this.axialTilt),
      Math.cos(hourAngle),
      Math.sin(hourAngle) * Math.sin(this.axialTilt)
    ).normalize();
    const daylight = THREE.MathUtils.clamp(sunDirection.y * 2.4 + 0.12, 0, 1);
    return {
      hour: this.gameHour,
      isDay: sunDirection.y > 0,
      sunHeight: sunDirection.y,
      sunDirection,
      daylight,
      dayProgress: this.gameHour / 24
    };
  }
}

/**
 * Coupled storm cycle, storm surge and local lighting.
 * One complete magnetic-storm cycle lasts 20 real minutes by default.
 */
export class PlanetWeatherSystem {
  constructor({
    scene,
    sunLight = null,
    dayColor = 0xffa45c,
    nightColor = 0x080a18,
    stormColor = 0x171b2b,
    transitionHours = 1.5,
    stormCycleSeconds = 1200,
    maxStormSurge = 3.2,
    preserveBackground = false
  } = {}) {
    this.scene = scene;
    this.sunLight = sunLight;
    this.dayColor = new THREE.Color(dayColor);
    this.nightColor = new THREE.Color(nightColor);
    this.stormColor = new THREE.Color(stormColor);
    this.transitionHours = transitionHours;
    this.stormCycleSeconds = stormCycleSeconds;
    this.maxStormSurge = maxStormSurge;
    this.preserveBackground = preserveBackground;
    this.currentWeather = 'calm';
    this.manualStormIntensity = null;
    this.currentStormIntensity = 0;
    this.elapsed = 0;
    this.state = { stormIntensity: 0, tideLevel: 3.2, cycloneActivity: 0 };
  }

  setStorm(intensity = 1) {
    this.manualStormIntensity = THREE.MathUtils.clamp(intensity, 0, 1);
  }

  update(deltaSeconds, clockState) {
    if (!clockState || !this.scene) return this.state;
    this.elapsed += deltaSeconds;

    const phase = (this.elapsed % this.stormCycleSeconds) / this.stormCycleSeconds;
    const build = THREE.MathUtils.smoothstep(phase, 0.16, 0.52);
    const decay = 1 - THREE.MathUtils.smoothstep(phase, 0.62, 0.94);
    const naturalStorm = 0.08 + 0.82 * build * decay;
    const requestedStorm = this.manualStormIntensity === null
      ? naturalStorm
      : this.manualStormIntensity;
    const stormBlend = 1 - Math.exp(-deltaSeconds * 1.35);
    this.currentStormIntensity += (requestedStorm - this.currentStormIntensity) * stormBlend;
    const stormIntensity = this.currentStormIntensity;
    const tideWave = Math.sin(phase * Math.PI * 2 - Math.PI / 2);
    const tideLevel = 3.2 + tideWave * 0.6 + stormIntensity * this.maxStormSurge;
    const cycloneActivity = THREE.MathUtils.smoothstep(stormIntensity, 0.48, 0.88);

    this.state = { phase, stormIntensity, tideLevel, cycloneActivity };
    this.currentWeather = stormIntensity > 0.48 ? 'electromagnetic-storm' : 'unstable';

    const daylightBlend = THREE.MathUtils.smoothstep(clockState.daylight, 0.02, 0.92);
    // Tempestas-4 can keep a fixed black space backdrop so stars and constellations
    // remain visible; lighting and storm intensity still evolve on the planet.
    if (!this.preserveBackground) {
      const target = this.nightColor.clone().lerp(this.dayColor, daylightBlend);
      target.lerp(this.stormColor, stormIntensity * 0.72);
      if (this.scene.background?.isColor) this.scene.background.copy(target);
      else this.scene.background = target;
    }

    if (this.sunLight) {
      const direction = clockState.sunDirection || new THREE.Vector3(0, 1, 0);
      this.sunLight.position.copy(direction).multiplyScalar(30000);
      this.sunLight.intensity = (0.10 + daylightBlend * 2.65) * (1 - stormIntensity * 0.68);
    }
    return this.state;
  }
}
