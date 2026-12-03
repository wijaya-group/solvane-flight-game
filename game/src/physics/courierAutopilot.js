// SOLVANE courier autopilot — hands-off flying for the mail run, written fresh.
// One job: decide what the plane should do when the pilot hands over the stick.
// It auto-levels the wings, holds a safe altitude above the cloud sea and steers
// smoothly toward the next Slipstream Gate or lighthouse beacon, at standard
// cruise speed only. It never boosts, never skims a cliff and never drops mail:
// a human pilot is far better at all three. Any manual directional input or
// pressing P hands the stick straight back, with no lag.
//
// How a gate is threaded (the Mk-IV's turn is wider than a ring, so a direct
// chase only ever circles it): the autopilot never aims at the ring from the
// side. It rides the gate's entry axis — the line through the ring along the
// route — chasing a point on that line a steady lookahead ahead of its own
// spot, and only aims at the ring centre itself once it is truly lined up
// with the axis. While it is still turning onto the line it eases the
// throttle back, so the plane covers less ground per degree of turn and stops
// orbiting the ring. And if it ever circles one gate for more than eight
// seconds without passing through, it pulls away along the axis and takes a
// fresh, straight run at it. The turn onto the next leg starts before the
// corner, not after it: a turn begun at the ring always throws the plane off
// the next line with no room to come back, so once the plane is committed to
// threading the ring ahead of it, the autopilot is already steering for the
// next gate's line.
//
// A lighthouse beacon is flown the same way, because a beacon is a gate the
// plane never threads: it must fly straight over the pad ring so the mail
// capsule falls true, and a direct chase at the lamp only ever circles the
// tower. So the beacon gets its own entry line — the level line from the
// previous waypoint into the lighthouse, at drop height — the autopilot rides
// that line on the same steady lookahead, eases the throttle back for the
// slow drop run once it is lined up, and pulls back to a fixed rendezvous
// point on the line for a fresh run if it stops closing on the lighthouse
// for more than eight seconds. A missed drop counts the same as no drop:
// the clock keeps running until a capsule lands true. And the line run only
// begins at the rendezvous: after the last gate the plane faces the wrong
// way for a hundred-and-fifty-degree reversal, and a carrot that slides
// along the line while the plane is still turning only ever chases it in
// circles — so the plane first flies to one fixed point on the line, well
// before the lighthouse, and only then rides the line in. The wind is
// aimed against twice over: the plane's targets shift upwind so its ground
// track stays on the line, and the drop run itself flies upwind of the line
// by how far the wind carries a falling capsule sideways, so the mail drifts
// onto the pad ring instead of landing wide of it.
export function createAutopilot() {
  return {
    engaged: false,
    cruiseThrottle: 0.72,
    turnThrottle: 0.45,
    dropThrottle: 0.20,
    finalThrottle: 0.30,
    safeFloor: 70,
    maxBank: 0.70,
    correctionBank: 1.0,
    maxPitch: 0.3,
    // Steering tuning: how far ahead on the entry line the carrot sits, how
    // hard the wings bank for a given bearing error, and how lined up the
    // plane must be before the ring centre itself becomes the target.
    lookahead: 90,
    steerGain: 2.0,
    finalLateral: 12,
    finalHeading: 0.3,
    // Look-ahead tuning: how sharp the next leg must bend, and how close to
    // the ring the plane must be, before the next leg's line is steered for.
    // Zero distance switches the pre-turn off.
    lookAheadBend: 0.6,
    lookAheadDist: 60,
    // Beacon-chase tuning: how close along the line, how near the line and
    // how square the nose must be before the lighthouse itself becomes the
    // target and the slow drop run begins. The drop needs room: the throttle
    // eases to the drop run inside 400 units, and a capsule released from a
    // fast plane drifts far past the pad, so the final run starts well out.
    // The rendezvous sits that far before the lighthouse on its entry line:
    // the plane flies to that fixed point first, so the long turn onto the
    // line finishes before the line run begins.
    beaconFinalAlong: 350,
    beaconFinalLateral: 15,
    beaconFinalHeading: 0.15,
    // The beacon line is flown on a longer lookahead than a gate's: the
    // plane joins it from a full reversal, not from a pre-aligned leg, so
    // the carrot sits far ahead on the line and the path onto it is a
    // gentle merge, not a hard turn that overshoots the line and orbits.
    beaconLookahead: 250,
    beaconRendezvous: 250,
    // Best (smallest) horizontal distance to the beacon yet on this chase:
    // the chase clock only runs while the plane is not closing on it.
    beaconBest: Infinity,
    // Gate-chase memory: which gate is being chased, how long, and whether
    // the run at it is an approach, a final run or a recovery pull-away.
    chaseKey: '',
    chaseTime: 0,
    phase: 'approach',
    recoverUntil: -1,
  };
}

