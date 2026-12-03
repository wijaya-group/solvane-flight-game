// SOLVANE pilot figure — Wren "Skylark" Solvane in the Mk-IV's open cockpit.
// One job: give the chase view a living pilot. Leather flying cap, brass goggles
// and a red-orange scarf that flutters with airspeed and stretches in Boost.
// The scarf math is pure (scarfFlutter) so it can be unit-tested without a scene.
import * as THREE from 'three';

const LEATHER = 0x9a6a35, BRASS = 0xc49a3a, GLASS = 0x1d2f3a,
  SCARF = 0xf0501e, SCARF_DARK = 0xc23a10, SKIN = 0xe8b98a, JACKET = 0x6b4423;

function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.8, metalness: 0.05, ...opts });
}

// Pure scarf math: where segment i of the scarf sits at time t. The wave runs
// down the scarf and grows with airspeed; Boost stretches it long and flat.
export function scarfFlutter(speed, boostTime, t, i, segments) {
  const energy = Math.min(1.6, 0.35 + speed / 70 + (boostTime > 0 ? 0.6 : 0));
  const wave = Math.sin(t * (9 + speed * 0.08) - i * 0.9);
  const lift = Math.sin(t * 6.5 - i * 1.3) * 0.5;
  return {
    x: wave * 0.16 * energy * (0.4 + i / segments),
    y: 0.10 + lift * 0.10 * energy * (0.4 + i / segments),
    z: 0.42 + i * (0.42 + 0.10 * energy),
  };
}

// Pure pilot pose: how far the pilot leans into the bank, and how high the head
// rides at speed. The figure reads the same numbers the flight model flies.
export function pilotLean(roll, speed) {
  return { headRoll: -roll * 0.18, headBob: Math.min(0.06, speed / 2400) };
}

export function createPilot() {
  const g = new THREE.Group();
  const parts = {};

  // Shoulders and jacket, just proud of the cockpit rim.
  const torso = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 8), mat(JACKET));
  torso.scale.set(1.15, 0.75, 0.9); torso.position.set(0, 0.62, -0.32);
  g.add(torso);
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.07, 8, 14), mat(LEATHER));
  collar.rotation.x = Math.PI / 2; collar.position.set(0, 0.86, -0.32);
  g.add(collar);

  // Head, skin warm against the leather cap. The head rides high and the cap
  // is pale tan so Wren reads in profile against the dark fuselage and wing.
  const head = new THREE.Group(); head.position.set(0, 1.12, -0.32);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.35, 14, 10), mat(SKIN));
  head.add(skull);
  // Leather cap: a flattened dome plus a short brim and chin straps.
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.38, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), mat(LEATHER));
  cap.position.y = 0.05; head.add(cap);
  const brim = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.05, 0.24), mat(LEATHER));
  brim.position.set(0, 0.12, -0.36); head.add(brim);
  for (const s of [-1, 1]) {
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.36, 0.05), mat(LEATHER));
    strap.position.set(s * 0.32, -0.2, 0.02); head.add(strap);
  }
  // Brass goggles: two dark lenses on a strap, pushed up on the forehead.
  for (const s of [-1, 1]) {
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.06, 12),
      new THREE.MeshStandardMaterial({ color: GLASS, roughness: 0.15, metalness: 0.6 }));
    lens.rotation.x = Math.PI / 2; lens.position.set(s * 0.15, 0.17, -0.3);
    head.add(lens);
    const rimG = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.028, 6, 14), mat(BRASS, { metalness: 0.7, roughness: 0.3 }));
    rimG.position.set(s * 0.15, 0.17, -0.33); head.add(rimG);
  }
  const strapG = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.03, 6, 18), mat(LEATHER));
  strapG.rotation.x = Math.PI / 2; strapG.scale.set(1, 1, 0.6); strapG.position.y = 0.17;
  head.add(strapG);
  g.add(head);
  parts.head = head;

  // The scarf: seven bright scarlet segments streaming back over the tail,
  // below the upper wing so they read from the chase view at any distance.
  const segs = [];
  for (let i = 0; i < 7; i++) {
    const seg = new THREE.Mesh(new THREE.BoxGeometry(0.44 - i * 0.02, 0.06, 0.55), mat(i % 2 ? SCARF_DARK : SCARF));
    seg.position.set(0, 1.0, -0.05 + i * 0.5);
    g.add(seg); segs.push(seg);
  }
  parts.scarf = segs;

  g.traverse((o) => { if (o.isMesh) o.castShadow = false; });
  return { group: g, parts };
}

export function animatePilot(pilot, plane, dt, t) {
  const { parts } = pilot;
  const pose = pilotLean(plane.roll, plane.speed);
  parts.head.rotation.z = pose.headRoll;
  parts.head.position.y = 1.12 + Math.sin(t * 7) * pose.headBob;
  for (let i = 0; i < parts.scarf.length; i++) {
    const off = scarfFlutter(plane.speed, plane.boostTime, t, i, parts.scarf.length);
    const seg = parts.scarf[i];
    seg.position.set(off.x, 1.0 + off.y, -0.05 + off.z);
    seg.rotation.y = off.x * 1.4;
    seg.rotation.x = -off.y * 0.8;
  }
  void dt;
}
