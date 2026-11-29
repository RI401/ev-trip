// Runs the real page in jsdom with a simulated ELM327 BLE dongle.
// Needs jsdom:  npm i jsdom   then:  node test/obd-sim.test.js
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { JSDOM } = require('jsdom');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- fake dongle: answers ELM327 commands like a real one, with ISO-TP frames and headers on ----
function frames(id, payload) {
  const h = (b) => b.toString(16).toUpperCase().padStart(2, '0');
  const out = [[0x10 | (payload.length >> 8), payload.length & 0xff, ...payload.slice(0, 6)]];
  for (let i = 6, sn = 1; i < payload.length; i += 7, sn++) {
    const part = payload.slice(i, i + 7); while (part.length < 7) part.push(0xaa);
    out.push([0x20 | (sn & 15), ...part]);
  }
  return out.map((l) => id + l.map(h).join('')).join('\r');
}
function carPayload(pid) {
  if (pid === '220101') { const d = new Array(60).fill(0); d[4] = 150; d[10] = 0xfb; d[11] = 0x2e; d[12] = 0x1b; d[13] = 0x64; d[14] = 12; d[15] = 0xfd; return frames('7EC', [0x62, 1, 1, ...d]); }
  if (pid === '220105') { const d = new Array(46).fill(0); d[31] = 152; d[25] = 3; d[26] = 0xe8; return frames('7EC', [0x62, 1, 5, ...d]); }
  if (pid === '220100') { const d = new Array(32).fill(0); d[29] = 105; return frames('7BB', [0x62, 1, 0, ...d]); }
  return 'NO DATA';
}
function fakeBluetooth({ fail, bluefy } = {}) {
  const calls = [];
  let listener = null, header = '7E4';
  const reply = (txt) => setTimeout(() => {
    const bytes = new TextEncoder().encode(txt + '\r\r>');
    for (let i = 0; i < bytes.length; i += 20) {
      const v = new DataView(bytes.slice(i, i + 20).buffer);
      listener && listener({ target: { value: v } });
    }
  }, 5);
  const ch = {
    uuid: '0000ffe1-0000-1000-8000-00805f9b34fb',
    properties: { notify: true, write: true, writeWithoutResponse: true },
    addEventListener: (t, f) => { if (t === 'characteristicvaluechanged') listener = f; },
    startNotifications: async () => ch,
    writeValueWithoutResponse: async (chunk) => {
      const cmd = new TextDecoder().decode(chunk).trim();
      calls.push(cmd);
      if (cmd === 'ATZ') return reply('\r\rELM327 v1.5');
      if (cmd.startsWith('ATSH')) header = cmd.slice(4);
      if (cmd.startsWith('AT')) return reply('OK');
      return reply(carPayload(cmd));
    },
  };
  // Bluefy-like Veepeak: service FFF0 reported as "FFF0", separate FFF1 (notify) / FFF2 (write) channels,
  // only writeValue(), and getCharacteristics() that hangs ('hang') or returns channels without flags ('noprops').
  const F = (x) => `0000${x}-0000-1000-8000-00805f9b34fb`;
  const rxCh = { uuid: 'FFF1', properties: { notify: true }, addEventListener: ch.addEventListener, startNotifications: async () => rxCh };
  const txCh = { uuid: 'FFF2', properties: { write: true }, writeValue: ch.writeValueWithoutResponse };
  const bareRx = { uuid: 'FFF1', addEventListener: ch.addEventListener, startNotifications: async () => bareRx };
  const bareTx = { uuid: 'FFF2', writeValue: ch.writeValueWithoutResponse };
  const fff0 = {
    uuid: 'FFF0',
    getCharacteristics: () => (bluefy === 'hang' ? new Promise(() => {}) : Promise.resolve([bareRx, bareTx])),
    getCharacteristic: async (u) => { calls.push('getCharacteristic:' + u.slice(4, 8)); if (u === F('fff1')) return rxCh; if (u === F('fff2')) return txCh; throw 2; },
  };
  const device = {
    name: bluefy ? 'VEEPEAK' : 'IOS-Vlink',
    addEventListener() {},
    gatt: {
      connected: true,
      connect: async () => ({
        getPrimaryService: async (u) => { if (bluefy) { if (u === F('fff0')) return fff0; throw 2; } if (u === '0000ffe0-0000-1000-8000-00805f9b34fb') return { uuid: u, getCharacteristics: async () => [ch] }; throw new Error('NotFoundError'); },
      }),
      disconnect() { this.connected = false; },
    },
  };
  return {
    calls,
    bt: {
      requestDevice: async (opts) => {
        calls.push('requestDevice:' + (opts.acceptAllDevices ? 'all' : 'filtered'));
        if (fail === 'bare2') throw 2;
        if (fail) { const e = new Error('User cancelled the requestDevice() chooser.'); e.name = 'NotFoundError'; throw e; }
        const bad = [...(opts.optionalServices || []), ...((opts.filters || []).flatMap((x) => x.services || []))].filter((u) => typeof u !== 'string' || u !== u.toLowerCase() || u.length !== 36);
        if (bad.length) throw 2; // behave like a strict browser that rejects short/numeric UUIDs
        return device;
      },
    },
  };
}

async function load({ bt, addLate } = {}) {
  const dom = new JSDOM(html, {
    url: 'https://example.test/ev-trip/', runScripts: 'dangerously', pretendToBeVisual: true,
    beforeParse(w) {
      w.TextEncoder = TextEncoder; w.TextDecoder = TextDecoder; w.DataView = DataView;
      if (bt && !addLate) Object.defineProperty(w.navigator, 'bluetooth', { value: bt, configurable: true });
    },
  });
  const w = dom.window;
  if (bt && addLate) Object.defineProperty(w.navigator, 'bluetooth', { value: bt, configurable: true });
  w.document.querySelector('[data-tab="obd"]').click();
  return w;
}

