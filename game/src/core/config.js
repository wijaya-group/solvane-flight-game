// SOLVANE config — aero constants, the 4 routes + Endless, rank thresholds, fuel rules.
// One job: every number the rest of the game balances against lives here, so a
// balance tweak never means hunting through flight, world or UI code.
export const AERO = {
  minSpeed: 24, maxSpeed: 118, cruiseThrottle: 0.72,
  accel: 26, drag: 0.32, brakeDrag: 1.9,
  pitchRate: 1.15, rollRate: 2.4, turnFromBank: 0.62,
  climbCost: 0.75, diveGain: 0.85, stallSpeed: 30,
  boostAccel: 55, boostSeconds: 2.2, boostCooldown: 6,
  gravity: 9.8,
};

export const FUEL = {
  // Retuned in round 3 so a long courier run ends with the tank visibly
  // healthy instead of gliding home on fumes: the cruise burn is gentler,
  // and every gate and parcel pays a little more back. Boost still guzzles
  // (2.6/s), so flying hard on the long routes can still run the tank dry —
  // fuel stays a decision, it just stops punishing a clean, steady run.
  start: 100, baseDrain: 0.25, throttleDrain: 0.50, boostDrain: 2.6,
  gateRefund: 8, skimRefund: 4, dropRefund: 5, emptyGlideSpeed: 26,
};

export const SCORE = {
  gate: 100, skim: 150, dropBullseye: 500, dropGood: 250, dropMissed: 40,
  comboStep: 1, comboMax: 8,
};

export const RANKS = [
  { rank: 'S', min: 4200 }, { rank: 'A', min: 3000 },
  { rank: 'B', min: 1900 }, { rank: 'C', min: 0 },
];

// The courier herself: one identity in the briefing, the HUD and the summary.
export const PILOT = {
  name: 'Wren Solvane',
  callsign: 'Skylark',
  title: 'Courier-pilot of the Sunlit Isles',
};

export function rankForScore(score) {
  for (const r of RANKS) if (score >= r.min) return r.rank;
  return 'C';
}

// Small deterministic RNG so every route builds the same islands every load.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const GATE = (x, y, z) => ({ x, y, z });
const DROP = (name, note, x, z, island) => ({ name, note, x, z, island });

