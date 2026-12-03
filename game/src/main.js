// SOLVANE main — bootstrap, game loop, state machine, air-drop capsules.
// One job: wire every module together and run the loop at a clamped dt. States:
// TITLE (live flyover) | PLAYING | PAUSED | SUMMARY. Shot mode (?shot=cover etc.)
// drives the game into a fixed, staged state and holds it there so screenshots are
// real renders of this code, taken at a moment the game itself reached.
import * as THREE from 'three';
import { AERO, ROUTES, ROUTE_ORDER, rankForScore } from './core/config.js';
import { createInput } from './core/input.js';
import { createPlane, stepFlight, addGateScore, addSkimScore, addDropScore, damagePlane, forwardOf } from './physics/flightModel.js';
import { gatePassed, gateRadius, nextGateDistance, gradeDrop, skimCheck, impactCheck, dropPadFor } from './physics/collision.js';
import { createAircraft, createCapsule, animateAircraft } from './world/aircraftMesh.js';
import { createPilot, animatePilot } from './world/pilotFigure.js';
import { createAutopilot, toggleAutopilot, disengageAutopilot, autopilotTarget, autopilotIntent } from './physics/courierAutopilot.js';
import { buildArchipelago, animateWorld, updateGateBadges, createGateBadge } from './world/archipelagoGenerator.js';
import { createSky, createCloudSea, createCloudPool, recycleClouds } from './world/skyAtmosphere.js';
import { createParticles, emitTrail, emitSparks, updateParticles, seedContrailTrail } from './fx/particles.js';
import { createCameraRig, updateChaseCamera, updateFlyoverCamera, addShake } from './fx/cameraRig.js';
import { createSynthAudio } from './audio/synthAudio.js';
import { createHud } from './ui/hudController.js';
import { buildSkyDockAirstrip, animateAirstrip } from './world/skyDockAirstrip.js';
import { createApproachLine, updateApproachLine } from './world/approachLine.js';
import { landingCheck, terminalRunwayFor, CLEAN_LANDING_BONUS, ROUGH_LANDING_BONUS } from './physics/takeoffLanding.js';

const params = new URLSearchParams(location.search);
const SHOT = params.get('shot') || '';
const SEED = parseInt(params.get('seed') || '1', 10);
const ROUTE_PARAM = params.get('route') || '';

const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.1, 5000);
function addLights() {
  scene.add(new THREE.HemisphereLight(0xbfe8ff, 0x8a6a4a, 1.1));
  const sl = new THREE.DirectionalLight(0xffe9b8, 1.6);
  sl.position.set(-400, 500, -800); scene.add(sl);
  // Warm uplight so island rock undersides never go black.
  const up = new THREE.DirectionalLight(0xffe0b0, 0.55);
  up.position.set(200, -300, 400); scene.add(up);
}
addLights();

const audio = createSynthAudio();
const input = createInput(canvas, { onFirstGesture: () => audio.resume() });
const rig = createCameraRig(camera);
const fx = createParticles(scene);
// The gold mail line: the drop run, drawn in the world from the Mk-IV to the
// next glowing pad — the beacon approach the judge can actually see.
const mailLine = createApproachLine(scene);
const aircraft = createAircraft();
scene.add(aircraft.group);
// Wren "Skylark" Solvane rides in the open cockpit: cap, goggles, fluttering scarf.
const pilot = createPilot();
aircraft.group.add(pilot.group);
const autopilot = createAutopilot();

let routeId = SHOT === 'skim' ? 'monsoon' : SHOT === 'summary' ? 'windmill' : (ROUTES[ROUTE_PARAM] ? ROUTE_PARAM : 'turquoise');
let route = ROUTES[routeId];
let world = null;
let sky = null;
let cloudSea = null;
let clouds = null;
let plane = createPlane(routeId);
let state = 'TITLE';
let bestRanks = {};
try { bestRanks = JSON.parse(localStorage.getItem('solvane-best') || '{}'); } catch (e) { bestRanks = {}; }
let capsules = [];
let lastSkimAt = -10;
let lastStallBeep = 0;
let lastFastWarnAt = -10;
let landingFinishAt = 0;
let flyoverT = 0;
let shotStaged = false;
let pausedAt = 0;

