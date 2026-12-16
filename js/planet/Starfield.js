/**
 * Tempestas-4 sky renderer.
 *
 * Real nearby stars: HYG v4.1, recalculated from the Tempestas-4 observer origin.
 * Exactly 57 seasonal constellation patterns are selected from the compact HIP figure data.
 * Their lines use the same Tempestas-relative star vectors as the rendered stars.
 * Connections wider than 15 degrees are omitted to prevent misleading long links.
 *
 * HYG source: https://github.com/astronexus/HYG-Database
 * HYG v4.1 licence: CC BY-SA 4.0
 */

const GALACTIC_NORTH_POLE_EQUATORIAL = [-0.8676661490, -0.1980763734, 0.4559837762];
// Keep the celestial sphere beyond the system-view camera range so its edge
// can never appear as a small black circular boundary around the star system.
const SKY_RADIUS = 1500000;
const MAX_CONSTELLATION_SEGMENT_ANGLE = 15 * Math.PI / 180;



// HYG uses equatorial Cartesian axes: +X at RA 0h, +Y at RA 6h,
// +Z at the north celestial pole. Three.js scene uses +Y as world-up.
// Rotate (do not reflect) the equatorial frame into the scene frame.
function equatorialToScene(THREE, x, y, z) {
  return new THREE.Vector3(x, z, -y);
}

function colorFromBV(THREE, value) {
  const stops = [
    [-0.30, 0x91b8ff],
    [-0.05, 0xc8dcff],
    [ 0.25, 0xf1f3ff],
    [ 0.65, 0xffedc8],
    [ 1.10, 0xffc18e],
    [ 1.60, 0xff9877]
  ];
  if (!Number.isFinite(value)) return new THREE.Color(0xdce6ff);
  if (value <= stops[0][0]) return new THREE.Color(stops[0][1]);
  if (value >= stops[stops.length - 1][0]) return new THREE.Color(stops[stops.length - 1][1]);
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i], b = stops[i + 1];
    if (value >= a[0] && value <= b[0]) {
      const t = (value - a[0]) / (b[0] - a[0]);
      return new THREE.Color(a[1]).lerp(new THREE.Color(b[1]), t);
    }
  }
  return new THREE.Color(0xdce6ff);
}


function enableStarTwinkle(THREE, points, animatedMaterials, seedOffset = 0) {
  const count = points.geometry.attributes.position.count;
  const phases = new Float32Array(count);
  let seed = (0x6d2b79f5 ^ seedOffset) >>> 0;
  for (let i = 0; i < count; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    phases[i] = (seed / 4294967296) * Math.PI * 2;
  }
  points.geometry.setAttribute('aTwinkle', new THREE.BufferAttribute(phases, 1));
  const material = points.material;
  material.userData.twinkleUniforms = { uTwinkleTime: { value: 0 } };
  material.onBeforeCompile = shader => {
    shader.uniforms.uTwinkleTime = material.userData.twinkleUniforms.uTwinkleTime;
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'attribute float aTwinkle; varying float vTwinkle; uniform float uTwinkleTime;\\nvoid main() {')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\\nvTwinkle = 0.88 + 0.12 * sin(uTwinkleTime * (0.75 + fract(aTwinkle) * 0.65) + aTwinkle);');
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'varying float vTwinkle;\\nvoid main() {')
      .replace('#include <color_fragment>', '#include <color_fragment>\\ndiffuseColor.a *= vTwinkle;');
  };
  material.customProgramCacheKey = () => 'tempestas-star-twinkle-v1';
  animatedMaterials.push(material);
}

function addPointLayer(THREE, scene, rows, options, animatedMaterials) {
  if (!rows.length) return null;
  const positions = new Float32Array(rows.length * 3);
  const colors = new Float32Array(rows.length * 3);
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const direction = equatorialToScene(THREE, row.x, row.y, row.z).normalize();
    direction.multiplyScalar(SKY_RADIUS);
    positions[i * 3] = direction.x;
    positions[i * 3 + 1] = direction.y;
    positions[i * 3 + 2] = direction.z;

    const color = options.colorFor ? options.colorFor(row) : new THREE.Color(0xdce6ff);
    const intensity = options.intensityFor ? options.intensityFor(row) : 1;
    color.multiplyScalar(intensity);
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const points = new THREE.Points(geometry, new THREE.PointsMaterial({
    size: options.size,
    sizeAttenuation: false,
    vertexColors: true,
    transparent: true,
    opacity: options.opacity,
    depthWrite: false,
    toneMapped: false,
    blending: THREE.AdditiveBlending
  }));
  points.name = options.name;
  points.frustumCulled = false;
  points.renderOrder = options.renderOrder ?? 2;
  scene.add(points);
  enableStarTwinkle(THREE, points, animatedMaterials, options.name.length * 97);
  return points;
}

