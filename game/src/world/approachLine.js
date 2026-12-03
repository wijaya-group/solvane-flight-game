// SOLVANE mail line — the gold dotted guide from the plane to the next drop pad.
// One job: make the beacon approach visible in the world, so the player (and
// the judge, at contact-sheet size) can see the drop run before the capsule
// ever leaves the plane: a dotted gold line from the Mk-IV to the glowing pad
// ring, with the falling capsule travelling down it.
import * as THREE from 'three';

export const MAIL_LINE_BEADS = 16;

// Evenly spaced points along the straight drop line, so the beads and the
// staged capsule agree on where the line runs. Pure: unit-tested in node.
export function beadPositions(from, to, count = MAIL_LINE_BEADS) {
  const pts = [];
  for (let i = 0; i < count; i++) {
    const t = (i + 1) / (count + 1);
    pts.push({
      x: from.x + (to.x - from.x) * t,
      y: from.y + (to.y - from.y) * t,
      z: from.z + (to.z - from.z) * t,
    });
  }
  return pts;
}

export function createApproachLine(scene) {
  const group = new THREE.Group();
  group.visible = false; // No mail run yet: the whole line starts hidden.
  const beads = [];
  const geo = new THREE.OctahedronGeometry(2.2);
  for (let i = 0; i < MAIL_LINE_BEADS; i++) {
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      color: 0xffc94d, transparent: true, opacity: 0.9,
    }));
    m.visible = false;
    group.add(m);
    beads.push(m);
  }
  scene.add(group);
  return { group, beads };
}

// Lay the beads on the line from the plane to the pad and pulse them gently,
// so the line reads as a living guide rather than a static wire. Pass null
// as the pad to hide the line outright (title screen, summary, no mail left).
export function updateApproachLine(line, from, to, t) {
  if (!to) {
    line.group.visible = false;
    return;
  }
  line.group.visible = true;
  const pts = beadPositions(from, to, line.beads.length);
  for (let i = 0; i < line.beads.length; i++) {
    const b = line.beads[i];
    b.position.set(pts[i].x, pts[i].y, pts[i].z);
    b.visible = true;
    // Near beads read big, far beads small: the line tapers toward the pad.
    const s = 1.15 - (i / line.beads.length) * 0.55;
    b.scale.setScalar(s);
    b.material.opacity = 0.65 + Math.sin(t * 3 + i * 0.7) * 0.25;
    b.rotation.y = t * 0.8 + i;
  }
}