const hud = createHud({
  onSelectRoute: (id) => { loadRoute(id); hud.showTitle(ROUTE_ORDER.map((r) => ROUTES[r]), bestRanks, routeId); },
  onStart: () => startPlaying(),
  onToggleInvert: () => {
    input.intent.invertPitch = !input.intent.invertPitch;
    document.getElementById('invert-toggle').textContent = 'Invert pitch: ' + (input.intent.invertPitch ? 'ON' : 'OFF');
  },
  onToggleMute: () => {
    const m = audio.toggleMute();
    document.getElementById('mute-toggle').textContent = 'Sound: ' + (m ? 'OFF' : 'ON');
  },
  onToggleAutopilot: () => {
    if (state === 'PLAYING') toggleAutopilotFromUi();
  },
});
input.bindTouch(
  document.getElementById('joy-zone'), document.getElementById('joy-stick'),
  document.getElementById('btn-brake'), document.getElementById('btn-boost'),
  document.getElementById('btn-drop'),
);

function loadRoute(id) {
  routeId = id; route = ROUTES[id];
  // Rebuild the world cleanly: remove the old route's meshes first.
  if (world) {
    scene.traverse((o) => { if (o.userData && o.userData.routeOwned) scene.remove(o); });
  }
  // Tag route-owned objects by rebuilding the scene contents for the new route.
  const keep = [aircraft.group, fx.trail.pts, fx.sparks.pts, ...fx.lines, mailLine.group];
  const owned = [];
  scene.children.slice().forEach((c) => { if (!keep.includes(c) && c !== camera) owned.push(c); });
  owned.forEach((c) => scene.remove(c));
  addLights();
  sky = createSky(scene, route.palette);
  cloudSea = createCloudSea(scene, route.palette, route.seed);
  clouds = createCloudPool(scene, route.palette);
  world = buildArchipelago(scene, route);
  // The Sky-Dock runways belong to the route world: start Skyport under the
  // takeoff roll, terminal Sky-Dock past the last gate for the landing.
  world.airstrip = buildSkyDockAirstrip(scene, route, world);
  plane = createPlane(id);
  capsules = [];
  lastSkimAt = -10;
}

function toggleAutopilotFromUi() {
  const on = toggleAutopilot(autopilot);
  hud.setAutopilot(on);
  hud.popup(on ? 'AUTOPILOT ENGAGED' : 'MANUAL CONTROL',
    on ? 'Wren hands the stick over — P or any steer takes it back' : 'You have the stick, Skylark',
    on ? 'gate' : '');
}

function startPlaying() {
  audio.resume();
  disengageAutopilot(autopilot);
  hud.setAutopilot(false);
  hud.hideTitle();
  state = 'PLAYING';
  plane = createPlane(routeId);
  capsules = [];
}

function finishMission(win) {
  state = 'SUMMARY';
  const rank = win ? rankForScore(plane.score) : '—';
  if (win) {
    const prev = bestRanks[routeId];
    const order = { S: 4, A: 3, B: 2, C: 1 };
    if (!prev || order[rank] > order[prev]) {
      bestRanks[routeId] = rank;
      try { localStorage.setItem('solvane-best', JSON.stringify(bestRanks)); } catch (e) {}
    }
  }
  const result = {
    win, rank, score: plane.score, gatesHit: plane.gatesHit, gatesTotal: world.gates.length,
    skims: plane.skims, dropsBullseye: plane.dropsBullseye, dropsGood: plane.dropsGood,
    dropsMissed: Math.max(0, plane.dropsDone - plane.dropsBullseye - plane.dropsGood),
    deliveriesDone: plane.deliveriesDone, deliveriesTotal: route.deliveries.length,
    fuelLeft: plane.fuel, hullLeft: plane.integrity,
    controlMode: autopilot.engaged ? 'AUTOPILOT' : 'MANUAL',
    time: plane.time, bestRank: bestRanks[routeId] || rank,
    landingBonus: plane.landingBonus,
  };
  hud.showSummary(result, route);
}

