/**
 * Deterministic physical profiles for planets in the independent exploration universe.
 * A 128-bit seed uniquely determines the generated radius, density, mass,
 * surface gravity, escape velocity and atmospheric surface pressure.
 *
 * This module is intentionally separate from Tempestas-4's canonical config.
 */

const MASK_64 = (1n << 64n) - 1n;
const TWO_POW_53 = 9007199254740992;

export function generatePlanetSeed128() {
  const words = new Uint32Array(4);
  if (globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(words);
  } else {
    for (let i = 0; i < words.length; i++) {
      words[i] = Math.floor(Math.random() * 0x100000000);
    }
  }
  return Array.from(words, word => word.toString(16).padStart(8, '0')).join('');
}

export function getOrCreatePlanetSeed128(storageKey = 'storm-world-explore-planet-seed-v1') {
  try {
    const existing = globalThis.localStorage?.getItem(storageKey);
    if (existing && /^[0-9a-f]{32}$/i.test(existing)) return existing.toLowerCase();
    const seed = generatePlanetSeed128();
    globalThis.localStorage?.setItem(storageKey, seed);
    return seed;
  } catch {
    return generatePlanetSeed128();
  }
}

export function createPlanetRandom(seed) {
  if (typeof seed !== 'string' || !/^[0-9a-f]{32}$/i.test(seed)) {
    throw new TypeError('Planet seed must be exactly 128 bits (32 hexadecimal characters).');
  }

  let state0 = BigInt('0x' + seed.slice(0, 16));
  let state1 = BigInt('0x' + seed.slice(16, 32));
  if ((state0 | state1) === 0n) state1 = 1n;

  return () => {
    // xorshift128+ with unsigned 64-bit arithmetic.
    let x = state0;
    const y = state1;
    state0 = y;
    x ^= (x << 23n) & MASK_64;
    state1 = (x ^ y ^ (x >> 17n) ^ (y >> 26n)) & MASK_64;
    const value = (state1 + y) & MASK_64;
    return Number(value >> 11n) / TWO_POW_53;
  };
}

/**
 * Generate a plausible rocky-planet profile.
 * Radius and mean density are generated first; mass and gravity are then
 * derived from those values so the physical relationships remain consistent.
 * Atmospheric pressure is an independent seeded property.
 */
export function createProceduralPlanetProfile(seed128) {
  const random = createPlanetRandom(seed128);
  const radiusEarth = 0.55 + random() * 1.45;
  const meanDensityGcm3 = 3.4 + random() * 3.5;
  const massEarth = (meanDensityGcm3 / 5.514) * radiusEarth ** 3;
  const surfaceGravityG = massEarth / (radiusEarth ** 2);
  const surfaceGravityMS2 = surfaceGravityG * 9.80665;
  const escapeVelocityKmS = 11.186 * Math.sqrt(massEarth / radiusEarth);

  // A seeded log distribution spans thin atmospheres through dense envelopes.
  const pressureAtm = random() < 0.10
    ? 0
    : Math.pow(10, -1.5 + random() * 2.4);
  const mix = [0.45 + random() * 0.48, 0.005 + random() * 0.20, 0.001 + random() * 0.12, 0.001 + random() * 0.08];
  const mixSum = mix.reduce((sum, value) => sum + value, 0);
  const fractions = mix.map(value => value / mixSum);
  const atmosphereComposition = Object.freeze({
    nitrogenPercent: fractions[0] * 100,
    oxygenPercent: fractions[1] * 100,
    carbonDioxidePercent: fractions[2] * 100,
    argonPercent: fractions[3] * 100,
    otherGasesPercent: Math.max(0, 100 - fractions.reduce((sum, value) => sum + value, 0) * 100)
  });
  const partialPressureAtm = Object.freeze({
    nitrogen: pressureAtm * fractions[0], oxygen: pressureAtm * fractions[1],
    carbonDioxide: pressureAtm * fractions[2], argon: pressureAtm * fractions[3]
  });

  return Object.freeze({
    seed128: seed128.toLowerCase(),
    planetClass: 'rocky',
    radiusEarth,
    radiusKm: radiusEarth * 6371,
    meanDensityGcm3,
    massEarth,
    surfaceGravityG,
    surfaceGravityMS2,
    escapeVelocityKmS,
    surfacePressureAtm: pressureAtm,
    atmosphereComposition,
    partialPressureAtm
  });
}


/** Stable per-planet seed/profile registry for the fictional Asterion system. */
export function getOrCreatePlanetProfile(planetId) {
  if (typeof planetId !== 'string' || !/^[a-z0-9-]{2,40}$/i.test(planetId)) {
    throw new TypeError('A stable planet ID is required.');
  }
  const seed128 = getOrCreatePlanetSeed128('storm-world-planet-seed-v1:' + planetId.toLowerCase());
  return createProceduralPlanetProfile(seed128);
}
