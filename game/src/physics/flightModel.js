// SOLVANE flight model — energy arcade physics, no library, plain numbers.
// One job: turn intent + route wind into a new plane state each tick. Diving trades
// height for speed, climbing trades speed for height, banking turns the nose, and
// a slow climb ends in a gentle soft-stall instead of a snap.
import { AERO, FUEL, ROUTES } from '../core/config.js';
import { startRunwayFor, LIFTOFF_SPEED } from './takeoffLanding.js';

export function createPlane(routeId, runway) {
  const rw = runway || startRunwayFor(ROUTES[routeId] || ROUTES.turquoise);
  return {
    routeId,
    // Parked on the Sky-Dock runway, nose toward Gate 1: speed 0, grounded,
    // and the sortie only starts moving when the pilot calls for takeoff.
    x: rw.x, y: rw.top + 1.7, z: rw.z + 38, yaw: 0, pitch: 0, roll: 0,
    speed: 0, throttle: AERO.cruiseThrottle,
    fuel: FUEL.start, integrity: 100,
    combo: 0, comboTimer: 0, boostCharge: 1, boostTime: 0, boostCooldown: 0,
    score: 0, gatesHit: 0, skims: 0, dropsDone: 0, dropsBullseye: 0, dropsGood: 0,
    deliveriesDone: 0, shake: 0, stalled: false, crashed: false,
    distance: 0, time: 0, gateIndex: 0,
    grounded: true, groundY: rw.top + 1.7, takeoffGo: false,
    landingOpen: false, landingRunway: null, landingBonus: 0,
  };
}

export function forwardOf(p) {
  const cp = Math.cos(p.pitch);
  return { x: Math.sin(p.yaw) * cp, y: Math.sin(p.pitch), z: -Math.cos(p.yaw) * cp };
}