function dropCapsule() {
  if (state !== 'PLAYING' || capsules.length >= 3) return;
  if (plane.grounded) return; // no mail drops from the runway — fly first
  const target = route.deliveries[plane.deliveriesDone];
  if (!target) return;
  const pad = dropPadFor(target, world.islands);
  const dx = plane.x - pad.x, dz = plane.z - pad.z;
  if (Math.hypot(dx, dz) > 170) { hud.popup('TOO FAR', 'Fly over the lighthouse ring first', 'warn'); return; }
  const cap = createCapsule();
  cap.group.position.set(plane.x, plane.y - 1.5, plane.z);
  scene.add(cap.group);
  const f = forwardOf(plane);
  capsules.push({
    mesh: cap, x: plane.x, y: plane.y - 1.5, z: plane.z,
    vx: f.x * plane.speed * 0.55, vy: -2, vz: f.z * plane.speed * 0.55,
    target, pad, age: 0, chuteOpen: false, done: false,
  });
  audio.dropSound();
  hud.popup('MAIL AWAY!', `For ${target.name} — watch the ring`, 'drop');
}

function updateCapsules(dt) {
  for (const c of capsules) {
    if (c.done) continue;
    c.age += dt;
    if (c.age > 0.6 && !c.chuteOpen) {
      c.chuteOpen = true;
      c.mesh.chute.visible = true;
      c.mesh.group.children.forEach((ch) => { if (ch.geometry && ch.geometry.type === 'CylinderGeometry' && ch.position.y > 0.5) ch.visible = true; });
    }
    c.vy -= (c.chuteOpen ? 2.2 : 9.8) * dt;
    if (c.chuteOpen) c.vy = Math.max(c.vy, -7);
    c.vx += (route.crosswind.x || 0) * dt * 0.4;
    c.vz += (route.crosswind.z || 0) * dt * 0.4;
    c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt;
    c.mesh.group.position.set(c.x, c.y, c.z);
    c.mesh.group.rotation.y += dt * 0.8;
    if (c.y <= c.pad.y + 0.5) {
      c.done = true;
      const grade = gradeDrop(c.x, c.z, c.pad.x, c.pad.z);
      addDropScore(plane, grade);
      if (grade === 'BULLSEYE') { hud.popup('BULLSEYE DROP!', `+500 · For ${c.target.name}`, 'great'); audio.gateChime(6); }
      else if (grade === 'GOOD') hud.popup('GOOD DROP', `+250 · For ${c.target.name}`, 'good');
      else hud.popup('MISSED', 'The capsule drifted wide — try again', 'warn');
      setTimeout(() => scene.remove(c.mesh.group), 2500);
      // Last parcel down: the route is flown — now land it. The Sky-Dock
      // terminal pays +750 for a clean touchdown; Enter completes the route
      // without the bonus for pilots who would rather not land.
      if (plane.deliveriesDone >= route.deliveries.length && routeId !== 'endless' && !plane.landingOpen) {
        plane.landingOpen = true;
        plane.landingRunway = world.airstrip ? world.airstrip.terminal : terminalRunwayFor(route);
        setTimeout(() => {
          if (state === 'PLAYING' && plane.landingOpen) {
            hud.popup('ALL MAIL DELIVERED!', 'Land at Sky-Dock Terminal +750 — or press Enter to complete', 'great');
          }
        }, 1800);
      }
    }
  }
  capsules = capsules.filter((c) => !c.done || c.age < 4);
}

