// SOLVANE HUD controller — every pixel of interface, DOM only, no canvas text.
// One job: keep the centre of the screen open for flying (85%+ clear) and put live
// numbers at the edges: route strip, instruments, fuel, compass, pop-ups, title and
// the mission summary. Every number it shows comes from the live plane state.
import { PILOT } from '../core/config.js';

export function createHud(callbacks = {}) {
  const $ = (id) => document.getElementById(id);
  const el = {
    hud: $('hud'), routeName: $('route-name'), routeNext: $('route-next'),
    deliveries: $('deliveries'), score: $('score-val'), combo: $('combo-val'),
    delivered: $('delivered-val'), fuelVal: $('fuel-val'), fuelBar: $('fuel-bar'),
    alt: $('alt-val'), spd: $('spd-val'), hdg: $('hdg-val'), vs: $('vs-val'), thr: $('thr-val'),
    integVal: $('integ-val'), integBar: $('integ-bar'), compass: $('compass-tape'),
    popups: $('popups'), title: $('title-screen'), summary: $('summary-screen'),
    pause: $('pause-screen'), routeList: $('route-list'), invert: $('invert-toggle'),
    mute: $('mute-toggle'), summaryRank: $('summary-rank'), summaryTitle: $('summary-title'),
    summaryStats: $('summary-stats'), bestRank: $('best-rank'),
    pilotRow: $('pilot-row'), pilotVal: $('pilot-val'), autopilotBtn: $('autopilot-toggle'),
  };

  let popupTimer = null;
  let lastDeliveriesKey = '';

  function fmtTime(sec) {
    const s = Math.max(0, Math.round(sec));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  function bearingTo(plane, tx, tz) {
    const dx = tx - plane.x, dz = tz - plane.z;
    let b = Math.atan2(dx, -dz) * 180 / Math.PI;
    return (b + 360) % 360;
  }

  function update(plane, route, world, state) {
    const hdg = ((plane.yaw * 180 / Math.PI) % 360 + 360) % 360;
    const vs = Math.sin(plane.pitch) * plane.speed;
    el.alt.textContent = Math.round(plane.y);
    el.spd.textContent = Math.round(plane.speed * 3.6);
    el.hdg.textContent = String(Math.round(hdg)).padStart(3, '0');
    el.vs.textContent = (vs >= 0 ? '+' : '') + vs.toFixed(1);
    el.thr.textContent = Math.round(plane.throttle * 100) + '%';
    el.score.textContent = plane.score.toLocaleString('en-US');
    el.combo.textContent = 'x' + Math.max(1, plane.combo);
    el.combo.parentElement.classList.toggle('hot', plane.combo >= 3);
    el.delivered.textContent = `${plane.deliveriesDone}/${route.deliveries.length}`;
    el.fuelVal.textContent = Math.round(plane.fuel) + '%';
    el.fuelBar.style.width = Math.max(0, plane.fuel) + '%';
    // Fuel warning starts at 35%: amber number + orange bar, impossible to miss.
    const fuelWarn = plane.fuel < 35;
    el.fuelBar.classList.toggle('low', fuelWarn);
    el.fuelVal.classList.toggle('warn', fuelWarn);
    el.integVal.textContent = Math.round(plane.integrity) + '%';
    el.integBar.style.width = Math.max(0, plane.integrity) + '%';
    el.integBar.classList.toggle('low', plane.integrity < 35);

    // Route strip: name, next gate, live distance and ETA.
    el.routeName.textContent = `ROUTE: ${route.name}`;
    const gate = world.gates[plane.gateIndex] || world.gates[world.gates.length - 1];
    if (state === 'PLAYING' && plane.grounded && !plane.landingOpen) {
      el.routeNext.textContent = 'ON THE RUNWAY — PRESS ENTER / SPACE TO TAKE OFF';
    } else if (state === 'PLAYING' && plane.landingOpen && plane.landingRunway) {
      const rw = plane.landingRunway;
      const d = Math.sqrt((plane.x - rw.x) ** 2 + (plane.y - rw.top) ** 2 + (plane.z - rw.z) ** 2);
      const eta = d / Math.max(1, plane.speed);
      el.routeNext.textContent = `LAND AT SKY-DOCK TERMINAL · ${(d / 1000).toFixed(1)} km · ETA ${fmtTime(eta)} · +750 CLEAN LANDING — OR ENTER TO COMPLETE`;
    } else if (gate && state === 'PLAYING') {
      const dx = plane.x - gate.x, dy = plane.y - gate.y, dz = plane.z - gate.z;
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const eta = d / Math.max(1, plane.speed);
      el.routeNext.textContent = `NEXT: Gate ${plane.gateIndex + 1}/${world.gates.length} · ${(d / 1000).toFixed(1)} km · ETA ${fmtTime(eta)}`;
    } else if (state === 'PLAYING') {
      el.routeNext.textContent = 'ALL GATES FLOWN — DELIVER THE MAIL';
    } else if (state === 'SUMMARY') {
      el.routeNext.textContent = 'ROUTE COMPLETE — ALL MAIL DELIVERED';
    } else {
      el.routeNext.textContent = 'PICK A ROUTE — THEN FLY THE MAIL';
    }

    // Named deliveries, checked off live as capsules land true.
    const key = route.deliveries.map((d, i) => (i < plane.deliveriesDone ? '1' : '0')).join('');
    if (key !== lastDeliveriesKey) {
      lastDeliveriesKey = key;
      el.deliveries.innerHTML = route.deliveries.map((d, i) => {
        const done = i < plane.deliveriesDone;
        return `<div class="delivery ${done ? 'done' : ''}"><span class="tick">${done ? '✓' : '○'}</span> ${done ? '' : 'For '}${d.name} <em>— ${d.note}</em></div>`;
      }).join('');
    }

    // Compass tape: headings around the nose, gate + lighthouse bearings marked.
    let tape = '';
    for (let off = -60; off <= 60; off += 15) {
      let h = Math.round(hdg + off);
      h = ((h % 360) + 360) % 360;
      const label = h === 0 ? 'N' : h === 90 ? 'E' : h === 180 ? 'S' : h === 270 ? 'W' : String(h).padStart(3, '0');
      tape += `<span class="${off === 0 ? 'now' : ''}">${label}</span>`;
    }
    if (gate) {
      const rel = ((bearingTo(plane, gate.x, gate.z) - hdg + 540) % 360) - 180;
      if (Math.abs(rel) <= 60) tape += `<span class="mark gate-mark" style="left:${50 + rel / 1.2}%">◆ G${plane.gateIndex + 1}</span>`;
    }
    const lh = world.lighthouses[plane.deliveriesDone];
    if (lh) {
      const rel = ((bearingTo(plane, lh.x, lh.z) - hdg + 540) % 360) - 180;
      if (Math.abs(rel) <= 60) tape += `<span class="mark light-mark" style="left:${50 + rel / 1.2}%">⚑ LIGHT</span>`;
    }
    el.compass.innerHTML = tape;
  }

  function popup(text, sub, kind) {
    el.popups.innerHTML = `<div class="pop ${kind || ''}"><div class="pop-main">${text}</div>${sub ? `<div class="pop-sub">${sub}</div>` : ''}</div>`;
    el.popups.classList.add('show');
    clearTimeout(popupTimer);
    popupTimer = setTimeout(() => el.popups.classList.remove('show'), 1600);
  }

  function showTitle(routes, bestRanks, selectedId) {
    el.title.classList.remove('hidden');
    el.summary.classList.add('hidden');
    el.pause.classList.add('hidden');
    el.routeList.innerHTML = routes.map((r) => `
      <button class="route-card ${r.id === selectedId ? 'sel' : ''}" data-route="${r.id}">
        <b>${r.name}</b><span>${r.tag}</span>
        <i>Best: ${bestRanks[r.id] || '—'}</i>
      </button>`).join('');
    el.routeList.querySelectorAll('button').forEach((b) => {
      b.addEventListener('click', () => callbacks.onSelectRoute && callbacks.onSelectRoute(b.dataset.route));
    });
  }

  function showSummary(result, route) {
    el.title.classList.add('hidden');
    el.summary.classList.remove('hidden');
    const win = result.win;
    el.summaryTitle.textContent = win ? 'ROUTE COMPLETE' : 'AIRCRAFT DOWN';
    el.summaryRank.textContent = win ? result.rank : '—';
    el.summaryRank.className = 'rank ' + (win ? 'rank-' + result.rank : 'rank-fail');
    el.summaryStats.innerHTML = `
      <div><label>SCORE</label><b>${result.score.toLocaleString('en-US')}</b></div>
      <div><label>GATES</label><b>${result.gatesHit} / ${result.gatesTotal}</b></div>
      <div><label>SKIM! NEAR-MISSES</label><b>${result.skims}</b></div>
      <div><label>AIR-DROPS</label><b>${result.dropsBullseye} ◆ BULLSEYE · ${result.dropsGood} GOOD · ${result.dropsMissed} MISSED</b></div>
      <div><label>DELIVERED</label><b>${result.deliveriesDone} / ${result.deliveriesTotal}</b></div>
      ${result.landingBonus ? `<div><label>LANDING</label><b>${result.landingBonus >= 750 ? 'CLEAN LANDING' : 'ROUGH LANDING'} +${result.landingBonus}</b></div>` : ''}
      <div><label>FUEL LEFT</label><b>${Math.round(result.fuelLeft)}%</b></div>
      <div><label>TIME</label><b>${fmtTime(result.time)}</b></div>
      <div><label>BEST RANK — ${route.name}</label><b>${result.bestRank}</b></div>
      <div><label>PILOT</label><b>${PILOT.name} “${PILOT.callsign}” · ${result.controlMode || 'MANUAL'}</b></div>
      <div><label>HULL LEFT</label><b>${Math.round(result.hullLeft ?? 100)}%</b></div>`;
    el.bestRank.textContent = result.bestRank;
  }

  function showPause(show) { el.pause.classList.toggle('hidden', !show); }
  function hideTitle() { el.title.classList.add('hidden'); }
  function setHudVisible(v) { el.hud.classList.toggle('hidden', !v); }

  // Control-mode status: one compact row on the HUD edge, never the centre.
  function setAutopilot(on) {
    if (!el.pilotVal) return;
    el.pilotVal.textContent = on ? 'AUTOPILOT' : 'MANUAL';
    el.pilotRow.classList.toggle('ap-on', on);
    if (el.autopilotBtn) el.autopilotBtn.textContent = 'Autopilot: ' + (on ? 'ON' : 'OFF') + ' (P)';
  }

  if (el.invert) el.invert.addEventListener('click', () => callbacks.onToggleInvert && callbacks.onToggleInvert());
  if (el.mute) el.mute.addEventListener('click', () => callbacks.onToggleMute && callbacks.onToggleMute());
  if (el.autopilotBtn) el.autopilotBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    callbacks.onToggleAutopilot && callbacks.onToggleAutopilot();
  });
  if (el.title) el.title.addEventListener('click', (e) => {
    if (e.target.closest('.route-card')) return;
    callbacks.onStart && callbacks.onStart();
  });
  window.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && !el.title.classList.contains('hidden')) {
      callbacks.onStart && callbacks.onStart();
    }
    if (e.key.toLowerCase() === 'm') callbacks.onToggleMute && callbacks.onToggleMute();
  });

  return { update, popup, showTitle, showSummary, showPause, hideTitle, setHudVisible, setAutopilot, el };
}
