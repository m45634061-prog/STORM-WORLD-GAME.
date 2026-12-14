import * as THREE from 'three';

export const planetTerrainVertexShader = `
  varying vec3 vPlanetDirection;
  varying float vLandMask;
  varying float vHeight;
  varying vec3 vWorldPosition;
  varying vec3 vPlanetPosition;
  varying float vMoisture;
  varying float vVolcanic;
  varying float vLatitude;
  varying float vGreenBiome;
  varying float vPlateauBiome;
  varying float vTectonicConvergence;
  varying float vTectonicDivergence;
  varying float vTectonicShear;
  uniform float uRadius;
  uniform float uRelief;
  uniform float uNoiseScale;
  uniform sampler2D uGeographyMask;
  uniform bool uUseGeographyMask;
  uniform sampler2D uTectonicMap;
  uniform bool uUseTectonicMap;
  uniform float uSeaLevel;
  uniform vec3 uMoonDir;
  uniform float uTidalAmp;
  varying float vLocalSeaLevel;

  vec3 mod289(vec3 x){ return x-floor(x*(1.0/289.0))*289.0; }
  vec4 mod289(vec4 x){ return x-floor(x*(1.0/289.0))*289.0; }
  vec4 permute(vec4 x){ return mod289(((x*34.0)+1.0)*x); }
  vec4 taylorInvSqrt(vec4 r){ return 1.79284291400159-0.85373472095314*r; }
  float noise3(vec3 v){
    const vec2 C=vec2(1.0/6.0,1.0/3.0);
    const vec4 D=vec4(0.0,0.5,1.0,2.0);
    vec3 i=floor(v+dot(v,C.yyy));
    vec3 x0=v-i+dot(i,C.xxx);
    vec3 g=step(x0.yzx,x0.xyz);
    vec3 l=1.0-g;
    vec3 i1=min(g.xyz,l.zxy);
    vec3 i2=max(g.xyz,l.zxy);
    vec3 x1=x0-i1+C.xxx;
    vec3 x2=x0-i2+C.yyy;
    vec3 x3=x0-D.yyy;
    i=mod289(i);
    vec4 p=permute(permute(permute(i.z+vec4(0.0,i1.z,i2.z,1.0))
      +i.y+vec4(0.0,i1.y,i2.y,1.0))+i.x+vec4(0.0,i1.x,i2.x,1.0));
    float n_=1.0/7.0;
    vec3 ns=n_*D.wyz-D.xzx;
    vec4 j=p-49.0*floor(p*ns.z*ns.z);
    vec4 x_=floor(j*ns.z);
    vec4 y_=floor(j-7.0*x_);
    vec4 x=x_*ns.x+ns.yyyy;
    vec4 y=y_*ns.x+ns.yyyy;
    vec4 h=1.0-abs(x)-abs(y);
    vec4 b0=vec4(x.xy,y.xy);
    vec4 b1=vec4(x.zw,y.zw);
    vec4 s0=floor(b0)*2.0+1.0;
    vec4 s1=floor(b1)*2.0+1.0;
    vec4 sh=-step(h,vec4(0.0));
    vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy;
    vec4 a1=b1.xzyw+s1.xzyw*sh.zzww;
    vec3 p0=vec3(a0.xy,h.x);
    vec3 p1=vec3(a0.zw,h.y);
    vec3 p2=vec3(a1.xy,h.z);
    vec3 p3=vec3(a1.zw,h.w);
    vec4 norm=taylorInvSqrt(vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3)));
    p0*=norm.x; p1*=norm.y; p2*=norm.z; p3*=norm.w;
    vec4 m=max(0.6-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.0);
    m=m*m;
    return 42.0*dot(m*m,vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));
  }

  float terrainFbm(vec3 p){
    float value = 0.0;
    float amplitude = 0.58;
    float frequency = 1.0;
    for(int octave=0; octave<4; octave++){
      float n = noise3(p * frequency);
      if(octave < 2){
        value += n * amplitude;                 // continental-scale relief
      } else {
        float ridge = 1.0 - abs(n);
        ridge = ridge * ridge;
        value += (ridge - 0.30) * amplitude * 0.55;
      }
      frequency *= 2.0;
      amplitude *= 0.5;
    }
    return value;
  }

  void main(){
    vec3 direction=normalize(position);
    vec2 geographicUV=vec2(atan(direction.z,direction.x)/6.2831853+0.5,
                            asin(clamp(direction.y,-1.0,1.0))/3.14159265+0.5);
    // One bilinear texture lookup per vertex. The 1024x512 mask already
    // carries smoothed coastlines, so the old 3x3 neighbourhood was redundant.
    vec4 geographyData=vec4(1.0,0.0,0.0,1.0);
    if(uUseGeographyMask){
      geographyData=texture2D(uGeographyMask, geographicUV);
    }
    vec4 tectonicData=vec4(0.0);
    if(uUseTectonicMap) tectonicData=texture2D(uTectonicMap, geographicUV);
    vTectonicConvergence=tectonicData.r;
    vTectonicDivergence=tectonicData.g;
    vTectonicShear=tectonicData.b;
    // Oceanic-oceanic convergence can build volcanic island arcs; retain the
    // approved continental cores while letting plate boundaries add new land.
    float baseLandMask=geographyData.r;
    float tectonicIslandArc=smoothstep(0.70,0.98,vTectonicConvergence)
                           *(1.0-baseLandMask)*0.58;
    float landMask=max(baseLandMask,tectonicIslandArc);
    vGreenBiome=geographyData.g;
    vPlateauBiome=geographyData.b;
    // Low-amplitude 3D domain warp breaks up repeated, stamp-like noise patterns.
    vec3 warp=vec3(
      noise3(direction*2.1+vec3(4.0,1.0,7.0)),
      noise3(direction*2.4+vec3(9.0,5.0,2.0)),
      noise3(direction*1.8+vec3(3.0,8.0,6.0))
    );
    vec3 terrainDirection=normalize(direction+warp*0.052);
    float macro=terrainFbm(terrainDirection*uNoiseScale);
    // Five octaves of fine rock structure: progressively smaller and less repetitive.
    float fineDetail=0.0;
    float detailAmplitude=1.0;
    float detailFrequency=2.5;
    for(int octave=0;octave<4;octave++){
      fineDetail+=noise3(terrainDirection*uNoiseScale*detailFrequency)*detailAmplitude;
      detailFrequency*=2.0;
      detailAmplitude*=0.5;
    }
    // Higher-frequency ridged bands form broken mountain chains instead of soft blobs.
    float ridgeA=pow(1.0-abs(noise3(terrainDirection*uNoiseScale*2.4)),2.0);
    float ridgeB=pow(1.0-abs(noise3(terrainDirection*uNoiseScale*4.6+vec3(11.0,4.0,7.0))),2.15);
    float ridgeC=pow(1.0-abs(noise3(terrainDirection*uNoiseScale*7.0+vec3(3.0,17.0,5.0))),2.3);
    // Large-scale continental relief: broad uplands remain readable from orbit,
    // while the higher-frequency terms add connected mountain systems.
    float continental=smoothstep(-0.18,0.48,macro);
    float mountainBelts=smoothstep(0.16,0.46,ridgeA+macro*0.30);
    // Keep terrain wavelengths above the vertex sampling limit. The former
    // high-frequency ridge/detail amplitudes aliased on the 96-segment base mesh,
    // producing needle-like spikes instead of continuous mountain slopes.
    float ridgeRelief=ridgeA*24.0+ridgeB*6.0+ridgeC*1.0;
    float inlandRelief=continental*28.0
                      +mountainBelts*48.0
                      +ridgeRelief
                      +fineDetail*0.35;
    // Plateau provinces rise into broad, gently uneven tablelands. Their edges
    // blend into surrounding terrain instead of forming artificial stair steps.
    float plateauField=noise3(terrainDirection*1.35+vec3(21.0,8.0,14.0));
    float plateauTop=105.0+plateauField*22.0
                    +noise3(terrainDirection*2.0+vec3(5.0,19.0,2.0))*7.0;
    float plateauWeight=smoothstep(0.30,0.76,vPlateauBiome)*0.82;
    inlandRelief=mix(inlandRelief,max(inlandRelief,plateauTop),plateauWeight);
    // Tectonic basins form broad, deep depressions without flattening whole regions.
    float basinField=noise3(terrainDirection*2.15+vec3(18.0,6.0,11.0));
    float basin=smoothstep(0.50,0.78,basinField)*(1.0-smoothstep(0.76,0.94,vPlateauBiome));
    // Broad, branching drainage corridors gently cut through elevated terrain.
    // The low-frequency signal avoids pixel-scale noise and keeps valleys continuous
    // at the current global mesh resolution.
    float valleySignal=1.0-abs(noise3(terrainDirection*3.15+vec3(12.0,23.0,5.0)));
    float valleyNetwork=smoothstep(0.76,0.94,valleySignal)
                       *smoothstep(45.0,180.0,inlandRelief)
                       *smoothstep(0.48,0.78,landMask);
    // Plate convergence builds long-lived orogenic belts; divergence creates rift valleys.
    // Heights are deliberately bounded to avoid needle peaks on the coarse global mesh.
    // Spread uplift across a broad orogenic belt and keep its amplitude compatible
    // with the current global mesh. Narrow, high-amplitude boundary samples caused
    // needle-like continental spikes on the coarse vertex grid.
    float convergenceBelt=smoothstep(0.10,0.90,vTectonicConvergence);
    float divergenceBelt=smoothstep(0.12,0.90,vTectonicDivergence);
    float tectonicUplift=convergenceBelt*smoothstep(0.28,0.72,landMask)*170.0;
    float tectonicRift=divergenceBelt*95.0;
    inlandRelief=clamp(inlandRelief-basin*22.0-valleyNetwork*18.0
                        +tectonicUplift-tectonicRift,-420.0,1450.0);
    // A wide, submerged shelf eases into low coastal land; no fixed uplift is applied to the whole continent.
    float coastalSlope=smoothstep(0.18,0.82,landMask);
    float rawHeight=-24.0+coastalSlope*(30.0+inlandRelief);
    // Render ocean and land on one continuous surface: submerged shelf stays below sea level,
    // while the visible mesh is clamped to the exact sea radius until land emerges.
    // Equilibrium tide: two opposing bulges aligned with the moon, with a
    // relative low-tide belt at 90 degrees. The same local sea level also
    // determines which low coastal terrain is temporarily submerged.
    float moonAlignment=dot(direction,normalize(uMoonDir));
    float tidalShape=0.5*(3.0*moonAlignment*moonAlignment-1.0);
    float localSeaLevel=uSeaLevel+tidalShape*uTidalAmp;
    // Smooth positive-part replaces the hard max() cliff at the waterline.
    // The 8 m transition softens the coast without flattening inland terrain.
    float shorelineDelta=rawHeight-localSeaLevel;
    float shorelineBlend=8.0;
    float smoothLandRise=0.5*(shorelineDelta
      +sqrt(shorelineDelta*shorelineDelta+shorelineBlend*shorelineBlend))
      -0.5*shorelineBlend;
    float height=localSeaLevel+smoothLandRise;
    vLocalSeaLevel=localSeaLevel;
    vMoisture=clamp(0.5+0.32*noise3(terrainDirection*5.2)+0.18*noise3(terrainDirection*13.0),0.0,1.0);
    vVolcanic=clamp(0.5+0.34*noise3(terrainDirection*8.0+vec3(17.0,3.0,9.0)),0.0,1.0);
    vLatitude=abs(direction.y);
    vec3 displaced=direction*(uRadius+height);
    vec4 worldPosition=modelMatrix*vec4(displaced,1.0);
    vPlanetDirection=direction;
    vLandMask=landMask;
    vHeight=rawHeight;
    vWorldPosition=worldPosition.xyz;
    vPlanetPosition=displaced;
    gl_Position=projectionMatrix*viewMatrix*worldPosition;
  }
`;

