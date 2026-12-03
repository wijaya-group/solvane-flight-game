// SOLVANE full-route tests — the autopilot flies a whole sortie in node:
// takeoff, every gate, both mail drops, and the landing. Run in node.
// One job: prove the tuned autopilot completes full routes, not just single
// gates, before any browser ever opens.
// Run: node --test tests/autopilot-route.test.mjs
import { register } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';

register('./loader.mjs', import.meta.url);

const { ROUTES, mulberry32 } = await import('../game/src/core/config.js');
const flight = await import('../game/src/physics/flightModel.js');
const collision = await import('../game/src/physics/collision.js');
const ap = await import('../game/src/physics/courierAutopilot.js');
const tl = await import('../game/src/physics/takeoffLanding.js');

const IDLE = { pitch: 0, roll: 0, throttleDelta: 0, brake: false, boost: false, takeoff: false };

// Replay the archipelago generator's RNG exactly to recover the delivery
// islands' tops, so the drop pads sit where the game puts them.
function islandTops(route) {
  const rng = mulberry32(route.seed);
  const startRw = tl.startRunwayFor(route);
  const termRw = tl.terminalRunwayFor(route);
  const nearRunway = (x, z) =>
    Math.hypot(x - startRw.x, z - startRw.z) < 78
    || (termRw && Math.hypot(x - termRw.x, z - termRw.z) < 68);
  const spots = [];
  for (let i = 0; i < 16; i++) {
    const z = 120 - i * 62 - rng() * 30;
    const x = (rng() - 0.5) * 520;
    if (Math.abs(x) < 55 && Math.abs(z + 40) < 60) continue;
    if (nearRunway(x, z)) continue;
    const big = i % 5 === 0, small = i % 4 === 1;
    const r = big ? 42 + rng() * 10 : small ? 12 + rng() * 6 : 20 + rng() * 26;
    spots.push({ x, z, r, top: 26 + rng() * 42 });
  }
  route.lighthouseAt.forEach((lh, i) => {
    spots[i] = { x: lh.x, z: lh.z, r: 34 + rng() * 8, top: 34 + rng() * 18 };
  });
  return spots.map((s) => s.top);
}

// Where a capsule released right now would land, using the same fall the game
// runs: forward fling, chute at 0.6 s, then a -7 m/s sink.
function predictLanding(plane, pad, route) {
  const f = flight.forwardOf(plane);
  let x = plane.x, y = plane.y - 1.5, z = plane.z;
  let vx = f.x * plane.speed * 0.55, vy = -2, vz = f.z * plane.speed * 0.55;
  let age = 0;
  const dt = 1 / 60;
  for (let i = 0; i < 1200; i++) {
    age += dt;
    const chute = age > 0.6;
    vy -= (chute ? 2.2 : 9.8) * dt;
    if (chute) vy = Math.max(vy, -7);
    vx += (route.crosswind.x || 0) * dt * 0.4;
    vz += (route.crosswind.z || 0) * dt * 0.4;
    x += vx * dt; y += vy * dt; z += vz * dt;
    if (y <= pad.y + 0.5) return { x, z, ok: true };
  }
  return { x, z, ok: false };
}

