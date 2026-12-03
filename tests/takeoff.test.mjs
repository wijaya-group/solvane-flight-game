// SOLVANE unit tests — Sky-Dock takeoff & landing, run in node.
// One job: prove the Mk-IV sits on the runway until called, rolls and lifts
// off without falling, and only a slow level touchdown on the terminal deck
// counts as a landing — before any browser ever opens.
// Run: node --test tests/takeoff.test.mjs
import { register } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';

register('./loader.mjs', import.meta.url);

const flight = await import('../game/src/physics/flightModel.js');
const tl = await import('../game/src/physics/takeoffLanding.js');
const collision = await import('../game/src/physics/collision.js');
const ap = await import('../game/src/physics/courierAutopilot.js');
const { ROUTES } = await import('../game/src/core/config.js');

const IDLE = { pitch: 0, roll: 0, throttleDelta: 0, brake: false, boost: false, takeoff: false };
const ROUTE = { crosswind: { x: 0, z: 0 } };

test('start runway sits under the first gate for every route', () => {
  for (const id of ['turquoise', 'windmill', 'monsoon', 'observatory']) {
    const rw = tl.startRunwayFor(ROUTES[id]);
    assert.equal(rw.x, 0, `${id}: runway on the flight line`);
    assert.equal(rw.z, 60);
    assert.equal(rw.top, ROUTES[id].gates[0].y - 1, `${id}: deck one under gate 1`);
    assert.equal(rw.halfLength, 55);
  }
  assert.equal(tl.startRunwayFor(ROUTES.endless).top, 147, 'endless falls back to 147');
});

test('terminal runway clears every lighthouse island and sits past the last gate', () => {
  for (const id of ['turquoise', 'windmill', 'monsoon', 'observatory']) {
    const route = ROUTES[id];
    const rw = tl.terminalRunwayFor(route);
    const last = route.gates[route.gates.length - 1];
    assert.equal(rw.top, last.y - 1, `${id}: deck one under the last gate`);
    assert.ok(Math.hypot(rw.x - last.x, rw.z - last.z) > 60, `${id}: past the last gate`);
    for (const lh of route.lighthouseAt) {
      assert.ok(Math.hypot(rw.x - lh.x, rw.z - lh.z) >= 100, `${id}: clear of lighthouse ${lh.x},${lh.z}`);
    }
  }
  assert.equal(tl.terminalRunwayFor(ROUTES.endless), null, 'endless has no terminal runway');
});

test('a fresh plane is parked on the runway, not falling', () => {
  const p = flight.createPlane('turquoise');
  assert.equal(p.grounded, true);
  assert.equal(p.speed, 0);
  assert.equal(p.y, 144 + 1.7, 'resting on the deck');
  assert.equal(p.x, 0);
  assert.equal(p.z, 98, 'near the far end of the deck, nose to gate 1');
  for (let i = 0; i < 120; i++) flight.stepFlight(p, { ...IDLE }, ROUTE, 1 / 60);
  assert.equal(p.grounded, true, 'still parked with no input');
  assert.equal(p.speed, 0);
  assert.equal(p.y, 144 + 1.7, 'never sinks while waiting');
  assert.equal(p.crashed, false);
});

test('takeoff roll: throttle call lifts the plane off without dropping', () => {
  const p = flight.createPlane('turquoise');
  const startY = p.y;
  let minY = p.y;
  let liftedAt = -1;
  for (let i = 0; i < 600; i++) {
    const intent = { ...IDLE, takeoff: i === 0 };
    flight.stepFlight(p, intent, ROUTE, 1 / 60);
    minY = Math.min(minY, p.y);
    if (!p.grounded && liftedAt < 0) liftedAt = i;
    if (liftedAt >= 0 && i - liftedAt > 120) break;
  }
  assert.ok(liftedAt > 0 && liftedAt < 240, `lifts off in a short roll (frame ${liftedAt})`);
  assert.ok(minY >= startY - 1e-9, 'never drops below the deck during the roll');
  assert.ok(p.y > startY, 'climbing after liftoff');
  assert.ok(p.speed >= tl.LIFTOFF_SPEED, 'at liftoff speed');
  assert.equal(p.crashed, false);
});

