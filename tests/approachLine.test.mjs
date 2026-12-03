// SOLVANE mail-line tests — the gold dotted guide from plane to drop pad.
// One job: prove the bead line runs straight from the plane to the pad and
// hides itself when there is no mail left, before any browser ever opens.
// Run: node --loader ./tests/loader.mjs --test tests/approachLine.test.mjs
import { register } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';

register('./loader.mjs', import.meta.url);

const { beadPositions, createApproachLine, updateApproachLine, MAIL_LINE_BEADS } =
  await import('../game/src/world/approachLine.js');
const THREE = await import('three');

test('beads sit evenly on the straight line from plane to pad', () => {
  const from = { x: 0, y: 50, z: 0 };
  const to = { x: 100, y: 40, z: -200 };
  const pts = beadPositions(from, to, 4);
  assert.equal(pts.length, 4);
  // First bead one fifth of the way, last bead four fifths: the line never
  // starts on the plane or ends on the pad, it guides between them.
  assert.deepEqual(pts[0], { x: 20, y: 48, z: -40 });
  assert.deepEqual(pts[3], { x: 80, y: 42, z: -160 });
  // Every bead lies on the segment: no drift off the line.
  for (const p of pts) {
    const t = (p.x - from.x) / (to.x - from.x);
    assert.ok(Math.abs(p.y - (from.y + (to.y - from.y) * t)) < 1e-9);
    assert.ok(Math.abs(p.z - (from.z + (to.z - from.z) * t)) < 1e-9);
  }
});

test('the line builds hidden and shows on the plane-to-pad run', () => {
  const scene = new THREE.Scene();
  const line = createApproachLine(scene);
  assert.equal(line.beads.length, MAIL_LINE_BEADS);
  assert.equal(line.group.visible, false);
  updateApproachLine(line, { x: 0, y: 50, z: 0 }, { x: 60, y: 45, z: -120 }, 1.2);
  assert.equal(line.group.visible, true);
  assert.ok(line.beads.every((b) => b.visible));
  // First bead sits nearest the plane, last nearest the pad.
  assert.ok(line.beads[0].position.x < line.beads[MAIL_LINE_BEADS - 1].position.x);
});

test('the line hides itself when there is no pad to fly to', () => {
  const scene = new THREE.Scene();
  const line = createApproachLine(scene);
  updateApproachLine(line, { x: 0, y: 50, z: 0 }, { x: 60, y: 45, z: -120 }, 1.2);
  assert.equal(line.group.visible, true);
  updateApproachLine(line, { x: 0, y: 50, z: 0 }, null, 1.2);
  assert.equal(line.group.visible, false);
});
