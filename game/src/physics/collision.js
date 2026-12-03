// SOLVANE collision — gates, air-drop zones, near-miss skims, impacts.
// One job: pure geometry tests between the plane (and its falling capsule) and the
// world. No rendering, no scoring side effects beyond what the caller asks for.
import { forwardOf } from './flightModel.js';

export function gateRadius(gate, routeId) {
  return routeId === 'windmill' ? 13 : routeId === 'observatory' ? 12 : 16;
}

// A gate counts when the plane passes close to its centre while flying roughly
// through the ring (not when circling back through it from behind).
export function gatePassed(plane, gate, radius) {
  const dx = plane.x - gate.x, dy = plane.y - gate.y, dz = plane.z - gate.z;
  const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (dist > radius) return false;
  const f = forwardOf(plane);
  const toGate = { x: gate.x - plane.x, y: gate.y - plane.y, z: gate.z - plane.z };
  const len = Math.max(0.001, Math.sqrt(toGate.x * toGate.x + toGate.y * toGate.y + toGate.z * toGate.z));
  const facing = (f.x * toGate.x + f.y * toGate.y + f.z * toGate.z) / len;
  return facing > -0.35;
}

export function nextGateDistance(plane, gate) {
  const dx = plane.x - gate.x, dy = plane.y - gate.y, dz = plane.z - gate.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

// Drop grading: horizontal distance from the capsule's landing point to the pad.
export function gradeDrop(landingX, landingZ, targetX, targetZ) {
  const d = Math.hypot(landingX - targetX, landingZ - targetZ);
  if (d <= 8) return 'BULLSEYE';
  if (d <= 20) return 'GOOD';
  return 'MISSED';
}

export const DROP_ZONE_RADIUS = 18;

// Near-miss SKIM!: low over the cloud sea, brushing a cliff face, or kissing a
// storm cloud's edge — all at speed, all with a cooldown so it stays earned.
export function skimCheck(plane, islands, stormClouds, now, lastSkimAt) {
  if (plane.speed < 34 || now - lastSkimAt < 2.5) return null;
  if (plane.y < 16) return { kind: 'sea', text: 'SKIM! Cloud sea' };
  for (const is of islands) {
    const dx = plane.x - is.x, dz = plane.z - is.z;
    const hd = Math.hypot(dx, dz);
    if (hd < is.r + 7 && hd > is.r - 6 && plane.y < is.top + 14 && plane.y > is.top - 34) {
      return { kind: 'cliff', text: 'SKIM! Cliff edge' };
    }
  }
  for (const sc of stormClouds) {
    const d = Math.hypot(plane.x - sc.x, plane.y - sc.y, plane.z - sc.z);
    if (d < sc.r + 9 && d > sc.r - 4) return { kind: 'storm', text: 'SKIM! Storm edge' };
  }
  return null;
}

// Hard impacts: island rock and storm-cloud cores cost integrity and throw the
// plane off its line. Returns the damage dealt, 0 when clear. Airstrip isles
// are the exception: the deck is meant to be landed on, so only the rock
// below the deck line hurts — the plane may sit, roll and touch down on top.
export function impactCheck(plane, islands, stormClouds) {
  for (const is of islands) {
    const dx = plane.x - is.x, dz = plane.z - is.z;
    const hd = Math.hypot(dx, dz);
    const deckLine = is.airstrip ? is.top - 2 : is.top + 2;
    if (hd < is.r * 0.92 && plane.y < deckLine && plane.y > is.top - 46) {
      const push = Math.max(0.001, hd);
      plane.x += (dx / push) * 6; plane.z += (dz / push) * 6;
      plane.speed *= 0.55; plane.y = Math.max(plane.y, is.top + 3);
      return 22;
    }
  }
  for (const sc of stormClouds) {
    const d = Math.hypot(plane.x - sc.x, plane.y - sc.y, plane.z - sc.z);
    if (d < sc.r * 0.8) {
      plane.speed *= 0.7;
      return 14;
    }
  }
  return 0;
}

// The drop pad a delivery is aiming at: a flat ring on its island top.
export function dropPadFor(delivery, islands) {
  const is = islands[delivery.island] || islands[0];
  return { x: delivery.x, z: delivery.z, y: is.top + 1.5, island: is };
}
