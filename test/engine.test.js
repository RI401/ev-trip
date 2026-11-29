// Run: node test/engine.test.js
// Pulls the ENGINE and OBDPARSE blocks out of index.html and tests them without a browser.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const grab = (a, b) => {
  const i = html.indexOf(a), j = html.indexOf(b);
  if (i < 0 || j < 0) throw new Error(`markers ${a} / ${b} not found`);
  return html.slice(i + a.length, j);
};
const ctx = {};
vm.createContext(ctx);
vm.runInContext(grab('/*ENGINE-START*/', '/*ENGINE-END*/') + '\nthis.ENGINE = ENGINE;', ctx);
vm.runInContext(grab('/*OBDPARSE-START*/', '/*OBDPARSE-END*/') + '\nthis.OBDPARSE = OBDPARSE;', ctx);
const E = ctx.ENGINE, O = ctx.OBDPARSE;

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('  ok  ' + name); }
  catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + e.message); }
}
const near = (a, b, tol, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what} expected ${b} ±${tol}, got ${a}`);

console.log('GPS snapping');
test('route miles are monotonic and hit every anchor', () => {
  for (let i = 1; i < E.ROUTE_MILES.length; i++) assert.ok(E.ROUTE_MILES[i] > E.ROUTE_MILES[i - 1], `vertex ${i}`);
  E.ROUTE.forEach((p, i) => { if (p[2] != null) near(E.ROUTE_MILES[i], p[2], 1e-9, `anchor ${i}`); });
});
test('every vertex snaps to its own mile with ~0 offset', () => {
  E.ROUTE.forEach((p, i) => {
    const s = E.snapToRoute(p[0], p[1]);
    near(s.mile, E.ROUTE_MILES[i], 1e-6, `vertex ${i} mile`);
    near(s.offRouteMi, 0, 1e-6, `vertex ${i} offset`);
  });
});
test('anchor towns snap to the published miles', () => {
  const towns = { 'Stevens Point': [44.535, -89.54, 32], Portage: [43.56, -89.47, 105], Janesville: [42.72, -89.0, 170], Rochelle: [41.92, -89.05, 228] };
  for (const [n, [la, lo, m]] of Object.entries(towns)) near(E.snapToRoute(la, lo).mile, m, 0.01, n);
});
test('segment midpoints snap between their vertices', () => {
  for (let i = 0; i < E.ROUTE.length - 1; i++) {
    const a = E.ROUTE[i], b = E.ROUTE[i + 1];
    const s = E.snapToRoute((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    assert.ok(s.mile > E.ROUTE_MILES[i] && s.mile < E.ROUTE_MILES[i + 1], `seg ${i}: ${s.mile}`);
    assert.ok(s.offRouteMi < 0.5, `seg ${i} offset ${s.offRouteMi}`);
  }
});
test('a point 3 mi east of I-39 at Stevens Point reports ~3 mi off route, same mile', () => {
  const lonOff = 3 / (69.172 * Math.cos((44.535 * Math.PI) / 180));
  const s = E.snapToRoute(44.535, -89.54 + lonOff);
  near(s.offRouteMi, 3, 0.35, 'offset');
  near(s.mile, 32, 1.5, 'mile');
});
test('longitude is scaled by cos(lat): 0.05° east is ~2.5 mi, not ~3.5', () => {
  const s = E.snapToRoute(42.72, -89.0 + 0.05);
  near(s.offRouteMi, 0.05 * 69.172 * Math.cos((42.72 * Math.PI) / 180), 0.3, 'offset');
});
test('offset agrees with haversine to the snapped point', () => {
  const lat = 43.3, lon = -89.25, s = E.snapToRoute(lat, lon);
  const a = E.ROUTE[s.seg], b = E.ROUTE[s.seg + 1];
  const pl = a[0] + s.t * (b[0] - a[0]), po = a[1] + s.t * (b[1] - a[1]);
  near(s.offRouteMi, E.haversineMi(lat, lon, pl, po), 0.05, 'flat vs haversine');
});
test('points beyond either end clamp to 0 and 328', () => {
  near(E.snapToRoute(45.2, -89.7).mile, 0, 1e-9, 'north of Wausau');
  near(E.snapToRoute(40.79, -89.6).mile, 328, 1e-9, 'west of Metamora');
});
test('a walk down the route gives increasing miles', () => {
  let prev = -1;
  for (let i = 0; i < E.ROUTE.length - 1; i++) {
    for (let k = 0; k < 10; k++) {
      const f = k / 10, a = E.ROUTE[i], b = E.ROUTE[i + 1];
      const m = E.snapToRoute(a[0] + f * (b[0] - a[0]) + 0.003, a[1] + f * (b[1] - a[1]) - 0.003).mile;
      assert.ok(m >= prev - 0.3, `seg ${i} step ${k}: ${m} < ${prev}`);
      prev = m;
    }
  }
});
test('bad input returns null', () => {
  assert.strictEqual(E.snapToRoute(NaN, -89), null);
  assert.strictEqual(E.snapToRoute(undefined, undefined), null);
});

console.log('Energy and charging');
test('interp clamps and interpolates', () => {
  near(E.interp([0, 10], [0, 100], -5), 0, 0); near(E.interp([0, 10], [0, 100], 15), 100, 0); near(E.interp([0, 10], [0, 100], 2.5), 25, 1e-9);
});
test('speed factors', () => { near(E.speedFactor(65), 1.08, 0); near(E.speedFactor(67.5), 1.04, 1e-9); });
test('checkpoints from 100% at 2.6 mi/kWh @70: ~83% Stevens Point, ~45% Portage', () => {
  const spm = E.socPerMile(2.6);
  near(100 - 32 * spm, 83, 1, 'SP');
  near(100 - 105 * spm, 45, 1.5, 'Portage');
  near(10 + (170 - 105) * spm, 44, 1, 'need at Portage');
});
test('warm pack 10→80% takes a plausible time', () => {
  const m = E.chargeMinutes(10, 80, 25, 400).min;
  assert.ok(m > 14 && m < 25, `${m}`);
});
test('cold pack is slower and self-heats', () => {
  const warm = E.chargeMinutes(20, 60, 25, 400), cold = E.chargeMinutes(20, 60, 0, 400);
  assert.ok(cold.min > warm.min * 1.5, `${cold.min} vs ${warm.min}`);
  near(cold.endC, 0 + 0.3 * 0.4 * 74, 0.01, 'end temp');
});
test('charger cap limits power', () => {
  assert.ok(E.chargeMinutes(20, 50, 25, 100).min > E.chargeMinutes(20, 50, 25, 400).min);
});

console.log('Optimizer');
const all = { madison: true, janesville: true, rochelle_pilot: true, rochelle_tesla: false };
const base = { mile: 0, soc: 100, packC: 5, eff70: 2.6, speed: 70, enabled: all };
test('full trip from 100% is feasible and respects the 10% floor', () => {
  const r = E.optimize(base);
  assert.ok(r.feasible);
  assert.ok(r.best.arriveSoc >= 10 - 1e-9);
  for (const L of r.best.legs) { assert.ok(L.arriveSoc >= 10 - 1e-9); assert.ok(L.targetSoc % 2 === 0); }
});
test('targets never exceed what is needed to finish', () => {
  const r = E.optimize(base);
  const last = r.best.legs[r.best.legs.length - 1];
  assert.ok(r.best.arriveSoc < 10 + 2 + 1e-9, `arrives ${r.best.arriveSoc}`);
  assert.ok(last.targetSoc <= 100);
});
test('disabled chargers are not used', () => {
  const r = E.optimize({ ...base, enabled: { ...all, janesville: false } });
  assert.ok(!r.best.legs.some((L) => L.stop.id === 'janesville'));
});
test('never picks both Rochelle chargers', () => {
  const r = E.optimize({ ...base, enabled: { ...all, rochelle_tesla: true } });
  for (const p of r.plans) assert.ok(p.legs.filter((L) => L.stop.mile === 228).length <= 1);
});
test('at a charger, the plan charges here', () => {
  const r = E.optimize({ ...base, mile: 170, soc: 15 });
  assert.strictEqual(r.best.legs[0].stop.id, 'janesville');
  near(r.best.legs[0].arriveSoc, 15, 1e-9);
});
test('past the last charger with enough SOC needs no stop', () => {
  const r = E.optimize({ ...base, mile: 240, soc: 60 });
  assert.strictEqual(r.best.legs.length, 0);
});
test('infeasible is reported, fallback lowers floor', () => {
  const r = E.optimize({ ...base, mile: 240, soc: 30 });
  assert.ok(!r.feasible);
  const f = E.planWithFallback({ ...base, mile: 240, soc: 52 });
  assert.ok(f.feasible && f.floor < 10);
});
test('brute force agrees with an independent fine-grid search (Janesville only)', () => {
  const r = E.optimize({ ...base, enabled: { janesville: true } });
  const spm = E.socPerMile(2.6), a = 100 - 170 * spm;
  let best = Infinity;
  for (let t = 2; t <= 100; t += 2) {
    if (t - (328 - 170) * spm < 10) continue;
    best = Math.min(best, E.chargeMinutes(a, t, 5, 400).min + 4);
  }
  near(r.best.stopMin, best, 1e-9);
});
test('efficiency from last two points, with guards', () => {
  const ok = E.effFromLastTwo([{ mile: 0, soc: 100 }, { mile: 50, soc: 74 }]);
  assert.ok(ok.ok); near(ok.eff, 50 / (0.26 * 74), 1e-9);
  assert.ok(!E.effFromLastTwo([{ mile: 0, soc: 50 }, { mile: 2, soc: 49 }]).ok);
  assert.ok(!E.effFromLastTwo([{ mile: 170, soc: 12 }, { mile: 170, soc: 60 }]).ok);
  assert.ok(!E.effFromLastTwo([{ mile: 0, soc: 50 }]).ok);
});

console.log('Return trip and door-to-door ends');
const all4 = { plover_kwik: true, madison: true, janesville: true, rochelle_pilot: true, rochelle_tesla: false };
test('outbound geometry with no extras matches the plain route', () => {
  const g = E.tripGeometry({ dir: 'out' });
  assert.strictEqual(g.total, 328);
  assert.deepStrictEqual(Array.from(g.stops.map((s) => s.mile)), [40, 137, 170, 228, 228]);
  near(g.toTrip(170), 170, 0);
});
test('return geometry mirrors stops: Rochelle 100, Janesville 158, Madison 191, Plover 288', () => {
  const g = E.tripGeometry({ dir: 'back' });
  assert.strictEqual(g.from, 'Metamora'); assert.strictEqual(g.to, 'Wausau');
  const m = Object.fromEntries(g.stops.map((s) => [s.id, s.mile]));
  near(m.rochelle_pilot, 100, 0); near(m.janesville, 158, 0); near(m.madison, 191, 0); near(m.plover_kwik, 288, 0);
  assert.ok(g.stops.every((s, i) => i === 0 || s.mile >= g.stops[i - 1].mile), 'stops in trip order');
});
test('extras: outbound adds Wausau extra at the start and Metamora extra at the end', () => {
  const g = E.tripGeometry({ dir: 'out', wausauExtra: 6, metamoraExtra: 4 });
  assert.strictEqual(g.total, 338); near(g.toTrip(0), 6, 0); near(g.toTrip(328), 334, 0);
  near(g.stops.find((s) => s.id === 'janesville').mile, 176, 0);
});
test('extras: return starts with the Metamora extra', () => {
  const g = E.tripGeometry({ dir: 'back', wausauExtra: 6, metamoraExtra: 4 });
  assert.strictEqual(g.total, 338); near(g.toTrip(328), 4, 0); near(g.toTrip(0), 332, 0);
});
test('return plan from 100% at Metamora is feasible, keeps the floor, and stops in return order', () => {
  const g = E.tripGeometry({ dir: 'back' });
  const r = E.optimize({ mile: 0, soc: 100, packC: 5, eff70: 2.6, speed: 70, enabled: all4, total: g.total, stops: g.stops });
  assert.ok(r.feasible);
  assert.ok(r.best.arriveSoc >= 10 - 1e-9);
  for (let i = 1; i < r.best.legs.length; i++) assert.ok(r.best.legs[i].stop.mile > r.best.legs[i - 1].stop.mile);
  for (const L of r.best.legs) assert.ok(L.arriveSoc >= 10 - 1e-9);
});
test('return: by symmetry, the same chargers in reverse cost about the same as outbound', () => {
  const go = E.optimize({ ...base, enabled: all4 });
  const g = E.tripGeometry({ dir: 'back' });
  const back = E.optimize({ mile: 0, soc: 100, packC: 5, eff70: 2.6, speed: 70, enabled: all4, total: g.total, stops: g.stops });
  assert.ok(Math.abs(go.totalMin - back.totalMin) < 15, `${go.totalMin} vs ${back.totalMin}`);
});
test('GPS on the route maps to trip miles in both directions', () => {
  const jv = E.snapToRoute(42.72, -89.0);
  near(E.tripMileFromSnap(jv, E.tripGeometry({ dir: 'out', wausauExtra: 5 })), 175, 0.01);
  near(E.tripMileFromSnap(jv, E.tripGeometry({ dir: 'back', metamoraExtra: 5 })), 163, 0.01);
});
test('GPS before the route start counts down the extra miles, capped at 0', () => {
  const g = E.tripGeometry({ dir: 'out', wausauExtra: 8 });
  const s1 = E.snapToRoute(44.92 + 4 / 69.055, -89.65);    // 4 mi north of the route start
  assert.ok(s1.seg === 0 && s1.t === 0);
  near(E.tripMileFromSnap(s1, g), 8 - 4 * 1.25, 0.05);
  const s2 = E.snapToRoute(44.92 + 9 / 69.055, -89.65);    // farther than the extra
  near(E.tripMileFromSnap(s2, g), 0, 1e-9);
});
test('GPS past the route end counts up toward the destination, capped at total', () => {
  const g = E.tripGeometry({ dir: 'out', metamoraExtra: 3 });
  const s = E.snapToRoute(40.79, -89.36 - 2 / (69.172 * Math.cos(40.79 * Math.PI / 180)));  // 2 mi west of the end
  assert.ok(s.t === 1, 'snapped to end');
  near(E.tripMileFromSnap(s, g), 328 + 2.5, 0.05);
  const far = E.snapToRoute(40.79, -89.5);
  near(E.tripMileFromSnap(far, g), 331, 1e-9);
});
test('return: Wausau end is the destination end', () => {
  const g = E.tripGeometry({ dir: 'back', wausauExtra: 6 });
  const s = E.snapToRoute(44.92 + 2 / 69.055, -89.65);
  near(E.tripMileFromSnap(s, g), 328 + 2.5, 0.05);
});
test('efficiency is not computed across a direction change', () => {
  assert.ok(!E.effFromLastTwo([{ mile: 300, soc: 30, dir: 'out' }, { mile: 320, soc: 20, dir: 'back' }]).ok);
});

test('80% cap: return home is feasible in bad winter only because of Plover', () => {
  const g = E.tripGeometry({ dir: 'back', wausauExtra: 5, metamoraExtra: 1.5 });
  const args = { mile: 0, soc: 100, packC: 5, eff70: 2.35, speed: 70, total: g.total, stops: g.stops, maxTarget: 80 };
  const withP = E.optimize({ ...args, enabled: all4 });
  const noP = E.optimize({ ...args, enabled: { ...all4, plover_kwik: false } });
  assert.ok(withP.feasible && !noP.feasible);
  assert.ok(withP.best.legs.some((L) => L.stop.id === 'plover_kwik'));
});
test('max charge cap is respected', () => {
  const g = E.tripGeometry({ dir: 'back' });
  const r = E.planWithFallback({ mile: 0, soc: 100, packC: 25, eff70: 3.0, speed: 70, enabled: all4, total: g.total, stops: g.stops, maxTarget: 80 });
  assert.ok(r.feasible);
  for (const L of r.best.legs) assert.ok(L.targetSoc <= 80, `${L.stop.id} ${L.targetSoc}`);
  const j = E.optimize({ ...base, enabled: { janesville: true }, maxTarget: 80 });
  assert.ok(!j.feasible, 'Janesville-only to 80% should not reach Metamora in winter');
});

console.log('OBD parsing');
// Build a fake ELM327 ATH1/ATS0 multi-frame reply for a payload.
function elmFrames(id, payload, spaces = false) {
  const h = (b) => b.toString(16).toUpperCase().padStart(2, '0');
  const lines = [];
  if (payload.length <= 7) lines.push([payload.length, ...payload]);
  else {
    lines.push([0x10 | (payload.length >> 8), payload.length & 0xff, ...payload.slice(0, 6)]);
    let sn = 1;
    for (let i = 6; i < payload.length; i += 7, sn++) {
      const part = payload.slice(i, i + 7);
      while (part.length < 7) part.push(0xaa);
      lines.push([0x20 | (sn & 0x0f), ...part]);
    }
  }
  return lines.map((l) => id + (spaces ? ' ' : '') + l.map(h).join(spaces ? ' ' : '')).join('\r') + '\r\r>';
}
function payload0101({ soc = 150, cur = -1234, volt = 7012, max = 12, min = -3 } = {}) {
  const d = new Array(60).fill(0);
  d[4] = soc; d[10] = (cur >> 8) & 0xff; d[11] = cur & 0xff; d[12] = volt >> 8; d[13] = volt & 0xff;
  d[14] = max & 0xff; d[15] = min & 0xff; [16, 17, 18, 19, 20].forEach((i, k) => (d[i] = (k - 2) & 0xff));
  return [0x62, 0x01, 0x01, ...d];
}
test('single-frame reply', () => {
  const r = O.parseElm('7E8 03 41 0D 32 \r\r>');
  assert.deepStrictEqual(Array.from(r.frames['7E8']), [0x41, 0x0d, 0x32]);
});
test('multi-frame 0101 reassembles and decodes (no spaces)', () => {
  const r = O.parseElm(elmFrames('7EC', payload0101()));
  assert.deepStrictEqual(Array.from(r.errors), []);
  const v = O.decode0101(r.frames['7EC']);
  near(v.socBms, 75, 0); near(v.currentA, -123.4, 1e-9); near(v.packV, 701.2, 1e-9);
  assert.strictEqual(v.maxC, 12); assert.strictEqual(v.minC, -3);
  assert.deepStrictEqual(Array.from(v.modulesC), [-2, -1, 0, 1, 2]);
});
test('same reply with spaces', () => {
  const v = O.decode0101(O.parseElm(elmFrames('7EC', payload0101(), true)).frames['7EC']);
  near(v.socBms, 75, 0);
});
test('missing consecutive frame is flagged, not decoded', () => {
  const txt = elmFrames('7EC', payload0101()).split('\r').filter((l, i) => i !== 3).join('\r');
  const r = O.parseElm(txt);
  assert.ok(!r.frames['7EC']); assert.ok(r.errors.length);
});
test('0105 display SOC at byte 31 and 0100 speed at byte 29', () => {
  const d5 = new Array(46).fill(0); d5[31] = 151; d5[25] = 0x03; d5[26] = 0xe8;
  const v5 = O.decode0105(O.parseElm(elmFrames('7EC', [0x62, 0x01, 0x05, ...d5])).frames['7EC']);
  near(v5.socDisplay, 75.5, 0); near(v5.sohPct, 100, 0); assert.strictEqual(v5.modulesC.length, 11);
  const d0 = new Array(32).fill(0); d0[29] = 113;
  const v0 = O.decode0100(O.parseElm(elmFrames('7BB', [0x62, 0x01, 0x00, ...d0])).frames['7BB']);
  near(v0.speedMph, 70.2, 0.1);
});
test('NO DATA, negative response and wrong header', () => {
  const r = O.parseElm('NO DATA\r\r>');
  assert.ok(!Object.keys(r.frames).length && r.errors.length);
  assert.ok(O.decode0101([0x7f, 0x22, 0x31]).err.includes('negative'));
  assert.ok(O.decode0101([0x62, 0x01, 0x05, 1, 2, 3]).err.includes('unexpected'));
});
test('sanity flags a shifted byte offset', () => {
  assert.ok(O.sanity({ socBms: 75, socDisplay: 76, packV: 700, minC: 1, maxC: 5 }).length === 0);
  assert.ok(O.sanity({ socBms: 120, packV: 70 }).length >= 2);
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
