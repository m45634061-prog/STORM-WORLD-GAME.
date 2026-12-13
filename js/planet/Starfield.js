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
  // Lightweight, deterministic Fibonacci-sphere filler. These are explicitly
  // background stars, not catalogued or named astronomical objects.
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  let seed = 0x51a7f00d;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let i = 0; i < count; i++) {
    const y = 1 - 2 * ((i + 0.5) / count);
    const ringRadius = Math.sqrt(Math.max(0, 1 - y * y));
    const angle = i * goldenAngle;
    const x = Math.cos(angle) * ringRadius;
    const z = Math.sin(angle) * ringRadius;
    positions[i * 3] = x * SKY_RADIUS;
    positions[i * 3 + 1] = y * SKY_RADIUS;
    positions[i * 3 + 2] = z * SKY_RADIUS;

    const brightness = 0.42 + random() * 0.34;
    const tint = random();
    colors[i * 3] = brightness * (0.88 + tint * 0.12);
    colors[i * 3 + 1] = brightness * (0.91 + (1 - tint) * 0.09);
    colors[i * 3 + 2] = brightness;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const points = new THREE.Points(geometry, new THREE.PointsMaterial({
    size: 1.15,
    sizeAttenuation: false,
    vertexColors: true,
    transparent: true,
    opacity: 0.58,
    depthTest: true,
    depthWrite: false,
    toneMapped: false,
    blending: THREE.AdditiveBlending
  }));
  points.name = 'Procedural background stars · uniformly distributed full-sky filler';
  points.frustumCulled = false;
  points.renderOrder = 2;
  scene.add(points);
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
  // Original fictional constellations designed for the distant Tempestas-4 sky.
  const definitions=[{"code":"T01","name":"حوت الزجاج","season":"الشتاء"},{"code":"T02","name":"تاج الجمر","season":"الشتاء"},{"code":"T03","name":"شراع الليل","season":"الشتاء"},{"code":"T04","name":"مالك الحزين الجليدي","season":"الشتاء"},{"code":"T05","name":"الفانوس الأزرق","season":"الشتاء"},{"code":"T06","name":"المخلب الفضي","season":"الشتاء"},{"code":"T07","name":"العملاق الحالم","season":"الشتاء"},{"code":"T08","name":"الجسر الجليدي","season":"الشتاء"},{"code":"T09","name":"الثعلب البلوري","season":"الشتاء"},{"code":"T10","name":"قيثارة الغسق","season":"الشتاء"},{"code":"T11","name":"مصهر النجوم","season":"الشتاء"},{"code":"T12","name":"التنين الهادئ","season":"الشتاء"},{"code":"T13","name":"سفينة القمر","season":"الشتاء"},{"code":"T14","name":"الحارس البعيد","season":"الشتاء"},{"code":"T15","name":"الورقة المتجمدة","season":"الشتاء"},{"code":"T16","name":"فارس الرياح","season":"الربيع"},{"code":"T17","name":"البذرة الذهبية","season":"الربيع"},{"code":"T18","name":"سلحفاة السحاب","season":"الربيع"},{"code":"T19","name":"بوابة النهر","season":"الربيع"},{"code":"T20","name":"اللهب الراقص","season":"الربيع"},{"code":"T21","name":"الجناح العاجي","season":"الربيع"},{"code":"T22","name":"البوصلة الضائعة","season":"الربيع"},{"code":"T23","name":"ناسج الضباب","season":"الربيع"},{"code":"T24","name":"المذنب الأخضر","season":"الربيع"},{"code":"T25","name":"الجبل الأجوف","season":"الربيع"},{"code":"T26","name":"قوس المطر","season":"الربيع"},{"code":"T27","name":"الأسد النائم","season":"الربيع"},{"code":"T28","name":"المفتاح التائه","season":"الربيع"},{"code":"T29","name":"زهرة الفضاء","season":"الربيع"},{"code":"T30","name":"طائر الرعد","season":"الصيف"},{"code":"T31","name":"برج المرجان","season":"الصيف"},{"code":"T32","name":"المدار الأحمر","season":"الصيف"},{"code":"T33","name":"طائرة البحر","season":"الصيف"},{"code":"T34","name":"قناع العنقاء","season":"الصيف"},{"code":"T35","name":"الماسة الداكنة","season":"الصيف"},{"code":"T36","name":"التاج الغارق","season":"الصيف"},{"code":"T37","name":"قوس الصدى","season":"الصيف"},{"code":"T38","name":"المذنب الجامح","season":"الصيف"},{"code":"T39","name":"مرساة السماء","season":"الصيف"},{"code":"T40","name":"الأيل البنفسجي","season":"الصيف"},{"code":"T41","name":"عجلة النار","season":"الصيف"},{"code":"T42","name":"العملاق الأزرق","season":"الصيف"},{"code":"T43","name":"نصل الأفق","season":"الصيف"},{"code":"T44","name":"درج الكهرمان","season":"الخريف"},{"code":"T45","name":"بجعة الظلال","season":"الخريف"},{"code":"T46","name":"الشجرة النحاسية","season":"الخريف"},{"code":"T47","name":"مفتاح الحلم","season":"الخريف"},{"code":"T48","name":"الذئب الصامت","season":"الخريف"},{"code":"T49","name":"سفينة الشفق","season":"الخريف"},{"code":"T50","name":"الهالة المكسورة","season":"الخريف"},{"code":"T51","name":"قلعة السحاب","season":"الخريف"},{"code":"T52","name":"النهر الأرجواني","season":"الخريف"},{"code":"T53","name":"العين الخفية","season":"الخريف"},{"code":"T54","name":"الفراشة الحديدية","season":"الخريف"},{"code":"T55","name":"المشعل الأخير","season":"الخريف"},{"code":"T56","name":"بوصلة النجوم","season":"الخريف"},{"code":"T57","name":"بوابة منتصف الليل","season":"الخريف"}];
  const templates=[[[-1,0],[-0.4,0.6],[0.2,0.2],[0.8,0.6],[1,0],[0.3,-0.3],[-0.4,-0.7],[-0.8,-0.3]],[[-1,0.5],[-0.3,0],[0.3,0.7],[0.9,0.1],[0.3,-0.6],[-0.4,-0.2],[-0.9,-0.7]],[[-0.9,0],[-0.3,0.7],[0.2,0.1],[0.8,0.5],[0.4,-0.5],[-0.2,-0.7],[-0.7,-0.2]],[[-1,-0.5],[-0.4,0.2],[0,0.8],[0.5,0.1],[1,0.5],[0.5,-0.6],[0,-0.2]],[[-0.8,0.6],[-0.2,0.3],[0.4,0.7],[0.9,0.1],[0.3,-0.2],[-0.3,-0.7],[-0.8,-0.2]],[[-1,0.1],[-0.5,0.7],[0.1,0.2],[0.7,-0.4],[0.95,0.4],[0.25,0.7],[-0.4,-0.6]]];
  const edges=[[0,1],[1,2],[2,3],[3,4],[2,5],[5,6]];
  const root=new THREE.Group(); root.name='Tempestas-4 · 57 fictional constellations'; scene.add(root);
  const tracked=[]; let segmentCount=0;
  const golden=Math.PI*(3-Math.sqrt(5));
  definitions.forEach((def,i)=>{
    const y=1-2*((i+.5)/definitions.length), rr=Math.sqrt(1-y*y), az=i*golden;
    const centre=new THREE.Vector3(Math.cos(az)*rr,y,Math.sin(az)*rr).normalize();
    const ref=Math.abs(centre.y)>.88?new THREE.Vector3(1,0,0):new THREE.Vector3(0,1,0);
    const u=new THREE.Vector3().crossVectors(ref,centre).normalize();
    const v=new THREE.Vector3().crossVectors(centre,u).normalize();
    const rot=(i*2.399963229728653)%(Math.PI*2), scale=THREE.MathUtils.degToRad(2.2+(i%3)*.3);
    const pts=templates[i%templates.length].map(([x,y])=>{
      const rx=x*Math.cos(rot)-y*Math.sin(rot), ry=x*Math.sin(rot)+y*Math.cos(rot);
      return centre.clone().addScaledVector(u,rx*scale).addScaledVector(v,ry*scale).normalize().multiplyScalar(SKY_RADIUS*.999);
    });
    const group=new THREE.Group(); group.name='Fictional constellation · '+def.name; group.visible=false; root.add(group);
    const pos=[];
    for(const [a,b] of edges){const steps=Math.max(2,Math.ceil(pts[a].angleTo(pts[b])/THREE.MathUtils.degToRad(1)));for(let k=0;k<steps;k++){const p=pts[a].clone().lerp(pts[b],k/steps).normalize().multiplyScalar(SKY_RADIUS*.999),q=pts[a].clone().lerp(pts[b],(k+1)/steps).normalize().multiplyScalar(SKY_RADIUS*.999);pos.push(p.x,p.y,p.z,q.x,q.y,q.z);}}
    const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
    const lineMaterial=new THREE.LineBasicMaterial({color:0x7dd3fc,transparent:true,opacity:0,depthTest:true,depthWrite:false,toneMapped:false});
    const lines=new THREE.LineSegments(geo,lineMaterial);lines.frustumCulled=false;lines.renderOrder=4;group.add(lines);
    const starPos=new Float32Array(pts.length*3);pts.forEach((p,j)=>{starPos[j*3]=p.x;starPos[j*3+1]=p.y;starPos[j*3+2]=p.z;});
    const sg=new THREE.BufferGeometry();sg.setAttribute('position',new THREE.BufferAttribute(starPos,3));
    const stars=new THREE.Points(sg,new THREE.PointsMaterial({color:0xe4f6ff,size:3.2,sizeAttenuation:false,transparent:true,opacity:.98,depthTest:true,depthWrite:false,toneMapped:false,blending:THREE.AdditiveBlending}));stars.frustumCulled=false;stars.renderOrder=5;group.add(stars);
    const dir=pts.reduce((a,p)=>a.add(p.clone().normalize()),new THREE.Vector3()).normalize();
    const label=createConstellationLabel(THREE,def.name);label.position.copy(dir).multiplyScalar(SKY_RADIUS*.985);group.add(label);
    tracked.push({group,label,centre:dir,lineMaterial,code:def.code,name:def.name,season:def.season});segmentCount+=edges.length;
  });
  const frustum=new THREE.Frustum(), vp=new THREE.Matrix4(), camDir=new THREE.Vector3();
  function identifyConstellation(camera){
    camera.updateMatrixWorld(true);camera.getWorldDirection(camDir);
    let nearest=null,angle=Infinity;
    for(const item of tracked){const d=item.centre.clone().multiplyScalar(SKY_RADIUS).sub(camera.position).normalize(),a=d.angleTo(camDir);if(a<angle){angle=a;nearest=item;}}
    const hv=THREE.MathUtils.degToRad(camera.fov*.5),hh=Math.atan(Math.tan(hv)*camera.aspect),limit=Math.max(hv,hh)*.82;
    return !nearest||angle>limit?null:{code:nearest.code,name:nearest.name,season:nearest.season,isSun:false};
  }
  function updateVisibility(camera,enabled=true,activeCode=''){
    root.visible=enabled;if(!enabled)return;camera.updateMatrixWorld(true);camera.matrixWorldInverse.copy(camera.matrixWorld).invert();vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);frustum.setFromProjectionMatrix(vp);
    const active=tracked.find(x=>x.code===activeCode);
    for(const item of tracked){const on=item===active;item.group.visible=on;item.lineMaterial.opacity=on ? 0.88 : 0;item.label.visible=on&&frustum.containsPoint(item.label.position);}
  }
  return {count:tracked.length,segments:segmentCount,group:root,updateVisibility,identifyConstellation,missingConstellations:[]};
}

export async function createTempestasStarfield(THREE, scene, planetConfig) {
  addGalacticGlow(THREE, scene);


  let catalogCount = 0;
  let solIncluded = false;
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

    const constellationStats = addConstellationLines(THREE, scene);
    const constellationCount = constellationStats.count;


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
    const proceduralCount = addProceduralBackgroundStars(THREE, scene, 5000);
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
    return { catalogCount: 0, solIncluded: false, proceduralCount: 0, constellationCount: 0, constellationGroup: null, error: String(error) };
  }
}