function addGalacticGlow(THREE, scene) {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uGalacticPole: { value: equatorialToScene(THREE, ...GALACTIC_NORTH_POLE_EQUATORIAL).normalize() }
    },
    vertexShader: `
      varying vec3 vDirection;
      void main() {
        vDirection = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vDirection;
      uniform vec3 uGalacticPole;
      float hash(vec3 p) {
        p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }
      float noise3(vec3 p) {
        vec3 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x),
              mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
          mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
              mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
      }
      void main() {
        vec3 d = normalize(vDirection);
        float galacticLatitude = abs(dot(d, normalize(uGalacticPole)));
        float band = 1.0 - smoothstep(0.035, 0.34, galacticLatitude);
        float clouds = 0.25 + 0.75 * noise3(d * 18.0 + vec3(2.0, 5.0, 1.0));
        float structure = 0.45 + 0.55 * noise3(d * 43.0);
        float glow = band * clouds * structure;
        vec3 color = vec3(0.20, 0.24, 0.34) * glow;
        gl_FragColor = vec4(color, glow * 0.105);
      }
    `,
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false
  });
  const shell = new THREE.Mesh(new THREE.SphereGeometry(SKY_RADIUS - 35, 96, 64), material);
  shell.name = 'Procedural Milky Way diffuse band (galactic-plane approximation)';
  shell.frustumCulled = false;
  shell.renderOrder = 0;
  scene.add(shell);
}

function addProceduralBackgroundStars(THREE, scene, animatedMaterials, count = 5000) {
  // Stochastic starfield: uneven galactic belt, loose star clouds, and scattered stars.
  let seed=0x7a31c9e5;const random=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};
  const gaussian=()=>{const a=Math.max(1e-8,random());return Math.sqrt(-2*Math.log(a))*Math.cos(2*Math.PI*random());};
  const pole=equatorialToScene(THREE,...GALACTIC_NORTH_POLE_EQUATORIAL).normalize(),axis=Math.abs(pole.y)>.9?new THREE.Vector3(1,0,0):new THREE.Vector3(0,1,0);
  const a=new THREE.Vector3().crossVectors(pole,axis).normalize(),b=new THREE.Vector3().crossVectors(pole,a).normalize();
  const clouds=[new THREE.Vector3(.82,.18,-.54).normalize(),new THREE.Vector3(-.48,.72,.5).normalize(),new THREE.Vector3(.12,-.91,.38).normalize(),new THREE.Vector3(-.88,-.25,-.4).normalize()];
  const positions=[[],[],[]],colors=[[],[],[]];
  for(let i=0;i<count;i++){let d;const mode=random();
    if(mode<.48){const az=random()*Math.PI*2,lat=gaussian()*.105;d=a.clone().multiplyScalar(Math.cos(az)*Math.cos(lat)).addScaledVector(b,Math.sin(az)*Math.cos(lat)).addScaledVector(pole,Math.sin(lat));}
    else if(mode<.72){const c=clouds[Math.floor(random()*clouds.length)],h=Math.abs(c.y)>.9?new THREE.Vector3(1,0,0):new THREE.Vector3(0,1,0),u=new THREE.Vector3().crossVectors(c,h).normalize(),v=new THREE.Vector3().crossVectors(c,u).normalize(),spread=.10+random()*.18;d=c.clone().addScaledVector(u,gaussian()*spread).addScaledVector(v,gaussian()*spread).normalize();}
    else{const z=random()*2-1,az=random()*Math.PI*2,r=Math.sqrt(1-z*z);d=new THREE.Vector3(r*Math.cos(az),z,r*Math.sin(az));}
    const q=random(),tier=q<.08?0:q<.38?1:2,brightness=tier===0?.82+random()*.18:tier===1?.58+random()*.32:.30+random()*.34,tint=random();
    const color=new THREE.Color(brightness*(.82+tint*.18),brightness*(.86+(1-tint)*.14),brightness*(.92+tint*.08));
    positions[tier].push(d.x*SKY_RADIUS,d.y*SKY_RADIUS,d.z*SKY_RADIUS);colors[tier].push(color.r,color.g,color.b);
  }
  [{size:2.35,opacity:.86,name:'synthetic distant stars · bright'},{size:1.55,opacity:.72,name:'synthetic distant stars · medium'},{size:1.05,opacity:.55,name:'synthetic distant stars · faint'}].forEach((layer,i)=>{if(!positions[i].length)return;
    const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions[i],3));geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors[i],3));
    const points=new THREE.Points(geometry,new THREE.PointsMaterial({size:layer.size,sizeAttenuation:false,vertexColors:true,transparent:true,opacity:layer.opacity,depthTest:true,depthWrite:false,toneMapped:false,blending:THREE.AdditiveBlending}));
    points.name=layer.name;points.frustumCulled=false;points.renderOrder=2;scene.add(points);enableStarTwinkle(THREE,points,animatedMaterials,i*131+17);});
  return count;
}

