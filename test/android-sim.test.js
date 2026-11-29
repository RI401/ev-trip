// Runs the page in jsdom as if inside the Android app, with simulated native plugins (window.EVCap).
// Needs jsdom:  node test/android-sim.test.js
const fs = require('fs'), path = require('path'), assert = require('assert');
const { JSDOM } = require('jsdom');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const F = (x) => `0000${x}-0000-1000-8000-00805f9b34fb`;

function frames(id, payload) {
  const h = (b) => b.toString(16).toUpperCase().padStart(2, '0');
  const out = [[0x10 | (payload.length >> 8), payload.length & 0xff, ...payload.slice(0, 6)]];
  for (let i = 6, sn = 1; i < payload.length; i += 7, sn++) { const p = payload.slice(i, i + 7); while (p.length < 7) p.push(0xaa); out.push([0x20 | (sn & 15), ...p]); }
  return out.map((l) => id + l.map(h).join('')).join('\r');
}
// Real 0105 / 0100 replies captured from the user's car (2026-11-29), plus a synthetic 0101.
const REAL_0105 = '7EC102E620105FFFB74\r7EC210F012C01012C03\r7EC2203030304040335\r7EC235A616200005000\r7EC240003AA0D627E00\r7EC25A0000000000000\r7EC260003030303AAAA';
const REAL_0100 = '7BB10276201007F9407\r7BB21C8FF6E537401EB\r7BB228F01EFFFFF90FF\r7BB23B2FFFFFFFFFFFF\r7BB24FF297CC7E300FF\r7BB25FF00FFFFFFAAAA';
function p0101() { const d = new Array(60).fill(0); d[4] = 157; d[12] = 0x1d; d[13] = 0xde; d[14] = 4; d[15] = 3; return frames('7EC', [0x62, 1, 1, ...d]); }

function fakeCap() {
  const calls = [];
  let notify = null;
  const reply = (t) => setTimeout(() => { const b = new TextEncoder().encode(t + '\r\r>'); for (let i = 0; i < b.length; i += 20) notify(new DataView(b.slice(i, i + 20).buffer)); }, 5);
  const onWrite = (dv) => {
    const cmd = new TextDecoder().decode(dv).trim(); calls.push(cmd);
    if (cmd === 'ATZ') return reply('\r\rOBDII v2.2');
    if (cmd.startsWith('AT')) return reply('OK');
    return reply({ '220101': p0101(), '220105': REAL_0105, '220100': REAL_0100 }[cmd] || 'NO DATA');
  };
  let gpsCb = null;
  const C = {
    calls,
    BleClient: {
      initialize: async () => calls.push('initialize'),
      isEnabled: async () => true,
      requestDevice: async (o) => { calls.push('requestDevice:' + JSON.stringify(Object.keys(o))); return { deviceId: 'AA:BB', name: 'VEEPEAK' }; },
      connect: async (id) => calls.push('connect:' + id),
      getServices: async () => [
        { uuid: F('1800'), characteristics: [{ uuid: F('2a00'), properties: { read: true } }] },
        { uuid: F('fff0'), characteristics: [{ uuid: F('fff1'), properties: { notify: true } }, { uuid: F('fff2'), properties: { write: true, writeWithoutResponse: true } }] },
      ],
      startNotifications: async (id, s, c, cb) => { calls.push(`notify:${c.slice(4, 8)}`); notify = cb; },
      write: async (id, s, c, dv) => { calls.push('write:' + c.slice(4, 8)); onWrite(dv); },
      writeWithoutResponse: async (id, s, c, dv) => { calls.push('wwr'); onWrite(dv); },
      disconnect: async () => calls.push('disconnect'),
    },
    BackgroundGeolocation: {
      addWatcher: async (opts, cb) => { calls.push('addWatcher:' + !!opts.backgroundMessage); gpsCb = cb; return 'w1'; },
      removeWatcher: async ({ id }) => calls.push('removeWatcher:' + id),
    },
    LocalNotifications: { requestPermissions: async () => calls.push('notifPerm') },
    Filesystem: { writeFile: async (o) => { calls.push('writeFile:' + o.path); C.lastCsv = o.data; return { uri: 'file:///cache/' + o.path }; } },
    Directory: { Cache: 'CACHE' }, Encoding: { UTF8: 'utf8' },
    Share: { share: async (o) => calls.push('share:' + o.url) },
    gps: (lat, lon) => gpsCb({ latitude: lat, longitude: lon, accuracy: 8, speed: 31, time: Date.now() }),
  };
  return C;
}

