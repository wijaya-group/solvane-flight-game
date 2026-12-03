// SOLVANE input — keyboard, mouse steer and touch controls in one place.
// One job: turn raw device events into a clean per-frame intent object, and never
// let a held key or a tab switch leave the plane flying itself.
export function createInput(canvas, opts = {}) {
  const keys = new Set();
  const intent = {
    pitch: 0, roll: 0, throttleDelta: 0, brake: false, boost: false,
    drop: false, restart: false, pause: false, autopilotToggle: false,
    mouseSteer: false, manualInput: false, takeoff: false,
    steerX: 0, steerY: 0, invertPitch: false,
  };
  let takeoffQueued = false;
  let mouseDown = false;
  let lastMouse = { x: 0, y: 0 };
  const PREVENT = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ']);

  function onKeyDown(e) {
    if (PREVENT.has(e.key)) e.preventDefault();
    if (e.repeat) return;
    keys.add(e.key.toLowerCase());
    if (e.key === ' ' ) intent.boost = true;
    // Space or Enter on the runway calls the takeoff roll; the same keys do
    // their normal jobs (Boost / drop mail) once the wheels have left the deck.
    if (e.key === ' ' || e.key === 'Enter') takeoffQueued = true;
    if (e.key.toLowerCase() === 'e' || e.key === 'Enter') intent.drop = true;
    if (e.key.toLowerCase() === 'r') intent.restart = true;
    // P flies the courier autopilot; Escape alone pauses the sortie.
    if (e.key === 'Escape') intent.pause = true;
    if (e.key.toLowerCase() === 'p') intent.autopilotToggle = true;
    if (e.key.toLowerCase() === 'i') intent.invertPitch = !intent.invertPitch;
    opts.onFirstGesture && opts.onFirstGesture();
  }
  function onKeyUp(e) {
    keys.delete(e.key.toLowerCase());
    if (e.key === ' ') intent.boost = false;
  }
  function clearAll() {
    keys.clear(); mouseDown = false; takeoffQueued = false;
    intent.pitch = 0; intent.roll = 0; intent.brake = false; intent.boost = false;
    intent.mouseSteer = false; intent.steerX = 0; intent.steerY = 0;
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', clearAll);
  document.addEventListener('visibilitychange', () => { if (document.hidden) clearAll(); });

  canvas.addEventListener('pointerdown', (e) => {
    mouseDown = true; lastMouse = { x: e.clientX, y: e.clientY };
    opts.onFirstGesture && opts.onFirstGesture();
  });
  window.addEventListener('pointermove', (e) => {
    if (!mouseDown) return;
    const dx = (e.clientX - lastMouse.x) / window.innerWidth;
    const dy = (e.clientY - lastMouse.y) / window.innerHeight;
    intent.mouseSteer = true;
    intent.steerX = Math.max(-1, Math.min(1, intent.steerX + dx * 6));
    intent.steerY = Math.max(-1, Math.min(1, intent.steerY + dy * 6));
    lastMouse = { x: e.clientX, y: e.clientY };
  });
  window.addEventListener('pointerup', () => { mouseDown = false; });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    intent.throttleDelta += (e.deltaY < 0 ? 0.06 : -0.06);
    opts.onFirstGesture && opts.onFirstGesture();
  }, { passive: false });

  // Touch: virtual joystick (left) + action buttons (right), wired by hudController.
  const touch = { joyX: 0, joyY: 0, joyActive: false, brakeTouch: false, boostTouch: false };
  function bindTouch(zone, stick, btnBrake, btnBoost, btnDrop) {
    if (!zone) return;
    let pid = null; const rect = () => zone.getBoundingClientRect();
    zone.addEventListener('pointerdown', (e) => { pid = e.pointerId; zone.setPointerCapture(pid); touch.joyActive = true; moveJoy(e); });
    zone.addEventListener('pointermove', (e) => { if (e.pointerId === pid) moveJoy(e); });
    const end = (e) => { if (e.pointerId === pid) { pid = null; touch.joyActive = false; touch.joyX = 0; touch.joyY = 0; stick.style.transform = 'translate(-50%,-50%)'; } };
    zone.addEventListener('pointerup', end); zone.addEventListener('pointercancel', end);
    function moveJoy(e) {
      const r = rect(); const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const dx = Math.max(-1, Math.min(1, (e.clientX - cx) / (r.width / 2)));
      const dy = Math.max(-1, Math.min(1, (e.clientY - cy) / (r.height / 2)));
      touch.joyX = dx; touch.joyY = dy;
      stick.style.transform = `translate(calc(-50% + ${dx * 34}px), calc(-50% + ${dy * 34}px))`;
    }
    const hold = (btn, key) => {
      if (!btn) return;
      btn.addEventListener('pointerdown', (e) => { e.preventDefault(); touch[key] = true; opts.onFirstGesture && opts.onFirstGesture(); });
      btn.addEventListener('pointerup', () => { touch[key] = false; });
      btn.addEventListener('pointerleave', () => { touch[key] = false; });
    };
    hold(btnBrake, 'brakeTouch'); hold(btnBoost, 'boostTouch');
    if (btnDrop) btnDrop.addEventListener('pointerdown', (e) => { e.preventDefault(); intent.drop = true; });
  }

  function poll() {
    const k = (c) => keys.has(c);
    // Takeoff is a one-frame latch: poll hands it to the flight model once,
    // which latches takeoffGo on the plane itself for the whole roll.
    intent.takeoff = takeoffQueued; takeoffQueued = false;
    let pitch = (k('w') || k('arrowup') ? -1 : 0) + (k('s') || k('arrowdown') ? 1 : 0);
    // W / Up pulls the nose up; invert flips it for pilots who fly that way.
    pitch = intent.invertPitch ? -pitch : pitch;
    let roll = (k('d') || k('arrowright') ? 1 : 0) + (k('a') || k('arrowleft') ? -1 : 0);
    // Any live directional input counts as the pilot taking the stick back:
    // stick keys, a real mouse drag, or the touch joystick. A bare click,
    // throttle, brake and boost alone do not count — they are not steering.
    intent.manualInput = pitch !== 0 || roll !== 0 || touch.joyActive
      || (mouseDown && intent.mouseSteer && (intent.steerX !== 0 || intent.steerY !== 0));
    if (touch.joyActive) { roll = touch.joyX; pitch = touch.joyY; }
    if (intent.mouseSteer) { roll = intent.steerX; pitch = intent.steerY; }
    intent.pitch = pitch;
    intent.roll = roll;
    intent.brake = k('shift') || touch.brakeTouch;
    intent.boost = intent.boost || touch.boostTouch;
    if (k('=') || k('+')) intent.throttleDelta += 0.02;
    if (k('-') || k('_')) intent.throttleDelta -= 0.02;
    return intent;
  }

  function consumeDrop() { const d = intent.drop; intent.drop = false; return d; }
  function consumeRestart() { const r = intent.restart; intent.restart = false; return r; }
  function consumePause() { const p = intent.pause; intent.pause = false; return p; }
  function consumeAutopilotToggle() { const a = intent.autopilotToggle; intent.autopilotToggle = false; return a; }
  function consumeThrottleDelta() { const d = intent.throttleDelta; intent.throttleDelta = 0; return d; }

  return { poll, consumeDrop, consumeRestart, consumePause, consumeAutopilotToggle, consumeThrottleDelta, bindTouch, clearAll, intent };
}