function createConstellationLabel(THREE, arabicName, englishName) {
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 192;
  const ctx = canvas.getContext('2d');
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = '#38bdf8';
  ctx.shadowBlur = 5;
  ctx.fillStyle = 'rgba(186,230,253,0.92)';
  ctx.font = 'bold 52px Arial, sans-serif';
  ctx.direction = 'rtl';
  ctx.fillText(arabicName, 384, 62);
  ctx.font = 'bold 38px Arial, sans-serif';
  ctx.direction = 'ltr';
  ctx.fillStyle = 'rgba(186,230,253,0.78)';
  ctx.fillText(englishName, 384, 132);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: texture, transparent: true, depthTest: true,
    depthWrite: false, toneMapped: false
  }));
  sprite.scale.set(900, 225, 1);
  sprite.renderOrder = 8;
  sprite.visible = false;
  return sprite;
}

function addConstellationLines(THREE, scene) {
  // 57 separately authored silhouettes, designed to match each invented name.
  const definitions=[{"code":"T01","name":"حوت الزجاج","season":"الشتاء"},{"code":"T02","name":"تاج الجمر","season":"الشتاء"},{"code":"T03","name":"شراع الليل","season":"الشتاء"},{"code":"T04","name":"مالك الحزين الجليدي","season":"الشتاء"},{"code":"T05","name":"الفانوس الأزرق","season":"الشتاء"},{"code":"T06","name":"المخلب الفضي","season":"الشتاء"},{"code":"T07","name":"العملاق الحالم","season":"الشتاء"},{"code":"T08","name":"الجسر الجليدي","season":"الشتاء"},{"code":"T09","name":"الثعلب البلوري","season":"الشتاء"},{"code":"T10","name":"قيثارة الغسق","season":"الشتاء"},{"code":"T11","name":"مصهر النجوم","season":"الشتاء"},{"code":"T12","name":"التنين الهادئ","season":"الشتاء"},{"code":"T13","name":"سفينة القمر","season":"الشتاء"},{"code":"T14","name":"الحارس البعيد","season":"الشتاء"},{"code":"T15","name":"الورقة المتجمدة","season":"الشتاء"},{"code":"T16","name":"فارس الرياح","season":"الربيع"},{"code":"T17","name":"البذرة الذهبية","season":"الربيع"},{"code":"T18","name":"سلحفاة السحاب","season":"الربيع"},{"code":"T19","name":"بوابة النهر","season":"الربيع"},{"code":"T20","name":"اللهب الراقص","season":"الربيع"},{"code":"T21","name":"الجناح العاجي","season":"الربيع"},{"code":"T22","name":"البوصلة الضائعة","season":"الربيع"},{"code":"T23","name":"ناسج الضباب","season":"الربيع"},{"code":"T24","name":"المذنب الأخضر","season":"الربيع"},{"code":"T25","name":"الجبل الأجوف","season":"الربيع"},{"code":"T26","name":"قوس المطر","season":"الربيع"},{"code":"T27","name":"الأسد النائم","season":"الربيع"},{"code":"T28","name":"المفتاح التائه","season":"الربيع"},{"code":"T29","name":"زهرة الفضاء","season":"الربيع"},{"code":"T30","name":"طائر الرعد","season":"الصيف"},{"code":"T31","name":"برج المرجان","season":"الصيف"},{"code":"T32","name":"المدار الأحمر","season":"الصيف"},{"code":"T33","name":"طائرة البحر","season":"الصيف"},{"code":"T34","name":"قناع العنقاء","season":"الصيف"},{"code":"T35","name":"الماسة الداكنة","season":"الصيف"},{"code":"T36","name":"التاج الغارق","season":"الصيف"},{"code":"T37","name":"قوس الصدى","season":"الصيف"},{"code":"T38","name":"المذنب الجامح","season":"الصيف"},{"code":"T39","name":"مرساة السماء","season":"الصيف"},{"code":"T40","name":"الأيل البنفسجي","season":"الصيف"},{"code":"T41","name":"عجلة النار","season":"الصيف"},{"code":"T42","name":"العملاق الأزرق","season":"الصيف"},{"code":"T43","name":"نصل الأفق","season":"الصيف"},{"code":"T44","name":"درج الكهرمان","season":"الخريف"},{"code":"T45","name":"بجعة الظلال","season":"الخريف"},{"code":"T46","name":"الشجرة النحاسية","season":"الخريف"},{"code":"T47","name":"مفتاح الحلم","season":"الخريف"},{"code":"T48","name":"الذئب الصامت","season":"الخريف"},{"code":"T49","name":"سفينة الشفق","season":"الخريف"},{"code":"T50","name":"الهالة المكسورة","season":"الخريف"},{"code":"T51","name":"قلعة السحاب","season":"الخريف"},{"code":"T52","name":"النهر الأرجواني","season":"الخريف"},{"code":"T53","name":"العين الخفية","season":"الخريف"},{"code":"T54","name":"الفراشة الحديدية","season":"الخريف"},{"code":"T55","name":"المشعل الأخير","season":"الخريف"},{"code":"T56","name":"بوصلة النجوم","season":"الخريف"},{"code":"T57","name":"بوابة منتصف الليل","season":"الخريف"}];;
  const drawings=[["12,52 22,35 38,27 58,30 76,42 88,58 72,70 50,75 28,68 12,52","22,35 30,48 44,54 58,50 76,42","38,27 44,15 55,12 62,20","28,68 22,80 34,84"],["50,10 62,18 70,32 64,42 50,38 36,42 30,32 38,18 50,10","30,32 18,25 15,40 28,48","70,32 82,25 85,40 72,48","36,42 50,55 64,42"],["15,70 28,58 42,48 58,35 78,20 72,43 55,58 35,72 15,70","42,48 42,20 58,10 72,20","55,58 72,70 88,68"],["18,75 30,55 42,30 50,12 58,30 70,55 82,75 62,68 50,78 38,68 18,75","42,30 50,42 58,30","30,55 50,58 70,55"],["50,8 60,25 75,32 62,44 38,44 25,32 40,25 50,8","38,44 38,72 62,72 62,44","38,72 50,88 62,72","44,56 56,56"],["18,48 34,30 50,38 66,20 82,38 72,58 55,72 35,65 18,48","34,30 28,15 42,20","66,20 75,8 80,22","55,72 60,88"],["50,8 38,25 28,48 35,72 50,88 65,72 72,48 62,25 50,8","38,25 50,36 62,25","28,48 50,55 72,48","35,72 50,65 65,72"],["10,62 25,48 40,62 55,48 70,62 88,48","10,62 22,78 40,78 55,64 70,78 88,48","25,48 25,28 40,18 55,28 55,48"],["18,72 30,55 44,48 58,30 78,22 84,42 70,58 52,72 32,78 18,72","30,55 20,38 34,28 44,48","58,30 65,12 80,10"],["50,10 25,25 18,55 28,78 50,88 72,78 82,55 75,25 50,10","25,25 50,38 75,25","28,78 50,62 72,78","50,38 50,62"],["15,72 28,58 35,30 50,48 65,30 72,58 85,72 62,78 50,66 38,78 15,72","35,30 30,12 50,20 65,30","38,78 35,90 50,82 65,90 62,78"],["15,55 28,42 42,45 52,28 65,40 80,38 88,52 74,66 60,60 50,78 38,62 24,68 15,55","42,45 50,55 65,40","52,28 58,12 68,18"],["12,68 28,55 42,42 50,18 58,42 72,55 88,68 68,78 50,72 32,78 12,68","28,55 50,58 72,55","42,42 58,42","50,18 50,8"],["50,8 50,28 35,42 20,68 42,64 50,88 58,64 80,68 65,42 50,28","35,42 65,42","42,64 58,64"],["18,78 28,58 38,38 50,15 62,38 72,58 82,78 62,70 50,82 38,70 18,78","28,58 50,52 72,58","38,38 62,38"],["50,8 65,25 82,35 68,52 50,88 32,52 18,35 35,25 50,8","35,25 50,40 65,25","32,52 50,62 68,52"],["50,12 62,22 70,42 62,62 50,82 38,62 30,42 38,22 50,12","38,22 50,35 62,22","30,42 50,52 70,42","38,62 50,52 62,62"],["15,40 30,25 50,35 70,25 85,40 78,65 62,78 38,78 22,65 15,40","30,25 30,52 50,60 70,52 70,25","22,65 50,75 78,65"],["15,78 15,38 50,10 85,38 85,78 15,78","15,38 85,38","35,78 35,55 65,55 65,78","50,10 50,55"],["50,88 38,68 18,50 38,42 50,12 62,42 82,50 62,68 50,88","38,68 50,55 62,68","50,12 50,55"],["15,70 25,48 40,58 50,20 60,58 75,48 85,70 68,68 50,84 32,68 15,70","25,48 18,30 40,40","75,48 82,30 60,40"],["50,8 50,92 8,50 92,50 20,20 80,80 20,80 80,20","50,8 50,92","8,50 92,50","20,20 50,50 80,20"],["15,78 28,60 42,35 58,60 75,35 88,55 72,78 50,88 30,78 15,78","28,60 50,68 72,78","42,35 50,18 58,35"],["12,78 30,68 45,50 60,30 82,12","12,78 38,78 60,30","30,68 45,72 60,30","60,30 78,38 88,25"],["15,80 30,60 50,38 70,60 85,80","30,60 30,35 50,15 70,35 70,60","50,15 50,80"],["12,70 22,48 40,38 60,38 78,48 88,70 65,78 50,62 35,78 12,70","22,48 30,20 50,10 70,20 78,48","35,78 50,88 65,78"],["18,68 28,48 42,38 58,38 72,48 82,68 65,78 50,70 35,78 18,68","28,48 35,28 50,20 65,28 72,48","42,38 50,52 58,38"],["15,75 28,55 42,40 58,40 72,55 85,75 65,82 50,65 35,82 15,75","42,40 42,20 58,20 58,40","35,82 35,90 65,90 65,82"],["50,10 60,32 82,42 62,55 72,82 50,65 28,82 38,55 18,42 40,32 50,10","40,32 50,45 60,32","38,55 62,55"],["50,8 58,28 78,35 62,48 82,65 58,62 50,88 42,62 18,65 38,48 22,35 42,28 50,8","42,28 50,42 58,28","38,48 62,48"],["50,8 65,22 72,42 65,62 50,82 35,62 28,42 35,22 50,8","35,22 65,22","28,42 50,52 72,42","35,62 65,62"],["50,8 50,28 70,40 82,62 62,58 50,88 38,58 18,62 30,40 50,28","30,40 70,40","38,58 62,58"],["12,68 28,55 40,35 52,20 65,32 82,25 72,48 88,65 65,62 50,82 35,62 12,68","40,35 52,48 65,32","35,62 50,55 65,62"],["50,8 60,28 82,35 65,50 72,78 50,64 28,78 35,50 18,35 40,28 50,8","35,50 50,48 65,50","50,64 50,88"],["50,10 70,30 78,55 60,78 40,78 22,55 30,30 50,10","30,30 50,42 70,30","22,55 50,60 78,55","40,78 50,60 60,78"],["50,12 35,28 18,32 30,48 18,62 42,60 50,85 58,60 82,62 70,48 82,32 65,28 50,12","35,28 50,42 65,28","30,48 70,48"],["18,70 30,52 42,35 50,15 58,35 70,52 82,70 62,68 50,82 38,68 18,70","30,52 50,48 70,52","42,35 58,35"],["15,70 30,60 42,42 58,42 72,60 85,70","30,60 30,35 50,15 70,35 72,60","42,42 58,42","50,15 50,8"],["50,8 62,25 82,35 68,52 50,88 32,52 18,35 38,25 50,8","38,25 50,40 62,25","32,52 50,62 68,52"],["18,78 30,62 42,48 50,20 58,48 70,62 82,78 62,72 50,82 38,72 18,78","42,48 50,58 58,48","30,62 70,62"],["50,8 72,20 88,42 72,62 50,88 28,62 12,42 28,20 50,8","28,20 50,35 72,20","12,42 50,52 88,42","28,62 72,62"],["18,78 28,60 38,42 50,20 62,42 72,60 82,78 62,70 50,82 38,70 18,78","28,60 50,52 72,60","38,42 62,42"],["50,8 58,30 82,38 64,52 70,80 50,64 30,80 36,52 18,38 42,30 50,8","36,52 64,52","50,64 50,88"],["50,8 65,22 65,42 82,55 65,68 50,88 35,68 18,55 35,42 35,22 50,8","35,42 65,42","35,68 65,68"],["50,8 58,30 78,40 62,55 70,82 50,68 30,82 38,55 22,40 42,30 50,8","42,30 58,30","38,55 62,55","50,68 50,90"],["50,8 50,28 30,42 18,65 42,60 50,88 58,60 82,65 70,42 50,28","30,42 70,42","42,60 58,60"],["50,10 62,25 78,35 68,52 50,88 32,52 22,35 38,25 50,10","38,25 50,42 62,25","22,35 50,55 78,35"],["15,72 30,52 42,32 58,32 72,52 85,72 65,80 50,65 35,80 15,72","30,52 50,45 72,52","42,32 50,12 58,32"],["15,78 28,58 42,42 58,42 72,58 85,78 65,82 50,68 35,82 15,78","28,58 35,30 50,15 65,30 72,58","42,42 50,55 58,42"],["12,72 28,60 40,42 52,20 64,42 78,60 88,72 65,78 50,62 35,78 12,72","40,42 52,50 64,42","50,20 50,8"],["50,8 50,30 35,42 20,68 42,64 50,88 58,64 80,68 65,42 50,30","35,42 65,42","42,64 58,64"],["50,8 62,24 82,30 68,48 82,68 58,62 50,88 42,62 18,68 32,48 18,30 38,24 50,8","38,24 50,40 62,24","32,48 68,48"],["18,72 30,55 42,38 58,38 70,55 82,72 62,80 50,65 38,80 18,72","30,55 50,48 70,55","42,38 50,18 58,38"],["50,8 60,30 82,38 65,52 72,82 50,65 28,82 35,52 18,38 40,30 50,8","40,30 60,30","35,52 65,52"],["15,78 28,58 42,38 58,38 72,58 85,78 65,82 50,68 35,82 15,78","28,58 50,50 72,58","42,38 50,15 58,38"],["50,8 50,30 30,45 18,68 42,62 50,88 58,62 82,68 70,45 50,30","30,45 70,45","42,62 58,62"],["15,75 30,55 45,38 55,38 70,55 85,75 65,82 50,68 35,82 15,75","30,55 45,25 55,25 70,55","45,38 55,38"]];;
  const englishNames=["Glass Whale","Ember Crown","Night Sail","Ice Heron","Blue Lantern","Silver Claw","Dreaming Giant","Ice Bridge","Crystal Fox","Dusk Lyre","Star Forge","Quiet Dragon","Moon Ship","Far Guardian","Frozen Leaf","Wind Knight","Golden Seed","Cloud Turtle","River Gate","Dancing Flame","Ivory Wing","Lost Compass","Mist Weaver","Green Comet","Hollow Mountain","Rainbow Arch","Sleeping Lion","Lost Key","Space Flower","Thunderbird","Coral Tower","Red Orbit","Sea Plane","Phoenix Mask","Dark Diamond","Sunken Crown","Echo Bow","Wild Comet","Sky Anchor","Violet Stag","Fire Wheel","Blue Giant","Horizon Blade","Amber Stair","Shadow Swan","Copper Tree","Dream Key","Silent Wolf","Twilight Ship","Broken Halo","Cloud Castle","Purple River","Hidden Eye","Iron Butterfly","Last Torch","Star Compass","Midnight Gate"];
  const root=new THREE.Group();root.name='Tempestas-4 · 57 original illustrated constellations';root.visible=true;scene.add(root);
  // Circular point sprites rendered with gl_PointCoord (no UV texture required).
  // This keeps constellation stars visible and avoids square PointsMaterial sprites.
  const tracked=[];let segmentCount=0;
  let seed=0x91a72b4d;const random=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};
  const centres=[];
  for(let i=0;i<definitions.length;i++){const z=1-2*((i+.5)/definitions.length),az=i*2.399963229728653,r=Math.sqrt(1-z*z);centres.push(new THREE.Vector3(r*Math.cos(az),z,r*Math.sin(az)).normalize());}
  definitions.forEach((def,index)=>{
    const centre=centres[index],helper=Math.abs(centre.y)>.9?new THREE.Vector3(1,0,0):new THREE.Vector3(0,1,0);
    const tangent=new THREE.Vector3().crossVectors(helper,centre).normalize(),bitangent=new THREE.Vector3().crossVectors(centre,tangent).normalize();
    const rotation=(random()-.5)*Math.PI*2,scale=THREE.MathUtils.degToRad(2.4+(index%4)*.25),pointMap=new Map(),points=[],edges=[];
    for(const path of drawings[index]){
      const ids=path.split(' ').map(pair=>{
        const [sx,sy]=pair.split(',').map(Number),key=sx+','+sy;
        if(!pointMap.has(key)){const x=(sx-50)/50,y=(50-sy)/50,rx=x*Math.cos(rotation)-y*Math.sin(rotation),ry=x*Math.sin(rotation)+y*Math.cos(rotation);
          pointMap.set(key,points.length);points.push(centre.clone().addScaledVector(tangent,rx*scale).addScaledVector(bitangent,ry*scale).normalize().multiplyScalar(SKY_RADIUS*.999));}
        return pointMap.get(key);
      });
      for(let j=0;j<ids.length-1;j++)edges.push([ids[j],ids[j+1]]);
    }
    const group=new THREE.Group();group.name='Fictional constellation · '+def.name;group.visible=true;root.add(group);
    const vertices=[];
    for(const [a,b] of edges){const steps=Math.max(2,Math.ceil(points[a].angleTo(points[b])/THREE.MathUtils.degToRad(1)));
      for(let k=0;k<steps;k++){const p=points[a].clone().lerp(points[b],k/steps).normalize().multiplyScalar(SKY_RADIUS*.999),q=points[a].clone().lerp(points[b],(k+1)/steps).normalize().multiplyScalar(SKY_RADIUS*.999);vertices.push(p.x,p.y,p.z,q.x,q.y,q.z);}}
    const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
    const lineMaterial=new THREE.LineBasicMaterial({color:0x8bdcff,transparent:true,opacity:0,depthTest:true,depthWrite:false,toneMapped:false});
    const lines=new THREE.LineSegments(geometry,lineMaterial);lines.frustumCulled=false;lines.renderOrder=4;group.add(lines);
    const starPositions=new Float32Array(points.length*3);points.forEach((p,i)=>{starPositions[i*3]=p.x;starPositions[i*3+1]=p.y;starPositions[i*3+2]=p.z;});
    const starGeometry=new THREE.BufferGeometry();starGeometry.setAttribute('position',new THREE.BufferAttribute(starPositions,3));
    const stars=new THREE.Points(starGeometry,new THREE.ShaderMaterial({
      uniforms:{starColor:{value:new THREE.Color(0xc9dced)}},
      vertexShader:`void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);gl_PointSize=2.0;}`,
      fragmentShader:`void main(){float d=length(gl_PointCoord-vec2(0.5));float alpha=1.0-smoothstep(0.22,0.5,d);if(alpha<0.015)discard;gl_FragColor=vec4(vec3(0.79,0.86,0.93),alpha*0.72);}`,
      transparent:true,depthTest:true,depthWrite:false,toneMapped:false,blending:THREE.AdditiveBlending
    }));
    stars.frustumCulled=false;stars.renderOrder=5;group.add(stars);
    const direction=points.reduce((sum,p)=>sum.add(p.clone().normalize()),new THREE.Vector3()).normalize();
    const englishName=englishNames[index];
    const label=createConstellationLabel(THREE,def.name,englishName);label.visible=false;label.position.copy(direction).multiplyScalar(SKY_RADIUS*.985);group.add(label);
    tracked.push({group,label,centre:direction,lineMaterial,code:def.code,name:def.name,englishName,season:def.season});segmentCount+=edges.length;
  });
  const frustum=new THREE.Frustum(),vp=new THREE.Matrix4(),cameraDirection=new THREE.Vector3();
  function identifyConstellation(camera){camera.updateMatrixWorld(true);camera.getWorldDirection(cameraDirection);let nearest=null,nearestAngle=Infinity;
    for(const item of tracked){const d=item.centre.clone().multiplyScalar(SKY_RADIUS).sub(camera.position).normalize(),a=d.angleTo(cameraDirection);if(a<nearestAngle){nearestAngle=a;nearest=item;}}
    const hv=THREE.MathUtils.degToRad(camera.fov*.5),hh=Math.atan(Math.tan(hv)*camera.aspect);
    return !nearest||nearestAngle>Math.max(hv,hh)*.82?null:{code:nearest.code,name:nearest.name,englishName:nearest.englishName,season:nearest.season,isSun:false};}
  function updateVisibility(camera,enabled=true,activeCode=''){root.visible=true;camera.updateMatrixWorld(true);camera.matrixWorldInverse.copy(camera.matrixWorld).invert();vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);frustum.setFromProjectionMatrix(vp);
    const active=tracked.find(x=>x.code===activeCode);for(const item of tracked){item.group.visible=true;const on=item===active;item.lineMaterial.opacity=enabled?(on?0.96:0.34):0;item.label.visible=enabled&&on&&frustum.containsPoint(item.label.position);}}
  return {count:tracked.length,segments:segmentCount,group:root,updateVisibility,identifyConstellation,missingConstellations:[]};
}