export function toggleAutopilot(ap) {
  ap.engaged = !ap.engaged;
  return ap.engaged;
}

export function disengageAutopilot(ap) {
  ap.engaged = false;
  return false;
}

// Wrap an angle difference into (-PI, PI] so the turn is always the short way.
export function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a <= -Math.PI) a += Math.PI * 2;
  return a;
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function sub(a, b) {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function dot(a, b) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function length(v) {
  return Math.hypot(v.x, v.y, v.z) || 1;
}

// The entry axis of a gate: the route's own line through the ring, from the
// previous gate (or, for Gate 1, straight down the takeoff heading).
export function entryAxisFor(gate, prevGate) {
  const prev = prevGate || { x: gate.x, y: gate.y, z: gate.z + 100 };
  const d = sub(gate, prev);
  const l = length(d);
  return { x: d.x / l, y: d.y / l, z: d.z / l };
}

// The plane's position against one gate's entry line: how far along the line
// it still sits behind the ring, how far off the line it has drifted, and how
// far its nose is from pointing down the line.
export function gateGeometry(gate, prevGate, plane) {
  const axis = entryAxisFor(gate, prevGate);
  const toGate = sub(gate, plane);
  const along = dot(toGate, axis);
  const offX = toGate.x - axis.x * along;
  const offY = toGate.y - axis.y * along;
  const offZ = toGate.z - axis.z * along;
  const lateral = Math.hypot(offX, offY, offZ);
  const lineYaw = Math.atan2(axis.x, -axis.z);
  const headingErr = Math.abs(wrapAngle(lineYaw - plane.yaw));
  return { axis, along, lateral, lineYaw, headingErr };
}

// The entry axis of a lighthouse: the level line from the previous waypoint
// into the tower. The first beacon is entered from the last gate; every later
// one from the beacon before it. A lighthouse is a vertical tower, so the axis
// is horizontal — the plane rides it level at drop height instead of diving
// at the lamp. For a lone beacon with no waypoint behind it, the line runs
// straight down the takeoff heading.
export function beaconAxisFor(beacon, prevPoint) {
  const prev = prevPoint || { x: beacon.x, y: beacon.top, z: beacon.z + 100 };
  const dx = beacon.x - prev.x;
  const dz = beacon.z - prev.z;
  const l = Math.hypot(dx, dz) || 1;
  return { x: dx / l, y: 0, z: dz / l };
}

// The plane's position against one beacon's entry line: how far along the
// line it still sits behind the lighthouse, how far off the line it has
// drifted sideways, and how far its nose is from pointing down the line.
// The line is level, so only the horizontal distance counts — the height is
// the drop height itself, a mailman's clearance above the lamp, and the
// autopilot's altitude hold takes the plane there.
export function beaconGeometry(beacon, axis, plane, dropAlt) {
  const dx = beacon.x - plane.x;
  const dz = beacon.z - plane.z;
  const along = dx * axis.x + dz * axis.z;
  const offX = dx - axis.x * along;
  const offZ = dz - axis.z * along;
  const lateral = Math.hypot(offX, offZ);
  const lineYaw = Math.atan2(axis.x, -axis.z);
  const headingErr = Math.abs(wrapAngle(lineYaw - plane.yaw));
  return { axis, along, lateral, lineYaw, headingErr, dropAlt };
}

// Aim upwind: a point the plane flies to in a crosswind is shifted against
// the wind by how far the wind carries the plane on the way there, so the
// ground track lands on the intended point instead of drifting past it.
// Without the shift the plane holds a steady offset off the line — the wind
// pushes it sideways as fast as the steering pulls it back — and the capsule
// lands that offset wide of the pad. The shift is the wind times the flight
// time to the point, recomputed every tick as the plane slows for the drop.
export function aimUpwind(target, plane, wind) {
  const w = wind || { x: 0, z: 0 };
  if (!w.x && !w.z) return target;
  const dx = target.x - plane.x;
  const dy = target.y - plane.y;
  const dz = target.z - plane.z;
  const dist = Math.hypot(dx, dy, dz) || 1;
  const v = Math.max(20, plane.speed || 0);
  // The plane never flies straight at the target — it is always turning onto
  // the line, so it takes longer to get there than distance over speed says,
  // and the wind has that much longer to push it. Aiming against a longer
  // flight than the straight-line time keeps the ground track on the line
  // instead of drifting a steady offset downwind of it.
  const t = (dist / v) * 1.5;
  return { x: target.x - w.x * t, y: target.y, z: target.z - w.z * t, kind: target.kind };
}

// How far the wind carries a falling capsule sideways before it lands: the
// capsule falls from drop height onto the pad ring, and the crosswind pushes
// it all the way down, so the plane must fly its drop run upwind of the line
// by this much or the mail lands wide of the ring. The drift is simulated
// with the capsule's own fall — chute at 0.6 s, then a steady sink — so it
// matches the drop the game itself runs, wind and all.
export function capsuleWindOffset(wind, fallHeight) {
  const w = wind || { x: 0, z: 0 };
  if (!w.x && !w.z) return { x: 0, z: 0 };
  let h = fallHeight, vy = -2, age = 0, vx = 0, vz = 0, ox = 0, oz = 0;
  const dt = 1 / 60;
  for (let i = 0; i < 1200 && h > 0; i++) {
    age += dt;
    const chute = age > 0.6;
    vy -= (chute ? 2.2 : 9.8) * dt;
    if (chute) vy = Math.max(vy, -7);
    vx += w.x * 0.4 * dt;
    vz += w.z * 0.4 * dt;
    ox += vx * dt;
    oz += vz * dt;
    h += vy * dt;
  }
  return { x: ox, z: oz };
}

// A point on a gate's entry line, a fixed lookahead ahead of the plane's own
// spot on that line — the carrot the autopilot chases to get onto the line.
// The lookahead never shrinks as the plane closes: a carrot that slides
// toward the ring as the plane nears it only makes the nose swing wider and
// the plane orbit. A steady carrot lets the wings level on the line itself,
// and the ring sits on that line, so the plane flies straight through it.
function linePointFor(gate, axis, along, lookahead) {
  const targetAlong = Math.max(-60, along - lookahead);
  return {
    x: gate.x - axis.x * targetAlong, y: gate.y - axis.y * targetAlong,
    z: gate.z - axis.z * targetAlong, kind: 'approach',
  };
}

// Where the autopilot is heading: the terminal runway once the mail is in,
// else the next gate in line, else the beacon of the next undelivered
// lighthouse, else straight ahead at a safe altitude. A gate is never chased
// from the side: the autopilot rides the gate's entry line on a steady
// lookahead, and only aims at the ring centre itself once it is truly lined
// up — on the line, pointing down it, close in. A plane that overshoots or
// arrives crooked keeps the line until it is straight, and after eight
// seconds circling one gate the autopilot pulls away along the axis and takes
// a fresh run at it.
//
// The turn onto the next leg starts before the corner, not after it: the
// Mk-IV's turn is wider than a gate leg is long, so a turn begun at the ring
// always throws the plane off the next line with no room to come back. Once
// the plane is committed to threading the ring in front of it — close, nose
// on it, on its line — and the next leg bends hard, the autopilot is already
// steering for the next gate's line, and the ring is still threaded on the
// way through.
export function autopilotTarget(ap, plane, world, dt = 1 / 60) {
  const step = Math.max(0.0001, dt);
  if (plane.landingOpen && plane.landingRunway) {
    const rw = plane.landingRunway;
    ap.chaseKey = 'runway';
    ap.chaseTime = 0;
    ap.phase = 'approach';
    const d = Math.hypot(plane.x - rw.x, plane.y - rw.top, plane.z - rw.z);
    // Staged descent onto the deck: high and wide, then onto the extended
    // centreline, then the deck itself at deck height — never a dive at it.
    if (d > 250) return { x: rw.x, y: rw.top + 25, z: rw.z + 60, kind: 'runway' };
    if (d > 120) return { x: rw.x, y: rw.top + 8, z: rw.z + 30, kind: 'runway' };
    return { x: rw.x, y: rw.top + 2, z: rw.z, kind: 'runway' };
  }
  const gate = world.gates && world.gates[plane.gateIndex];
  if (gate) {
    const key = 'gate:' + plane.gateIndex;
    if (ap.chaseKey !== key) {
      ap.chaseKey = key;
      ap.chaseTime = 0;
      ap.phase = 'approach';
      ap.recoverUntil = -1;
    } else {
      ap.chaseTime += step;
    }
    const prev = world.gates[plane.gateIndex - 1];
    const g = gateGeometry(gate, prev, plane);
    // Recovery re-align: eight seconds circling one ring means the entry
    // geometry has gone wrong, so pull away along the axis and start over.
    if (ap.phase !== 'recover' && ap.chaseTime > 8) {
      ap.phase = 'recover';
      ap.recoverUntil = plane.time + 4;
    }
    if (ap.phase === 'recover') {
      if (plane.time >= ap.recoverUntil) {
        ap.phase = 'approach';
        ap.chaseTime = 0;
      } else {
        return {
          x: gate.x - g.axis.x * 170, y: gate.y, z: gate.z - g.axis.z * 170,
          kind: 'recover',
        };
      }
    }
    // Overshot the ring without passing: come back at the centre itself.
    if (g.along < 0) return { x: gate.x, y: gate.y, z: gate.z, kind: 'gate' };
    // Look-ahead: committed to this ring and the next leg bends hard, start
    // the turn onto the next leg now. An easy bend needs no pre-turn, and
    // steering for the next line early only pulls the plane off the ring it
    // still has to thread.
    const next = world.gates[plane.gateIndex + 1];
    if (next) {
      const nextAxis = entryAxisFor(next, gate);
      const bend = Math.acos(Math.max(-1, Math.min(1, dot(g.axis, nextAxis))));
      const dCur = Math.hypot(plane.x - gate.x, plane.y - gate.y, plane.z - gate.z);
      if (bend > ap.lookAheadBend && dCur < ap.lookAheadDist && g.along > 0) {
        const cp = Math.cos(plane.pitch);
        const fwd = { x: Math.sin(plane.yaw) * cp, y: Math.sin(plane.pitch), z: -Math.cos(plane.yaw) * cp };
        const toCur = sub(gate, plane);
        const facing = dot(fwd, toCur) / (length(toCur) || 1);
        if (facing > 0.8 && g.lateral < 20) {
          const ng = gateGeometry(next, gate, plane);
          if (ng.along > 0) {
            // Steer for the next leg sideways only: the height stays on
            // this ring's line, or the pre-turn climbs the plane off the
            // ring it still has to thread.
            const nxt = linePointFor(next, ng.axis, ng.along, ap.lookahead);
            const cur = linePointFor(gate, g.axis, g.along, ap.lookahead);
            return { x: nxt.x, y: cur.y, z: nxt.z, kind: 'approach' };
          }
        }
      }
    }
    // Final run: only when truly lined up — on the line, pointing down it.
    if (g.along < 100 && g.lateral < ap.finalLateral && g.headingErr < ap.finalHeading) {
      return { x: gate.x, y: gate.y, z: gate.z, kind: 'gate' };
    }
    return linePointFor(gate, g.axis, g.along, ap.lookahead);
  }
  // The beacon run: never a direct chase at the lamp — that only ever
  // circles the tower. The autopilot rides the beacon's entry line on the
  // same steady lookahead as a gate, and only aims at the lighthouse itself
  // once it is truly lined up on that line, pointing down it, close in, so
  // the plane flies straight over the pad ring and the capsule falls true.
  // The chase clock measures circling, not leg time: it only runs while the
  // plane is not closing on the lighthouse, so the long turn onto the line
  // after the last gate never trips it — only eight seconds without getting
  // closer does, and then the plane pulls back to the rendezvous for a
  // fresh, straight run. A missed drop counts the same as no drop: the clock
  // keeps running until a capsule lands true. The target stays kind
  // 'beacon' through the whole run, so the slow drop throttle bites from the
  // first turn onto the line and the mail is droppable the moment the
  // prediction says true — never only on the final straight.
  //
  // The rendezvous is what makes the turn work. After the last gate the
  // plane faces the wrong way — a hundred-and-fifty-degree reversal with a
  // turn wider than the leg is long — and a carrot that slides along the
  // line while the plane is still turning only ever chases it in circles.
  // So the plane first flies to one fixed point on the entry line, well
  // before the lighthouse: a distant fixed target is a stable turn, and the
  // line run only begins once the plane is near that point, already on the
  // line and already pointing down it, the way a gate leg always starts.
  const lh = world.lighthouses && world.lighthouses[plane.deliveriesDone];
  if (lh) {
    const key = 'beacon:' + plane.deliveriesDone;
    if (ap.chaseKey !== key) {
      ap.chaseKey = key;
      ap.chaseTime = 0;
      ap.phase = 'approach';
      ap.recoverUntil = -1;
      ap.beaconBest = Infinity;
    }
    const dropAlt = lh.top + 40;
    const prev = plane.deliveriesDone > 0
      ? world.lighthouses[plane.deliveriesDone - 1]
      : (world.gates && world.gates[world.gates.length - 1]);
    // The drop run flies upwind of the line by how far the wind carries a
    // falling capsule sideways: the capsule drifts onto the pad ring from
    // the shifted line, where it would land wide of the ring from the true
    // line. Only the sideways part shifts the line — the along-line drift is
    // the release timing's job, and the drop prediction already handles it.
    const axisTrue = beaconAxisFor(lh, prev);
    const perp = { x: -axisTrue.z, z: axisTrue.x };
    const drift = capsuleWindOffset(world.crosswind, dropAlt - 1.5 - (lh.top + 1.5));
    const driftPerp = drift.x * perp.x + drift.z * perp.z;
    const dropPoint = {
      x: lh.x - perp.x * driftPerp, y: lh.top, z: lh.z - perp.z * driftPerp,
    };
    const axis = beaconAxisFor(dropPoint, prev);
    const b = beaconGeometry(dropPoint, axis, plane, dropAlt);
    const rv = ap.beaconRendezvous;
    const rendezvous = { x: dropPoint.x - axis.x * rv, y: dropAlt, z: dropPoint.z - axis.z * rv };
    const distToBeacon = Math.hypot(plane.x - lh.x, plane.z - lh.z);
    // Circling, not leg time: the clock resets every time the plane gets
    // closer to the lighthouse, and only runs while it is not closing.
    if (ap.phase !== 'recover') {
      if (distToBeacon < ap.beaconBest - 1) {
        ap.beaconBest = distToBeacon;
        ap.chaseTime = 0;
      } else {
        ap.chaseTime += step;
      }
    }
    // Recovery re-align: eight seconds without getting closer means the
    // entry geometry has gone wrong, so pull back to the rendezvous and
    // start over. The run ends at the rendezvous or after six seconds.
    if (ap.phase !== 'recover' && ap.chaseTime > 8) {
      ap.phase = 'recover';
      ap.recoverUntil = plane.time + 6;
    }
    if (ap.phase === 'recover') {
      const dq = Math.hypot(plane.x - rendezvous.x, plane.z - rendezvous.z);
      if (plane.time >= ap.recoverUntil || dq < 80) {
        ap.phase = 'approach';
        ap.chaseTime = 0;
        ap.beaconBest = Infinity;
      } else {
        return aimUpwind(
          { x: rendezvous.x, y: dropAlt, z: rendezvous.z, kind: 'recover' },
          plane, world.crosswind);
      }
    }
    // Every target below leaves through the same upwind aim: the wind that
    // blows across this route would otherwise hold the plane a steady offset
    // off the line, and the capsule would land that offset wide of the pad.
    let target;
    // Overshot the lighthouse without the mail going down: come back at the
    // beacon itself and take the line again from the far side.
    if (b.along < 0) {
      target = { x: dropPoint.x, y: dropAlt, z: dropPoint.z, kind: 'beacon' };
    } else if (b.along < ap.beaconFinalAlong && b.lateral < ap.beaconFinalLateral
      && b.headingErr < ap.beaconFinalHeading) {
      // Final run: only when truly lined up — on the line, pointing down it.
      target = { x: dropPoint.x, y: dropAlt, z: dropPoint.z, kind: 'beacon' };
    } else {
      // Rendezvous: until the plane is near that fixed point on the line, fly
      // straight at it — never a sliding carrot while still turning.
      const dq = Math.hypot(plane.x - rendezvous.x, plane.z - rendezvous.z);
      if (dq >= 80) {
        target = { x: rendezvous.x, y: dropAlt, z: rendezvous.z, kind: 'beacon' };
      } else {
        // Otherwise ride the entry line: a point on the line a long lookahead
        // ahead of the plane's own spot, at drop height. The lookahead is far
        // longer than a gate's, because the plane joins this line from a full
        // reversal: a near carrot would swing the nose hard and overshoot the
        // line, while a far one merges the plane onto it on a gentle curve.
        const targetAlong = Math.max(-60, b.along - ap.beaconLookahead);
        target = {
          x: dropPoint.x - axis.x * targetAlong, y: dropAlt,
          z: dropPoint.z - axis.z * targetAlong,
          kind: 'beacon',
        };
      }
    }
    return aimUpwind(target, plane, world.crosswind);
  }
  ap.chaseKey = 'hold';
  ap.chaseTime = 0;
  ap.phase = 'approach';
  return { x: plane.x, y: Math.max(plane.y, 120), z: plane.z - 200, kind: 'hold' };
}

// One tick of autopilot intent, in the same shape as the player's input intent:
// pitch and roll in [-1, 1], throttleDelta as a per-tick nudge toward the
// throttle the leg calls for. The throttle is the second half of the gate fix:
// while the nose is still more than 30 degrees off the target the throttle
// eases back, so the plane turns on a shorter arc and stops orbiting the ring.
// It eases back further on a mail-drop run and on the landing final, where a
// slow, level plane is the whole job — never below a speed that still flies.
export function autopilotIntent(ap, plane, target, dt) {
  const step = Math.max(0.0001, dt);
  const dx = target.x - plane.x;
  const dz = target.z - plane.z;
  const wantYaw = Math.atan2(dx, -dz);
  const yawErr = wrapAngle(wantYaw - plane.yaw);
  const wantY = Math.max(target.y, ap.safeFloor);
  const altErr = wantY - plane.y;
  const distToTarget = Math.hypot(dx, target.y - plane.y, dz);
  let throttleTarget = ap.cruiseThrottle;
  if (Math.abs(yawErr) > 0.52) throttleTarget = Math.min(throttleTarget, ap.turnThrottle);
  if (target.kind === 'beacon' && distToTarget < 400) throttleTarget = Math.min(throttleTarget, ap.dropThrottle);
  if (target.kind === 'runway' && distToTarget < 250) throttleTarget = Math.min(throttleTarget, ap.finalThrottle);
  if (target.kind === 'recover') throttleTarget = Math.min(throttleTarget, ap.turnThrottle);
  const throttleDelta = clamp((throttleTarget - plane.throttle) * Math.min(1, 3 * step), -0.05, 0.05);
  // Bank into the turn: firm while badly misaligned, gentle as we line up, so
  // the wings come level on their own on the final approach. The gain is
  // deliberately strong — a gentle bank never gets the nose onto the line in
  // the short run a gate leg allows, and the steady lookahead ahead keeps a
  // firm bank from overshooting the line. There is no "fly straight"
  // bail-out here on purpose: freezing the turn when the nose is far off the
  // target only carries the plane straight past the ring and forces a wide
  // loop back. Banking hard through the turn is what threads it.
  const cap = Math.abs(yawErr) > 0.5 ? ap.correctionBank : ap.maxBank;
  let roll = clamp(yawErr * ap.steerGain, -cap, cap);
  // On the landing final the wings must be level at touchdown — a banked
  // touchdown is a rough one. Cap the bank low once the deck is right
  // there, so the plane settles onto the centreline flat instead of
  // arriving in a turn. The cap only bites in the last stretch: the turn
  // onto the deck itself still needs a proper bank.
  if (target.kind === 'runway' && distToTarget < 60) {
    roll = clamp(roll, -0.4, 0.4);
  }
  // Altitude hold: ease toward the target's height, never under the safe floor.
  const pitch = clamp(altErr * 0.02, -ap.maxPitch, ap.maxPitch);
  return { pitch, roll, throttleDelta, brake: false, boost: false };
}

// How level the wings are: 1 when perfectly flat, 0 at full bank. The HUD and
// the pilot figure read this to show the autopilot holding the plane steady.
export function autopilotLevelness(plane) {
  return Math.max(0, 1 - Math.abs(plane.roll) / 0.95);
}