export const ROUTES = {
  turquoise: {
    id: 'turquoise', name: 'Turquoise Shallows', tag: 'Opening route — wide gates, gentle sky',
    seed: 101, crosswind: { x: 0, z: 0 }, stormClouds: 0,
    palette: { skyTop: 0x2fa8d8, skyMid: 0x8fd8e8, horizon: 0xffe9a8, sun: 0xfff3c4, cloud: 0xffffff, fog: 0xbfe6ee, sea: 0xeaf7fb },
    gates: [
      GATE(0, 145, -40), GATE(-70, 138, -150), GATE(-130, 150, -260),
      GATE(-60, 142, -370), GATE(30, 155, -470), GATE(110, 148, -560),
      GATE(60, 160, -660), GATE(-10, 152, -760),
    ],
    deliveries: [
      DROP('Keeper Mara', 'Windmill Spires light — keep it burning', -130, -260, 0),
      DROP('Pip the Fisher', 'Gull Rock — fresh charts, wrapped dry', 110, -560, 1),
    ],
    windmills: [{ x: -130, z: -260 }, { x: 190, z: -420 }],
    lighthouseAt: [{ x: -130, z: -260 }, { x: 110, z: -560 }],
  },
  windmill: {
    id: 'windmill', name: 'Windmill Spires', tag: 'Slalom the great turning mills',
    seed: 202, crosswind: { x: 2.5, z: 0 }, stormClouds: 2,
    palette: { skyTop: 0x35a0c8, skyMid: 0x9fd4e0, horizon: 0xffd98a, sun: 0xffe9a8, cloud: 0xfff8ec, fog: 0xc4e2ea, sea: 0xe8f4f8 },
    gates: [
      GATE(40, 150, -60), GATE(120, 165, -170), GATE(40, 140, -280),
      GATE(-80, 168, -380), GATE(-160, 150, -490), GATE(-60, 175, -590),
      GATE(70, 158, -690), GATE(150, 170, -780),
    ],
    deliveries: [
      DROP('Keeper Mara', 'Windmill Spires — oil for the great mill', -160, -490, 0),
      DROP('Miller Bram', 'Great Mill — a new drive belt, coiled', 150, -780, 1),
    ],
    windmills: [{ x: -80, z: -380 }, { x: -160, z: -490 }, { x: 70, z: -690 }, { x: 210, z: -240 }],
    lighthouseAt: [{ x: -160, z: -490 }, { x: 150, z: -780 }],
  },
  monsoon: {
    id: 'monsoon', name: 'Amber Monsoon', tag: 'Golden dusk, crosswind, low SKIM! runs',
    seed: 303, crosswind: { x: 7, z: -2 }, stormClouds: 6,
    palette: { skyTop: 0x7a5a8c, skyMid: 0xe08a4e, horizon: 0xffb347, sun: 0xffd27a, cloud: 0xffe3c2, fog: 0xe8a86a, sea: 0xf7ddba },
    gates: [
      GATE(-20, 108, -50), GATE(-90, 96, -160), GATE(-40, 118, -270),
      GATE(60, 100, -370), GATE(140, 112, -480), GATE(80, 92, -580),
      GATE(-20, 110, -680), GATE(-110, 100, -770),
    ],
    deliveries: [
      DROP('Old Tomas', 'Amber Monsoon — his winter letters, at last', 140, -480, 0),
      DROP('Sister Ilsa', 'URGENT — medicine for the storm chapel', -110, -770, 1),
    ],
    windmills: [{ x: 60, z: -370 }],
    lighthouseAt: [{ x: 140, z: -480 }, { x: -110, z: -770 }],
  },
  observatory: {
    id: 'observatory', name: 'Crown Observatory', tag: 'Extreme climb, one perfect drop',
    seed: 404, crosswind: { x: -3, z: 1 }, stormClouds: 3,
    palette: { skyTop: 0x1e6fb8, skyMid: 0x7ec8e8, horizon: 0xffe6a0, sun: 0xfff6d8, cloud: 0xffffff, fog: 0xaedcee, sea: 0xe6f4fb },
    gates: [
      GATE(0, 150, -60), GATE(-50, 175, -180), GATE(20, 200, -300),
      GATE(-40, 220, -420), GATE(30, 238, -540), GATE(-20, 252, -650),
      GATE(10, 262, -740), GATE(0, 268, -820),
    ],
    deliveries: [
      DROP('Astronomer Veda', 'Crown Observatory — star charts, sealed', 0, -820, 0),
      DROP('Watcher Ivo', 'Peak Beacon — a new lens, handle gently', -20, -650, 1),
    ],
    windmills: [{ x: -40, z: -420 }],
    lighthouseAt: [{ x: 0, z: -820 }, { x: -20, z: -650 }],
  },
  endless: {
    id: 'endless', name: 'Endless Gale', tag: 'Gates keep coming — fly until the sky wins',
    seed: 505, crosswind: { x: 4, z: 0 }, stormClouds: 4,
    palette: { skyTop: 0x2fa8d8, skyMid: 0x8fd8e8, horizon: 0xffe9a8, sun: 0xfff3c4, cloud: 0xffffff, fog: 0xbfe6ee, sea: 0xeaf7fb },
    gates: [], deliveries: [], windmills: [{ x: 120, z: -300 }],
    lighthouseAt: [{ x: 120, z: -300 }],
  },
};

export const ROUTE_ORDER = ['turquoise', 'windmill', 'monsoon', 'observatory', 'endless'];
