// SOLVANE unit tests — courier autopilot logic and pilot state, run in node.
// One job: prove the new autopilot steers, levels and holds altitude, and the
// pilot's scarf and lean follow airspeed, before any browser ever opens.
// Run: node --test tests/autopilot.test.mjs
import { register } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';

register('./loader.mjs', import.meta.url);

const ap = await import('../game/src/physics/courierAutopilot.js');
const pilotFig = await import('../game/src/world/pilotFigure.js');
const flight = await import('../game/src/physics/flightModel.js');

function planeAt(x, y, z, yaw = 0) {
  const p = flight.createPlane('turquoise');
  p.x = x; p.y = y; p.z = z; p.yaw = yaw;
  p.grounded = false; // these tests fly; the runway start is takeoff.test.mjs
  return p;
}

const world = {
  gates: [{ x: 0, y: 145, z: -40 }, { x: -70, y: 138, z: -150 }],
  lighthouses: [{ x: 0, z: -40, top: 40 }, { x: -70, z: -150, top: 44 }],
};

test('autopilot starts disengaged and toggles cleanly', () => {
  const a = ap.createAutopilot();
  assert.equal(a.engaged, false);
  assert.equal(ap.toggleAutopilot(a), true);
  assert.equal(ap.toggleAutopilot(a), false);
  ap.toggleAutopilot(a);
  assert.equal(ap.disengageAutopilot(a), false);
  assert.equal(a.engaged, false);
});

test('autopilot target is the next gate line, then the lighthouse beacon', () => {
  const a = ap.createAutopilot();
  const p = planeAt(0, 148, 60);
  p.gateIndex = 0;
  // A hundred units out and already on the line, the target is a point on
  // the gate's entry axis ahead of the plane, never the ring from the side.
  const t0 = ap.autopilotTarget(a, p, world, 1 / 60);
  assert.equal(t0.kind, 'approach');
  assert.equal(t0.x, 0);
  assert.ok(t0.z < 60 && t0.z > -40, 'approach point sits between the plane and the ring');
  p.gateIndex = 2;
  const t = ap.autopilotTarget(a, p, world, 1 / 60);
  assert.equal(t.kind, 'beacon');
  assert.equal(t.x, 0);
  p.deliveriesDone = 2;
  assert.equal(ap.autopilotTarget(a, p, world, 1 / 60).kind, 'hold');
});

test('approach point sits on the entry axis; the ring centre only when lined up', () => {
  const a = ap.createAutopilot();
  // Far out and badly off the line: the target is on the gate's entry axis,
  // ahead of the plane's own spot on that line.
  const off = planeAt(90, 148, 60, 0.6);
  off.gateIndex = 0;
  const t = ap.autopilotTarget(a, off, world, 1 / 60);
  assert.equal(t.kind, 'approach');
  const axis = ap.entryAxisFor(world.gates[0], undefined);
  const rel = { x: t.x - world.gates[0].x, y: t.y - world.gates[0].y, z: t.z - world.gates[0].z };
  const along = rel.x * axis.x + rel.y * axis.y + rel.z * axis.z;
  const lat = Math.hypot(rel.x - axis.x * along, rel.y - axis.y * along, rel.z - axis.z * along);
  assert.ok(lat < 1e-6, 'approach point is on the entry axis');
  assert.ok(along < 0, 'approach point sits before the ring mouth');
  // Close in, on the line and pointing down it: the ring centre itself.
  const lined = planeAt(0, 145, 10, 0);
  lined.gateIndex = 0;
  const t2 = ap.autopilotTarget(a, lined, world, 1 / 60);
  assert.equal(t2.kind, 'gate');
  assert.deepEqual([t2.x, t2.y, t2.z], [0, 145, -40]);
});

