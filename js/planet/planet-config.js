/**
 * Official astronomical reference for Tempestas-4.
 *
 * Coordinate frame: heliocentric Galactic Cartesian coordinates, in light-years.
 * +X points toward the Galactic Centre, +Y follows the local direction of
 * Galactic rotation, and +Z points toward the North Galactic Pole.
 *
 * IMPORTANT:
 * These coordinates are a fictional worldbuilding placement, not an
 * independently observed astronomical position. Its heliocentric distance is 500.00 light-years.
 */

export const TEMPESTAS_4_CONFIG = Object.freeze({
  name: "Tempestas-4",
  galaxy: "Milky Way",
  galacticRegion: "Orion Spur",
  coordinateFrame: "heliocentric-galactic-cartesian",
  coordinateUnit: "light-years",

  coordinatesLY: Object.freeze({
    x: 355.738850, // Toward the Galactic Centre
    y: 343.183361, // Along the local direction of Galactic rotation
    z: 75.332933  // Toward the North Galactic Pole
  }),

  // Exact length of the supplied coordinate vector (rounded to 2 decimals).
  distanceFromSolLY: 500.0,
  canonicalDistanceFromSolLY: 500.0,

  referenceStar: Object.freeze({
    name: "Sol",
    spectralType: "G2V",
    absoluteVisualMagnitude: 4.83,
    apparentVisualMagnitudeFromTempestas4: 10.76
  }),

  // Physical-world values are separate from the 1:1000 gameplay representation.
  physicalRadiusKm: 5642,
  engineRadiusKm: 5.642,
  radiusKm: 5.642, // Legacy engine-scale field; keep for existing geometry.
  surfaceGravityG: 1.15,
  meanDensityGcm3: 5.28, // Derived from 1.656 Earth masses and 1.20 Earth radii

  internalStructure: Object.freeze({
    innerCoreRadiusKm: 1450,
    innerCoreComposition: "solid iron-nickel alloy",
    outerCoreRadiusKm: 3650,
    outerCoreComposition: "liquid iron-nickel alloy",
    mantleBaseRadiusKm: 7603,
    mantleComposition: "iron-magnesium silicates",
    oceanicCrustThicknessKm: 8,
    continentalCrustThicknessKm: 42,
    magneticDynamo: "thermal and compositional convection in the liquid outer core coupled to planetary rotation"
  }),

  timeModel: Object.freeze({
    physicalDayHours: 18,
    gameplayDayMinutes: 20,
    compressionFactor: 54,
    orbitalYearDays: 216,
    lunarMonthDays: 18,
    monthsPerYear: 12,
    seasonDays: 54
  }),

  tectonics: Object.freeze({
    plateCount: 10,
    model: "spherical-voronoi-euler-pole",
    velocityUnit: "cm/year"
  })
});

export default TEMPESTAS_4_CONFIG;
