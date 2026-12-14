import * as THREE from 'three';

/**
 * Compressed orbital clock for Tempestas-4.
 * Solar day: 8 real minutes. Lunar orbit: 14 minutes. Orbital year: 27 minutes.
 */
export class PlanetaryClock {
  constructor({
    secondsPerGameHour = 20,
    startHour = 12,
    axialTiltDegrees = 23.8,
    lunarOrbitSeconds = 840,
    orbitalYearSeconds = 1620
  } = {}) {
    this.secondsPerGameHour = secondsPerGameHour;
    this.gameHour = ((startHour % 24) + 24) % 24;
    this.axialTilt = THREE.MathUtils.degToRad(axialTiltDegrees);
    this.lunarOrbitSeconds = lunarOrbitSeconds;
    this.orbitalYearSeconds = orbitalYearSeconds;
    this.elapsed = 0;
  }

  update(deltaSeconds) {
    this.elapsed += deltaSeconds;
    this.gameHour = (this.gameHour + deltaSeconds / this.secondsPerGameHour) % 24;
    return this.snapshot();
  }

  snapshot() {
    const hourAngle = ((this.gameHour - 12) / 24) * Math.PI * 2;
    const yearProgress = (this.elapsed % this.orbitalYearSeconds) / this.orbitalYearSeconds;
    const lunarPhase = (this.elapsed % this.lunarOrbitSeconds) / this.lunarOrbitSeconds;
    const seasonalDeclination = Math.sin(yearProgress * Math.PI * 2) * this.axialTilt;
    const sunDirection = new THREE.Vector3(
      Math.sin(hourAngle) * Math.cos(seasonalDeclination),
      Math.cos(hourAngle) * Math.cos(seasonalDeclination) + Math.sin(seasonalDeclination),
      Math.sin(seasonalDeclination)
    ).normalize();
    const daylight = THREE.MathUtils.clamp(sunDirection.y * 2.4 + 0.12, 0, 1);
    return {
      hour: this.gameHour,
      isDay: sunDirection.y > 0,
      sunHeight: sunDirection.y,
      sunDirection,
      daylight,
      dayProgress: this.gameHour / 24,
      lunarPhase,
      yearProgress,
      seasonalDeclination
    };
  }
}

/**
 * Automatic four-minute storm cycle:
 * 2:00 calm, 0:30 warning, 1:00 peak, 0:30 retreat.
 * Lunar phase drives the tide; storms amplify the surge.
 */
export class PlanetWeatherSystem {
  constructor({
    scene,
    sunLight = null,
    ambientLight = null,
    hemisphereLight = null,
    dayColor = 0xffa45c,
    nightColor = 0x080a18,
    stormColor = 0x100018,
    stormCycleSeconds = 240,
    maxStormSurge = 3.2,
    preserveBackground = false
  } = {}) {
    this.scene = scene;
    this.sunLight = sunLight;
    this.ambientLight = ambientLight;
    this.hemisphereLight = hemisphereLight;
    this.dayColor = new THREE.Color(dayColor);
    this.nightColor = new THREE.Color(nightColor);
    this.stormColor = new THREE.Color(stormColor);
    this.stormCycleSeconds = stormCycleSeconds;
    this.maxStormSurge = maxStormSurge;
    this.preserveBackground = preserveBackground;
    this.currentWeather = 'calm';
    this.currentStormIntensity = 0;
    this.elapsed = 0;
    this.state = { phase: 0, stage: 'calm', stormIntensity: 0, tideLevel: 3.2, cycloneActivity: 0, stormDarkness: 0 };
  }

  update(deltaSeconds, clockState) {
    if (!clockState || !this.scene) return this.state;
    this.elapsed += deltaSeconds;

    const cycleTime = this.elapsed % this.stormCycleSeconds;
    let stage = 'calm';
    let requestedStorm = 0.025;
    if (cycleTime >= 120 && cycleTime < 150) {
      stage = 'warning';
      requestedStorm = 0.08 + THREE.MathUtils.smoothstep(cycleTime, 120, 150) * 0.48;
    } else if (cycleTime >= 150 && cycleTime < 210) {
      stage = 'peak';
      const peakPulse = 0.94 + Math.sin((cycleTime - 150) / 60 * Math.PI) * 0.06;
      requestedStorm = peakPulse;
    } else if (cycleTime >= 210) {
      stage = 'retreat';
      requestedStorm = 0.12 + (1 - THREE.MathUtils.smoothstep(cycleTime, 210, 240)) * 0.82;
    }

    const stormBlend = 1 - Math.exp(-deltaSeconds * (stage === 'peak' ? 2.4 : 1.35));
    this.currentStormIntensity += (requestedStorm - this.currentStormIntensity) * stormBlend;
    const stormIntensity = this.currentStormIntensity;
    const lunarWave = Math.cos((clockState.lunarPhase ?? 0) * Math.PI * 2);
    const tideLevel = 3.2 + lunarWave * 0.6 + stormIntensity * this.maxStormSurge;
    const cycloneActivity = THREE.MathUtils.smoothstep(stormIntensity, 0.30, 0.82);
    const stormDarkness = THREE.MathUtils.smoothstep(stormIntensity, 0.34, 0.92);

    this.state = {
      phase: cycleTime / this.stormCycleSeconds,
      stage,
      stormIntensity,
      tideLevel,
      cycloneActivity,
      stormDarkness,
      lunarPhase: clockState.lunarPhase ?? 0,
      yearProgress: clockState.yearProgress ?? 0
    };
    this.currentWeather = stage === 'peak' ? 'electromagnetic-storm' : stage;

    const daylightBlend = THREE.MathUtils.smoothstep(clockState.daylight, 0.02, 0.92);
    if (!this.preserveBackground) {
      const target = this.nightColor.clone().lerp(this.dayColor, daylightBlend);
      target.lerp(this.stormColor, stormIntensity * 0.94);
      if (this.scene.background?.isColor) this.scene.background.copy(target);
      else this.scene.background = target;
    }

    if (this.sunLight) {
      const direction = clockState.sunDirection || new THREE.Vector3(0, 1, 0);
      this.sunLight.position.copy(direction).multiplyScalar(30000);
      this.sunLight.intensity = (0.10 + daylightBlend * 2.65) * (1 - stormDarkness * 0.96);
      this.sunLight.color.set(stage === 'peak' ? 0x8b42ff : stage === 'warning' ? 0xff3d18 : 0xfff0dc);
    }
    if (this.ambientLight) {
      this.ambientLight.intensity = THREE.MathUtils.lerp(0.28, 0.018, stormDarkness);
    }
    if (this.hemisphereLight) {
      this.hemisphereLight.intensity = THREE.MathUtils.lerp(0.82, 0.045, stormDarkness);
      this.hemisphereLight.color.set(stage === 'peak' ? 0x281044 : 0x777184);
      this.hemisphereLight.groundColor.set(stage === 'peak' ? 0x08020d : 0x17151d);
    }
    return this.state;
  }
}