// Fly one whole route under the autopilot: gates, drops, landing. Returns
// the sortie's own numbers so each route's test can assert on them.
export function flyRoute(routeId, maxSeconds = 300) {
  const route = ROUTES[routeId];
  const tops = islandTops(route);
  const world = {
    gates: route.gates,
    lighthouses: route.lighthouseAt.map((lh, i) => ({ x: lh.x, z: lh.z, top: tops[i] })),
    crosswind: route.crosswind,
  };
  const p = flight.createPlane(routeId);
  const a = ap.createAutopilot();
  a.engaged = true;
  const dt = 1 / 60;
  const gateTimes = [];
  const dropGrades = [];
  let capsules = [];
  let landed = null;
  for (let i = 0; i < maxSeconds * 60; i++) {
    let intent;
    if (p.grounded && !p.landingOpen) { p.takeoffGo = true; intent = { ...IDLE }; }
    else if (p.grounded && p.landingOpen) { break; }
    else {
      const target = ap.autopilotTarget(a, p, world, dt);
      intent = ap.autopilotIntent(a, p, target, dt);
      intent.boost = false; intent.brake = false;
      const del = route.deliveries[p.deliveriesDone];
      if (del && capsules.length === 0 && target.kind === 'beacon') {
        const pad = { x: del.x, z: del.z, y: tops[del.island] + 1.5 };
        if (Math.hypot(p.x - pad.x, p.z - pad.z) < 170) {
          const pred = predictLanding(p, pad, route);
          if (pred.ok && Math.hypot(pred.x - pad.x, pred.z - pad.z) < 8) {
            const f = flight.forwardOf(p);
            capsules.push({
              x: p.x, y: p.y - 1.5, z: p.z,
              vx: f.x * p.speed * 0.55, vy: -2, vz: f.z * p.speed * 0.55,
              age: 0, chuteOpen: false, pad, target: del,
            });
          }
        }
      }
    }
    flight.stepFlight(p, intent, route, dt);
    const gate = world.gates[p.gateIndex];
    if (gate && collision.gatePassed(p, gate, collision.gateRadius(gate, routeId))) {
      flight.addGateScore(p);
      gateTimes.push(+p.time.toFixed(1));
      p.gateIndex += 1;
    }
    for (const c of capsules) {
      c.age += dt;
      if (c.age > 0.6 && !c.chuteOpen) c.chuteOpen = true;
      c.vy -= (c.chuteOpen ? 2.2 : 9.8) * dt;
      if (c.chuteOpen) c.vy = Math.max(c.vy, -7);
      c.vx += (route.crosswind.x || 0) * dt * 0.4;
      c.vz += (route.crosswind.z || 0) * dt * 0.4;
      c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt;
      if (c.y <= c.pad.y + 0.5) {
        const grade = collision.gradeDrop(c.x, c.z, c.pad.x, c.pad.z);
        flight.addDropScore(p, grade);
        dropGrades.push(grade);
        c.done = true;
        if (p.deliveriesDone >= route.deliveries.length && routeId !== 'endless' && !p.landingOpen) {
          p.landingOpen = true;
          p.landingRunway = tl.terminalRunwayFor(route);
        }
      }
    }
    capsules = capsules.filter((c) => !c.done);
    if (p.landingOpen && !p.grounded && p.landingRunway) {
      const lc = tl.landingCheck(p, p.landingRunway);
      if (lc === 'landed' || lc === 'rough') { landed = lc; break; }
    }
    if (p.crashed) break;
  }
  return {
    gates: p.gateIndex, gateTimes, deliveries: p.deliveriesDone, dropGrades,
    landed, time: +p.time.toFixed(1), fuel: +p.fuel.toFixed(0),
    score: p.score, crashed: p.crashed,
  };
}

test('autopilot completes the Turquoise Shallows route', () => {
  const r = flyRoute('turquoise');
  assert.equal(r.crashed, false, 'never crashes');
  assert.equal(r.gates, 8, `all 8 gates (got ${r.gates}, times ${r.gateTimes.join(',')})`);
  assert.equal(r.deliveries, 2, `both parcels delivered (${r.dropGrades.join(',')})`);
  assert.ok(r.dropGrades.every((g) => g !== 'MISSED'), 'no missed drop');
  assert.equal(r.landed, 'landed', `clean landing, not ${r.landed}`);
  assert.ok(r.time < 120, `route done in ${r.time}s`);
  assert.ok(r.fuel > 0, `fuel left at the end (${r.fuel}%)`);
});

test('autopilot completes the Windmill Spires route', () => {
  const r = flyRoute('windmill');
  assert.equal(r.crashed, false, 'never crashes');
  assert.equal(r.gates, 8, `all 8 gates (got ${r.gates}, times ${r.gateTimes.join(',')})`);
  assert.equal(r.deliveries, 2, `both parcels delivered (${r.dropGrades.join(',')})`);
  assert.ok(r.dropGrades.every((g) => g !== 'MISSED'), 'no missed drop');
  assert.ok(r.landed === 'landed' || r.landed === 'rough', `lands (${r.landed})`);
  assert.ok(r.time < 300, `route done in ${r.time}s`);
  // Round-3 fuel retune: a clean Windmill run ends with the tank visibly
  // healthy, never gliding home on fumes — the summary shot shows this number.
  assert.ok(r.fuel >= 25, `Windmill ends with healthy fuel (${r.fuel}%)`);
});
