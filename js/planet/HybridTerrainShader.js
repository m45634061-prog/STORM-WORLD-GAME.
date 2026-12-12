import * as THREE from 'three';

export const planetTerrainVertexShader = `
  varying vec3 vPlanetDirection;
  varying float vHeight;
  uniform float uRadius;
  uniform float uRelief;
  uniform float uNoiseScale;
  uniform sampler2D uGeographyMask;
  uniform bool uUseGeographyMask;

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
    float amplitude = 0.55;
    float frequency = 1.0;
    for(int octave=0; octave<4; octave++){
      value += noise3(p * frequency) * amplitude;
      frequency *= 2.0;
      amplitude *= 0.5;
    }
    return value;
  }

  void main(){
    vec3 direction=normalize(position);
    vec2 geographicUV=vec2(atan(direction.z,direction.x)/6.2831853+0.5,
                            asin(clamp(direction.y,-1.0,1.0))/3.14159265+0.5);
    float landMask=uUseGeographyMask?texture2D(uGeographyMask,geographicUV).r:1.0;
    float macro=terrainFbm(direction*uNoiseScale);
    float detail=noise3(direction*uNoiseScale*8.0)*0.10
                +noise3(direction*uNoiseScale*16.0)*0.035;
    float landCoverage=smoothstep(0.08,0.92,landMask);
    float landHeight=48.0+(macro+detail)*uRelief;
    float height=mix(-42.0,landHeight,landCoverage);
    vec3 displaced=direction*(uRadius+height);
    vPlanetDirection=direction;
    vHeight=height;
    gl_Position=projectionMatrix*modelViewMatrix*vec4(displaced,1.0);
  }
`;

export const planetTerrainFragmentShader = `
  varying vec3 vPlanetDirection;
  varying float vHeight;
  uniform vec3 uOceanColor;
  uniform vec3 uLowlandColor;
  uniform vec3 uHighlandColor;
  uniform float uSeaLevel;
  void main(){
    float land=smoothstep(uSeaLevel-18.0,uSeaLevel+22.0,vHeight);
    float beach=smoothstep(8.0,52.0,vHeight);
    float mountain=smoothstep(105.0,245.0,vHeight);
    float snow=smoothstep(285.0,390.0,vHeight);
    vec3 shoreColor=mix(uLowlandColor,vec3(0.48,0.39,0.29),beach);
    vec3 landColor=mix(shoreColor,uHighlandColor,mountain);
    landColor=mix(landColor,vec3(0.82,0.84,0.82),snow);
    gl_FragColor=vec4(mix(uOceanColor,landColor,land),1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function createHybridTerrainMaterial({
  radius,
  relief = 180,
  noiseScale = 5.0,
  geographyMask = null,
  oceanColor = 0x343b49,
  lowlandColor = 0x786047,
  highlandColor = 0xcbd4d8
}) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uRadius: { value: radius },
      uRelief: { value: relief },
      uNoiseScale: { value: noiseScale },
      uGeographyMask: { value: geographyMask || new THREE.Texture() },
      uUseGeographyMask: { value: Boolean(geographyMask) },
      uOceanColor: { value: new THREE.Color(oceanColor) },
      uLowlandColor: { value: new THREE.Color(lowlandColor) },
      uHighlandColor: { value: new THREE.Color(highlandColor) },
      uSeaLevel: { value: 0 }
    },
    vertexShader: planetTerrainVertexShader,
    fragmentShader: planetTerrainFragmentShader,
    side: THREE.DoubleSide
  });
}