test('takeoff also starts on Space (boost) or a throttle nudge', () => {
  const bySpace = flight.createPlane('turquoise');
  flight.stepFlight(bySpace, { ...IDLE, boost: true }, ROUTE, 1 / 60);
  assert.equal(bySpace.takeoffGo, true, 'Space calls the roll');
  const byWheel = flight.createPlane('turquoise');
  flight.stepFlight(byWheel, { ...IDLE, throttleDelta: 0.06 }, ROUTE, 1 / 60);
  assert.equal(byWheel.takeoffGo, true, 'wheel throttle-up calls the roll');
});

test('landingCheck only accepts a slow level touchdown on the deck', () => {
  const rw = tl.terminalRunwayFor(ROUTES.turquoise);
  const over = (y, speed, pitch = 0, roll = 0) =>
    ({ x: rw.x, y, z: rw.z, speed, pitch, roll });
  assert.equal(tl.landingCheck(over(rw.top + 1.7, 50), rw), 'landed');
  assert.equal(tl.landingCheck(over(rw.top + 1.7, 80), rw), 'too-fast');
  assert.equal(tl.landingCheck(over(rw.top + 1.7, 50, 0, 0.7), rw), 'rough');
  assert.equal(tl.landingCheck(over(rw.top + 1.7, 50, 0.5, 0), rw), 'rough');
  assert.equal(tl.landingCheck({ x: rw.x + 30, y: rw.top + 1.7, z: rw.z, speed: 50, pitch: 0, roll: 0 }, rw), null, 'beside the deck');
  assert.equal(tl.landingCheck(over(rw.top + 20, 50), rw), null, 'too high to touch');
  assert.equal(tl.landingCheck(over(rw.top - 10, 50), rw), null, 'below the deck');
  assert.equal(tl.landingCheck(over(rw.top + 1.7, 50), null), null, 'no runway, no landing');
});

test('a landed plane rolls out on the deck and stays put', () => {
  const rw = tl.terminalRunwayFor(ROUTES.turquoise);
  const p = flight.createPlane('turquoise');
  p.grounded = false; p.x = rw.x; p.y = rw.top + 1.7; p.z = rw.z; p.speed = 40;
  assert.equal(tl.landingCheck(p, rw), 'landed');
  p.grounded = true; p.groundY = rw.top + 1.7;
  for (let i = 0; i < 180; i++) flight.stepFlight(p, { ...IDLE }, ROUTE, 1 / 60);
  assert.equal(p.y, rw.top + 1.7, 'pinned to the deck through the roll-out');
  assert.ok(p.speed < 1, 'rolled to a stop');
  assert.equal(p.crashed, false);
});

test('airstrip rock only hurts below the deck line, never on it', () => {
  const rw = tl.startRunwayFor(ROUTES.turquoise);
  const strip = [{ x: rw.x, z: rw.z, r: 58, top: rw.top - 1.2, airstrip: true }];
  const onDeck = { x: rw.x, y: rw.top + 1.7, z: rw.z, speed: 30 };
  assert.equal(collision.impactCheck(onDeck, strip, []), 0, 'sitting on the deck is safe');
  const underDeck = { x: rw.x, y: rw.top - 12, z: rw.z, speed: 30 };
  assert.ok(collision.impactCheck(underDeck, strip, []) > 0, 'the rock under the deck still hurts');
  const normal = [{ x: 0, z: 0, r: 30, top: 40 }];
  assert.ok(collision.impactCheck({ x: 0, y: 41, z: 0, speed: 30 }, normal, []) > 0, 'ordinary isles still hit');
});

test('autopilot flies to the terminal runway once the mail is delivered', () => {
  const a = ap.createAutopilot();
  const p = flight.createPlane('turquoise');
  p.grounded = false; p.x = 0; p.y = 150; p.z = -700;
  p.landingOpen = true;
  p.landingRunway = tl.terminalRunwayFor(ROUTES.turquoise);
  const world = { gates: ROUTES.turquoise.gates, lighthouses: [] };
  p.gateIndex = 8;
  const t = ap.autopilotTarget(a, p, world, 1 / 60);
  assert.equal(t.kind, 'runway');
  assert.ok(Math.abs(t.x - p.landingRunway.x) < 1, 'aims at the terminal deck');
  assert.ok(t.y > p.landingRunway.top, 'approaches from above the deck');
});

test('landing bonus constants are the ones the HUD promises', () => {
  assert.equal(tl.CLEAN_LANDING_BONUS, 750);
  assert.equal(tl.ROUGH_LANDING_BONUS, 250);
  assert.equal(tl.LIFTOFF_SPEED, 46);
});
