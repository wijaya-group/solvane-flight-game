// SOLVANE aircraft mesh — the Mk-IV wooden-copper amphibious biplane, built from
// primitives so it reads as a machine, not a drawing: two wings, struts, a spinning
// prop, moving ailerons and rudder, pontoons, and a tail lantern that glows when
// Slipstream Boost is charged.
import * as THREE from 'three';

const WOOD = 0x8a5a2e, WOOD_DARK = 0x6b4423, CANVAS = 0xf3e3c0, COPPER = 0xc47a3a,
  RED = 0xc0392b, CREAM = 0xfff2d8, DARK = 0x2a2118;

function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.75, metalness: 0.08, ...opts });
}

export function createAircraft() {
  const g = new THREE.Group();
  const parts = {};

  // Fuselage: tapered wooden body, copper engine cowling, canvas tail cone.
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.55, 3.4, 10), mat(WOOD));
  body.rotation.x = Math.PI / 2; body.position.set(0, 0, 0.4); g.add(body);
  const cowl = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.9, 0.9, 12), mat(COPPER, { metalness: 0.55, roughness: 0.35 }));
  cowl.rotation.x = Math.PI / 2; cowl.position.set(0, 0, -1.75); g.add(cowl);
  const tailCone = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.8, 8), mat(WOOD_DARK));
  tailCone.rotation.x = -Math.PI / 2; tailCone.position.set(0, 0, 2.9); g.add(tailCone);

  // Cockpit: dark canopy + windscreen, brass rim.
  const cockpit = new THREE.Mesh(new THREE.SphereGeometry(0.62, 12, 8), mat(0x1d2f3a, { roughness: 0.25, metalness: 0.4 }));
  cockpit.scale.set(1, 0.62, 1.5); cockpit.position.set(0, 0.62, -0.35); g.add(cockpit);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.07, 8, 16), mat(COPPER, { metalness: 0.6, roughness: 0.3 }));
  rim.rotation.x = Math.PI / 2; rim.position.set(0, 0.6, -0.35); rim.scale.set(1, 1.4, 1); g.add(rim);

  // Wings: upper and lower, cream canvas with red tips and a copper leading edge.
  function wing(span, chord, y, z) {
    const w = new THREE.Group();
    const panel = new THREE.Mesh(new THREE.BoxGeometry(span, 0.14, chord), mat(CANVAS));
    w.add(panel);
    for (const s of [-1, 1]) {
      const tip = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.16, chord), mat(RED));
      tip.position.x = s * (span / 2 - 0.35); w.add(tip);
      const edge = new THREE.Mesh(new THREE.BoxGeometry(span, 0.05, 0.12), mat(COPPER, { metalness: 0.5, roughness: 0.35 }));
      edge.position.z = -chord / 2; w.add(edge);
    }
    w.position.set(0, y, z);
    return w;
  }
  const upper = wing(8.4, 1.7, 1.25, -0.2); g.add(upper);
  const lower = wing(7.2, 1.6, -0.55, 0.05); g.add(lower);

  // Struts between the wings, four a side, slightly splayed.
  for (const s of [-1, 1]) for (const z of [-0.8, 0.35]) {
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 1.85, 6), mat(WOOD_DARK));
    strut.position.set(s * 2.6, 0.35, z); strut.rotation.z = s * 0.12; g.add(strut);
  }

  // Ailerons on the upper wing (they move with roll input) + tail surfaces.
  const ailGeo = new THREE.BoxGeometry(1.5, 0.1, 0.55);
  parts.aileronL = new THREE.Mesh(ailGeo, mat(RED));
  parts.aileronL.position.set(-3.4, 1.25, 0.55); g.add(parts.aileronL);
  parts.aileronR = new THREE.Mesh(ailGeo, mat(RED));
  parts.aileronR.position.set(3.4, 1.25, 0.55); g.add(parts.aileronR);
  const stab = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.12, 1.1), mat(CANVAS));
  stab.position.set(0, 0.15, 3.5); g.add(stab);
  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.3, 1.1), mat(RED));
  fin.position.set(0, 0.7, 3.55); g.add(fin);
  parts.rudder = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.1, 0.6), mat(COPPER, { metalness: 0.5, roughness: 0.35 }));
  parts.rudder.position.set(0, 0.65, 4.15); g.add(parts.rudder);

  // Propeller: copper hub, two dark blades, spinning disc shimmer at speed.
  const prop = new THREE.Group(); prop.position.set(0, 0, -2.3);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.35, 10), mat(COPPER, { metalness: 0.6, roughness: 0.3 }));
  hub.rotation.x = Math.PI / 2; prop.add(hub);
  for (const a of [0, Math.PI]) {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.34, 2.6, 0.08), mat(DARK, { roughness: 0.5 }));
    blade.rotation.z = a; blade.position.y = 0; prop.add(blade);
  }
  const disc = new THREE.Mesh(new THREE.CircleGeometry(1.35, 24),
    new THREE.MeshBasicMaterial({ color: 0xfff8e0, transparent: true, opacity: 0.10, side: THREE.DoubleSide }));
  prop.add(disc);
  g.add(prop); parts.prop = prop;

  // Amphibious pontoons under the lower wing.
  for (const s of [-1, 1]) {
    const pontoon = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.42, 2.6, 8), mat(WOOD_DARK));
    pontoon.rotation.x = Math.PI / 2; pontoon.position.set(s * 1.5, -1.25, -0.1); g.add(pontoon);
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.75, 6), mat(WOOD_DARK));
    leg.position.set(s * 1.5, -0.85, -0.1); g.add(leg);
  }

  // Tail lantern: glows amber when Boost is charged, the pilot's tell-tale.
  parts.lantern = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8),
    new THREE.MeshStandardMaterial({ color: 0xffb347, emissive: 0xff8c1a, emissiveIntensity: 0.4 }));
  parts.lantern.position.set(0, 0.35, 3.85); g.add(parts.lantern);
  parts.lanternLight = new THREE.PointLight(0xff9a2a, 0, 18); parts.lanternLight.position.copy(parts.lantern.position);
  g.add(parts.lanternLight);

  g.traverse((o) => { if (o.isMesh) { o.castShadow = false; } });
  return { group: g, parts };
}