let pass = 0, fail = 0;
async function test(n, f) { try { await f(); pass++; console.log('  ok  ' + n); } catch (e) { fail++; console.log('  FAIL ' + n + '\n       ' + e.message); } }

(async () => {
  console.log('Android app (simulated native plugins)');
  const C = fakeCap();
  const dom = new JSDOM(html, { url: 'https://localhost/', runScripts: 'dangerously', pretendToBeVisual: true,
    beforeParse(w) { w.EVCap = C; w.TextEncoder = TextEncoder; w.TextDecoder = TextDecoder; w.DataView = DataView; } });
  const w = dom.window, $ = (id) => w.document.getElementById(id);

  await test('shows Android app label and native Bluetooth text', () => {
    assert.match($('ver').textContent, /Android app/);
    assert.match($('obdSupport').textContent, /Android app: Bluetooth is built in/);
  });
  await test('dongle connects over native BLE using the listed FFF1/FFF2 channels and reads the car', async () => {
    $('btnObd').click();
    await wait(700);
    assert.ok(C.calls.includes('connect:AA:BB') && C.calls.includes('notify:fff1') && C.calls.includes('write:fff2'), C.calls.join(','));
    assert.match($('obdStatus').textContent, /Dongle connected \(OBDII v2\.2\)/, $('obdStatus').textContent);
    assert.match($('obdRaw').textContent, /using service fff0, receive fff1, send fff2/);
    assert.match($('obdTable').textContent, /80%/);       // real 0105 reply → display SOC 80%
    assert.match($('obdTable').textContent, /78\.5%/);    // 0101 byte 4 = 157 → 78.5%
    assert.strictEqual($('inSoc').value, '80');
    assert.match($('obdTable').textContent, /OBD 0 mph/); // real 0100 reply, parked
  });
  await test('Disconnect calls the native disconnect', () => {
    $('btnObdStop').click();
    assert.ok(C.calls.includes('disconnect'));
  });
  await test('Start GPS uses background tracking with a notification, and fixes move the mile', async () => {
    $('btnGps').click();
    await wait(50);
    assert.ok(C.calls.includes('notifPerm') && C.calls.includes('addWatcher:true'), C.calls.join(','));
    C.gps(42.72, -89.0); // Janesville
    assert.strictEqual($('sMile').textContent, '170');
    assert.strictEqual($('sMileSrc').textContent, 'GPS');
  });
  await test('Stop GPS removes the native watcher', async () => {
    $('btnGps').click();
    assert.ok(C.calls.includes('removeWatcher:w1'), C.calls.join(','));
  });
  await test('CSV export writes a file and opens the share sheet', async () => {
    $('btnLog').click();
    $('btnExport').click();
    await wait(50);
    assert.ok(C.calls.some((c) => /^writeFile:ev-trip-log-\d{4}-\d\d-\d\d\.csv$/.test(c)), C.calls.join(','));
    assert.ok(C.calls.some((c) => c.startsWith('share:file:///cache/')));
    assert.match(C.lastCsv, /^time_iso,direction,trip_mile/);
  });
  await test('map links are opened outside the app (no new window)', () => {
    const a = $('navRow').querySelector('a');
    assert.ok(a && /google\.com\/maps|maps\.apple\.com/.test(a.href));
    let prevented = false;
    const ev = new w.MouseEvent('click', { bubbles: true, cancelable: true });
    const origPD = ev.preventDefault.bind(ev); ev.preventDefault = () => { prevented = true; origPD(); };
    try { a.dispatchEvent(ev); } catch (e) { /* jsdom cannot navigate; fine */ }
    assert.ok(prevented, 'click should be intercepted');
  });
  w.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
