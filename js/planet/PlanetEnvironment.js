import * as THREE from 'three';

/**
 * Tempestas-4 clock: one real minute equals one in-game hour.
 * A complete 24-hour day therefore lasts 24 real minutes.
 */
export class PlanetaryClock {
  constructor({ secondsPerGameHour = 60, startHour = 8 } = {}) {
    this.secondsPerGameHour = secondsPerGameHour;
    this.gameHour = ((startHour % 24) + 24) % 24;
    this.elapsed = 0;
  }

  update(deltaSeconds) {
    this.elapsed += deltaSeconds;
    this.gameHour = (this.gameHour + deltaSeconds / this.secondsPerGameHour) % 24;
    return this.snapshot();
  }

  snapshot() {
    const daylight = this.gameHour >= 6 && this.gameHour < 18;
    const daylightPhase = (this.gameHour - 6) / 12;
    const sunHeight = Math.sin(daylightPhase * Math.PI);
    return {
      hour: this.gameHour,
      isDay: daylight,
      sunHeight: daylight ? Math.max(0, sunHeight) : -0.35,
      dayProgress: this.gameHour / 24
    };
  }
}

export class PlanetWeatherSystem {
  constructor({
    scene,
    sunLight = null,
    dayColor = 0xffa45c,
    nightColor = 0x30204f,
    transitionHours = 1.5
  } = {}) {
    this.scene = scene;
    this.sunLight = sunLight;
    this.dayColor = new THREE.Color(dayColor);
    this.nightColor = new THREE.Color(nightColor);
    this.transitionHours = transitionHours;
    this.currentWeather = 'calm';
    this.stormIntensity = 0;
  }

  setStorm(intensity = 1) {
    this.stormIntensity = THREE.MathUtils.clamp(intensity, 0, 1);
    this.currentWeather = this.stormIntensity > 0.05 ? 'electromagnetic-storm' : 'calm';
  }

  update(clockState) {
    if (!clockState || !this.scene) return;
    const h = clockState.hour;
    const distanceFromDayMidpoint = Math.min(
      Math.abs(h - 12),
      24 - Math.abs(h - 12)
    );
    const blend = THREE.MathUtils.smoothstep(
      distanceFromDayMidpoint,
      6 - this.transitionHours,
      6 + this.transitionHours
    );
    const target = this.dayColor.clone().lerp(this.nightColor, blend);
    target.lerp(new THREE.Color(0x252a39), this.stormIntensity * 0.65);
    if (this.scene.background?.isColor) this.scene.background.copy(target);
    else this.scene.background = target;
    if (this.sunLight) {
      this.sunLight.intensity = (0.35 + clockState.sunHeight * 2.2) * (1 - this.stormIntensity * 0.55);
    }
  }
}
