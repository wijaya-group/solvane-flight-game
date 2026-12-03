// SOLVANE Sky-Dock airstrips — the start Skyport and the terminal Sky-Dock.
// One job: build the two runway islands (wide flat grass tops, a wooden-stone
// deck with centreline, threshold stripes and warm edge lights, a windsock
// that leans with the route wind, and a courier post with hangar) and flutter
// the sock and lights while the game runs. The deck geometry comes from
// takeoffLanding.js so mesh and physics always agree on where the runway is.
import * as THREE from 'three';
import { mulberry32 } from '../core/config.js';
import { startRunwayFor, terminalRunwayFor } from '../physics/takeoffLanding.js';

const GRASS = 0x4fae5a, GRASS_LIGHT = 0x79c95f, ROCK = 0x8a5f36, ROCK_DARK = 0x6b4a2c,
  WOOD = 0x8a5a2e, WOOD_DARK = 0x6b4423, STONE = 0xd9c69c, CREAM = 0xfff2d8,
  RED = 0xc0392b, WHITE = 0xffffff, AMBER = 0xffb347, ORANGE = 0xff7a3c;

function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0.02, ...opts });
}

function signTexture(text) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#20303a'; ctx.fillRect(0, 0, 256, 64);
  ctx.strokeStyle = '#ffd76a'; ctx.lineWidth = 4; ctx.strokeRect(3, 3, 250, 58);
  ctx.fillStyle = '#ffd76a'; ctx.font = 'bold 34px system-ui, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, 128, 34);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// One runway island: a wide flat grass top, a shallow rock underside so it
// still reads as floating, and the deck slab sitting proud of the grass.
function buildRunwayIsland(scene, runway, radius, rng) {
  const top = runway.top - 1.2; // grass top; the deck slab adds the last 1.2
  const grp = new THREE.Group(); grp.position.set(runway.x, 0, runway.z);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * 0.96, 3, 18), mat(GRASS));
  cap.position.y = top - 1.5; grp.add(cap);
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.96, radius * 0.9, 1.6, 18), mat(0xe8d49a));
  rim.position.y = top - 3.6; grp.add(rim);
  const rock = new THREE.Mesh(new THREE.ConeGeometry(radius * 0.88, 52, 14), mat(ROCK));
  rock.rotation.x = Math.PI; rock.position.y = top - 4 - 26; grp.add(rock);
  const rock2 = new THREE.Mesh(new THREE.ConeGeometry(radius * 0.5, 30, 10), mat(ROCK_DARK));
  rock2.rotation.x = Math.PI; rock2.position.y = top - 30 - 15; rock2.position.x = radius * 0.2; grp.add(rock2);
  // Pines around the rim, kept clear of the deck strip down the middle.
  for (let t = 0; t < 7; t++) {
    const a = rng() * Math.PI * 2;
    const rr = radius * (0.62 + rng() * 0.3);
    const px = Math.cos(a) * rr, pz = Math.sin(a) * rr;
    if (Math.abs(px) < 12 && Math.abs(pz) < runway.halfLength + 8) continue;
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.7, 3, 6), mat(WOOD));
    trunk.position.set(px, top + 1.5, pz); grp.add(trunk);
    const pine = new THREE.Mesh(new THREE.ConeGeometry(2.2, 7, 8), mat(0x2e7d46));
    pine.position.set(px, top + 6, pz); grp.add(pine);
  }
  // One waterfall spilling off the far edge into the cloud sea below.
  const fall = new THREE.Mesh(new THREE.PlaneGeometry(3, top + 26),
    new THREE.MeshStandardMaterial({ color: 0xe8f8ff, transparent: true, opacity: 0.38, roughness: 0.2, metalness: 0.1, side: THREE.DoubleSide }));
  fall.position.set(0, (top - 8) / 2 + 2, radius * 0.94);
  fall.lookAt(runway.x, fall.position.y, runway.z + 200);
  grp.add(fall);
  scene.add(grp);
  return { group: grp, fall, top, radius };
}

// The deck itself: stone slab, wooden edge strips, dashed white centreline,
// threshold bars at both ends, and warm edge lights on short posts.
function buildRunwayDeck(scene, runway) {
  const grp = new THREE.Group(); grp.position.set(runway.x, 0, runway.z);
  const slab = new THREE.Mesh(new THREE.BoxGeometry(runway.halfWidth * 2, 1.2, runway.halfLength * 2), mat(STONE));
  slab.position.y = runway.top - 0.6; grp.add(slab);
  for (const s of [-1, 1]) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.2, runway.halfLength * 2), mat(WOOD));
    strip.position.set(s * (runway.halfWidth - 0.3), runway.top + 0.05, 0); grp.add(strip);
  }
  const dashMat = mat(WHITE, { roughness: 0.6 });
  for (let i = -4; i <= 4; i++) {
    const dash = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.14, 7), dashMat);
    dash.position.set(0, runway.top + 0.07, i * 11); grp.add(dash);
  }
  for (const end of [-1, 1]) {
    for (let k = -2; k <= 2; k++) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.14, 6), dashMat);
      bar.position.set(k * 2.7, runway.top + 0.07, end * (runway.halfLength - 5)); grp.add(bar);
    }
  }
  const lightMat = new THREE.MeshStandardMaterial({ color: 0x664411, emissive: AMBER, emissiveIntensity: 1.4 });
  const postMat = mat(WOOD_DARK);
  for (const s of [-1, 1]) {
    for (let i = -4; i <= 4; i++) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.9, 6), postMat);
      post.position.set(s * (runway.halfWidth + 0.9), runway.top + 0.45, i * 11); grp.add(post);
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.5, 8, 6), lightMat);
      lamp.position.set(s * (runway.halfWidth + 0.9), runway.top + 1.1, i * 11); grp.add(lamp);
    }
  }
  scene.add(grp);
  return { group: grp, lightMat };
}