test('throttle eases back while turning, returns to cruise once lined up', () => {
  const a = ap.createAutopilot();
  const p = planeAt(0, 148, 60, 0);
  p.throttle = 0.72;
  p.speed = 70;
  // Target far to the side: more than 30 degrees off the nose.
  const side = { x: 200, y: 145, z: -40, kind: 'approach' };
  for (let i = 0; i < 120; i++) {
    const intent = ap.autopilotIntent(a, p, side, 1 / 60);
    p.throttle = Math.max(0, Math.min(1, p.throttle + intent.throttleDelta));
  }
  assert.ok(p.throttle < 0.6, `throttle eases back in the turn (now ${p.throttle.toFixed(2)})`);
  assert.ok(p.throttle > a.turnThrottle - 0.05, 'never below the turn throttle');
  // Same target, now straight ahead: the throttle climbs back to cruise.
  const ahead = { x: 0, y: 148, z: -200, kind: 'approach' };
  for (let i = 0; i < 300; i++) {
    const intent = ap.autopilotIntent(a, p, ahead, 1 / 60);
    p.throttle = Math.max(0, Math.min(1, p.throttle + intent.throttleDelta));
  }
  assert.ok(Math.abs(p.throttle - a.cruiseThrottle) < 0.05, `throttle back to cruise (${p.throttle.toFixed(2)})`);
});

test('recovery pulls away after eight seconds circling one gate', () => {
  const a = ap.createAutopilot();
  // A plane that can never thread the ring: held far off the line, the
  // autopilot keeps it on the approach for eight seconds, then pulls away.
  const p = planeAt(200, 148, 60, 0);
  p.gateIndex = 0;
  let kind = '';
  for (let i = 0; i < 9 * 60; i++) {
    kind = ap.autopilotTarget(a, p, world, 1 / 60).kind;
  }
  assert.equal(kind, 'recover', 'eight seconds circling triggers the pull-away');
  assert.equal(a.phase, 'recover');
  // The pull-away point sits on the entry axis behind the ring mouth.
  const t = ap.autopilotTarget(a, p, world, 1 / 60);
  const axis = ap.entryAxisFor(world.gates[0], undefined);
  const rel = { x: t.x - world.gates[0].x, y: t.y - world.gates[0].y, z: t.z - world.gates[0].z };
  const along = rel.x * axis.x + rel.y * axis.y + rel.z * axis.z;
  assert.ok(along < -100, 'pull-away point is well before the ring');
  // A fresh gate resets the chase clock.
  p.gateIndex = 1;
  ap.autopilotTarget(a, p, world, 1 / 60);
  assert.equal(a.chaseTime, 0);
  assert.equal(a.phase, 'approach');
});

test('beacon approach point sits on the beacon entry line, never the lamp from the side', () => {
  const a = ap.createAutopilot();
  // Far out and off the line, all gates flown: the target is a point on the
  // beacon's entry line ahead of the plane's own spot, at drop height — the
  // plane rides the line in, it never chases the lamp from the side.
  const p = planeAt(-150, 148, -250, 0.6);
  p.gateIndex = 2;
  const t = ap.autopilotTarget(a, p, world, 1 / 60);
  assert.equal(t.kind, 'beacon');
  const lh = world.lighthouses[0];
  assert.equal(t.y, lh.top + 40, 'approach rides at drop height');
  const axis = ap.beaconAxisFor(lh, world.gates[world.gates.length - 1]);
  const rel = { x: t.x - lh.x, y: 0, z: t.z - lh.z };
  const along = rel.x * axis.x + rel.z * axis.z;
  const lat = Math.hypot(rel.x - axis.x * along, rel.z - axis.z * along);
  assert.ok(lat < 1e-6, 'approach point is on the beacon entry line');
  assert.ok(along < 0, 'approach point sits before the lighthouse');
});

test('beacon final run aims at the lighthouse when lined up', () => {
  const a = ap.createAutopilot();
  const lh = world.lighthouses[0];
  const axis = ap.beaconAxisFor(lh, world.gates[world.gates.length - 1]);
  // On the line, a hundred out, nose down it: the lighthouse itself.
  const lineYaw = Math.atan2(axis.x, -axis.z);
  const p = planeAt(lh.x - axis.x * 100, lh.top + 40, lh.z - axis.z * 100, lineYaw);
  p.gateIndex = 2;
  const t = ap.autopilotTarget(a, p, world, 1 / 60);
  assert.equal(t.kind, 'beacon');
  assert.deepEqual([t.x, t.y, t.z], [lh.x, lh.top + 40, lh.z]);
});

