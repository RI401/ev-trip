// Runs the page in jsdom and drives the Plan screen.  Needs jsdom:  node test/ui.test.js
const fs = require('fs'), path = require('path'), assert = require('assert');
const { JSDOM } = require('jsdom');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const dom = new JSDOM(html, { url: 'https://example.test/ev-trip/', runScripts: 'dangerously', pretendToBeVisual: true });
const w = dom.window, $ = (id) => w.document.getElementById(id);
const type = (id, v) => { $(id).value = v; $(id).dispatchEvent(new w.Event('input')); };
let pass = 0, fail = 0;
const test = (n, f) => { try { f(); pass++; console.log('  ok  ' + n); } catch (e) { fail++; console.log('  FAIL ' + n + '\n       ' + e.message); } };

console.log('Plan screen');
test('starts outbound, 328 mi, To Metamora highlighted', () => {
  assert.match($('title').textContent, /Wausau → Metamora/);
  assert.strictEqual($('sLeft').textContent, '328');
  assert.ok($('dirOut').classList.contains('on'));
});
test('extra miles add to the total', () => {
  type('inWExtra', '6'); type('inMExtra', '4');
  assert.strictEqual($('sLeft').textContent, '338');
});
test('switching to return flips title, resets position and SOC, stops in return order', () => {
  type('inSoc', '55');
  $('dirBack').click();
  assert.match($('title').textContent, /Metamora → Wausau/);
  assert.ok($('dirBack').classList.contains('on'));
  assert.strictEqual($('sMile').textContent, '0');
  assert.strictEqual($('inSoc').value, '100');
  const plan = $('plan').textContent;
  assert.match(plan, /Arrive Wausau with/);
  // Stops must appear in return order (Rochelle → Janesville → Madison), whichever the optimizer picks.
  const idx = ['Rochelle', 'Janesville', 'Madison'].map((n) => plan.split('Alternatives')[0].indexOf(n)).filter((i) => i >= 0);
  assert.ok(idx.length >= 1 && idx.every((v, i) => i === 0 || v > idx[i - 1]), plan);
  assert.match($('checkpoints').textContent, /^Rochelle/);
});
test('addresses stay in localStorage and feed the Maps links', () => {
  type('inWAddr', '123 Test St, Wausau, WI');
  type('inMAddr', '9 Sample Rd, Metamora, IL');
  const st = JSON.parse(w.localStorage.getItem('evtrip.state.v2'));
  assert.strictEqual(st.wAddr, '123 Test St, Wausau, WI');
  assert.match($('lnkWMiles').href, /saddr=123%20Test%20St/);
  assert.match($('lnkMMiles').href, /daddr=9%20Sample%20Rd/);
  assert.match($('navRow').innerHTML, /daddr=123%20Test%20St/);       // return trip → navigate to Wausau address
  assert.match($('navRow').textContent, /your Wausau address/);
  assert.ok(!html.includes('123 Test St'), 'address must not be in the code');
});
test('next-charger Navigate button points at the first planned stop', () => {
  const first = $('plan').querySelector('.stop b').textContent;
  const addr = { Rochelle: '41.9355%2C-89.0175', Janesville: '2081%20Morse%20St', Madison: '4198%20Nakoosa', Plover: '44.4279%2C-89.5152' }[first.split(' ')[0]];
  assert.ok(addr, first);
  assert.ok($('navRow').innerHTML.includes('daddr=' + addr), $('navRow').innerHTML);
});
test('Reached charger on the return logs Rochelle at trip mile ~104 and direction back', () => {
  type('inLeft', String(338 - 104));
  $('btnReached').click();
  const log = JSON.parse(w.localStorage.getItem('evtrip.log.v1'));
  const p = log[log.length - 1];
  assert.strictEqual(p.dir, 'back'); assert.strictEqual(p.event, 'arrive');
  assert.match(p.stop, /Rochelle/); assert.strictEqual(p.mile, 104);
});
test('switching back to outbound restores the outbound title and plan', () => {
  $('dirOut').click();
  assert.match($('title').textContent, /Wausau → Metamora/);
  assert.match($('plan').textContent, /Arrive Metamora with/);
  assert.match($('checkpoints').textContent, /^Stevens Point/);
});
test('Android gets Google Maps links', () => {
  const d2 = new JSDOM(html, { url: 'https://example.test/ev-trip/', runScripts: 'dangerously', pretendToBeVisual: true,
    beforeParse(win) { Object.defineProperty(win.navigator, 'userAgent', { value: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36' }); } });
  const g = (id) => d2.window.document.getElementById(id);
  assert.match(g('navRow').innerHTML, /google\.com\/maps\/dir\/\?api=1&amp;destination=/);
  assert.match(g('lnkWMiles').href, /google\.com\/maps\/dir\/\?api=1&origin=/);
  assert.match(g('chargerList').innerHTML, /google\.com\/maps\/dir/);
  d2.window.close();
});
test('iPhone gets Apple Maps links', () => {
  assert.match($('navRow').innerHTML, /maps\.apple\.com/);
});
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
