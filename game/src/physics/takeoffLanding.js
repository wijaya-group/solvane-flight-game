// SOLVANE takeoff & landing — pure runway geometry and touchdown checks.
// One job: where the Sky-Dock runways sit for every route, and whether a
// touchdown counts as a clean landing. No rendering here, so node can test it.
export const LIFTOFF_SPEED = 46;
export const CLEAN_LANDING_BONUS = 750;
export const ROUGH_LANDING_BONUS = 250;

// The start Skyport: one long deck along the flight line, facing Gate 1.
// Deck top sits one unit under the first gate so liftoff is level with it.
export function startRunwayFor(route) {
  const firstGate = route.gates && route.gates[0];
  return {
    kind: 'start', x: 0, z: 60,
    top: (firstGate ? firstGate.y : 148) - 1,
    halfLength: 55, halfWidth: 7,
  };
}

// The terminal Sky-Dock: past the last gate along the route's own direction,
// nudged clear of any lighthouse island so the two never overlap.
export function terminalRunwayFor(route) {
  const gates = route.gates || [];
  if (gates.length === 0) return null;
  const last = gates[gates.length - 1];
  const prev = gates[gates.length - 2] || { x: last.x, y: last.y, z: last.z + 100 };
  let dx = last.x - prev.x, dz = last.z - prev.z;
  const len = Math.hypot(dx, dz) || 1;
  dx /= len; dz /= len;
  let x = last.x + dx * 90, z = last.z + dz * 90;
  for (const lh of route.lighthouseAt || []) {
    if (Math.hypot(x - lh.x, z - lh.z) < 100) {
      // Step sideways, perpendicular to the route, until clear of the isle.
      x += -dz * 90; z += dx * 90;
    }
  }
  return {
    kind: 'terminal', x, z,
    top: last.y - 1,
    halfLength: 55, halfWidth: 7,
  };
}

// Touchdown verdict for a plane over a runway deck. The deck is a flat target:
// inside it and low enough, speed and attitude decide clean, rough or too fast.
export function landingCheck(plane, runway) {
  if (!runway) return null;
  const overDeck = Math.abs(plane.x - runway.x) <= runway.halfWidth
    && Math.abs(plane.z - runway.z) <= runway.halfLength;
  if (!overDeck) return null;
  if (plane.y > runway.top + 6 || plane.y < runway.top - 3) return null;
  if (plane.speed > 72) return 'too-fast';
  if (Math.abs(plane.pitch) > 0.35 || Math.abs(plane.roll) > 0.5) return 'rough';
  return 'landed';
}