export function stepFlight(p, intent, route, dt) {
  if (p.crashed) return;
  p.time += dt;

  // On the deck: no gravity, no falling, wings level. Space, Enter, a
  // throttle nudge or the autopilot calls the roll; the Mk-IV accelerates
  // straight down the runway and lifts off at LIFTOFF_SPEED, nose to Gate 1.
  if (p.grounded) {
    p.throttle = Math.max(0, Math.min(1, p.throttle + intent.throttleDelta));
    if (!p.takeoffGo && (intent.boost || intent.takeoff || intent.throttleDelta > 0)) {
      p.takeoffGo = true;
    }
    if (p.takeoffGo) {
      const accel = 24 * (0.35 + p.throttle);
      p.speed = Math.min(p.speed + accel * dt, 62);
      const f = forwardOf(p);
      p.x += f.x * p.speed * dt;
      p.z += f.z * p.speed * dt;
      p.distance += p.speed * dt;
      p.fuel = Math.max(0, p.fuel - (FUEL.baseDrain + FUEL.throttleDrain * p.throttle) * dt);
      if (p.speed >= LIFTOFF_SPEED) {
        p.grounded = false; p.takeoffGo = false; p.pitch = 0.08;
      }
    } else {
      p.speed = Math.max(0, p.speed - 30 * dt);
    }
    // Still on the deck: pin the airframe to the runway. Once airborne the
    // pin is off and the pitch nudge above carries the climb.
    if (p.grounded) { p.y = p.groundY; p.pitch = 0; p.roll = 0; }
    if (p.comboTimer > 0) { p.comboTimer -= dt; if (p.comboTimer <= 0) p.combo = 0; }
    return;
  }

  // Throttle: wheel / +/- trim, clamped; empty tank means no thrust at all.
  p.throttle = Math.max(0, Math.min(1, p.throttle + intent.throttleDelta));
  const thrust = p.fuel > 0 ? p.throttle : 0;

  // Boost: a charged burst, then a cooldown. Boost is a gamble — it eats fuel.
  if (intent.boost && p.boostCharge >= 1 && p.boostCooldown <= 0 && p.fuel > 0) {
    p.boostTime = AERO.boostSeconds; p.boostCharge = 0; p.boostCooldown = AERO.boostCooldown;
  }
  if (p.boostTime > 0) p.boostTime -= dt;
  if (p.boostCooldown > 0) p.boostCooldown -= dt;
  if (p.boostTime <= 0 && p.boostCharge < 1) p.boostCharge = Math.min(1, p.boostCharge + dt / 5);

  // Pitch and roll from intent, with soft rates so the plane never snaps.
  const pitchTarget = intent.pitch * 0.55;
  p.pitch += (pitchTarget - p.pitch) * Math.min(1, AERO.pitchRate * dt * 2.2);
  const rollTarget = intent.roll * 0.95;
  p.roll += (rollTarget - p.roll) * Math.min(1, AERO.rollRate * dt * 2.0);
  // Banking turns the nose; releasing the stick levels the wings again.
  p.yaw += p.roll * AERO.turnFromBank * (p.speed / 60) * dt;
  if (Math.abs(intent.roll) < 0.05) p.roll *= Math.max(0, 1 - 1.6 * dt);

  // Energy: dive gains speed, climb spends it. Airbrake bleeds it fast.
  const boosting = p.boostTime > 0;
  let target = AERO.minSpeed + thrust * (AERO.maxSpeed - AERO.minSpeed);
  if (boosting) target += AERO.boostAccel;
  target += -Math.sin(p.pitch) * (p.pitch > 0 ? AERO.climbCost : -AERO.diveGain) * 60;
  target = Math.min(target, boosting ? 150 : AERO.maxSpeed);
  if (intent.brake) target = Math.min(target, 30);
  const drag = intent.brake ? AERO.brakeDrag : AERO.drag;
  p.speed += (target - p.speed) * Math.min(1, drag * dt);
  p.speed = Math.max(12, p.speed);

  // Soft stall: too slow while climbing, the nose sinks on its own, camera trembles.
  p.stalled = p.speed < AERO.stallSpeed && p.pitch > 0.12;
  if (p.stalled) {
    p.pitch -= 0.35 * dt;
    p.shake = Math.min(1, p.shake + dt * 2);
  } else {
    p.shake = Math.max(0, p.shake - dt * 1.5);
  }

  // Crosswind pushes the whole airframe sideways; the pilot corrects, it never snaps.
  const f = forwardOf(p);
  const step = p.speed * dt;
  p.x += f.x * step + (route.crosswind.x || 0) * dt;
  p.y += f.y * step;
  p.z += f.z * step + (route.crosswind.z || 0) * dt;
  p.distance += step;

  // Fuel: throttle burns it, boost guzzles it, gates and skims pay some back.
  let drain = FUEL.baseDrain + FUEL.throttleDrain * thrust;
  if (boosting) drain += FUEL.boostDrain;
  p.fuel = Math.max(0, p.fuel - drain * dt);

  // Combo decays if the pilot stops threading gates.
  if (p.comboTimer > 0) { p.comboTimer -= dt; if (p.comboTimer <= 0) p.combo = 0; }

  // Cloud sea is the floor: touch it and the sortie is over.
  if (p.y < 6) { p.crashed = true; p.integrity = 0; }
}

export function refundFuel(p, amount) {
  p.fuel = Math.min(100, p.fuel + amount);
}

export function addGateScore(p) {
  p.combo = Math.min(8, p.combo + 1);
  p.comboTimer = 9;
  p.gatesHit += 1;
  const pts = 100 * Math.max(1, p.combo);
  p.score += pts;
  refundFuel(p, FUEL.gateRefund);
  return pts;
}

export function addSkimScore(p) {
  p.skims += 1;
  p.score += 150 * Math.max(1, p.combo);
  refundFuel(p, FUEL.skimRefund);
}

export function addDropScore(p, grade) {
  p.dropsDone += 1;
  if (grade === 'BULLSEYE') { p.dropsBullseye += 1; p.score += 500; }
  else if (grade === 'GOOD') { p.dropsGood += 1; p.score += 250; }
  else { p.score += 40; }
  refundFuel(p, FUEL.dropRefund);
  if (grade !== 'MISSED') p.deliveriesDone += 1;
}

export function damagePlane(p, amount) {
  p.integrity = Math.max(0, p.integrity - amount);
  p.shake = 1;
  if (p.integrity <= 0) p.crashed = true;
}
