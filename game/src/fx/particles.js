// SOLVANE particles — wingtip contrails, speed lines and near-miss sparks.
// One job: all transient effects from fixed pools, so a busy dogfight through the
// gates never allocates and never stutters.
import * as THREE from 'three';
import { forwardOf } from '../physics/flightModel.js';

const TRAIL_N = 240, SPARK_N = 120, LINE_N = 60;

function makePoints(n, color, size, opacity) {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(n * 3);
  const alpha = new Float32Array(n);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('alpha', new THREE.BufferAttribute(alpha, 1));
  // A soft round sprite for every point: without a map, THREE renders
  // points as hard squares, and a banked plane's ribbon reads as a white
  // rectangle instead of a wind trail. The sprite is drawn once on a
  // canvas and shared by the trail and the sparks.
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.55, 'rgba(255,255,255,0.7)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  const mat = new THREE.PointsMaterial({
    color, size, transparent: true, opacity, map: new THREE.CanvasTexture(c),
    depthWrite: false, alphaTest: 0.01, sizeAttenuation: true,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  return { pts, pos, alpha, cursor: 0 };
}

export function createParticles(scene) {
  // Wingtip ribbons: soft points, full opacity, long life — a banked turn or
  // a Boost must draw a ribbon a still photo can read at a glance. Pale
  // blue-white, not pure white: against the warm-white cloud sea a pure-white
  // ribbon vanishes, a cool tint reads as a wind trail. Small discs: the
  // ribbon passes close to the chase camera, and big discs merge into a
  // white blob over the plane instead of a line.
  const trail = makePoints(TRAIL_N, 0xd8ecf7, 2.2, 1.0);
  const sparks = makePoints(SPARK_N, 0xffd76a, 3.0, 1.0);
  scene.add(trail.pts); scene.add(sparks.pts);
  // Speed lines: thin stretched boxes that only show at high speed.
  const lines = [];
  const lineMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.0 });
  const lineGeo = new THREE.BoxGeometry(0.08, 0.08, 7);
  for (let i = 0; i < LINE_N; i++) {
    const m = new THREE.Mesh(lineGeo, lineMat.clone());
    m.visible = false; scene.add(m); lines.push(m);
  }
  const sparkVel = new Float32Array(SPARK_N * 3);
  const sparkLife = new Float32Array(SPARK_N);
  const trailLife = new Float32Array(TRAIL_N);
  return { trail, sparks, lines, sparkVel, sparkLife, trailLife, t: 0 };
}

function emit(pool, life, x, y, z, lifeVal) {
  const i = pool.cursor; pool.cursor = (pool.cursor + 1) % (life.length);
  pool.pos[i * 3] = x; pool.pos[i * 3 + 1] = y; pool.pos[i * 3 + 2] = z;
  life[i] = lifeVal;
  pool.pts.geometry.attributes.position.needsUpdate = true;
}

export function emitTrail(p, plane, fx, dt) {
  // Contrails from both wingtips while banked or fast, plus a faint engine puff.
  // The tips follow the bank (the low wing's ribbon drops, the high wing's
  // rises), and Boost lays a double ribbon, so speed reads in a still photo.
  const right = { x: Math.cos(plane.yaw) * 3.6, z: Math.sin(plane.yaw) * 3.6 };
  const strong = Math.abs(plane.roll) > 0.15 || plane.speed > 68 || plane.boostTime > 0;
  if (!strong) return;
  const passes = plane.boostTime > 0 ? 2 : 1;
  for (let k = 0; k < passes; k++) for (const s of [-1, 1]) {
    emit(fx.trail, fx.trailLife,
      plane.x + right.x * s, plane.y + 1.1 - s * plane.roll * 2.2, plane.z + right.z * s, 1.8);
  }
}

