/**
 * Official astronomical reference for Tempestas-4.
 *
 * Coordinate frame: heliocentric Galactic Cartesian coordinates, in light-years.
 * +X points toward the Galactic Centre, +Y follows the local direction of
 * Galactic rotation, and +Z points toward the North Galactic Pole.
 *
 * IMPORTANT:
 * These coordinates are a fictional worldbuilding placement, not an
 * independently observed astronomical position. Its heliocentric distance
 * is 4.30 light-years.
 */

export const TEMPESTAS_4_CONFIG = Object.freeze({
  name: "Tempestas-4",
  galaxy: "Milky Way",
  galacticRegion: "Orion Spur",
  coordinateFrame: "heliocentric-galactic-cartesian",
  coordinateUnit: "light-years",

  coordinatesLY: Object.freeze({
    x: -3.4277, // Toward the Galactic Centre
    y: 2.5939, // Along the local direction of Galactic rotation
    z: 0.1120  // Toward the North Galactic Pole
  }),

  // Exact length of the supplied coordinate vector (rounded to 2 decimals).
  distanceFromSolLY: 4.30,
  canonicalDistanceFromSolLY: 4.30,

  referenceStar: Object.freeze({
    name: "Sol",
    spectralType: "G2V",
    absoluteVisualMagnitude: 4.83,
    apparentVisualMagnitudeFromTempestas4: 7.65
  }),

  radiusKm: 5.642,
  surfaceGravityG: 1.15
});

export default TEMPESTAS_4_CONFIG;
