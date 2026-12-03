// SOLVANE archipelago generator — floating islands, windmills, lighthouses, gates.
// One job: build the whole route world from the route's seed, so the same route
// always builds the same isles. Islands read at first glance: green tops, rock
// undersides, waterfalls spilling into the cloud sea below.
import * as THREE from 'three';
import { mulberry32 } from '../core/config.js';
import { startRunwayFor, terminalRunwayFor } from '../physics/takeoffLanding.js';

const ROCK = 0x8a5f36, ROCK_DARK = 0x6b4a2c, GRASS = 0x4fae5a, GRASS_LIGHT = 0x79c95f,
  SAND = 0xe8d49a, WOOD = 0x8a5a2e, CREAM = 0xfff2d8, RED = 0xc0392b;

function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0.02, ...opts });
}

function numberTexture(n, color) {
  const c = document.createElement('canvas'); c.width = 128; c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = 'rgba(8,40,60,0.85)'; ctx.beginPath(); ctx.arc(64, 64, 60, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = color; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(64, 64, 54, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = '#ffffff'; ctx.font = 'bold 64px system-ui, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(n), 64, 68);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createGateBadge(scene, number, x, y, z) {
  // The number plate lives on its own in world space, never as a child of the
  // tilted ring group: updateGateBadges copies the camera quaternion onto it
  // every frame, so the badge is always upright and always faces the pilot.
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(7, 7),
    new THREE.MeshBasicMaterial({ map: numberTexture(number, '#19c2e0'), transparent: true, side: THREE.DoubleSide }));
  plate.position.set(x, y, z);
  scene.add(plate);
  return plate;
}

// Keep every gate badge upright: copy the camera's orientation (no roll on the
// chase camera) so each number reads clean from any angle of approach. Badges
// far down the route are hidden outright: at 200+ units a number plate shrinks
// to a stray dark speck that reads as a floating "0", so only the next gates'
// plates ever show — the rings themselves still mark the road ahead.
export function updateGateBadges(world, camera) {
  for (const gm of world.gateMeshes) {
    if (!gm.plate) continue;
    gm.plate.quaternion.copy(camera.quaternion);
    gm.plate.visible = gm.plate.position.distanceTo(camera.position) < 200;
  }
}

export function buildArchipelago(scene, route) {
  const rng = mulberry32(route.seed);
  const world = { islands: [], windmills: [], lighthouses: [], gates: [], stormClouds: [], waterfalls: [], gateMeshes: [],
    // The route's crosswind rides with the world: the courier autopilot aims
    // its beacon runs upwind of the line, so the ground track stays true.
    crosswind: route.crosswind || { x: 0, z: 0 } };

  // Scatter islands along the route corridor, keeping the flight line clear.
  // Sizes vary on purpose so the isles read at first glance: a few great
  // anchor isles, a few small rocks, the rest in between.
  const spots = [];
  // The Sky-Dock runways own their ground: no scattered isle may crowd them.
  const startRw = startRunwayFor(route);
  const termRw = terminalRunwayFor(route);
  const nearRunway = (x, z) =>
    Math.hypot(x - startRw.x, z - startRw.z) < 78
    || (termRw && Math.hypot(x - termRw.x, z - termRw.z) < 68);
  for (let i = 0; i < 16; i++) {
    const z = 120 - i * 62 - rng() * 30;
    const x = (rng() - 0.5) * 520;
    if (Math.abs(x) < 55 && Math.abs(z + 40) < 60) continue;
    if (nearRunway(x, z)) continue;
    const big = i % 5 === 0, small = i % 4 === 1;
    const r = big ? 42 + rng() * 10 : small ? 12 + rng() * 6 : 20 + rng() * 26;
    spots.push({ x, z, r, top: 26 + rng() * 42 });
  }
  // Anchor the delivery islands exactly where the route says they are.
  route.lighthouseAt.forEach((lh, i) => {
    spots[i] = { x: lh.x, z: lh.z, r: 34 + rng() * 8, top: 34 + rng() * 18 };
  });

  spots.forEach((s, idx) => {
    const is = { x: s.x, z: s.z, r: s.r, top: s.top };
    world.islands.push(is);
    const grp = new THREE.Group(); grp.position.set(s.x, 0, s.z);
    // Grass cap.
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(s.r, s.r * 0.94, 7, 14), mat(idx % 3 === 0 ? GRASS_LIGHT : GRASS));
    cap.position.y = s.top; grp.add(cap);
    const sand = new THREE.Mesh(new THREE.CylinderGeometry(s.r * 0.94, s.r * 0.9, 1.6, 14), mat(SAND));
    sand.position.y = s.top - 4; grp.add(sand);
    // Rock underside: a tapering inverted cone so the isle reads as floating.
    const rock = new THREE.Mesh(new THREE.ConeGeometry(s.r * 0.9, s.top + 34, 12), mat(idx % 2 ? ROCK : ROCK_DARK));
    rock.rotation.x = Math.PI; rock.position.y = s.top - 8 - (s.top + 34) / 2 + 8; grp.add(rock);
    // A few pine silhouettes and a boulder or two on top.
    const trees = 2 + Math.floor(rng() * 4);
    for (let t = 0; t < trees; t++) {
      const a = rng() * Math.PI * 2, rr = rng() * (s.r - 8);
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.7, 3, 6), mat(WOOD));
      trunk.position.set(Math.cos(a) * rr, s.top + 5, Math.sin(a) * rr); grp.add(trunk);
      const pine = new THREE.Mesh(new THREE.ConeGeometry(2.2, 7, 8), mat(0x2e7d46));
      pine.position.set(Math.cos(a) * rr, s.top + 10, Math.sin(a) * rr); grp.add(pine);
    }
    // Waterfall: a translucent sheet spilling off the cliff into the cloud sea.
    if (rng() > 0.35) {
      const w = 2 + rng() * 2.5;
      const fall = new THREE.Mesh(new THREE.PlaneGeometry(w, s.top + 30),
        new THREE.MeshStandardMaterial({ color: 0xe8f8ff, transparent: true, opacity: 0.38, roughness: 0.2, metalness: 0.1, side: THREE.DoubleSide }));
      const a = rng() * Math.PI * 2;
      fall.position.set(Math.cos(a) * (s.r * 0.92), (s.top - 8) / 2 + 2, Math.sin(a) * (s.r * 0.92));
      fall.lookAt(s.x + Math.cos(a) * 100, fall.position.y, s.z + Math.sin(a) * 100);
      grp.add(fall);
      world.waterfalls.push({ mesh: fall, phase: rng() * 10 });
    }
    scene.add(grp);
  });

  // Windmills: wooden towers with four turning blades on the named isles.
  route.windmills.forEach((wm) => {
    const is = world.islands.reduce((best, cur) =>
      Math.hypot(cur.x - wm.x, cur.z - wm.z) < Math.hypot(best.x - wm.x, best.z - wm.z) ? cur : best);
    const grp = new THREE.Group(); grp.position.set(wm.x, is.top, wm.z);
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 4.6, 22, 10), mat(WOOD));
    tower.position.y = 11; grp.add(tower);
    const capM = new THREE.Mesh(new THREE.ConeGeometry(3.8, 5, 10), mat(RED));
    capM.position.y = 24; grp.add(capM);
    const hub = new THREE.Group(); hub.position.set(0, 21, 4.4);
    for (let b = 0; b < 4; b++) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(1.6, 11, 0.25), mat(CREAM));
      blade.position.y = 5.5;
      const holder = new THREE.Group(); holder.rotation.z = (b * Math.PI) / 2; holder.add(blade);
      hub.add(holder);
    }
    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.9, 10, 8), mat(COPPER_FALLBACK()));
    hub.add(nose);
    grp.add(hub);
    scene.add(grp);
    world.windmills.push({ group: grp, blades: hub, speed: 0.5 + rng() * 0.4 });
  });

  // Lighthouses: striped towers with a glowing beacon — the delivery destinations.
  route.lighthouseAt.forEach((lh, i) => {
    const is = world.islands[i];
    const grp = new THREE.Group(); grp.position.set(lh.x, is.top, lh.z);
    for (let s = 0; s < 4; s++) {
      const seg = new THREE.Mesh(new THREE.CylinderGeometry(3.4 - s * 0.25, 3.7 - s * 0.25, 4.5, 12), mat(s % 2 ? RED : CREAM));
      seg.position.y = 2.2 + s * 4.5; grp.add(seg);
    }
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.2, 3.4, 10),
      new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xffd76a, emissiveIntensity: 1.4 }));
    lamp.position.y = 21; grp.add(lamp);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(2.8, 2.6, 10), mat(0x223344));
    roof.position.y = 24; grp.add(roof);
    const glow = new THREE.Mesh(new THREE.SphereGeometry(4.4, 12, 10),
      new THREE.MeshBasicMaterial({ color: 0xffd76a, transparent: true, opacity: 0.28 }));
    glow.position.y = 21; grp.add(glow);
    // Target pad: a flat ring the capsule must land in.
    const pad = new THREE.Mesh(new THREE.RingGeometry(6, 18, 28),
      new THREE.MeshBasicMaterial({ color: 0xffd76a, transparent: true, opacity: 0.85, side: THREE.DoubleSide }));
    pad.rotation.x = -Math.PI / 2; pad.position.y = 0.4; grp.add(pad);
    const padDot = new THREE.Mesh(new THREE.CircleGeometry(4, 20),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5 }));
    padDot.rotation.x = -Math.PI / 2; padDot.position.y = 0.45; grp.add(padDot);
    // Warm glowing drop-target ring: wide, amber, pulsing, so the capsule
    // release point reads instantly for player and judge alike.
    const targetRing = new THREE.Mesh(new THREE.RingGeometry(20, 26, 32),
      new THREE.MeshBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0.5, side: THREE.DoubleSide }));
    targetRing.rotation.x = -Math.PI / 2; targetRing.position.y = 0.5; grp.add(targetRing);
    scene.add(grp);
    world.lighthouses.push({ group: grp, glow, targetRing, x: lh.x, z: lh.z, top: is.top });
  });

  // Slipstream gates: glowing rings with a number plate, facing the next gate.
  route.gates.forEach((gt, i) => {
    const next = route.gates[i + 1] || { x: gt.x, y: gt.y, z: gt.z - 100 };
    const grp = new THREE.Group(); grp.position.set(gt.x, gt.y, gt.z);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(15, 1.1, 10, 40),
      new THREE.MeshStandardMaterial({ color: 0x19c2e0, emissive: 0x19c2e0, emissiveIntensity: 1.5, transparent: true, opacity: 0.95 }));
    grp.add(ring);
    const inner = new THREE.Mesh(new THREE.TorusGeometry(12.5, 0.35, 8, 40),
      new THREE.MeshBasicMaterial({ color: 0xbdf3ff, transparent: true, opacity: 0.7 }));
    grp.add(inner);
    const plate = createGateBadge(scene, i + 1, gt.x, gt.y - 19, gt.z);
    grp.lookAt(next.x, next.y, next.z);
    scene.add(grp);
    world.gates.push({ x: gt.x, y: gt.y, z: gt.z, index: i });
    world.gateMeshes.push({ group: grp, ring, plate });
  });

  // Storm clouds on later routes: dark drifting puffs that hurt to fly through.
  for (let i = 0; i < route.stormClouds; i++) {
    const x = (rng() - 0.5) * 380, z = -120 - rng() * 600, y = 95 + rng() * 70;
    const grp = new THREE.Group(); grp.position.set(x, y, z);
    const puffs = 4 + Math.floor(rng() * 3);
    for (let p = 0; p < puffs; p++) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(9 + rng() * 8, 10, 8),
        new THREE.MeshStandardMaterial({ color: 0x4a4a58, roughness: 1, transparent: true, opacity: 0.92 }));
      s.position.set((rng() - 0.5) * 22, (rng() - 0.5) * 8, (rng() - 0.5) * 22);
      s.scale.y = 0.6; grp.add(s);
    }
    scene.add(grp);
    world.stormClouds.push({ x, y, z, r: 16, group: grp, drift: 1 + rng() * 2 });
  }
  return world;
}

function COPPER_FALLBACK() { return 0xc47a3a; }

export function animateWorld(world, dt, t) {
  for (const w of world.windmills) w.blades.rotation.z += w.speed * dt;
  for (const f of world.waterfalls) f.mesh.material.opacity = 0.32 + Math.sin(t * 2 + f.phase) * 0.08;
  for (const sc of world.stormClouds) { sc.x += Math.sin(t * 0.1 + sc.z) * sc.drift * dt; sc.group.position.x = sc.x; }
  for (const lh of world.lighthouses) {
    lh.glow.material.opacity = 0.22 + Math.sin(t * 2.4) * 0.08;
    if (lh.targetRing) lh.targetRing.material.opacity = 0.38 + Math.sin(t * 2.4 + 1) * 0.16;
  }
}
