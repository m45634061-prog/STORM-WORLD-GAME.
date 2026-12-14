import * as THREE from 'three';

/** Tempestas-4: 20-minute day, 60-minute lunar month, 60-minute season, 4-hour year. */
export class PlanetaryClock {
  constructor({secondsPerGameHour=50,startHour=12,axialTiltDegrees=23.8,lunarOrbitSeconds=3600,orbitalYearSeconds=14400}={}) {
    this.secondsPerGameHour=secondsPerGameHour;
    this.gameHour=((startHour%24)+24)%24;
    this.startHour=this.gameHour;
    this.axialTilt=THREE.MathUtils.degToRad(axialTiltDegrees);
    this.lunarOrbitSeconds=lunarOrbitSeconds;
    this.orbitalYearSeconds=orbitalYearSeconds;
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
      seasonProgress:(yearProgress*4)%1,seasonalDeclination
    };
  }
}

/** Daily 2-minute sunset storms and a 2-minute full-moon superstorm each lunar month. */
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
    const sunsetStorm=dayTime>=900&&dayTime<1020?1:0;
    const lunarStorm=monthTime>=1740&&monthTime<1860?1:0;
    const requestedStorm=Math.max(sunsetStorm*.82,lunarStorm);
    const stage=lunarStorm?'major-lunar-storm':sunsetStorm?'sunset-storm':'calm';
    const blend=1-Math.exp(-deltaSeconds*(requestedStorm>this.currentStormIntensity?2.4:1.15));
    this.currentStormIntensity+=(requestedStorm-this.currentStormIntensity)*blend;
    const stormIntensity=this.currentStormIntensity;
    const fullMoonAlignment=Math.max(0,Math.cos((clockState.lunarPhase-.5)*Math.PI*2));
    const tideLevel=3.2+fullMoonAlignment*.6+stormIntensity*this.maxStormSurge+lunarStorm*4.0;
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
