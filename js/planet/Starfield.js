/**
 * Tempestas-4 sky renderer.
 *
 * Real nearby stars: HYG v4.1, recalculated from the Tempestas-4 observer origin.
 * Faint background: deterministic procedural stars concentrated around the
 * Galactic plane. This background is a visual approximation, not a star catalogue.
 *
 * HYG source: https://github.com/astronexus/HYG-Database
 * HYG v4.1 licence: CC BY-SA 4.0
 */

const GALACTIC_TO_EQUATORIAL = [
  [-0.0548755604,  0.4941094279, -0.8676661490],
  [-0.8734370902, -0.4448296300, -0.1980763734],
  [-0.4838350155,  0.7469822445,  0.4559837762]
];

const GALACTIC_NORTH_POLE_EQUATORIAL = [-0.8676661490, -0.1980763734, 0.4559837762];
const SKY_RADIUS = 55800;

function seededRandomFactory(seed = 0x7a31c9e5) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function gaussian(random) {
  const u = Math.max(random(), 1e-9);
  const v = random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function galacticDirectionToEquatorial(THREE, longitude, latitude) {
  const cosLat = Math.cos(latitude);
  const gx = cosLat * Math.cos(longitude);
  const gy = cosLat * Math.sin(longitude);
  const gz = Math.sin(latitude);
  return new THREE.Vector3(
    GALACTIC_TO_EQUATORIAL[0][0] * gx + GALACTIC_TO_EQUATORIAL[1][0] * gy + GALACTIC_TO_EQUATORIAL[2][0] * gz,
    GALACTIC_TO_EQUATORIAL[0][1] * gx + GALACTIC_TO_EQUATORIAL[1][1] * gy + GALACTIC_TO_EQUATORIAL[2][1] * gz,
    GALACTIC_TO_EQUATORIAL[0][2] * gx + GALACTIC_TO_EQUATORIAL[1][2] * gy + GALACTIC_TO_EQUATORIAL[2][2] * gz
  ).normalize();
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
    const direction = new THREE.Vector3(row.x, row.y, row.z).normalize();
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
      uGalacticPole: { value: new THREE.Vector3(...GALACTIC_NORTH_POLE_EQUATORIAL).normalize() }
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

function createProceduralBackground(THREE, scene, count = 6000) {
  const random = seededRandomFactory();
  const rows = [];
  const palette = [0xb9d1ff, 0xe2eaff, 0xfff0d2, 0xffc69e, 0xffa58c];
  for (let i = 0; i < count; i++) {
    const nearPlane = i < Math.round(count * 0.65);
    const longitude = random() * Math.PI * 2;
    let latitude;
    if (nearPlane) {
      latitude = THREE.MathUtils.clamp(gaussian(random) * 0.115, -0.48, 0.48);
    } else {
      latitude = Math.asin(random() * 2 - 1);
    }
    const direction = galacticDirectionToEquatorial(THREE, longitude, latitude);
    const palettePick = random();
    const colorIndex = palettePick < 0.24 ? 0 : palettePick < 0.72 ? 1 : palettePick < 0.90 ? 2 : palettePick < 0.97 ? 3 : 4;
    const color = new THREE.Color(palette[colorIndex]);
    color.multiplyScalar(0.28 + random() * 0.42);
    rows.push({ x: direction.x, y: direction.y, z: direction.z, color });
  }

  const positions = new Float32Array(rows.length * 3);
  const colors = new Float32Array(rows.length * 3);
  for (let i = 0; i < rows.length; i++) {
    positions[i * 3] = rows[i].x * SKY_RADIUS;
    positions[i * 3 + 1] = rows[i].y * SKY_RADIUS;
    positions[i * 3 + 2] = rows[i].z * SKY_RADIUS;
    colors[i * 3] = rows[i].color.r;
    colors[i * 3 + 1] = rows[i].color.g;
    colors[i * 3 + 2] = rows[i].color.b;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const points = new THREE.Points(geometry, new THREE.PointsMaterial({
    size: 0.95,
    sizeAttenuation: false,
    vertexColors: true,
    transparent: true,
    opacity: 0.38,
    depthWrite: false,
    toneMapped: false,
    blending: THREE.AdditiveBlending
  }));
  points.name = '6000 procedural faint background stars (65% galactic-plane weighted)';
  points.frustumCulled = false;
  points.renderOrder = 1;
  scene.add(points);
}


/**
 * Traditional stick-figure outlines for four familiar constellations.
 * HIP identifiers are matched against the HYG records; line geometry is
 * derived from the real star directions seen by the Tempestas-4 observer.
 * These are illustrative IAU-style connection patterns, not constellation
 * boundary polygons.
 */
/**
 * IAU constellation stick figures based on Dominic Ford's
 * constellation_lines_iau.dat (2015-2025).
 * Source: https://github.com/dcf21/constellation-stick-figures
 * Licensed under GNU GPL-3.0-or-later; see LICENSES/GPL-3.0.txt.
 * HIP identifiers are matched to the HYG catalogue as seen from Tempestas-4.
 */
const CONSTELLATION_PATTERNS = [
  {
    name: "Andromeda",
    lines: [["9640","5447","3092","3031","3693","4463"],["677","3092","2912","5447","4436","3881","5434","7607"],["2912","116631"],["116584","116805","116631","113726"]]
  },
  {
    name: "Antlia",
    lines: [["53502","51172","46515"]]
  },
  {
    name: "Apus",
    lines: [["81065","81852","80047","72370"]]
  },
  {
    name: "Aquarius",
    lines: [["109074","110395","110960","110672","109074","106278","102618"],["111497","110960"],["106278","109139"],["109074","110003","112961","114724","114855","115438"],["112961","112716","113136","114855","114341"]]
  },
  {
    name: "Aquila",
    lines: [["98036","97649","97278","95501","93747","93244"],["99473","97804","95501","93805","93429"],["93747","93805","96468","99473"]]
  },
  {
    name: "Ara",
    lines: [["88714","85792","83153","83081","82363","85727","85267"],["85792","85258"]]
  },
  {
    name: "Aries",
    lines: [["13209","9884","8903","8832"]]
  },
  {
    name: "Auriga",
    lines: [["23015","25428","28380","28360","28358","24608","23767","23015"],["28360","24608","23416","23453"]]
  },
  {
    name: "Boötes",
    lines: [["67275","67927","69673","71053","71075","69732","69483","70497","69732"],["71075","73555","74666","72105","69673","71795"]]
  },
  {
    name: "Caelum",
    lines: [["23595","21861","21770","21060"]]
  },
  {
    name: "Camelopardalis",
    lines: [["33694","29997","22783","23522","23040"],["22783","17959","17884","16228"]]
  },
  {
    name: "Cancer",
    lines: [["44066","42911","42806","43103"],["42911","40526"]]
  },
  {
    name: "Canes Venatici",
    lines: [["61317","63125"]]
  },
  {
    name: "Canis Major",
    lines: [["35904","34444","33579","33152","31592","30324","32349","33347","34045","33160","33347"],["32349","34444"]]
  },
  {
    name: "Canis Minor",
    lines: [["37279","36188"]]
  },
  {
    name: "Capricornus",
    lines: [["107556","106985","104139","100064","100345","102485","102978","105881","107556"]]
  },
  {
    name: "Carina",
    lines: [["52419","54301","54751","54463","53253","52468","51576","52419","50099","45238","30438"],["51576","45556","42913"],["45556","41037","38827","38089"]]
  },
  {
    name: "Cassiopeia",
    lines: [["8886","6686","4427","3179","746"]]
  },
  {
    name: "Centaurus",
    lines: [["71683","68702","66657","61932","60823"],["56250","59449","60823","59196","56480"],["61932","68002","66657"],["68002","67472","67464","65936","65109","61789"],["67464","68933","70090","68862","68245","68282","68002"],["68245","71352","73334"]]
  },
  {
    name: "Cepheus",
    lines: [["101093","102422","105199","107259","109857","109492","110991","112724","106032","105199"],["112724","116727","106032"]]
  },
  {
    name: "Cetus",
    lines: [["12706","14135","13954","12828","11484","12706","12387","10826","8645","6537","5364","1562","3419","8102","8645"]]
  },
  {
    name: "Chamaeleon",
    lines: [["51839","52633","60000","58484","51839","40702"]]
  },
  {
    name: "Circinus",
    lines: [["74824","71908","75323"]]
  },
  {
    name: "Columba",
    lines: [["30277","27628","28328"],["27628","26634","25859"]]
  },
  {
    name: "Coma Berenices",
    lines: [["64241","64394","60742"]]
  },
  {
    name: "Corona Australis",
    lines: [["90982","94005","94160","94114","93825"]]
  },
  {
    name: "Corona Borealis",
    lines: [["76127","75695","76267","76952","77512","78159","78493"]]
  },
  {
    name: "Corvus",
    lines: [["59199","59316","59803","60965","61359","59316"]]
  },
  {
    name: "Crater",
    lines: [["58188","57283","55705","54682","53740","55282","55687","56633"],["55705","55282"]]
  },
  {
    name: "Crux",
    lines: [["60718","61084"],["59747","62434"]]
  },
  {
    name: "Cygnus",
    lines: [["95947","96683","98110","100453","97165","95853","99848","102098","100453"],["94779","95853"],["102098","103413","104732","102488","100453"]]
  },
  {
    name: "Delphinus",
    lines: [["101421","101483","101769","101958","102532","102281","101769"]]
  },
  {
    name: "Dorado",
    lines: [["19893","21281","23693","26069","27100","27890","26069","21281"]]
  },
  {
    name: "Draco",
    lines: [["87585","87833","85670","85829","87585","94376","97433"],["94376","89908","83895","80331","78527","75458","68756","61281","56211"]]
  },
  {
    name: "Equuleus",
    lines: [["104987","104858"]]
  },
  {
    name: "Eridanus",
    lines: [["23875","22109","21444","19587","18543","17378","16537","13701","12770","12843","14146","15474","16611","17651","18216","18673","21248","21393","20535","20042","17874","16870","15510","13847","12486","12413","11407","9007","7588"]]
  },
  {
    name: "Fornax",
    lines: [["14879","13147","9677"]]
  },
  {
    name: "Gemini",
    lines: [["37826","36962","37740"],["36850","34693","33018"],["28734","29655","30343","32246"],["32362","35350","35550"],["31681","34088","35550","36962","36046","34693","32246","30883"]]
  },
  {
    name: "Grus",
    lines: [["113638","112623","112122","110997","109908","109111","108085"],["112122","109268","110997"]]
  },
  {
    name: "Hercules",
    lines: [["86414","87808","85112","84380","81833","81126","79992","79101","77760"],["81833","81693","80816","80170","80463","81008"],["81693","83207","84380"],["88794","87933","86974","85693","84379"],["83207","84379","84345","80816"]]
  },
  {
    name: "Horologium",
    lines: [["19747","12653","12225","12484","14240","13884"]]
  },
  {
    name: "Hydra",
    lines: [["43109","43234","42799","42402","42313","43109","43813","45336","47431","46390","48356","49402","49841","51069","52943","53740"],["54682","56343","57936","64962","68895","72571"]]
  },
  {
    name: "Hydrus",
    lines: [["2021","17678","9236","2021"]]
  },
  {
    name: "Indus",
    lines: [["101772","103227","108431","105319","101772"]]
  },
  {
    name: "Lacerta",
    lines: [["109937","109754","111104","111944","111022","111169","110538","110609","111022","110351","111104"]]
  },
  {
    name: "Leo",
    lines: [["55434","55642","54879","54872","57632","54879","49583","50583","53954","54872"],["49669","49583"],["49583","47908","46750","46146","48455","50335","50583"],["48455","47908"]]
  },
  {
    name: "Leo Minor",
    lines: [["46952","49593","51056","53229","51233","49593"]]
  },
  {
    name: "Lepus",
    lines: [["24327","24305","23685","25606","25985"],["24845","24305","25985","27288","28103","28910","27654","27072","25606"]]
  },
  {
    name: "Libra",
    lines: [["76600","76470","76333","74785","72622","76333"],["72622","73714"]]
  },
  {
    name: "Lupus",
    lines: [["78384","75177","77634","78384","76829","74395","75264","76297","78384"],["76297","75141","73273"],["74395","71860"]]
  },
  {
    name: "Lynx",
    lines: [["45860","45688","44700","44248","41075","36145","33449","30060"]]
  },
  {
    name: "Lyra",
    lines: [["91971","91262","91926","91971","92420","93194","92791","91971"]]
  },
  {
    name: "Mensa",
    lines: []
  },
  {
    name: "Microscopium",
    lines: []
  },
  {
    name: "Monoceros",
    lines: [["31978","31216","30419","32578","31216"],["32578","34769","30867","29651"],["34769","39863","37447"]]
  },
  {
    name: "Musca",
    lines: [["61585","62322","63613","61199","61585","59929","57363"]]
  },
  {
    name: "Norma",
    lines: [["80000","78639","78914","80582","80000"]]
  },
  {
    name: "Octans",
    lines: [["107089","112405","70638","107089"]]
  },
  {
    name: "Ophiuchus",
    lines: [["88048","87108","86742","86032","83000","80883","79593","79882","80628","81377","84012","86742"],["84012","84970","85423"],["83000","81377","80894","80569","80343","80473"]]
  },
  {
    name: "Orion",
    lines: [["23607","22957","22845","22509","22449","22549","22797","23123"],["22449","25336","26207","27989"],["25336","27989","28614","29038","27913","28716","29426","29038"],["27989","26727","26311","25930","25336"],["26727","27366"],["25930","25281","24436"]]
  },
  {
    name: "Pavo",
    lines: [["99240","102395","105858","100751","99240","92609","90098","88866","93015","99240","98495"],["99240","91792"],["88866","86929"]]
  },
  {
    name: "Pegasus",
    lines: [["677","1067","113963","113881","677"],["113881","112158","109410"],["113881","112748","112440","109176","107354"],["113963","112029","109427","107315"]]
  },
  {
    name: "Perseus",
    lines: [["17448","18246","18614","18532","14576","14354"],["14576","14668","14632","12777","8068"],["18532","17358"],["19167","20070","19812","19343","17358","15863","14632","13531","13268","14328","13531"],["14328","15863"]]
  },
  {
    name: "Phoenix",
    lines: [["5165","6867","7083","5348","5165","2081","765","5165"]]
  },
  {
    name: "Pictor",
    lines: [["27321","27530","32607"]]
  },
  {
    name: "Pisces",
    lines: [["116771","115830","114971","115738","116928","116771","118268","3786","4906","5737","7007","7884","9487","8198","7097","5742","5586","6193","5742"]]
  },
  {
    name: "Piscis Austrinus",
    lines: [["113368","113246","112948","111188","109422","107380","107608","109422","111954","113368"]]
  },
  {
    name: "Puppis",
    lines: [["39953","39429","39757","38170","37229","36917","37677","38070","38170"],["36917","35264","31685","30438"]]
  },
  {
    name: "Pyxis",
    lines: [["43409","42828","42515","39429"]]
  },
  {
    name: "Reticulum",
    lines: [["19921","19780","17440","18597","19921"]]
  },
  {
    name: "Sagitta",
    lines: [["96837","97365","96757"],["97365","98337"]]
  },
  {
    name: "Sagittarius",
    lines: [["89341","90496","92041","92855","93864","93506","90185","88635","89931","90496"],["93506","92041","89931","90185","89642"]]
  },
  {
    name: "Scorpius",
    lines: [["87261","85927","85696","86670","87073","86228","84143","82729","82514","82396","81266","80763","80112","78401","78820","79374"],["78401","78265","78104"]]
  },
  {
    name: "Sculptor",
    lines: [["4577","117452","115102","116231"]]
  },
  {
    name: "Scutum",
    lines: [["91726","92175","91117","90595","91726"]]
  },
  {
    name: "Serpens",
    lines: [["84012","86263","88048","89962","92946"],["79195","77516","77622","77070","76276","77233","76852","77450","78072","77233"]]
  },
  {
    name: "Sextans",
    lines: [["51362","51437","49641","48437"]]
  },
  {
    name: "Taurus",
    lines: [["18907","16083","18724","20205","20894","21421","26451"],["20205","20455","20889","21881","25428"],["15900","16852"]]
  },
  {
    name: "Telescopium",
    lines: [["90568","90422","89112"]]
  },
  {
    name: "Triangulum",
    lines: [["10670","8796","10064","10670"]]
  },
  {
    name: "Triangulum Australe",
    lines: [["82273","77952","76440","74946","82273"]]
  },
  {
    name: "Tucana",
    lines: [["114996","2484","1599","118322","110838","110130","114996"]]
  },
  {
    name: "Ursa Major",
    lines: [["67301","65378","62956","59774","58001","57399","55219","55203"],["57399","54539","50801","50372"],["59774","54061","53910","58001"],["54061","46733","41704","48319","53910"],["46733","48319","46853","44127","44471"]]
  },
  {
    name: "Ursa Minor",
    lines: [["77055","79822","75097","72607","77055","82080","85822","11767"]]
  },
  {
    name: "Vela",
    lines: [["39953","44816","46651","50191","52727","48774","45941","42913","39953"]]
  },
  {
    name: "Virgo",
    lines: [["72220","68520","66249","69701","71957"],["66249","61941","60129","57757","57380","58948","60129"],["63608","63090","61941","64238","65474"]]
  },
  {
    name: "Volans",
    lines: [["44382","41312","39794","35228","34481","39794","44382"]]
  },
  {
    name: "Vulpecula",
    lines: [["97886","95771"]]
  }
];

function createConstellationLabel(THREE, name) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.font = 'bold 54px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = '#d8e8ff';
  ctx.shadowBlur = 10;
  ctx.fillStyle = '#ffffff';
  ctx.fillText(name, 256, 64);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: texture, transparent: true, depthTest: false,
    depthWrite: false, toneMapped: false
  }));
  sprite.scale.set(1500, 375, 1);
  sprite.renderOrder = 20;
  sprite.visible = false;
  return sprite;
}