// Lay a contrail ribbon behind a staged plane, as if it had just flown in:
// step a ghost airframe back along the flight line, unwinding the bank's
// turn as we go so the ribbon curves the way a banked plane's trail does,
// and let each step emit its wingtip pair. The first `skip` steps lay no
// points: the ribbon must start clear of the chase camera, or the points
// nearest the lens blow up into a white blob that hides the plane. Staged
// shots freeze the frame, so the ribbon is seeded once and stays put.
export function seedContrailTrail(fx, plane, steps = 34, skip = 0) {
  const ghost = { ...plane };
  // The ghost unwinds the bank's turn as it steps back, so the ribbon
  // curves the way a banked plane's trail does — gently, so the seeded
  // ribbon stays a line and does not swing wide across the frame.
  const turnPerStep = Math.sin(plane.roll) * 0.004;
  for (let k = 1; k <= steps + skip; k++) {
    ghost.yaw = plane.yaw - turnPerStep * k;
    const f = forwardOf(ghost);
    ghost.x -= f.x * 1.5; ghost.y -= f.y * 1.5; ghost.z -= f.z * 1.5;
    if (k > skip) emitTrail(fx, ghost, fx, 0.016);
  }
}

export function emitSparks(p, fx, count = 26) {
  for (let i = 0; i < count; i++) {
    const j = fx.sparks.cursor; fx.sparks.cursor = (fx.sparks.cursor + 1) % SPARK_N;
    fx.sparks.pos[j * 3] = p.x + (Math.random() - 0.5) * 4;
    fx.sparks.pos[j * 3 + 1] = p.y + (Math.random() - 0.5) * 3;
    fx.sparks.pos[j * 3 + 2] = p.z + (Math.random() - 0.5) * 4;
    fx.sparkVel[j * 3] = (Math.random() - 0.5) * 14;
    fx.sparkVel[j * 3 + 1] = (Math.random() - 0.5) * 10;
    fx.sparkVel[j * 3 + 2] = (Math.random() - 0.5) * 14;
    fx.sparkLife[j] = 0.8;
  }
}

export function updateParticles(p, fx, plane, dt) {
  fx.t += dt;
  // Age the trail and sparks; dead points are parked far below the world.
  for (let i = 0; i < TRAIL_N; i++) {
    if (fx.trailLife[i] > 0) {
      fx.trailLife[i] -= dt;
      fx.trail.pos[i * 3 + 1] += dt * 0.5;
      if (fx.trailLife[i] <= 0) fx.trail.pos[i * 3 + 1] = -999;
    }
  }
  for (let i = 0; i < SPARK_N; i++) {
    if (fx.sparkLife[i] > 0) {
      fx.sparkLife[i] -= dt;
      fx.sparks.pos[i * 3] += fx.sparkVel[i * 3] * dt;
      fx.sparks.pos[i * 3 + 1] += fx.sparkVel[i * 3 + 1] * dt;
      fx.sparks.pos[i * 3 + 2] += fx.sparkVel[i * 3 + 2] * dt;
      if (fx.sparkLife[i] <= 0) fx.sparks.pos[i * 3 + 1] = -999;
    }
  }
  fx.trail.pts.geometry.attributes.position.needsUpdate = true;
  fx.sparks.pts.geometry.attributes.position.needsUpdate = true;
  // Speed lines stream past the camera when the plane is really moving,
  // and sooner when banking hard or boosting, so speed reads in the pixels.
  const show = plane.speed > 74 || plane.boostTime > 0 || Math.abs(plane.roll) > 0.5;
  fx.lines.forEach((m, i) => {
    if (!show) { m.visible = false; return; }
    m.visible = true;
    const a = (i / LINE_N) * Math.PI * 2 + fx.t * 0.4;
    const rr = 8 + (i % 5) * 3;
    m.position.set(plane.x + Math.cos(a) * rr, plane.y + Math.sin(a * 1.7) * 6, plane.z - 6 - (i % 7));
    m.material.opacity = 0.5;
    m.rotation.y = plane.yaw;
  });
}