export const planetTerrainFragmentShader = `
  varying vec3 vPlanetDirection;
  varying float vLandMask;
  varying float vHeight;
  varying vec3 vWorldPosition;
  varying vec3 vPlanetPosition;
  varying float vMoisture;
  varying float vVolcanic;
  varying float vLatitude;
  varying float vGreenBiome;
  varying float vPlateauBiome;
  varying float vTectonicConvergence;
  varying float vTectonicDivergence;
  varying float vTectonicShear;
  uniform vec3 uOceanColor;
  uniform vec3 uLowlandColor;
  uniform vec3 uHighlandColor;
  uniform vec3 uLightDirection;
  uniform float uSeaLevel;
  uniform float uStormDarkness;
  uniform float uTime;
  uniform vec3 uMoonDir;
  varying float vLocalSeaLevel;
  uniform sampler2D uGeographyMask;
  uniform bool uUseGeographyMask;

  // Compact 3D value-noise for pixel-scale rock grain and layered mineral variation.
  float hash31(vec3 p){
    p=fract(p*0.1031);
    p+=dot(p,p.yzx+33.33);
    return fract((p.x+p.y)*p.z);
  }
  float valueNoise3(vec3 p){
    vec3 i=floor(p), f=fract(p);
    f=f*f*(3.0-2.0*f);
    float n000=hash31(i);
    float n100=hash31(i+vec3(1.0,0.0,0.0));
    float n010=hash31(i+vec3(0.0,1.0,0.0));
    float n110=hash31(i+vec3(1.0,1.0,0.0));
    float n001=hash31(i+vec3(0.0,0.0,1.0));
    float n101=hash31(i+vec3(1.0,0.0,1.0));
    float n011=hash31(i+vec3(0.0,1.0,1.0));
    float n111=hash31(i+vec3(1.0,1.0,1.0));
    return mix(mix(mix(n000,n100,f.x),mix(n010,n110,f.x),f.y),
               mix(mix(n001,n101,f.x),mix(n011,n111,f.x),f.y),f.z);
  }
  float rockFbm(vec3 p){
    float value=0.0;
    float amplitude=0.55;
    for(int i=0;i<5;i++){
      value+=(valueNoise3(p)-0.5)*amplitude;
      p=p*2.07+vec3(7.1,13.7,3.9);
      amplitude*=0.5;
    }
    return value;
  }

  void main(){
    // Derivative-based normal gives per-pixel slope instead of blocky vertex colors.
    vec3 dx=dFdx(vWorldPosition);
    vec3 dy=dFdy(vWorldPosition);
    vec3 surfaceNormal=normalize(cross(dx,dy));
    vec3 radial=normalize(vWorldPosition);
    if(dot(surfaceNormal,radial)<0.0) surfaceNormal=-surfaceNormal;

    // Pixel-scale procedural bump: perturb the interpolated geometric normal
    // with derivatives of layered 3D mineral noise, without adding vertex-color blocks.
    // Low-frequency bump preserves connected rock formations; micro grain is deliberately subtle.
    float microRock=rockFbm(normalize(vPlanetDirection)*28.0);
    vec3 screenTangentX=normalize(dx);
    vec3 screenTangentY=normalize(dy);
    surfaceNormal=normalize(surfaceNormal
      -screenTangentX*dFdx(microRock)*1.15
      -screenTangentY*dFdy(microRock)*1.15);
    float slope=1.0-abs(dot(surfaceNormal,radial));
    float diffuse=max(dot(surfaceNormal,normalize(uLightDirection)),0.0);
    // ShaderMaterial does not receive Three.js scene lights automatically:
    // this explicit ambient + directional model keeps the night side readable.
    // Preserve a readable ambient floor during severe storms and at night.
    float stormVisibility=mix(1.0,0.38,uStormDarkness);
    float terrainLight=(0.68+diffuse*0.92)*stormVisibility;

    // Broad, slow ocean swells only; derivatives are evaluated before the land/ocean branch.
    // Crossing animated swells create visible moving mineral patterns on the alien sea.
    float moonAlignment=dot(normalize(vPlanetDirection),normalize(uMoonDir));
    float tidalShape=0.5*(3.0*moonAlignment*moonAlignment-1.0);
    float tidalWaveBoost=1.0+abs(tidalShape)*0.42;
    float waveA=sin(vPlanetDirection.x*27.0+vPlanetDirection.z*17.0+uTime*0.42);
    float waveB=sin(vPlanetDirection.y*21.0-vPlanetDirection.x*13.0-uTime*0.31);
    float waveC=sin((vPlanetDirection.x-vPlanetDirection.z)*43.0+uTime*0.22);
    float swell=((waveA+waveB)*0.42+waveC*0.16)*tidalWaveBoost;
    vec3 waterNormal=normalize(radial
      -screenTangentX*dFdx(swell)*0.48
      -screenTangentY*dFdy(swell)*0.48);

    // Clip with the same interpolated mask used to lower the terrain vertices.
    // This keeps the visible shoreline aligned with the actual displaced mesh.
    float coastMask=vLandMask;
    float landCoverage=smoothstep(0.30,0.70,coastMask);

    // Ocean is shaded on the shared planet surface. A brighter ambient floor keeps
    // the night-side water visibly distinct from the black space background.
    if(coastMask<0.30 || vHeight<vLocalSeaLevel){
      vec3 viewDirection=normalize(cameraPosition-vWorldPosition);
      vec3 lightDirection=normalize(uLightDirection);
      vec3 reflected=reflect(-lightDirection,waterNormal);
      float waterSpecular=pow(max(dot(reflected,viewDirection),0.0),56.0)*0.42;
      float fresnel=pow(1.0-max(dot(waterNormal,viewDirection),0.0),3.0)*0.16;
      float mineralFlow=0.5+0.5*sin(vPlanetDirection.x*31.0+vPlanetDirection.z*23.0
                                      +sin(vPlanetDirection.y*18.0-uTime*0.34)*2.0-uTime*0.26);
      float waterDepth=max(vLocalSeaLevel-vHeight,0.0);
      float shelfFactor=smoothstep(0.025,0.30,coastMask);
      // Palette values are linear-light equivalents of the requested sRGB colors.
      vec3 deepOcean=vec3(0.0027,0.016,0.041);       // #092338
      vec3 midDepth=vec3(0.0048,0.047,0.100);        // #0f3d59
      vec3 shallowAcid=vec3(0.012,0.144,0.195);      // #1e6b7b
      vec3 bubbleAcid=vec3(0.020,0.234,0.258);       // #25858c
      vec3 silverSpecular=vec3(0.127,0.296,0.479);   // #6495b8
      vec3 shoreFoam=vec3(0.105,0.205,0.245);        // muted mineral foam
      vec3 distantOcean=mix(deepOcean,midDepth,
                            clamp(shelfFactor*0.72+mineralFlow*0.12,0.0,1.0));
      float shallowFactor=shelfFactor*(1.0-smoothstep(2.0,58.0,waterDepth));
      vec3 nearOcean=mix(midDepth,shallowAcid,clamp(shallowFactor,0.0,1.0));
      float cameraDistance=distance(cameraPosition,vWorldPosition);
      float nearSurface=1.0-smoothstep(18000.0,90000.0,cameraDistance);
      vec3 oceanBase=mix(distantOcean,nearOcean,nearSurface);
      // Sparse, moving gas pockets are concentrated over shallow mineral shelves.
      float bubbleCells=sin(vPlanetDirection.x*185.0+uTime*0.72)
                       *sin(vPlanetDirection.y*213.0-uTime*0.58)
                       *sin(vPlanetDirection.z*171.0+uTime*0.46);
      float bubbleMask=smoothstep(0.91,0.985,bubbleCells)
                      *shallowFactor*nearSurface;
      oceanBase=mix(oceanBase,bubbleAcid,bubbleMask*0.72);
      float shoreDistance=abs(coastMask-0.30);
      float foamBand=1.0-smoothstep(0.018,0.125,shoreDistance);
      float foamPulse=smoothstep(0.18,0.72,swell+0.38+abs(tidalShape)*0.12);
      float foamMask=foamBand*foamPulse*nearSurface*0.34;
      vec3 movingSheen=silverSpecular*(waterSpecular*0.72+fresnel*0.36);
      vec3 oceanColor=(oceanBase+movingSheen);
      oceanColor=mix(oceanColor,shoreFoam,clamp(foamMask*0.72,0.0,0.72));
      oceanColor*=mix(1.0,0.40,uStormDarkness);
      gl_FragColor=vec4(oceanColor,1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      return;
    }

    // Camera-local micro-relief: derivative-based bump adds fine rock grain
    // without changing vertex positions, LOD seams, or the CPU collision surface.
    // The pattern is anchored in planet-local metres and fades before orbital view.
    float closeBumpDistance=distance(cameraPosition,vWorldPosition);
    float closeBumpFade=1.0-smoothstep(90.0,620.0,closeBumpDistance);
    float closeBump=rockFbm(vPlanetPosition*0.035+vec3(13.0,5.0,19.0))*0.62
                   +rockFbm(vPlanetPosition*0.11+vec3(3.0,17.0,7.0))*0.28
                   +rockFbm(vPlanetPosition*0.22+vec3(23.0,11.0,5.0))*0.10;
    surfaceNormal=normalize(surfaceNormal
      -screenTangentX*dFdx(closeBump)*1.35*closeBumpFade
      -screenTangentY*dFdy(closeBump)*1.35*closeBumpFade);
    slope=1.0-abs(dot(surfaceNormal,radial));
    diffuse=max(dot(surfaceNormal,normalize(uLightDirection)),0.0);
    terrainLight=(0.68+diffuse*0.92)*stormVisibility;

    // A narrow wet-rock shoreline band follows the moving sea level.
    // Heights are in metres; the transition stays smooth across LOD patches.
    float shoreHeight=max(vHeight-uSeaLevel,0.0);
    // The beach follows the land-mask transition, not a fixed world-space ring.
    // This keeps the sandy coast visible on the current coarse base mesh and across LODs.
    float beach= smoothstep(0.62,0.70,coastMask)
               *(1.0-smoothstep(0.84,0.94,coastMask))
               *(1.0-smoothstep(95.0,180.0,shoreHeight));
    float wetShore=1.0-smoothstep(0.0,14.0,shoreHeight);
    float polarIce=smoothstep(0.78,0.94,vLatitude);
    float highPeak=smoothstep(1250.0,2050.0,vHeight);

    // Broad geological masks first; the final fine layer is low amplitude only.
    float macro=rockFbm(normalize(vPlanetDirection)*4.5);
    float mineral=rockFbm(normalize(vPlanetDirection)*10.5);
    float ridgeSignal=1.0-abs(rockFbm(normalize(vPlanetDirection)*7.5)*2.8);
    float ridge=pow(clamp(ridgeSignal,0.0,1.0),2.5);
    float micro=rockFbm(normalize(vPlanetDirection)*28.0)*0.15;
    // Cheap camera-local mineral grain; fades out before orbital distances.
    float detailDistance=distance(cameraPosition,vWorldPosition);
    float closeDetail=1.0-smoothstep(180.0,1450.0,detailDistance);
    // Use planet-local coordinates so the rock pattern stays anchored to the ground
    // while the floating origin follows the astronaut and the planet rotates.
    float groundGrain=rockFbm(vPlanetPosition*0.035+vec3(13.0,5.0,19.0));
    float pebbleGrain=rockFbm(vPlanetPosition*0.11+vec3(3.0,17.0,7.0));
    float fractureGrain=rockFbm(vPlanetPosition*0.22+vec3(23.0,11.0,5.0));
    float crystalGrain=rockFbm(vPlanetPosition*0.48+vec3(7.0,29.0,13.0));
    float closeMineral=clamp(groundGrain*0.52+pebbleGrain*0.27
                            +fractureGrain*0.15+crystalGrain*0.06,-0.42,0.42)*closeDetail;

    // Brighter linear-space palette: wet coast, basalt, rusty minerals, pale peaks.
    // Linear-light equivalent of the requested deep coastal slate #1b232b.
    vec3 coastDark=vec3(0.011,0.016,0.025);
    vec3 basaltRock=vec3(0.105,0.125,0.145);
    // Dark iron-oxide soil matching the approved #5c4332 lowland palette.
    vec3 rustDesert=vec3(0.145,0.060,0.030);
    vec3 highPeakColor=vec3(0.34,0.39,0.40);

    float lowlandBand=1.0-smoothstep(180.0,520.0,vHeight);
    float rustMask=smoothstep(0.025,0.19,macro+mineral*0.42)
                  *(1.0-smoothstep(0.70,0.94,vLatitude));
    float lowlandRust=rustMask*lowlandBand;
    float basaltVariation=smoothstep(-0.12,0.20,macro+ridge*0.22);
    vec3 landColor=mix(coastDark,basaltRock,smoothstep(0.08,0.42,vHeight));
    landColor=mix(landColor,rustDesert,lowlandRust*0.88);
    // Humid green plains contrast with iron-rich rust steppes; plateaus retain a
    // muted mineral top so the large-scale geography reads clearly from orbit.
    vec3 greenPlain=vec3(0.018,0.105,0.078);
    float greenCoverage=vGreenBiome*(1.0-smoothstep(95.0,190.0,vHeight));
    landColor=mix(landColor,greenPlain,clamp(greenCoverage*0.92,0.0,0.92));
    vec3 plateauStone=vec3(0.24,0.20,0.15);
    landColor=mix(landColor,plateauStone,vPlateauBiome*smoothstep(420.0,1050.0,vHeight)*0.52);
    landColor=mix(landColor,basaltRock,basaltVariation*0.28);
    float faultScar=max(vTectonicShear*0.22,vTectonicDivergence*0.14);
    landColor=mix(landColor,coastDark,faultScar);
    landColor=mix(landColor,highPeakColor,max(highPeak,polarIce)*0.88);
    landColor*=1.0+clamp(micro,-0.035,0.035);
    vec3 closeRockTint=mix(vec3(0.58,0.62,0.64),vec3(1.18,1.08,0.91),
                           smoothstep(-0.28,0.28,closeMineral));
    landColor*=mix(vec3(1.0),closeRockTint,closeDetail*0.34);

    // Warm mineral sand forms a naturally irregular coastal strip.
    // A restrained noise tint prevents the beach from reading as a flat outline.
    // Pale cool-gray mineral sand: no yellow or brown tint.
    vec3 beachSand=vec3(0.27,0.31,0.33);
    beachSand*=1.0+clamp(macro*0.10+mineral*0.07,-0.07,0.07);
    landColor=mix(landColor,beachSand,clamp(beach,0.0,0.82));
    // The waterline remains slightly darker and damp, just inside the sand.
    landColor=mix(landColor,coastDark,wetShore*0.18*(1.0-beach));
    vec3 finalColor=landColor;
    gl_FragColor=vec4(finalColor*terrainLight,1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function createHybridTerrainMaterial({
  radius,
  relief = 180,
  noiseScale = 5.0,
  geographyMask = null,
  tectonicMap = null,
  oceanColor = 0x14222e,
  lowlandColor = 0x36333a,
  highlandColor = 0x9ba8b5,
  lightDirection = new THREE.Vector3(-0.78,0.32,0.54)
}) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uRadius: { value: radius },
      uRelief: { value: relief },
      uNoiseScale: { value: noiseScale },
      uGeographyMask: { value: geographyMask || new THREE.Texture() },
      uUseGeographyMask: { value: Boolean(geographyMask) },
      uTectonicMap: { value: tectonicMap || new THREE.Texture() },
      uUseTectonicMap: { value: Boolean(tectonicMap) },
      uOceanColor: { value: new THREE.Color(oceanColor) },
      uLowlandColor: { value: new THREE.Color(lowlandColor) },
      uHighlandColor: { value: new THREE.Color(highlandColor) },
      uLightDirection: { value: lightDirection.clone().normalize() },
      uSeaLevel: { value: 0 },
      uMoonDir: { value: new THREE.Vector3(1,0,0) },
      uTidalAmp: { value: 2.0 },
      uStormDarkness: { value: 0 },
      uTime: { value: 0 }
    },
    vertexShader: planetTerrainVertexShader,
    fragmentShader: planetTerrainFragmentShader,
    side: THREE.DoubleSide
  });
}
