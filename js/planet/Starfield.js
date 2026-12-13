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
const SKY_RADIUS = 55800;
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

function addPointLayer(THREE, scene, rows, options) {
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

function addProceduralBackgroundStars(THREE, scene, count = 5000) {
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
    points.name=layer.name;points.frustumCulled=false;points.renderOrder=2;scene.add(points);});
  return count;
}

function createConstellationLabel(THREE, name) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.font = 'bold 54px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = '#38bdf8';
  ctx.shadowBlur = 5;
  ctx.fillStyle = 'rgba(186,230,253,0.78)';
  ctx.fillText(name, 256, 64);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: texture, transparent: true, depthTest: true,
    depthWrite: false, toneMapped: false
  }));
  sprite.scale.set(760, 190, 1);
  sprite.renderOrder = 8;
  sprite.visible = false;
  return sprite;
}

function addConstellationLines(THREE, scene) {
  // 57 separately authored silhouettes, designed to match each invented name.
  const definitions=[{"code":"T01","name":"حوت الزجاج","season":"الشتاء"},{"code":"T02","name":"تاج الجمر","season":"الشتاء"},{"code":"T03","name":"شراع الليل","season":"الشتاء"},{"code":"T04","name":"مالك الحزين الجليدي","season":"الشتاء"},{"code":"T05","name":"الفانوس الأزرق","season":"الشتاء"},{"code":"T06","name":"المخلب الفضي","season":"الشتاء"},{"code":"T07","name":"العملاق الحالم","season":"الشتاء"},{"code":"T08","name":"الجسر الجليدي","season":"الشتاء"},{"code":"T09","name":"الثعلب البلوري","season":"الشتاء"},{"code":"T10","name":"قيثارة الغسق","season":"الشتاء"},{"code":"T11","name":"مصهر النجوم","season":"الشتاء"},{"code":"T12","name":"التنين الهادئ","season":"الشتاء"},{"code":"T13","name":"سفينة القمر","season":"الشتاء"},{"code":"T14","name":"الحارس البعيد","season":"الشتاء"},{"code":"T15","name":"الورقة المتجمدة","season":"الشتاء"},{"code":"T16","name":"فارس الرياح","season":"الربيع"},{"code":"T17","name":"البذرة الذهبية","season":"الربيع"},{"code":"T18","name":"سلحفاة السحاب","season":"الربيع"},{"code":"T19","name":"بوابة النهر","season":"الربيع"},{"code":"T20","name":"اللهب الراقص","season":"الربيع"},{"code":"T21","name":"الجناح العاجي","season":"الربيع"},{"code":"T22","name":"البوصلة الضائعة","season":"الربيع"},{"code":"T23","name":"ناسج الضباب","season":"الربيع"},{"code":"T24","name":"المذنب الأخضر","season":"الربيع"},{"code":"T25","name":"الجبل الأجوف","season":"الربيع"},{"code":"T26","name":"قوس المطر","season":"الربيع"},{"code":"T27","name":"الأسد النائم","season":"الربيع"},{"code":"T28","name":"المفتاح التائه","season":"الربيع"},{"code":"T29","name":"زهرة الفضاء","season":"الربيع"},{"code":"T30","name":"طائر الرعد","season":"الصيف"},{"code":"T31","name":"برج المرجان","season":"الصيف"},{"code":"T32","name":"المدار الأحمر","season":"الصيف"},{"code":"T33","name":"طائرة البحر","season":"الصيف"},{"code":"T34","name":"قناع العنقاء","season":"الصيف"},{"code":"T35","name":"الماسة الداكنة","season":"الصيف"},{"code":"T36","name":"التاج الغارق","season":"الصيف"},{"code":"T37","name":"قوس الصدى","season":"الصيف"},{"code":"T38","name":"المذنب الجامح","season":"الصيف"},{"code":"T39","name":"مرساة السماء","season":"الصيف"},{"code":"T40","name":"الأيل البنفسجي","season":"الصيف"},{"code":"T41","name":"عجلة النار","season":"الصيف"},{"code":"T42","name":"العملاق الأزرق","season":"الصيف"},{"code":"T43","name":"نصل الأفق","season":"الصيف"},{"code":"T44","name":"درج الكهرمان","season":"الخريف"},{"code":"T45","name":"بجعة الظلال","season":"الخريف"},{"code":"T46","name":"الشجرة النحاسية","season":"الخريف"},{"code":"T47","name":"مفتاح الحلم","season":"الخريف"},{"code":"T48","name":"الذئب الصامت","season":"الخريف"},{"code":"T49","name":"سفينة الشفق","season":"الخريف"},{"code":"T50","name":"الهالة المكسورة","season":"الخريف"},{"code":"T51","name":"قلعة السحاب","season":"الخريف"},{"code":"T52","name":"النهر الأرجواني","season":"الخريف"},{"code":"T53","name":"العين الخفية","season":"الخريف"},{"code":"T54","name":"الفراشة الحديدية","season":"الخريف"},{"code":"T55","name":"المشعل الأخير","season":"الخريف"},{"code":"T56","name":"بوصلة النجوم","season":"الخريف"},{"code":"T57","name":"بوابة منتصف الليل","season":"الخريف"}];;
  const drawings=[["12,48 24,28 48,20 70,30 88,48 70,66 45,75 23,65 12,48","70,30 84,16 94,24","48,20 43,10"],["15,55 30,40 45,55 60,40 75,55 90,40","30,40 30,20 45,8 60,20 60,40","75,55 75,72 90,82"],["10,75 25,55 40,35 55,15 82,10 72,42 55,68 30,82 10,75","25,55 68,60"],["18,78 28,45 35,18 43,48 56,15 63,48 75,24 83,78 60,68 42,70 18,78"],["25,75 25,35 50,15 75,35 75,75 25,75","25,35 75,35","50,15 50,75"],["15,75 32,55 45,30 60,15 55,42 80,32 67,58 88,72 60,68 42,88 45,62 15,75"],["50,8 50,30 34,43 22,68 42,63 50,90 58,63 78,68 66,43 50,30"],["10,65 28,65 42,35 58,35 72,65 90,65","28,65 28,80 72,80 72,65"],["15,70 28,45 48,32 67,45 85,35 76,60 55,72 35,65 15,70","28,45 20,25 48,32 58,15 67,45"],["20,80 20,45 35,20 50,45 65,20 80,45 80,80","20,45 50,58 80,45"],["15,70 35,55 50,25 65,55 85,70 50,80 15,70","35,55 35,25 65,25 65,55"],["10,60 25,45 40,55 55,35 72,45 88,25 78,60 60,78 40,68 25,80 10,60"],["12,65 30,45 55,45 78,25 90,45 72,65 45,70 12,65","30,45 28,25 55,45"],["50,8 50,32 32,48 18,72 42,65 50,90 58,65 82,72 68,48 50,32"],["15,75 28,55 40,30 50,10 60,30 72,55 85,75 65,68 50,82 35,68 15,75"],["12,72 30,55 48,30 68,18 85,28 68,42 48,55 30,78 12,72"],["50,10 60,35 82,48 60,62 50,88 40,62 18,48 40,35 50,10"],["18,35 38,25 62,25 82,35 90,62 70,80 30,80 10,62 18,35","30,25 30,55 70,55 70,25"],["15,80 15,25 85,25 85,80","15,25 50,8 85,25"],["50,88 35,62 18,45 40,42 50,10 60,42 82,45 65,62 50,88"],["12,45 35,25 55,35 78,12 88,35 65,52 48,75 22,82 12,45"],["50,8 50,92 8,50 92,50 20,20 80,80 20,80 80,20"],["15,75 30,55 45,35 60,55 78,30 88,50 65,75 45,85 15,75"],["10,80 30,70 45,55 60,35 82,12","10,80 35,80 60,35"],["15,80 35,60 50,38 65,60 85,80","35,60 35,35 50,18 65,35 65,60"],["12,70 22,48 40,38 60,38 78,48 88,70","22,48 40,20 60,20 78,48"],["15,70 28,45 45,35 62,42 82,28 75,55 58,70 35,72 15,70"],["15,80 15,30 50,10 85,30 85,80 15,80","15,30 85,30"],["50,8 58,30 82,35 62,52 70,78 50,63 30,78 38,52 18,35 42,30 50,8"],["12,75 25,45 40,55 50,20 60,55 75,45 88,75 65,68 50,88 35,68 12,75"],["15,80 15,25 50,10 85,25 85,80 15,80","15,25 85,80","85,25 15,80"],["15,55 30,25 45,55 60,25 75,55 90,25","30,25 30,75 75,75 75,55"],["50,8 50,35 25,50 50,65 75,50 50,35 50,8","25,50 15,75 50,88 85,75 75,50"],["15,65 30,45 50,20 70,45 85,65 50,80 15,65","30,45 50,50 70,45"],["15,75 35,60 50,25 65,60 85,75 65,82 50,70 35,82 15,75"],["10,50 30,30 50,50 70,30 90,50 70,70 50,50 30,70 10,50"],["12,70 28,52 45,30 60,52 82,70 60,82 40,68 12,70"],["15,78 35,58 50,40 68,20 88,12","15,78 45,78 68,20"],["15,65 32,45 50,55 68,35 85,50 68,70 50,55 32,80 15,65"],["15,75 30,50 50,20 70,50 85,75 65,70 50,88 35,70 15,75"],["50,8 62,32 88,38 68,55 75,82 50,68 25,82 32,55 12,38 38,32 50,8"],["20,80 20,20 80,20 80,80","20,20 50,8 80,20","35,80 35,45 65,45 65,80"],["10,70 30,55 50,35 70,55 90,70","30,55 30,30 50,10 70,30 70,55"],["15,75 30,50 45,30 60,50 75,25 88,48 72,75 50,88 30,75 15,75"],["15,80 15,25 35,25 35,80 15,80","35,25 60,25 60,80 35,80","60,25 85,25 85,80"],["12,78 30,60 48,40 65,25 85,12","12,78 40,78 65,25"],["20,80 20,30 50,10 80,30 80,80","20,30 80,80","80,30 20,80"],["15,75 35,55 50,20 65,55 85,75 65,70 50,88 35,70 15,75"],["10,65 30,45 50,30 70,45 90,65 70,80 50,65 30,80 10,65"],["15,80 30,60 45,40 60,20 75,40 90,60 75,80 60,60 45,80 30,60 15,80"],["10,70 30,55 50,35 70,55 90,70","30,55 30,25 50,8 70,25 70,55"],["15,80 35,60 50,35 65,60 85,80","35,60 35,30 50,12 65,30 65,60"],["15,75 35,55 50,25 65,55 85,75 65,82 50,68 35,82 15,75"],["50,8 50,92 20,70 80,70 20,30 80,30"],["15,80 15,25 50,8 85,25 85,80 15,80","15,25 85,80","85,25 15,80"],["50,8 60,35 88,45 65,58 72,85 50,68 28,85 35,58 12,45 40,35 50,8"],["15,78 30,58 45,38 60,18 75,38 90,58 75,78 60,58 45,78 30,58 15,78"]];
  const root=new THREE.Group();root.name='Tempestas-4 · 57 original illustrated constellations';root.visible=true;scene.add(root);
  // Soft circular star texture: PointsMaterial is square without an alpha map.
  const starCanvas=document.createElement('canvas');starCanvas.width=starCanvas.height=64;
  const starContext=starCanvas.getContext('2d');
  const starGradient=starContext.createRadialGradient(32,32,0,32,32,31);
  starGradient.addColorStop(0,'rgba(255,255,255,1)');
  starGradient.addColorStop(0.22,'rgba(255,255,255,0.9)');
  starGradient.addColorStop(0.55,'rgba(255,255,255,0.28)');
  starGradient.addColorStop(1,'rgba(255,255,255,0)');
  starContext.fillStyle=starGradient;starContext.fillRect(0,0,64,64);
  const constellationStarTexture=new THREE.CanvasTexture(starCanvas);
  constellationStarTexture.colorSpace=THREE.SRGBColorSpace;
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
    const stars=new THREE.Points(starGeometry,new THREE.PointsMaterial({color:0xc9dced,map:constellationStarTexture,alphaTest:0.015,size:1.65,sizeAttenuation:false,transparent:true,opacity:0.62,depthTest:true,depthWrite:false,toneMapped:false,blending:THREE.AdditiveBlending}));
    stars.frustumCulled=false;stars.renderOrder=5;group.add(stars);
    const direction=points.reduce((sum,p)=>sum.add(p.clone().normalize()),new THREE.Vector3()).normalize();
    const label=createConstellationLabel(THREE,def.name);label.visible=false;label.position.copy(direction).multiplyScalar(SKY_RADIUS*.985);group.add(label);
    tracked.push({group,label,centre:direction,lineMaterial,code:def.code,name:def.name,season:def.season});segmentCount+=edges.length;
  });
  const frustum=new THREE.Frustum(),vp=new THREE.Matrix4(),cameraDirection=new THREE.Vector3();
  function identifyConstellation(camera){camera.updateMatrixWorld(true);camera.getWorldDirection(cameraDirection);let nearest=null,nearestAngle=Infinity;
    for(const item of tracked){const d=item.centre.clone().multiplyScalar(SKY_RADIUS).sub(camera.position).normalize(),a=d.angleTo(cameraDirection);if(a<nearestAngle){nearestAngle=a;nearest=item;}}
    const hv=THREE.MathUtils.degToRad(camera.fov*.5),hh=Math.atan(Math.tan(hv)*camera.aspect);
    return !nearest||nearestAngle>Math.max(hv,hh)*.82?null:{code:nearest.code,name:nearest.name,season:nearest.season,isSun:false};}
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
  let proceduralCount = 0;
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
    })).filter(row => [row.x, row.y, row.z, row.magnitude].every(Number.isFinite));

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
      });
    }
    catalogCount = (catalog.stars || []).length;
    solIncluded = (catalog.specialStars || []).some(row => row[6] === 'Sol');
    proceduralCount = addProceduralBackgroundStars(THREE, scene, 5000);
    return {
      catalogCount,
      solIncluded,
      proceduralCount,
      constellationCount,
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
      constellationSegments: constellationStats.segments,
      constellationGroup: constellationStats.group,
      updateConstellationVisibility: constellationStats.updateVisibility,
      identifyConstellation: constellationStats.identifyConstellation,
      error: String(error)
    };
  }
}