test('beacon chase clock accumulates and recovery pulls away after eight seconds', () => {
  const a = ap.createAutopilot();
  // A plane that can never line up on the beacon: held past it, the
  // autopilot keeps the beacon as its target — and the chase clock must keep
  // running, not reset every tick the way the old branch did.
  const p = planeAt(200, 148, 60, 0);
  p.gateIndex = 2;
  for (let i = 0; i < 5 * 60; i++) ap.autopilotTarget(a, p, world, 1 / 60);
  assert.ok(a.chaseTime > 4.9, `chase clock accumulates (now ${a.chaseTime.toFixed(1)}s)`);
  assert.equal(a.phase, 'approach', 'still approaching inside eight seconds');
  let kind = '';
  for (let i = 0; i < 4 * 60; i++) kind = ap.autopilotTarget(a, p, world, 1 / 60).kind;
  assert.equal(kind, 'recover', 'eight seconds circling triggers the pull-away');
  assert.equal(a.phase, 'recover');
  // The pull-away point sits on the entry line behind the lighthouse.
  const t = ap.autopilotTarget(a, p, world, 1 / 60);
  const lh = world.lighthouses[0];
  const axis = ap.beaconAxisFor(lh, world.gates[world.gates.length - 1]);
  const rel = { x: t.x - lh.x, y: 0, z: t.z - lh.z };
  const along = rel.x * axis.x + rel.z * axis.z;
  assert.ok(along < -100, 'pull-away point is well before the lighthouse');
  // A parcel landing true resets the chase clock for the next beacon.
  p.deliveriesDone = 1;
  ap.autopilotTarget(a, p, world, 1 / 60);
  assert.equal(a.chaseTime, 0);
  assert.equal(a.phase, 'approach');
});

test('beacon overshoot comes back at the lighthouse itself', () => {
  const a = ap.createAutopilot();
  // Past the lighthouse without the mail going down: the target is the
  // beacon point at drop height, so the plane turns back onto the line.
  const p = planeAt(200, 148, 60, 0);
  p.gateIndex = 2;
  const t = ap.autopilotTarget(a, p, world, 1 / 60);
  const lh = world.lighthouses[0];
  assert.equal(t.kind, 'beacon');
  assert.deepEqual([t.x, t.y, t.z], [lh.x, lh.top + 40, lh.z]);
});

test('aimUpwind shifts the target against the wind, and leaves it alone in still air', () => {
  const p = planeAt(0, 148, 60, 0);
  p.speed = 40;
  const still = ap.aimUpwind({ x: 0, y: 80, z: -200, kind: 'beacon' }, p, { x: 0, z: 0 });
  assert.deepEqual([still.x, still.y, still.z], [0, 80, -200]);
  // East wind, target ahead and below at speed 40: the aim point shifts west
  // by wind times a longer flight than the straight-line time (2.5 * ~269/40
  // * 1.5 = ~25), because the plane is always turning onto the line, and
  // height is untouched.
  const windy = ap.aimUpwind({ x: 0, y: 80, z: -200, kind: 'beacon' }, p, { x: 2.5, z: 0 });
  assert.ok(windy.x < -23 && windy.x > -27, `aim shifts west (${windy.x.toFixed(1)})`);
  assert.equal(windy.y, 80);
  assert.equal(windy.z, -200);
  assert.equal(windy.kind, 'beacon');
});

test('capsuleWindOffset is zero in still air and grows with the wind', () => {
  const still = ap.capsuleWindOffset({ x: 0, z: 0 }, 37);
  assert.deepEqual([still.x, still.z], [0, 0]);
  // A 2.5 east wind over a ~5.7 s fall carries the capsule east of its
  // release point by a clear double-digit offset, and nothing north-south.
  const windy = ap.capsuleWindOffset({ x: 2.5, z: 0 }, 37);
  assert.ok(windy.x > 8 && windy.x < 20, `east drift ${windy.x.toFixed(1)}`);
  assert.ok(Math.abs(windy.z) < 1e-9, 'no drift across a still axis');
  const stronger = ap.capsuleWindOffset({ x: 5, z: 0 }, 37);
  assert.ok(stronger.x > windy.x, 'a stronger wind drifts the capsule further');
});

