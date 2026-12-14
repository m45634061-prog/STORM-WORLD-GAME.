import * as THREE from 'three';

/** Tempestas-4 time: 18 physical hours per 20-minute gameplay day (54:1 compression). */
export class PlanetaryClock {
  constructor({secondsPerGameHour=50,startHour=12,axialTiltDegrees=23.8,lunarOrbitSeconds=21600,orbitalYearSeconds=259200,timeCompressionFactor=54,physicalDayHours=18}={}) {
    this.secondsPerGameHour=secondsPerGameHour;
    this.gameHour=((startHour%24)+24)%24;
    this.startHour=this.gameHour;
    this.axialTilt=THREE.MathUtils.degToRad(axialTiltDegrees);
    this.lunarOrbitSeconds=lunarOrbitSeconds;
    this.orbitalYearSeconds=orbitalYearSeconds;
    this.timeCompressionFactor=timeCompressionFactor;
    this.physicalDaySeconds=physicalDayHours*3600;
    this.daySeconds=this.secondsPerGameHour*24;
    this.elapsed=0;
  }
  update(deltaSeconds) {
    this.elapsed+=deltaSeconds;
    this.gameHour=(this.startHour+this.elapsed/this.secondsPerGameHour)%24;
    return this.snapshot();
  }
  snapshot() {
    const hourAngle=((this.gameHour-12)/24)*Math.PI*2;
    const yearProgress=(this.elapsed%this.orbitalYearSeconds)/this.orbitalYearSeconds;
    const lunarPhase=(this.elapsed%this.lunarOrbitSeconds)/this.lunarOrbitSeconds;
    const seasonalDeclination=Math.sin(yearProgress*Math.PI*2)*this.axialTilt;
    const sunDirection=new THREE.Vector3(
      Math.sin(hourAngle)*Math.cos(seasonalDeclination),
      Math.cos(hourAngle)*Math.cos(seasonalDeclination)+Math.sin(seasonalDeclination),
      Math.sin(seasonalDeclination)
    ).normalize();
    const daylight=THREE.MathUtils.clamp(sunDirection.y*2.4+0.12,0,1);
    const seasonIndex=Math.min(3,Math.floor(yearProgress*4));
    const seasonNames=['الربيع','الصيف','الخريف','الشتاء'];
    const daySecondsElapsed=(this.gameHour*this.secondsPerGameHour)%this.daySeconds;
    const monthSecondsElapsed=this.elapsed%this.lunarOrbitSeconds;
    return {
      hour:this.gameHour,isDay:sunDirection.y>0,sunHeight:sunDirection.y,sunDirection,daylight,
      dayProgress:daySecondsElapsed/this.daySeconds,daySecondsElapsed,
      lunarPhase,lunarMonthProgress:lunarPhase,monthSecondsElapsed,
      isFullMoon:Math.abs(lunarPhase-.5)<(1/60),
      yearProgress,seasonIndex,seasonName:seasonNames[seasonIndex],
      seasonProgress:(yearProgress*4)%1,seasonalDeclination,
      physicalElapsedSeconds:this.elapsed*this.timeCompressionFactor,
      physicalDayIndex:Math.floor((this.elapsed*this.timeCompressionFactor)/this.physicalDaySeconds),
      physicalYearDay:((this.elapsed*this.timeCompressionFactor)/this.physicalDaySeconds)%216,
      timeCompressionFactor:this.timeCompressionFactor
    };
  }
}

/** Daily 2-minute sunset storms and 5-minute full-moon superstorms, both with gradual buildup and fade-out. */
export class PlanetWeatherSystem {
  constructor({scene,sunLight=null,ambientLight=null,hemisphereLight=null,dayColor=0xffa45c,nightColor=0x080a18,stormColor=0x100018,maxStormSurge=3.2,preserveBackground=false}={}) {
    this.scene=scene;this.sunLight=sunLight;this.ambientLight=ambientLight;this.hemisphereLight=hemisphereLight;
    this.dayColor=new THREE.Color(dayColor);this.nightColor=new THREE.Color(nightColor);this.stormColor=new THREE.Color(stormColor);
    this.maxStormSurge=maxStormSurge;this.preserveBackground=preserveBackground;this.currentStormIntensity=0;
    this.state={stage:'calm',stormIntensity:0,tideLevel:3.2,cycloneActivity:0,stormDarkness:0,lunarStorm:0,sunsetStorm:0};
  }
  update(deltaSeconds,clockState) {
    if(!clockState||!this.scene)return this.state;
    const dayTime=clockState.daySecondsElapsed??0;
    const monthTime=clockState.monthSecondsElapsed??0;
    // Keep the full event windows exact: 120 seconds at sunset and 300 seconds around full moon.
    // Smooth envelopes make clouds, darkness and cyclones gather before peak intensity instead of popping in.
    const sunsetActive=dayTime>=900&&dayTime<1020;
    const lunarActive=monthTime>=10650&&monthTime<10950;
    const sunsetProgress=(dayTime-900)/120;
    const lunarProgress=(monthTime-10650)/300;
    const sunsetFade=sunsetActive?THREE.MathUtils.smoothstep(Math.min(sunsetProgress,1-sunsetProgress),0,0.24):0;
    const lunarFade=lunarActive?THREE.MathUtils.smoothstep(Math.min(lunarProgress,1-lunarProgress),0,0.22):0;
    const sunsetStorm=sunsetFade;
    const lunarStorm=lunarFade;
    const requestedStorm=Math.max(sunsetStorm*.82,lunarStorm);
    const stage=lunarActive?'major-lunar-storm':sunsetActive?'sunset-storm':'calm';
    const blend=1-Math.exp(-deltaSeconds*(requestedStorm>this.currentStormIntensity?0.75:0.55));
    this.currentStormIntensity+=(requestedStorm-this.currentStormIntensity)*blend;
    const stormIntensity=this.currentStormIntensity;
    // Directional lunar tides are calculated per surface point in the terrain
    // shader. This value is only the broad atmospheric storm-surge baseline.
    const tideLevel=3.2+stormIntensity*this.maxStormSurge;
    const cycloneActivity=THREE.MathUtils.smoothstep(stormIntensity,.30,.82);
    const stormDarkness=THREE.MathUtils.smoothstep(stormIntensity,.34,.92);
    this.state={phase:clockState.dayProgress,stage,stormIntensity,tideLevel,cycloneActivity,stormDarkness,sunsetStorm,lunarStorm,lunarPhase:clockState.lunarPhase,yearProgress:clockState.yearProgress};
    if(!this.preserveBackground) {
      const daylightBlend=THREE.MathUtils.smoothstep(clockState.daylight,.02,.92);
      const target=this.nightColor.clone().lerp(this.dayColor,daylightBlend);
      target.lerp(this.stormColor,stormIntensity*.94);
      if(this.scene.background?.isColor)this.scene.background.copy(target);else this.scene.background=target;
    }
    return this.state;
  }
}