// Windsock on a pole: orange-white striped cone, nose into the wind's
// direction so it points where the wind is blowing to, fluttering gently.
function buildWindsock(scene, runway, route) {
  const grp = new THREE.Group();
  // Beside the departure end of the deck, where the pilot looks while rolling
  // and where the cover shot can see it next to the just-lifted plane.
  grp.position.set(runway.x + 11, runway.top, runway.z - 38);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.3, 9, 8), mat(WOOD_DARK));
  pole.position.y = 4.5; grp.add(pole);
  const sock = new THREE.Group(); sock.position.y = 9; grp.add(sock);
  const segLen = 2.2;
  for (let i = 0; i < 3; i++) {
    const seg = new THREE.Mesh(new THREE.ConeGeometry(1.5 - i * 0.4, segLen, 10),
      mat(i % 2 ? WHITE : ORANGE, { roughness: 0.7 }));
    seg.rotation.z = -Math.PI / 2;
    seg.position.x = segLen / 2 + i * segLen;
    sock.add(seg);
  }
  const wx = route.crosswind.x || 0, wz = route.crosswind.z || 0;
  const mag = Math.hypot(wx, wz);
  // Cone points along +x; rotate so it points downwind (or down the runway
  // when the air is still, so it reads as a takeoff-direction sock).
  const baseAngle = mag > 0.1 ? Math.atan2(-wz, wx) : Math.PI / 2;
  grp.rotation.y = baseAngle;
  scene.add(grp);
  return { group: grp, sock, baseAngle };
}

// Courier post beside the runway: cream walls, red pyramid roof, a dark door
// facing the deck and a SKY-DOCK sign over it, with mail crates stacked by.
function buildCourierPost(scene, runway) {
  const grp = new THREE.Group();
  // Beside the departure end, clear of the roll: the pilot passes it as the
  // wheels leave the deck, and the cover shot reads the SKY-DOCK sign.
  grp.position.set(runway.x - 13, runway.top, runway.z - 32);
  const walls = new THREE.Mesh(new THREE.BoxGeometry(9, 5.5, 7), mat(CREAM));
  walls.position.y = 2.75; grp.add(walls);
  const roof = new THREE.Mesh(new THREE.ConeGeometry(6.8, 3.4, 4), mat(RED));
  roof.position.y = 7.2; roof.rotation.y = Math.PI / 4; grp.add(roof);
  const door = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 3.6), mat(WOOD_DARK));
  door.position.set(4.55, 1.8, 0); door.rotation.y = Math.PI / 2; grp.add(door);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(7.5, 1.9),
    new THREE.MeshBasicMaterial({ map: signTexture('SKY-DOCK'), transparent: true }));
  sign.position.set(4.6, 4.6, 0); sign.rotation.y = Math.PI / 2; grp.add(sign);
  for (let i = 0; i < 3; i++) {
    const crate = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.4, 1.4), mat(WOOD));
    crate.position.set(5.6, 0.7, -3.5 + i * 2.2); crate.rotation.y = i * 0.4; grp.add(crate);
  }
  scene.add(grp);
  return grp;
}

export function buildSkyDockAirstrip(scene, route, world) {
  const rng = mulberry32(route.seed * 13 + 77);
  const start = startRunwayFor(route);
  const terminal = terminalRunwayFor(route);
  const airstrip = { start, terminal, socks: [], lights: [] };

  const startIsle = buildRunwayIsland(scene, start, 58, rng);
  world.islands.push({ x: start.x, z: start.z, r: 58, top: startIsle.top, airstrip: true });
  airstrip.lights.push(buildRunwayDeck(scene, start).lightMat);
  airstrip.socks.push(buildWindsock(scene, start, route));
  buildCourierPost(scene, start);
  world.waterfalls.push({ mesh: startIsle.fall, phase: rng() * 10 });

  if (terminal) {
    const termIsle = buildRunwayIsland(scene, terminal, 48, rng);
    world.islands.push({ x: terminal.x, z: terminal.z, r: 48, top: termIsle.top, airstrip: true });
    airstrip.lights.push(buildRunwayDeck(scene, terminal).lightMat);
    airstrip.socks.push(buildWindsock(scene, terminal, route));
    buildCourierPost(scene, terminal);
    world.waterfalls.push({ mesh: termIsle.fall, phase: rng() * 10 });
  }
  return airstrip;
}

export function animateAirstrip(airstrip, t) {
  if (!airstrip) return;
  for (const s of airstrip.socks) {
    s.group.rotation.y = s.baseAngle + Math.sin(t * 2.3) * 0.13;
    s.sock.rotation.x = Math.sin(t * 3.1) * 0.05;
  }
  for (const lm of airstrip.lights) {
    if (lm) lm.emissiveIntensity = 1.2 + Math.sin(t * 3) * 0.45;
  }
}