let pass = 0, fail = 0;
async function test(name, fn) {
  try { await fn(); pass++; console.log('  ok  ' + name); }
  catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + e.message); }
}

(async () => {
  console.log('OBD connect flow (simulated dongle)');
  await test('Bluetooth added after page load (Bluefy-style): button still works and data flows', async () => {
    const f = fakeBluetooth();
    const w = await load({ bt: f.bt, addLate: true });
    const $ = (id) => w.document.getElementById(id);
    assert.ok(!$('btnObd').disabled, 'Connect button is disabled');
    $('btnObd').click();
    await wait(600);
    assert.strictEqual(f.calls[0], 'requestDevice:all');
    assert.ok(f.calls.includes('ATZ') && f.calls.includes('220101') && f.calls.includes('220105') && f.calls.includes('220100'), f.calls.join(','));
    assert.match($('obdStatus').textContent, /Dongle connected \(ELM327 v1\.5\)/);
    assert.match($('obdTable').textContent, /76%/);         // display SOC
    assert.match($('obdTable').textContent, /75%/);         // BMS SOC
    assert.match($('obdTable').textContent, /701\.2 V/);
    assert.strictEqual($('inSoc').value, '76', 'SOC box not filled from OBD');
    assert.strictEqual($('inPackF').value, '40', 'pack temp not filled (avg of -3 and 12 C = 40 F)');
    assert.strictEqual($('sSocSrc').textContent, 'OBD');
    $('btnObdStop').click();
    assert.ok(!$('btnObd').disabled && !$('btnObd2').disabled);
    w.close();
  });
  await test('"Other search" uses name/service filters', async () => {
    const f = fakeBluetooth();
    const w = await load({ bt: f.bt });
    w.document.getElementById('btnObd2').click();
    await wait(600);
    assert.strictEqual(f.calls[0], 'requestDevice:filtered');
    assert.match(w.document.getElementById('obdStatus').textContent, /connected/);
    w.close();
  });
  await test('empty/cancelled list shows a plain message in the OBD tab and re-enables buttons', async () => {
    const f = fakeBluetooth({ fail: true });
    const w = await load({ bt: f.bt });
    const $ = (id) => w.document.getElementById(id);
    $('btnObd').click();
    await wait(100);
    assert.match($('obdStatus').textContent, /closed without picking a dongle/);
    assert.match($('obdStatus').textContent, /Car Scanner fully closed/);
    assert.ok(!$('btnObd').disabled && !$('btnObd2').disabled);
    w.close();
  });
  await test('browser rejects with a bare number: message names the step and the code', async () => {
    const f = fakeBluetooth({ fail: 'bare2' });
    const w = await load({ bt: f.bt });
    const $ = (id) => w.document.getElementById(id);
    $('btnObd').click();
    await wait(100);
    assert.match($('obdStatus').textContent, /^Failed at "open device list" \(code 2\)\./);
    assert.match($('obdRaw').textContent, /step: open device list/);
    w.close();
  });
  await test('raw log lists the services tried and the channels found', async () => {
    const f = fakeBluetooth();
    const w = await load({ bt: f.bt });
    w.document.getElementById('btnObd').click();
    await wait(600);
    const raw = w.document.getElementById('obdRaw').textContent;
    assert.match(raw, /services not on this dongle: fff0:/);
    assert.match(raw, /using service ffe0 /);
    assert.match(raw, /channels: ffe1\[notify\/write\/writeWithoutResponse\]/);
    w.close();
  });
  await test('Bluefy + Veepeak: channel listing hangs, falls back to FFF1/FFF2 and reads the car', async () => {
    const f = fakeBluetooth({ bluefy: 'hang' });
    const w = await load({ bt: f.bt, addLate: true });
    const $ = (id) => w.document.getElementById(id);
    $('btnObd').click();
    await wait(7000);
    const raw = $('obdRaw').textContent;
    assert.match(raw, /using service fff0 \(browser calls it FFF0\)/);
    assert.match(raw, /Failed at "read data channels" \(TimeoutError: no answer after 6 s\)/);
    assert.ok(f.calls.includes('getCharacteristic:fff1') && f.calls.includes('getCharacteristic:fff2'), f.calls.join(','));
    assert.match($('obdStatus').textContent, /Dongle connected/, $('obdStatus').textContent);
    assert.strictEqual($('inSoc').value, '76');
    w.close();
  });
  await test('Bluefy + Veepeak: channels listed without property flags, picked by name', async () => {
    const f = fakeBluetooth({ bluefy: 'noprops' });
    const w = await load({ bt: f.bt });
    const $ = (id) => w.document.getElementById(id);
    $('btnObd').click();
    await wait(800);
    assert.match($('obdRaw').textContent, /channels: fff1\[no flags\] fff2\[no flags\]/);
    assert.match($('obdStatus').textContent, /Dongle connected/, $('obdStatus').textContent);
    assert.strictEqual($('inSoc').value, '76');
    w.close();
  });
  await test('no Bluetooth at all: tap explains to use Bluefy', async () => {
    const w = await load({});
    const $ = (id) => w.document.getElementById(id);
    $('btnObd').click();
    assert.match($('obdStatus').textContent, /Bluefy/);
    w.close();
  });
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