// The mail capsule: a copper canister under a canvas parachute that blooms open.
export function createCapsule() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.55, 1.3, 10), mat(COPPER, { metalness: 0.55, roughness: 0.35 }));
  g.add(body);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.56, 0.25, 10), mat(RED));
  g.add(band);
  const chute = new THREE.Mesh(new THREE.SphereGeometry(1.5, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0xff7a3c, side: THREE.DoubleSide, transparent: true, opacity: 0.95 }));
  chute.position.y = 1.6; chute.scale.set(1, 0.55, 1); chute.visible = false;
  g.add(chute);
  for (const a of [0, 1.2, 2.4, 3.6, 4.8]) {
    const line = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.7, 4), mat(DARK));
    line.position.set(Math.cos(a) * 0.9, 1.0, Math.sin(a) * 0.9);
    line.rotation.z = Math.cos(a) * 0.5; line.rotation.x = -Math.sin(a) * 0.5; line.visible = false;
    g.add(line);
  }
  return { group: g, chute };
}

export function animateAircraft(aircraft, plane, dt, t) {
  const { parts } = aircraft;
  parts.prop.rotation.z -= dt * (6 + plane.throttle * 26 + (plane.boostTime > 0 ? 18 : 0));
  parts.aileronL.rotation.x = -plane.roll * 0.5;
  parts.aileronR.rotation.x = plane.roll * 0.5;
  parts.rudder.rotation.y = -plane.roll * 0.35;
  const charged = plane.boostCharge >= 1;
  parts.lantern.material.emissiveIntensity = charged ? 1.6 + Math.sin(t * 6) * 0.5 : 0.35;
  parts.lanternLight.intensity = charged ? 2.2 : 0;
}
