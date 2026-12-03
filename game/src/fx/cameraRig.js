// SOLVANE camera rig — soft-spring chase camera with dynamic FOV and shake.
// One job: the camera never fights the pilot. It trails the plane on a spring, looks
// ahead of the nose, widens its field of view with speed, and trembles only when
// the plane itself is in trouble.
import * as THREE from 'three';
import { forwardOf } from '../physics/flightModel.js';

export function createCameraRig(camera) {
  const rig = {
    camera,
    pos: new THREE.Vector3(0, 156, 78),
    look: new THREE.Vector3(0, 148, 0),
    shakeAmp: 0,
    fov: 62,
  };
  return rig;
}

export function updateChaseCamera(rig, plane, dt, opts = {}) {
  const dist = opts.distance || 13.5;
  const height = opts.height || 3.2;
  const f = forwardOf(plane);
  // Desired spot: behind and above the plane, banking a touch with it.
  const desired = new THREE.Vector3(
    plane.x - f.x * dist + Math.cos(plane.yaw) * plane.roll * 1.4,
    plane.y - f.y * dist + height,
    plane.z - f.z * dist - Math.sin(plane.yaw) * plane.roll * 1.4,
  );
  // Spring toward it — critically damped feel, no overshoot, no lag at speed.
  const k = 1 - Math.exp(-7.5 * dt);
  rig.pos.lerp(desired, k);
  const lookTarget = new THREE.Vector3(
    plane.x + f.x * 26, plane.y + f.y * 26 + 1, plane.z + f.z * 26);
  rig.look.lerp(lookTarget, 1 - Math.exp(-10 * dt));
  // Shake: stall tremble + impact jolt, decaying on its own.
  rig.shakeAmp = Math.max(0, rig.shakeAmp - dt * 1.8);
  const shake = Math.max(plane.shake * 0.5, rig.shakeAmp);
  const sx = (Math.random() - 0.5) * shake * 0.7;
  const sy = (Math.random() - 0.5) * shake * 0.7;
  rig.camera.position.set(rig.pos.x + sx, rig.pos.y + sy, rig.pos.z);
  rig.camera.lookAt(rig.look.x + sx, rig.look.y + sy, rig.look.z);
  // FOV breathes with speed: 62 cruising, up to 74 flat-out.
  const targetFov = 62 + Math.max(0, (plane.speed - 55) / 55) * 12;
  rig.fov += (targetFov - rig.fov) * Math.min(1, 3 * dt);
  if (Math.abs(rig.camera.fov - rig.fov) > 0.05) {
    rig.camera.fov = rig.fov;
    rig.camera.updateProjectionMatrix();
  }
}

export function updateFlyoverCamera(rig, t, route, plane) {
  // Title screen: a slow cinematic orbit that keeps the plane in frame.
  const a = t * 0.12;
  const px = plane ? plane.x : 0, py = plane ? plane.y : 148, pz = plane ? plane.z : -100;
  rig.camera.position.set(px + Math.sin(a) * 34, py + 16 + Math.sin(t * 0.3) * 3, pz + 30 + Math.cos(a) * 10);
  rig.camera.lookAt(px, py - 2, pz - 30);
  if (Math.abs(rig.camera.fov - 60) > 0.05) {
    rig.camera.fov = 60; rig.camera.updateProjectionMatrix();
  }
}

export function addShake(rig, amount) {
  rig.shakeAmp = Math.min(1.2, rig.shakeAmp + amount);
}