test('beacon run slows the plane for a droppable mail run', () => {
  const a = ap.createAutopilot();
  const p = planeAt(0, 148, 60, 0);
  p.throttle = 0.72;
  p.speed = 80;
  const beacon = { x: 0, y: 80, z: -200, kind: 'beacon' };
  for (let i = 0; i < 300; i++) {
    const intent = ap.autopilotIntent(a, p, beacon, 1 / 60);
    p.throttle = Math.max(0, Math.min(1, p.throttle + intent.throttleDelta));
  }
  assert.ok(p.throttle < 0.35, `throttle eases to the drop run (${p.throttle.toFixed(2)})`);
});

test('runway final keeps the wings level for a clean touchdown', () => {
  const a = ap.createAutopilot();
  const p = planeAt(0, 152, -790, 0.5);
  p.throttle = 0.5;
  p.speed = 52;
  // Close to the deck and still turning: the bank is capped low.
  const rw = { x: 0, y: 153, z: -820, kind: 'runway' };
  const intent = ap.autopilotIntent(a, p, rw, 1 / 60);
  assert.ok(Math.abs(intent.roll) <= 0.4 + 1e-9, `bank capped on the final (${intent.roll.toFixed(2)})`);
  assert.equal(intent.boost, false);
  assert.equal(intent.brake, false);
});

test('autopilot banks toward the target and caps the bank', () => {
  const a = ap.createAutopilot();
  const p = planeAt(0, 148, 60, 0);
  const right = ap.autopilotIntent(a, p, { x: 200, y: 145, z: -40 }, 0.016);
  assert.ok(right.roll > 0.2, 'banks right toward a target on the right');
  assert.ok(right.roll <= a.correctionBank, 'bank never exceeds the firm correction cap');
  const left = ap.autopilotIntent(a, p, { x: -200, y: 145, z: -40 }, 0.016);
  assert.ok(left.roll < -0.2, 'banks left toward a target on the left');
  const ahead = ap.autopilotIntent(a, p, { x: 0, y: 148, z: -200 }, 0.016);
  assert.ok(Math.abs(ahead.roll) < 0.02, 'wings level when already lined up');
});

test('autopilot holds altitude and never dives under the safe floor', () => {
  const a = ap.createAutopilot();
  const low = planeAt(0, 60, 60, 0);
  const climb = ap.autopilotIntent(a, low, { x: 0, y: 40, z: -200 }, 0.016);
  assert.ok(climb.pitch > 0.1, 'climbs back up instead of chasing a low target');
  const high = planeAt(0, 200, 60, 0);
  const dive = ap.autopilotIntent(a, high, { x: 0, y: 145, z: -200 }, 0.016);
  assert.ok(dive.pitch < 0, 'eases down toward a lower target');
  assert.ok(Math.abs(climb.pitch) <= a.maxPitch + 1e-9, 'pitch stays gentle');
});

test('autopilot eases throttle to cruise and never boosts or brakes', () => {
  const a = ap.createAutopilot();
  const slow = planeAt(0, 148, 60, 0);
  slow.throttle = 0.4;
  assert.ok(ap.autopilotIntent(a, slow, { x: 0, y: 148, z: -200 }, 0.016).throttleDelta > 0);
  const fast = planeAt(0, 148, 60, 0);
  fast.throttle = 0.95;
  assert.ok(ap.autopilotIntent(a, fast, { x: 0, y: 148, z: -200 }, 0.016).throttleDelta < 0);
  const intent = ap.autopilotIntent(a, slow, { x: 0, y: 148, z: -200 }, 0.016);
  assert.equal(intent.boost, false);
  assert.equal(intent.brake, false);
});