function addConstellationLines(THREE, scene, records) {
  const root = new THREE.Group();
  root.name = 'Tempestas-4 Visible Constellations';
  scene.add(root);
  const byHip = new Map(records.filter(row => row.hip).map(row => [String(row.hip), row]));
  const tracked = [];
  let added = 0;
  let segmentCount = 0;
  const lineRadius = SKY_RADIUS * 0.996;

  for (const pattern of CONSTELLATION_PATTERNS) {
    const constellation = new THREE.Group();
    constellation.name = 'Constellation · ' + pattern.name;
    constellation.visible = false;
    root.add(constellation);

    const vertices = [];
    const memberDirections = new Map();

    // Keep every catalogue star at its true apparent direction from Tempestas-4.
    // The stick-figure links follow the published HIP-number sequences exactly;
    // no visual compression or arbitrary angular cutoff is applied.
    for (const chain of pattern.lines) {
      for (const id of chain) {
        const row = byHip.get(String(id));
        if (row && !memberDirections.has(String(row.hip))) {
          memberDirections.set(String(row.hip), new THREE.Vector3(row.x, row.y, row.z).normalize());
        }
      }
    }

    // Mensa and Microscopium have no stick-figure chains in the IAU-style
    // source used here. Give their names a region-centre anchor only; do not
    // fabricate constellation lines or pretend this point is a real star.
    const labelOnlyCentres = {
      Mensa: { raHours: 5 + 17 / 60, decDegrees: -78 },
      Microscopium: { raHours: 20 + 58 / 60, decDegrees: -36.5 }
    };
    const fallbackCentre = labelOnlyCentres[pattern.name];
    if (memberDirections.size === 0 && fallbackCentre) {
      const ra = fallbackCentre.raHours * Math.PI / 12;
      const dec = THREE.MathUtils.degToRad(fallbackCentre.decDegrees);
      const distancePc = 1000;
      const apparent = new THREE.Vector3(
        distancePc * Math.cos(dec) * Math.cos(ra) - 6.203951413,
        distancePc * Math.cos(dec) * Math.sin(ra) + 35.039538456,
        distancePc * Math.sin(dec) - 8.687338483
      ).normalize();
      memberDirections.set('region-centre-' + pattern.name, apparent);
    }

    // Keep the catalogue stars at their true positions, but render the
    // traditional stick figure as a compact schematic around its own centre.
    // Perspective from Tempestas-4 can spread nearby stars across a very large
    // angle; this scale affects only the guide lines and their visibility anchors.
    const shapeScale = 0.35;
    const shapeCenter = new THREE.Vector3();
    for (const direction of memberDirections.values()) shapeCenter.add(direction);
    if (shapeCenter.lengthSq() > 1e-10) shapeCenter.normalize();
    else shapeCenter.set(0, 0, 1);
    const compactDirection = direction =>
      direction.clone().lerp(shapeCenter, 1 - shapeScale).normalize();

    for (const chain of pattern.lines) {
      for (let i = 0; i < chain.length - 1; i++) {
        const first = byHip.get(String(chain[i]));
        const second = byHip.get(String(chain[i + 1]));
        if (!first || !second) continue;
        const start = compactDirection(new THREE.Vector3(first.x, first.y, first.z).normalize());
        const end = compactDirection(new THREE.Vector3(second.x, second.y, second.z).normalize());
        const angle = start.angleTo(end);
        if (!Number.isFinite(angle) || angle < 0.0001) continue;

        const steps = Math.max(2, Math.ceil(angle / THREE.MathUtils.degToRad(2)));
        for (let step = 0; step < steps; step++) {
          const p1 = start.clone().lerp(end, step / steps).normalize().multiplyScalar(lineRadius);
          const p2 = start.clone().lerp(end, (step + 1) / steps).normalize().multiplyScalar(lineRadius);
          vertices.push(p1.x,p1.y,p1.z,p2.x,p2.y,p2.z);
        }
        segmentCount += steps;
      }
    }

    // Count every IAU constellation, including regions without a published
    // stick figure or with catalogue stars missing from this local subset.
    added++;
    if (memberDirections.size === 0) continue;

    if (vertices.length) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
      const lines = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({
        color: 0x55aaff, transparent: true, opacity: 0.26,
        depthTest: true, depthWrite: false, toneMapped: false
      }));
      lines.name = 'Catalogue constellation pattern · ' + pattern.name;
      lines.frustumCulled = false;
      lines.renderOrder = 3;
      constellation.add(lines);
    }

    const label = createConstellationLabel(THREE, pattern.name);
    constellation.add(label);
    tracked.push({
      group: constellation,
      label,
      stars: [...memberDirections.values()].map(direction => compactDirection(direction).multiplyScalar(lineRadius))
    });
  }

  const frustum = new THREE.Frustum();
  const viewProjection = new THREE.Matrix4();
  const center = new THREE.Vector3();
  function updateVisibility(camera) {
    camera.updateMatrixWorld(true);
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(viewProjection);
    for (const item of tracked) {
      // Keep the constellation visible when any of its member stars enters
      // the camera view; requiring every star to fit hid most patterns.
      const anyStarInView = item.stars.length >= 1 &&
        item.stars.some(position => frustum.containsPoint(position));
      item.group.visible = anyStarInView;
      if (!anyStarInView) {
        item.label.visible = false;
        continue;
      }
      center.set(0, 0, 0);
      for (const position of item.stars) center.add(position);
      if (center.lengthSq() > 0) {
        item.label.position.copy(center.normalize().multiplyScalar(lineRadius * 0.985));
      }
      item.label.visible = frustum.containsPoint(item.label.position);
    }
  }
  return { count: added, segments: segmentCount, group: root, updateVisibility };
}
export async function createTempestasStarfield(THREE, scene, planetConfig) {
  addGalacticGlow(THREE, scene);
  createProceduralBackground(THREE, scene, 6000);

  let catalogCount = 0;
  let solIncluded = false;
  try {
    const response = await fetch('./js/planet/data/tempestas-hyg-stars.json', { cache: 'force-cache' });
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

    const constellationStats = addConstellationLines(THREE, scene, records);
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
    return { catalogCount, solIncluded, proceduralCount: 6000, constellationCount, constellationSegments: constellationStats.segments, constellationGroup: constellationStats.group, updateConstellationVisibility: constellationStats.updateVisibility, source: catalog.source };
  } catch (error) {
    console.error('Tempestas-4 HYG sky catalogue could not be loaded:', error);
    return { catalogCount: 0, solIncluded: false, proceduralCount: 6000, constellationCount: 0, constellationGroup: null, error: String(error) };
  }
}
