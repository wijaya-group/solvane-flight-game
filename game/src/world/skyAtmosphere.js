// SOLVANE sky atmosphere — gradient dome, sun, the cloud sea below the isles and
// pooled fly-through clouds. One job: the sky and the sea of cloud the whole game
// hangs over, per route palette, with nothing allocated per frame.
import * as THREE from 'three';
import { mulberry32 } from '../core/config.js';

export function createSky(scene, palette) {
  // Gradient dome: vertex-coloured sphere, turquoise overhead warming to gold at
  // the horizon, so the sky and the terrain read as one bright style.
  const geo = new THREE.SphereGeometry(2400, 24, 16);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const top = new THREE.Color(palette.skyTop);
  const mid = new THREE.Color(palette.skyMid);
  const hor = new THREE.Color(palette.horizon);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / 2400;
    if (y > 0.18) c.copy(mid).lerp(top, Math.min(1, (y - 0.18) / 0.55));
    else c.copy(hor).lerp(mid, Math.max(0, (y + 0.08) / 0.26));
    colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const dome = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false }));
  scene.add(dome);

  // Sun disc + halo, low on the horizon so the whole scene gets a warm key light.
  const sun = new THREE.Mesh(new THREE.CircleGeometry(130, 24),
    new THREE.MeshBasicMaterial({ color: palette.sun, fog: false }));
  sun.position.set(-900, 260, -2100); sun.lookAt(0, 0, 0); scene.add(sun);
  const halo = new THREE.Mesh(new THREE.CircleGeometry(240, 24),
    new THREE.MeshBasicMaterial({ color: palette.sun, transparent: true, opacity: 0.22, fog: false }));
  halo.position.copy(sun.position).multiplyScalar(0.999); halo.lookAt(0, 0, 0); scene.add(halo);

  scene.fog = new THREE.Fog(new THREE.Color(palette.fog), 260, 1500);
  return { dome, sun, halo };
}

export function createCloudSea(scene, palette, seed) {
  const rng = mulberry32(seed * 7 + 3);
  const group = new THREE.Group();
  // A soft continuous base so the sea reads as a sea, not scattered blobs.
  const base = new THREE.Mesh(new THREE.CircleGeometry(1700, 40),
    new THREE.MeshBasicMaterial({ color: 0xfff3df, transparent: true, opacity: 0.95 }));
  base.rotation.x = -Math.PI / 2; base.position.set(0, -7, -320);
  group.add(base);
  const puffMat = new THREE.MeshStandardMaterial({ color: 0xfffaf0, roughness: 1, transparent: true, opacity: 0.96, emissive: 0xfff2dd, emissiveIntensity: 0.55 });
  // The sea itself: hundreds of soft puffs in a wide disc, clouds BELOW the isles.
  for (let i = 0; i < 300; i++) {
    const a = rng() * Math.PI * 2;
    const r = 60 + Math.pow(rng(), 0.6) * 1150;
    const puff = new THREE.Mesh(new THREE.SphereGeometry(18 + rng() * 30, 8, 6), puffMat);
    puff.position.set(Math.cos(a) * r, -6 + rng() * 10, Math.sin(a) * r - 320);
    puff.scale.y = 0.45;
    group.add(puff);
  }
  scene.add(group);
  return group;
}

// Fly-through clouds: a fixed pool that recycles around the plane, never allocated.
export function createCloudPool(scene, palette, count = 42) {
  const rng = mulberry32(99);
  const clouds = [];
  const mat = new THREE.MeshStandardMaterial({ color: 0xfffaf0, roughness: 1, transparent: true, opacity: 0.92, emissive: 0xfff2dd, emissiveIntensity: 0.45 });
  for (let i = 0; i < count; i++) {
    const grp = new THREE.Group();
    const puffs = 3 + Math.floor(rng() * 3);
    for (let p = 0; p < puffs; p++) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(5 + rng() * 7, 8, 6), mat);
      s.position.set((rng() - 0.5) * 16, (rng() - 0.5) * 4, (rng() - 0.5) * 10);
      s.scale.y = 0.55; grp.add(s);
    }
    grp.position.set((rng() - 0.5) * 900, 40 + rng() * 220, -rng() * 900 + 150);
    scene.add(grp);
    clouds.push(grp);
  }
  return clouds;
}

export function recycleClouds(clouds, plane, t) {
  for (const c of clouds) {
    // Keep the pool wrapped around the plane: drift past, reappear ahead.
    const dx = c.position.x - plane.x, dz = c.position.z - plane.z;
    if (dz > 160) c.position.z -= 950;
    if (dz < -850) c.position.z += 950;
    if (dx > 480) c.position.x -= 950;
    if (dx < -480) c.position.x += 950;
    c.position.x += Math.sin(t * 0.2 + c.position.z) * 0.01;
  }
}