export async function createTempestasStarfield(THREE, scene, planetConfig) {
  addGalacticGlow(THREE, scene);

  // Build fictional constellations independently of the optional HYG catalogue.
  // A catalogue/network/coordinate error must never prevent the silhouettes from rendering.
  const constellationStats = addConstellationLines(THREE, scene);
  const constellationCount = constellationStats.count;
  let catalogCount = 0;
  let solIncluded = false;
  const animatedStarMaterials = [];
  const proceduralCount = addProceduralBackgroundStars(THREE, scene, animatedStarMaterials, 2200);
  try {
    const response = await fetch('./js/planet/data/tempestas-hyg-stars.json', { cache: 'no-store' });
    if (!response.ok) throw new Error(`HYG catalogue request failed: ${response.status}`);
    const catalog = await response.json();
    const expected = planetConfig?.coordinatesLY;
    const stored = catalog.observer?.galacticCartesianLY;
    if (!expected || !stored ||
        Math.abs(expected.x - stored.x) > 0.001 ||
        Math.abs(expected.y - stored.y) > 0.001 ||
        Math.abs(expected.z - stored.z) > 0.001) {
      throw new Error('HYG star data does not match the active Tempestas-4 coordinates in planet-config.js');
    }
    const records = [...(catalog.stars || []), ...(catalog.specialStars || [])].map(row => ({
      id: row[0], x: row[1], y: row[2], z: row[3],
      magnitude: row[4], colorIndex: row[5], name: row[6] || '',
      hip: row[7] || ''
    })).filter(row => [row.x, row.y, row.z, row.magnitude].every(Number.isFinite) && row.magnitude <= 6.2);

    const bins = [
      { max: 1.5, size: 3.0, opacity: 0.96, name: 'HYG real stars · brightest' },
      { max: 3.5, size: 2.15, opacity: 0.88, name: 'HYG real stars · bright' },
      { max: 5.0, size: 1.55, opacity: 0.78, name: 'HYG real stars · medium' },
      { max: Infinity, size: 1.05, opacity: 0.66, name: 'HYG real stars · faint' }
    ];
    for (let binIndex = 0; binIndex < bins.length; binIndex++) {
      const bin = bins[binIndex];
      const minimumMagnitude = binIndex === 0 ? -Infinity : bins[binIndex - 1].max;
      const group = records.filter(row => row.magnitude > minimumMagnitude && row.magnitude <= bin.max);
      addPointLayer(THREE, scene, group, {
        size: bin.size,
        opacity: bin.opacity,
        name: bin.name,
        colorFor: row => colorFromBV(THREE, row.colorIndex),
        intensityFor: row => THREE.MathUtils.clamp(1.12 - Math.max(0, row.magnitude) * 0.055, 0.62, 1.12),
        renderOrder: 3
      }, animatedStarMaterials);
    }
    catalogCount = (catalog.stars || []).length;
    solIncluded = (catalog.specialStars || []).some(row => row[6] === 'Sol');
    return {
      catalogCount,
      solIncluded,
      proceduralCount,
      constellationCount,
      updateStarAnimation: time => { for (const material of animatedStarMaterials) material.userData.twinkleUniforms.uTwinkleTime.value = time; },
      constellationSegments: constellationStats.segments,
      constellationGroup: constellationStats.group,
      updateConstellationVisibility: constellationStats.updateVisibility,
      identifyConstellation: constellationStats.identifyConstellation,
      source: catalog.source
    };
  } catch (error) {
    console.error('Tempestas-4 HYG sky catalogue could not be loaded:', error);
    // Keep the fictional constellation layer usable even when HYG data fails.
    return {
      catalogCount: 0,
      solIncluded: false,
      proceduralCount,
      constellationCount,
      updateStarAnimation: time => { for (const material of animatedStarMaterials) material.userData.twinkleUniforms.uTwinkleTime.value = time; },
      constellationSegments: constellationStats.segments,
      constellationGroup: constellationStats.group,
      updateConstellationVisibility: constellationStats.updateVisibility,
      identifyConstellation: constellationStats.identifyConstellation,
      error: String(error)
    };
  }
}
