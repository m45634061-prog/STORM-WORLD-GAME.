/**
 * Official astronomical reference for Tempestas-4.
 *
 * Coordinate frame: heliocentric Galactic Cartesian coordinates, in light-years.
 * +X points toward the Galactic Centre, +Y follows the local direction of
 * Galactic rotation, and +Z points toward the North Galactic Pole.
 *
 * IMPORTANT:
 * These coordinates are a fictional worldbuilding placement, not an
 * independently observed astronomical position. Their vector length is
 * 119.47 ly; "120 ly" is the rounded canonical distance.
 */

export const TEMPESTAS_4_CONFIG = Object.freeze({
  name: "Tempestas-4",
  galaxy: "Milky Way",
  galacticRegion: "Orion Spur",
  coordinateFrame: "heliocentric-galactic-cartesian",
  coordinateUnit: "light-years",

  coordinatesLY: Object.freeze({
    x: 85.0, // Toward the Galactic Centre
    y: 82.0, // Along the local direction of Galactic rotation
    z: 18.0  // Toward the North Galactic Pole
  }),

  // Exact length of the supplied coordinate vector (rounded to 2 decimals).
  distanceFromSolLY: 119.47,
  canonicalDistanceFromSolLY: 120.0,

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