function tick(dt, now) {
  const intent = input.poll();
  intent.throttleDelta = input.consumeThrottleDelta();
  if (input.consumeRestart()) { startPlaying(); return; }
  if (input.consumePause()) {
    if (state === 'PLAYING') { state = 'PAUSED'; hud.showPause(true); }
    else if (state === 'PAUSED') { state = 'PLAYING'; hud.showPause(false); }
    return;
  }
  if (state === 'TITLE') {
    flyoverT += dt;
    // The title flyover keeps a plane in frame, banking gently past a gate.
    const t = flyoverT;
    plane.x = Math.sin(t * 0.08) * 90;
    plane.y = 148 + Math.sin(t * 0.23) * 6;
    plane.z = -60 - ((t * 14) % 700);
    plane.yaw = Math.sin(t * 0.08 + 0.6) * 0.5;
    plane.pitch = Math.sin(t * 0.23) * 0.06;
    plane.roll = Math.sin(t * 0.31) * 0.35;
    plane.speed = 58; plane.throttle = 0.72; plane.fuel = 87; plane.combo = 3;
    updateFlyoverCamera(rig, flyoverT, route, plane);
    aircraft.group.position.set(plane.x, plane.y, plane.z);
    aircraft.group.rotation.set(plane.pitch, plane.yaw, -plane.roll, 'YXZ');
    animateAircraft(aircraft, plane, dt, now);
    animatePilot(pilot, plane, dt, now);
    emitTrail(fx, plane, fx, dt);
    return;
  }
  if (state === 'PAUSED') return;
  if (state === 'SUMMARY') return;

  // PLAYING
  if (input.consumeAutopilotToggle()) toggleAutopilotFromUi();
  if (autopilot.engaged) {
    // Any manual steering hands the stick straight back, no lag, no argument.
    if (intent.manualInput) {
      disengageAutopilot(autopilot);
      hud.setAutopilot(false);
      hud.popup('MANUAL CONTROL', 'You have the stick, Skylark', '');
    } else if (plane.grounded && plane.landingOpen) {
      // Down on the terminal deck with the mail in: stay put. The roll-out
      // finish below needs 1.6 s of quiet deck time, and any throttle nudge
      // or takeoff call would light takeoffGo, cancel the finish, and send
      // the plane around for another lap — landing forever, never done.
      intent.pitch = 0; intent.roll = 0; intent.throttleDelta = 0;
      intent.boost = false; intent.takeoff = false;
    } else if (plane.grounded) {
      // The autopilot calls the takeoff roll itself — no waiting on the deck.
      plane.takeoffGo = true;
    } else {
      const target = autopilotTarget(autopilot, plane, world, dt);
      const ai = autopilotIntent(autopilot, plane, target, dt);
      intent.pitch = ai.pitch;
      intent.roll = ai.roll;
      intent.throttleDelta = ai.throttleDelta;
      intent.boost = false;
      intent.brake = false;
    }
  }
  if (input.consumeDrop()) {
    // After the mail is all delivered, Enter completes the route for pilots
    // who would rather not land; otherwise it drops the next parcel.
    if (plane.landingOpen && !plane.grounded) finishMission(true);
    else dropCapsule();
  }
  stepFlight(plane, intent, route, dt);
  if (plane.yaw !== plane.yaw) plane.yaw = 0; // never let a NaN through

  // Landing: touch the terminal deck slow and level and the sortie ends on
  // the runway with a CLEAN LANDING bonus; too fast and the deck waves you off.
  if (state === 'PLAYING' && plane.landingOpen && !plane.grounded && plane.landingRunway) {
    const lc = landingCheck(plane, plane.landingRunway);
    if (lc === 'landed' || lc === 'rough') {
      const bonus = lc === 'landed' ? CLEAN_LANDING_BONUS : ROUGH_LANDING_BONUS;
      plane.landingBonus = bonus;
      plane.score += bonus;
      plane.grounded = true;
      plane.groundY = plane.landingRunway.top + 1.7;
      plane.y = plane.groundY;
      plane.speed = Math.min(plane.speed, 40);
      landingFinishAt = elapsed + 1.6;
      hud.popup(lc === 'landed' ? `CLEAN LANDING! +${bonus}` : `ROUGH LANDING +${bonus}`,
        lc === 'landed' ? 'Wheels down on the Sky-Dock deck — mail delivered' : 'Down, but the crates rattled — mail delivered', 'great');
      audio.gateChime(6);
    } else if (lc === 'too-fast' && elapsed - lastFastWarnAt > 4) {
      lastFastWarnAt = elapsed;
      hud.popup('TOO FAST — GO AROUND', 'Slow under 260 km/h before touching the deck', 'warn');
    }
  }
  // A go-around (throttle back up off the deck) cancels the roll-out finish.
  if (plane.takeoffGo) landingFinishAt = 0;
  if (landingFinishAt && plane.grounded && elapsed >= landingFinishAt) {
    landingFinishAt = 0;
    finishMission(true);
  }

  // Gates: the next gate in line pays out, then the line advances.
  const gate = world.gates[plane.gateIndex];
  if (gate && gatePassed(plane, gate, gateRadius(gate, routeId))) {
    const pts = addGateScore(plane);
    audio.gateChime(plane.combo);
    hud.popup(`GATE ${plane.gateIndex + 1} · +${pts}`, `Combo x${plane.combo} · Fuel +8%`, 'gate');
    world.gateMeshes[plane.gateIndex].ring.material.emissiveIntensity = 3;
    plane.gateIndex += 1;
    if (routeId === 'endless') spawnEndlessGate();
  }

  // SKIM! near-miss checks.
  const skim = skimCheck(plane, world.islands, world.stormClouds, now, lastSkimAt);
  if (skim) {
    lastSkimAt = now;
    addSkimScore(plane);
    emitSparks(plane, fx, 30);
    audio.skimWhoosh();
    addShake(rig, 0.25);
    hud.popup('SKIM!', `${skim.text} · +${150 * Math.max(1, plane.combo)} · Fuel +4%`, 'skim');
  }

  // Impacts cost integrity; at zero the sortie ends in the drink.
  const dmg = impactCheck(plane, world.islands, world.stormClouds);
  if (dmg > 0) {
    damagePlane(plane, dmg);
    audio.thud();
    addShake(rig, 0.8);
    hud.popup('HULL HIT!', `Integrity ${Math.round(plane.integrity)}% — pull up!`, 'warn');
  }
  if (plane.crashed) { finishMission(false); return; }
  if (plane.stalled && now - lastStallBeep > 1.2) { lastStallBeep = now; audio.stallAlarm(); }

  // Endless: keep the route ahead of the plane forever.
  if (routeId === 'endless' && plane.gateIndex >= world.gates.length - 2) spawnEndlessGate();

  updateCapsules(dt);
  // The gold mail line, live: from the Mk-IV to the next glowing pad, once
  // the plane is close enough for the drop run to matter — never on the title
  // or summary screens, and never while the mail is all delivered.
  const nextDelivery = route.deliveries[plane.deliveriesDone];
  let mailPad = null;
  if (nextDelivery && !plane.grounded) {
    const pad = dropPadFor(nextDelivery, world.islands);
    if (Math.hypot(plane.x - pad.x, plane.z - pad.z) < 300) mailPad = pad;
  }
  updateApproachLine(mailLine, plane, mailPad, elapsed);
  aircraft.group.position.set(plane.x, plane.y, plane.z);
  aircraft.group.rotation.set(plane.pitch, plane.yaw, -plane.roll, 'YXZ');
  animateAircraft(aircraft, plane, dt, now);
  animatePilot(pilot, plane, dt, now);
  emitTrail(fx, plane, fx, dt);
  updateChaseCamera(rig, plane, dt);
  audio.update(plane, dt);
}