test('wrapAngle always takes the short way around', () => {
  assert.ok(Math.abs(Math.abs(ap.wrapAngle(Math.PI * 3)) - Math.PI) < 1e-9);
  assert.ok(Math.abs(ap.wrapAngle(-Math.PI * 1.5) - Math.PI / 2) < 1e-9);
  assert.ok(Math.abs(ap.wrapAngle(0.3) - 0.3) < 1e-9);
});

test('autopilot levelness reads 1 flat and 0 at full bank', () => {
  assert.equal(ap.autopilotLevelness({ roll: 0 }), 1);
  assert.equal(ap.autopilotLevelness({ roll: 0.95 }), 0);
  assert.ok(ap.autopilotLevelness({ roll: 0.4 }) > 0.5);
});

test('autopilot + flight model: the plane threads the gate and stays high', () => {
  const a = ap.createAutopilot();
  // Badly misaligned start: 73 degrees off the gate, the hard case.
  const p = planeAt(80, 148, 60, 0.6);
  p.speed = 60;
  const route = { crosswind: { x: 0, z: 0 } };
  const startDist = Math.hypot(p.x - 0, p.z + 40);
  let minDist = startDist;
  for (let i = 0; i < 3600; i++) {
    const target = ap.autopilotTarget(a, p, world, 1 / 60);
    const intent = ap.autopilotIntent(a, p, target, 1 / 60);
    intent.boost = false; intent.brake = false;
    flight.stepFlight(p, intent, route, 1 / 60);
    minDist = Math.min(minDist, Math.hypot(p.x - 0, p.y - 145, p.z + 40));
    assert.ok(!p.crashed, 'never crashes while the autopilot flies');
  }
  assert.ok(minDist < 40, `threads close by the gate (closest ${minDist.toFixed(1)})`);
  assert.ok(p.y > a.safeFloor - 5, `stays above the cloud sea (y=${p.y.toFixed(1)})`);
});

test('scarf streams backward, waves, and stretches in Boost', () => {
  const n = 7;
  let prevZ = -Infinity;
  for (let i = 0; i < n; i++) {
    const off = pilotFig.scarfFlutter(60, 0, 1.0, i, n);
    assert.ok(off.z > prevZ, 'each segment sits further back than the last');
    assert.ok(Math.abs(off.x) <= 0.3, 'sideways wave stays small');
    prevZ = off.z;
  }
  const cruiseGap = pilotFig.scarfFlutter(60, 0, 1.0, 5, n).z - pilotFig.scarfFlutter(60, 0, 1.0, 0, n).z;
  const boostGap = pilotFig.scarfFlutter(110, 1.5, 1.0, 5, n).z - pilotFig.scarfFlutter(110, 1.5, 1.0, 0, n).z;
  assert.ok(boostGap > cruiseGap, 'Boost stretches the scarf longer');
  const waveA = pilotFig.scarfFlutter(60, 0, 0.0, 2, n);
  const waveB = pilotFig.scarfFlutter(60, 0, 0.7, 2, n);
  assert.notDeepEqual(waveA, waveB, 'the scarf moves over time');
});

test('pilot leans into the bank and the figure animates', () => {
  assert.ok(pilotFig.pilotLean(0.5, 60).headRoll < 0, 'head tilts against the bank');
  assert.ok(Math.abs(pilotFig.pilotLean(0, 60).headRoll) < 1e-9, 'head is level when wings are');
  const pilot = pilotFig.createPilot();
  assert.equal(pilot.parts.scarf.length, 7);
  assert.ok(pilot.parts.head, 'head group exists');
  const p = planeAt(0, 148, 60, 0);
  p.speed = 70;
  const before = pilot.parts.scarf[3].position.z;
  pilotFig.animatePilot(pilot, p, 0.016, 0.0);
  pilotFig.animatePilot(pilot, p, 0.016, 1.0);
  assert.notEqual(pilot.parts.scarf[3].position.z, before, 'scarf pose changes over time');
  assert.doesNotThrow(() => pilotFig.animatePilot(pilot, p, 0, 2.0), 'frozen frame is safe');
});