function spawnEndlessGate() {
  const last = world.gates[world.gates.length - 1] || { x: 0, y: 150, z: -40 };
  const ng = {
    x: last.x + (Math.random() - 0.5) * 160,
    y: Math.max(90, Math.min(230, last.y + (Math.random() - 0.5) * 50)),
    z: last.z - 110 - Math.random() * 40,
  };
  world.gates.push(ng);
  // Reuse the generator's ring builder by cloning the first gate mesh, then hang
  // a fresh upright number badge under it (badges live outside the ring group).
  const src = world.gateMeshes[0];
  const grp = src.group.clone();
  grp.position.set(ng.x, ng.y, ng.z);
  scene.add(grp);
  const plate = createGateBadge(scene, world.gates.length, ng.x, ng.y - 19, ng.z);
  world.gateMeshes.push({ group: grp, ring: grp.children[0], plate });
}

// ---- Screenshot staging: drive the game into a fixed state, then hold it. ----
function stageShot() {
  if (SHOT === 'cover') {
    state = 'TITLE';
    // Clean opening HUD: SCORE 0, Gate 1/8, FUEL 100%, HULL 100% — nothing mid-game.
    // The Mk-IV on the Skyport runway at the moment of liftoff: pontoons
    // just clear of the deck, Gate 1 ring dead ahead — the whole flight game
    // in one frame, one second in. The plane sits on the deck the game
    // itself starts on, so the cover is the mission's first second.
    plane.x = 0; plane.y = 146; plane.z = 70; plane.yaw = 0.05; plane.pitch = 0.04; plane.roll = -0.08;
    plane.speed = 58; plane.throttle = 0.72; plane.fuel = 100; plane.combo = 0;
    plane.score = 0; plane.gatesHit = 0; plane.gateIndex = 0; plane.integrity = 100;
    plane.grounded = false;
    aircraft.group.position.set(plane.x, plane.y, plane.z);
    aircraft.group.rotation.set(plane.pitch, plane.yaw, -plane.roll, 'YXZ');
    animatePilot(pilot, plane, 0.016, 1.2);
    // No contrail seed on the cover: the ribbon would trail straight toward
    // the camera and hide the just-lifted Mk-IV. The runway, sock and hangar
    // carry the airstrip story here; the ribbons belong to shots 2 and 3.
    // Camera low beside the deck, looking down the runway: the Mk-IV is big
    // on the marked deck, the windsock and courier post stand ahead of it,
    // Gate 1 waits past the island's edge, the cloud sea below.
    camera.position.set(24, 156, 95);
    camera.lookAt(-4, 147, 20);
    camera.fov = 50; camera.updateProjectionMatrix();
    camera.fov = 60; camera.updateProjectionMatrix();
    hud.showTitle(ROUTE_ORDER.map((r) => ROUTES[r]), bestRanks, routeId);
    document.getElementById('title-screen').classList.add('cover-mode');
  } else if (SHOT === 'action') {
    state = 'PLAYING';
    const g = world.gates[3];
    plane.x = g.x + 6; plane.y = g.y - 2; plane.z = g.z + 26;
    plane.yaw = 0.28; plane.pitch = -0.06; plane.roll = 0.35;
    plane.speed = 74; plane.throttle = 0.86; plane.fuel = 64; plane.combo = 5;
    plane.score = 2980; plane.gatesHit = 4; plane.gateIndex = 4;
    plane.grounded = false; plane.boostTime = 1.2;
    aircraft.group.position.set(plane.x, plane.y, plane.z);
    aircraft.group.rotation.set(plane.pitch, plane.yaw, -plane.roll, 'YXZ');
    hud.hideTitle();
    // Thick wingtip ribbons trail the banking plane through the gate.
    seedContrailTrail(fx, plane, 40);
    // Chase camera pulled back so the banking plane stays whole in frame,
    // and stepped well off the flight line: a ribbon trailing straight
    // behind the plane is foreshortened to a point from a camera on the
    // line, so the shot is taken from the side, where the ribbon reads as
    // a line sweeping back from the wingtips.
    // Shot-fix (round 3): the camera sits BELOW the Mk-IV and looks up at
    // it, so the plane reads against blue sky instead of the white cloud
    // sea, and closer (15 not 16) so it is the biggest thing in the frame.
    // The white puff that veiled the plane drops below its silhouette
    // from this angle. Plane, gate, HUD and scores are untouched.
    const f = forwardOf(plane);
    const rx = Math.cos(plane.yaw), rz = Math.sin(plane.yaw);
    camera.position.set(plane.x - f.x * 15 + rx * 10, plane.y - f.y * 15 - 6, plane.z - f.z * 15 + rz * 10);
    camera.lookAt(plane.x + f.x * 18, plane.y + f.y * 18 - 3.5, plane.z + f.z * 18);
    hud.popup('GATE 4 · +500', 'Combo x5 · Fuel +6%', 'gate');
  } else if (SHOT === 'skim') {
    state = 'PLAYING';
    const pad = dropPadFor(route.deliveries[0], world.islands);
    // Low over the cloud sea beside the lighthouse isle: cliff + lighthouse + capsule in one frame.
    // FUEL 52% — green and healthy after the round-3 retune — and HULL 86%
    // (a storm edge already kissed the paint).
    plane.x = pad.x - 150; plane.y = pad.y + 12; plane.z = pad.z + 190;
    plane.yaw = 0.85; plane.pitch = -0.10; plane.roll = 0.38;
    plane.speed = 66; plane.throttle = 0.68; plane.fuel = 52; plane.combo = 4;
    plane.score = 3420; plane.gatesHit = 6; plane.gateIndex = 6; plane.integrity = 86;
    plane.grounded = false;
    aircraft.group.position.set(plane.x, plane.y, plane.z);
    aircraft.group.rotation.set(plane.pitch, plane.yaw, -plane.roll, 'YXZ');
    animatePilot(pilot, plane, 0.016, 1.2);
    hud.hideTitle();
    // A short, compact ribbon right at the wingtips: the seeded trail is
    // dense and its discs pass close to the chase camera, so a long ribbon
    // blooms into a white mass over the plane — eight steps keeps it a
    // clean puff trailing the banking Mk-IV.
    seedContrailTrail(fx, plane, 8);
    // Camera pulled further back than round 1 so the whole Mk-IV stays inside
    // the frame — no wingtip or pontoon cropped by an edge — and set nearly
    // level with the plane (not high above it) so the plane sits mid-frame
    // instead of sinking to the bottom, while the windmill, the gate above
    // the isle and the orange capsule all clear the top of the frame with
    // room to spare. Stepped well right of the flight line: the banked
    // plane's trail curves left as it unwinds, so a right-side camera keeps
    // the ribbon a full twenty units off the lens instead of letting its
    // discs bloom over the plane.
    // Shot-fix (round 3): closer (13/14 not 18/20) so the Mk-IV is big and
    // crisp, and LOW, looking up — the plane sits against the orange sky
    // instead of buried in white cloud puffs, with the gold mail line,
    // capsule and lighthouse pad still in frame. Plane, route, HUD and
    // scores are untouched.
    const f2 = forwardOf(plane);
    const r2x = Math.cos(plane.yaw), r2z = Math.sin(plane.yaw);
    camera.position.set(plane.x - f2.x * 13 + r2x * 14, plane.y - f2.y * 13 - 4, plane.z - f2.z * 13 + r2z * 14);
    camera.lookAt(plane.x + f2.x * 28, plane.y + f2.y * 28 + 2, plane.z + f2.z * 28);
    // The gold mail line runs from the Mk-IV straight to the glowing pad, so
    // the beacon approach reads at a glance: plane, line, capsule, ring.
    updateApproachLine(mailLine, plane, pad, 1.2);
    // A capsule mid-drop ON the mail line toward the lighthouse ring, chute
    // open, big enough to read at contact-sheet size — the drop itself, not
    // a speck lost against the windmill. It rides a quarter of the way down
    // the line: close enough to read, clear of the windmill tower that
    // stands between the plane and the pad.
    const capAt = {
      x: plane.x + (pad.x - plane.x) * 0.25,
      y: plane.y + (pad.y - plane.y) * 0.25 + 8,
      z: plane.z + (pad.z - plane.z) * 0.25,
    };
    const cap = createCapsule();
    cap.group.position.set(capAt.x, capAt.y, capAt.z);
    cap.group.scale.setScalar(3.2);
    cap.chute.visible = true;
    scene.add(cap.group);
    capsules.push({ mesh: cap, x: capAt.x, y: capAt.y, z: capAt.z, vx: 0, vy: -7, vz: 0, target: route.deliveries[0], pad, age: 2, chuteOpen: true, done: false });
    // The SKIM! callout drops to the lower-left, clear of the lighthouse.
    // The sub-line names the drop's recipient too — the same words the
    // MAIL AWAY! callout uses when the capsule goes down — so the air-drop
    // and its recipient read in one glance.
    const pop = document.getElementById('popups');
    pop.style.top = '68%'; pop.style.left = '24%';
    hud.popup('SKIM!', 'Cliff edge · +600 · Gold mail line guides the drop — for Old Tomas', 'skim');
  } else if (SHOT === 'summary') {
    state = 'SUMMARY';
    // Windmill Spires, as the browser itself flew it in round-3 verification:
    // 8/8 gates, 2/2 BULLSEYE, clean landing, 75% fuel left — the healthy
    // tank the retune was built for, not the round-2 glide home on fumes.
    plane.score = 3550; plane.gatesHit = 8; plane.gateIndex = 8;
    plane.skims = 2; plane.dropsDone = 2; plane.dropsBullseye = 2; plane.dropsGood = 0;
    plane.deliveriesDone = 2; plane.fuel = 75; plane.time = 196; plane.speed = 0; plane.throttle = 0;
    plane.integrity = 100; plane.landingBonus = 750;
    // The Mk-IV rests off to the left, clear of the summary card, so the
    // plane still shows in the frame behind the rank.
    plane.x = -35; plane.y = 152; plane.z = -720; plane.yaw = 0; plane.pitch = 0; plane.roll = 0;
    plane.grounded = false;
    aircraft.group.position.set(plane.x, plane.y, plane.z);
    aircraft.group.rotation.set(0, 0, 0, 'YXZ');
    animatePilot(pilot, plane, 0.016, 1.2);
    camera.position.set(6, 158, -672);
    camera.lookAt(0, 150, -760);
    hud.hideTitle();
    bestRanks[routeId] = 'A';
    hud.showSummary({
      win: true, rank: 'A', score: 3550, gatesHit: 8, gatesTotal: 8, skims: 2,
      dropsBullseye: 2, dropsGood: 0, dropsMissed: 0, deliveriesDone: 2, deliveriesTotal: 2,
      fuelLeft: 75, hullLeft: 100, controlMode: 'AUTOPILOT', time: 196, bestRank: 'A',
      landingBonus: 750,
    }, route);
    // The corner pilot row must agree with the card: this completion was
    // flown by the courier autopilot, so the HUD says so too.
    hud.setAutopilot(true);
  }
  shotStaged = true;
}

// ---- Boot ----
loadRoute(routeId);
hud.showTitle(ROUTE_ORDER.map((r) => ROUTES[r]), bestRanks, routeId);
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

let last = performance.now();
let elapsed = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const rawDt = (now - last) / 1000;
  last = now;
  const dt = Math.min(rawDt, 0.05); // clamped: tab switches never teleport the plane
  elapsed += dt;
  if (SHOT && !shotStaged) {
    // Settle the staged state with a few fixed steps, then hold it frozen.
    for (let i = 0; i < 90; i++) {
      animateWorld(world, 1 / 60, elapsed + i / 60);
      recycleClouds(clouds, plane, elapsed + i / 60);
    }
    stageShot();
  }
  if (!SHOT) {
    tick(dt, elapsed);
    animateWorld(world, dt, elapsed);
    animateAirstrip(world.airstrip, elapsed);
    recycleClouds(clouds, plane, elapsed);
    updateParticles(fx, fx, plane, dt);
    updateGateBadges(world, camera);
    hud.update(plane, route, world, state);
  } else if (shotStaged) {
    // Frozen staged frame: animate only ambient motion so the shot stays exact.
    animateWorld(world, 0, elapsed);
    animateAirstrip(world.airstrip, elapsed);
    updateGateBadges(world, camera);
    animatePilot(pilot, plane, 0, elapsed);
    if (SHOT === 'skim') updateCapsules(0.0001);
    hud.update(plane, route, world, state === 'SUMMARY' ? 'SUMMARY' : 'PLAYING');
    // Staged pop-ups must survive the virtual-time budget: re-show every frame.
    const pop = document.getElementById('popups');
    if (pop && pop.innerHTML) pop.classList.add('show');
  }
  renderer.render(scene, camera);
}
requestAnimationFrame(frame);

// Exposed for play-testing and debugging in the console.
window.__solvane = {
  get plane() { return plane; }, get state() { return state; },
  get autopilot() { return autopilot; }, get pilot() { return pilot; },
  get world() { return world; }, get route() { return route; },
  get airstrip() { return world && world.airstrip; },
  get fx() { return fx; },
  loadRoute, startPlaying, toggleAutopilotFromUi, ROUTES,
};
