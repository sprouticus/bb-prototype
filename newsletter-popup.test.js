/* ------------------------------------------------------------------
   newsletter-popup.test.js  —  run: node newsletter-popup.test.js

   Runs the real newsletter.js in jsdom against a controlled clock and
   a captured setInterval, so each "second" is one tick. Simulated tabs
   share one localStorage that fires storage events in the other tabs,
   as a browser does, to cover the shared visit timer, the once-per-visit
   flag and closing across tabs. Proves the show rules, closing, focus
   handling and the submit path. Not appearance.
   ------------------------------------------------------------------ */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

let pass = 0, fail = 0;
function ok(name, cond, extra){
  if (cond) { pass++; console.log('ok   ' + name); }
  else { fail++; console.log('FAIL ' + name + (extra ? '  -> ' + extra : '')); }
}

const src = fs.readFileSync(path.join(__dirname, 'newsletter.js'), 'utf8');
const DAY = 864e5;
const MIN = 6e4;
const clock = { t: Date.UTC(2026, 11, 3, 12) };

function sharedStore(seed) {
  const data = new Map(Object.entries(seed || {}));
  const tabs = [];
  const writes = [];
  const make = w => ({
    get length() { return data.size; },
    key: i => [...data.keys()][i] ?? null,
    getItem: k => data.has(k) ? data.get(k) : null,
    setItem(k, v) {
      const old = data.has(k) ? data.get(k) : null;
      data.set(k, String(v));
      writes.push(k);
      tabs.forEach(o => { if (o !== w) o.dispatchEvent(new o.StorageEvent('storage', { key: k, oldValue: old, newValue: String(v) })); });
    },
    removeItem(k) {
      const old = data.has(k) ? data.get(k) : null;
      data.delete(k);
      tabs.forEach(o => { if (o !== w) o.dispatchEvent(new o.StorageEvent('storage', { key: k, oldValue: old, newValue: null })); });
    }
  });
  return { data, tabs, writes, attach(w) { tabs.push(w); return make(w); } };
}

function visit(file, opts = {}) {
  const shared = opts.shared || sharedStore(opts.local);
  const body = (opts.banner ? '<section class="cookie-banner"' + (opts.banner === 'hidden' ? ' hidden' : '') + '></section>' : '') +
    '<button id="page-btn">Page button</button><input id="page-input" type="text"><a id="page-link" href="#">x</a>';
  const dom = new JSDOM('<!DOCTYPE html><html><head></head><body>' + body + '</body></html>', {
    url: 'https://example.test/' + file + (opts.query || ''),
    runScripts: 'outside-only',
    pretendToBeVisual: true
  });
  const w = dom.window;
  const ticks = [];
  w.setInterval = fn => { ticks.push(fn); return ticks.length; };
  w.clearInterval = id => { if (id) ticks[id - 1] = null; };
  w.Date.now = () => clock.t;
  const width = opts.width || 1280;
  w.matchMedia = q => {
    let matches = false;
    if (q.includes('display-mode: standalone')) matches = !!opts.standalone;
    const m = /min-width:\s*(\d+)px/.exec(q);
    if (m) matches = width >= +m[1];
    return { matches, addEventListener() {}, removeEventListener() {} };
  };
  if (opts.iosStandalone) Object.defineProperty(w.navigator, 'standalone', { value: true });
  w.Element.prototype.getClientRects = function () {
    return this.closest('[hidden]') ? [] : [{}];
  };
  if (opts.bbSubmitForm) w.bbSubmitForm = opts.bbSubmitForm;
  Object.defineProperty(w, 'localStorage', { value: shared.attach(w), configurable: true });
  let hidden = false;
  Object.defineProperty(w.document, 'visibilityState', { get: () => hidden ? 'hidden' : 'visible' });
  w.eval(src);
  const doc = w.document;
  const p = {
    w, doc, shared,
    pop: () => doc.querySelector('.nl-pop'),
    backdrop: () => doc.querySelector('.nl-backdrop'),
    setHidden: v => { hidden = v; },
    advance(sec) {
      for (let i = 0; i < sec; i++) {
        clock.t += 1000;
        ticks.forEach(fn => fn && fn());
      }
    },
    store() {
      return { local: Object.fromEntries(shared.data) };
    },
    visitTime() {
      const v = JSON.parse(shared.data.get('bb-nl-visit') || 'null');
      return v ? v.t : 0;
    },
    tick() { ticks.forEach(fn => fn && fn()); },
    key(name, opts) {
      const e = new w.KeyboardEvent('keydown', Object.assign({ key: name, bubbles: true, cancelable: true }, opts || {}));
      (doc.activeElement || doc.body).dispatchEvent(e);
    }
  };
  return p;
}
const flush = () => new Promise(r => setTimeout(r, 0));
function together(tabs, sec) {
  for (let i = 0; i < sec; i++) {
    clock.t += 1000;
    tabs.forEach(t => t.tick());
  }
}

(async () => {

console.log('\n1. Timer and first show');
{
  const p = visit('index.html');
  p.advance(119);
  ok('nothing at 119s', !p.pop());
  p.advance(1);
  ok('popup at 120s', !!p.pop());
  ok('backdrop added', !!p.backdrop());
  ok('role="dialog"', p.pop().getAttribute('role') === 'dialog');
  const lbl = p.doc.getElementById(p.pop().getAttribute('aria-labelledby'));
  ok('labelled by the headline', lbl && lbl.textContent === 'Follow the Enabler');
  ok('aria-modal on desktop', p.pop().getAttribute('aria-modal') === 'true');
  ok('focus moves to the email field on desktop', p.doc.activeElement.id === 'nl-email');
  ok('shown flag set for the visit', JSON.parse(p.store().local['bb-nl-visit']).shown === true);
  ok('photo is decorative', p.pop().querySelector('.nl-photo img').getAttribute('alt') === '');
  ok('photo is the farm lane shot', /images\/enabler-2-0-farm-lane\.jpg$/.test(p.pop().querySelector('.nl-photo img').getAttribute('src')));
  const x = p.pop().querySelector('.nl-close');
  ok('X is a button labelled Close', x.tagName === 'BUTTON' && x.getAttribute('type') === 'button' && x.getAttribute('aria-label') === 'Close');
  ok('privacy link', p.pop().querySelector('.nl-foot a').getAttribute('href') === '/privacy-policy.html');
  const text = p.pop().textContent;
  ['Build Updates', 'Sign up to receive occasional email updates with production news, shipping dates, and new implements and accessories.',
   'Get Updates', 'Unsubscribe anytime.', 'No thanks'].forEach(s => ok('copy: ' + s.slice(0, 40), text.includes(s)));
  ok('placeholder', p.doc.getElementById('nl-email').getAttribute('placeholder') === 'name@example.com');
  ok('requests forms.js when bbSubmitForm is absent',
     [...p.doc.head.querySelectorAll('script')].some(s => /forms\.js$/.test(s.getAttribute('src'))));
  p.advance(30);
  ok('only one popup', p.doc.querySelectorAll('.nl-pop').length === 1);
}

console.log('\n2. Running total carries across pages');
{
  const a = visit('index.html');
  a.advance(70);
  ok('page 1: nothing at 70s', !a.pop());
  const s = a.store();
  ok('total saved for the visit', a.visitTime() === 70000, a.visitTime());
  const b = visit('specs.html', s);
  b.advance(49);
  ok('page 2: nothing at 70+49s', !b.pop());
  b.advance(1);
  ok('page 2: shows at 70+50s', !!b.pop());
  const c = visit('history.html', b.store());
  c.advance(400);
  ok('page 3 same visit: never again', !c.pop());
}

console.log('\n3. Only visible time counts');
{
  const p = visit('index.html');
  p.setHidden(true);
  p.advance(300);
  ok('hidden tab: nothing after 300s', !p.pop());
  ok('hidden tab: no time counted', p.visitTime() === 0);
  p.setHidden(false);
  p.advance(120);
  ok('visible again: shows after 120 visible seconds', !!p.pop());
}
{
  const p = visit('index.html');
  p.advance(10);
  clock.t += 600000;
  p.advance(1);
  ok('a long gap between ticks counts at most 2s', p.visitTime() === 12000, p.visitTime());
}

console.log('\n4. Waits for the cookie banner');
{
  const p = visit('index.html', { banner: 'shown' });
  p.advance(300);
  ok('banner up: nothing after 300s', !p.pop());
  ok('banner up: clock not running', p.visitTime() === 0);
  p.doc.querySelector('.cookie-banner').hidden = true;
  p.advance(119);
  ok('banner closed: nothing at 119s after', !p.pop());
  p.advance(1);
  ok('banner closed: shows at 120s after', !!p.pop());
}
{
  const p = visit('index.html', { banner: 'hidden' });
  p.advance(120);
  ok('hidden banner does not block', !!p.pop());
}
{
  const p = visit('index.html');
  p.advance(60);
  const b = p.doc.createElement('section');
  b.className = 'cookie-banner';
  p.doc.body.appendChild(b);
  p.advance(200);
  ok('banner reopened mid-count: paused', !p.pop() && p.visitTime() === 60000);
  b.hidden = true;
  p.advance(60);
  ok('resumes from where it paused', !!p.pop());
}

console.log('\n5. Excluded pages');
['pre-order.html', 'schedule-conversation.html', 'contact.html', 'privacy-policy.html', 'terms-and-conditions.html', '404.html', 'contact'].forEach(f => {
  const p = visit(f);
  p.advance(300);
  ok(f + ': never shows', !p.pop());
});
{
  const p = visit('pre-order.html');
  p.advance(100);
  const q = visit('index.html', p.store());
  q.advance(20);
  ok('time on an excluded page still counts toward the total', !!q.pop());
}
['index.html', '', 'enabler-2-0.html', 'history.html', 'photos.html'].forEach(f => {
  const p = visit(f);
  p.advance(120);
  ok((f || '/') + ': shows', !!p.pop());
});

console.log('\n6. Not while typing');
{
  const p = visit('index.html');
  p.doc.getElementById('page-input').focus();
  p.advance(200);
  ok('field focused: held past 120s', !p.pop());
  p.doc.getElementById('page-input').blur();
  p.advance(1);
  ok('focus leaves: shows on the next second', !!p.pop());
}
{
  const p = visit('index.html');
  p.doc.getElementById('page-btn').focus();
  p.advance(120);
  ok('a focused button does not hold it', !!p.pop());
}

console.log('\n7. Never in standalone / home-screen mode');
{
  const p = visit('index.html', { standalone: true });
  p.advance(600);
  ok('display-mode standalone: never', !p.pop());
  ok('display-mode standalone: no timer', !p.store().local['bb-nl-visit']);
  const q = visit('index.html', { iosStandalone: true });
  q.advance(600);
  ok('navigator.standalone: never', !q.pop());
}

console.log('\n8. Dismissed and subscribed flags');
{
  const p = visit('index.html', { local: { 'bb-nl-dismissed': String(clock.t - 29 * DAY) } });
  p.advance(300);
  ok('dismissed 29 days ago: no', !p.pop());
  const q = visit('index.html', { local: { 'bb-nl-dismissed': String(clock.t - 31 * DAY) } });
  q.advance(120);
  ok('dismissed 31 days ago: yes', !!q.pop());
  const r = visit('index.html', { local: { 'bb-nl-subscribed': '1' } });
  r.advance(600);
  ok('subscribed: never', !r.pop());
}

console.log('\n9. Closing');
[['X', p => p.pop().querySelector('.nl-close').click()],
 ['No thanks', p => p.pop().querySelector('.nl-nothanks').click()],
 ['backdrop', p => p.backdrop().click()],
 ['Esc', p => p.key('Escape')]].forEach(([how, act]) => {
  const p = visit('index.html');
  p.doc.getElementById('page-btn').focus();
  p.advance(120);
  act(p);
  ok(how + ': closes', !p.pop() && !p.backdrop());
  ok(how + ': counts as dismissed', p.store().local['bb-nl-dismissed'] === String(clock.t));
  ok(how + ': focus returns to where it was', p.doc.activeElement.id === 'page-btn');
  const next = visit('specs.html', { local: p.store().local });
  next.advance(300);
  ok(how + ': not again on a later visit', !next.pop());
});

console.log('\n10. Desktop focus stays inside');
{
  const p = visit('index.html');
  p.advance(120);
  const list = [...p.pop().querySelectorAll('a[href], button, input:not([type="hidden"]):not([tabindex="-1"])')];
  const first = list[0], last = list[list.length - 1];
  ok('first stop is the X', first.classList.contains('nl-close'));
  ok('last stop is No thanks', last.classList.contains('nl-nothanks'));
  ok('honeypot is not a stop', !list.some(el => el.name === 'company_website'));
  last.focus();
  p.key('Tab');
  ok('Tab from the last wraps to the first', p.doc.activeElement === first);
  p.key('Tab', { shiftKey: true });
  ok('Shift+Tab from the first wraps to the last', p.doc.activeElement === last);
  p.doc.getElementById('page-link').focus();
  p.key('Tab');
  ok('Tab from outside pulls focus back in', p.pop().contains(p.doc.activeElement));
}

console.log('\n11. Phone card');
{
  const p = visit('index.html', { width: 390 });
  p.doc.getElementById('page-btn').focus();
  p.advance(120);
  ok('shows on phone', !!p.pop());
  ok('no aria-modal on phone', !p.pop().hasAttribute('aria-modal'));
  ok('focus is not taken on phone', p.doc.activeElement.id === 'page-btn');
  p.doc.getElementById('page-link').focus();
  p.key('Tab');
  ok('Tab is not trapped on phone', p.doc.activeElement.id === 'page-link');
  p.key('Escape');
  ok('Esc closes the phone card', !p.pop());
}

console.log('\n12. Test switch');
{
  const p = visit('index.html', { local: { 'bb-nl-test': '1' } });
  p.advance(4);
  ok('test mode: nothing at 4s', !p.pop());
  p.advance(1);
  ok('test mode: shows at 5s', !!p.pop());
  const q = visit('index.html', { query: '?nl-test=1',
    local: { 'bb-nl-visit': JSON.stringify({ t: 99000, last: clock.t, shown: true }), 'bb-nl-dismissed': String(clock.t), 'bb-nl-subscribed': '1' } });
  ok('?nl-test=1 turns test mode on', q.store().local['bb-nl-test'] === '1');
  ok('?nl-test=1 clears the flags', !q.store().local['bb-nl-dismissed'] && !q.store().local['bb-nl-subscribed'] && !q.store().local['bb-nl-visit']);
  q.advance(5);
  ok('?nl-test=1 shows 5s later', !!q.pop());
  const r = visit('index.html', { query: '?nl-test=0', local: { 'bb-nl-test': '1' } });
  ok('?nl-test=0 turns it off', !r.store().local['bb-nl-test']);
  r.advance(5);
  ok('off: back to 120s', !r.pop());
  const d = visit('index.html');
  d.advance(5);
  ok('off by default', !d.pop());
}

console.log('\n13. Form markup');
{
  const p = visit('index.html');
  p.advance(120);
  const form = p.pop().querySelector('form');
  ok('data-form="newsletter"', form.getAttribute('data-form') === 'newsletter');
  ok('no data-success-target', !form.hasAttribute('data-success-target'));
  const email = form.querySelector('input[name="email"]');
  ok('email is type=email and required', email.type === 'email' && email.required);
  ok('label points at the email field', form.querySelector('label[for="nl-email"]') && email.id === 'nl-email');
  ok('hidden source=popup', form.querySelector('input[type="hidden"][name="source"]').value === 'popup');
  ok('honeypot company_website', !!form.querySelector('.hp-field input[name="company_website"]'));
  const fd = new p.w.FormData(form);
  ok('only email, source and honeypot are sent', [...fd.keys()].sort().join(',') === 'company_website,email,source', [...fd.keys()].join(','));
}

console.log('\n14. Submitting');
{
  let sent = null;
  const p = visit('index.html', { bbSubmitForm: f => { sent = f; return Promise.resolve({ ok: true }); } });
  p.advance(120);
  const form = p.pop().querySelector('form');
  form.querySelector('#nl-email').value = 'someone@example.com';
  form.dispatchEvent(new p.w.Event('submit', { cancelable: true, bubbles: true }));
  ok('button shows Sending…', form.querySelector('button[type="submit"]').textContent === 'Sending…');
  await flush();
  ok('form handed to bbSubmitForm', sent === form);
  const success = p.pop().querySelector('.nl-success');
  ok('success message shown', success.classList.contains('show') && success.textContent === 'Thanks. Updates are on the way.');
  ok('form replaced', p.pop().querySelector('.nl-main').hidden);
  ok('success has role=status', success.getAttribute('role') === 'status');
  ok('focus on the message', p.doc.activeElement === success);
  ok('subscribed flag set', p.store().local['bb-nl-subscribed'] === '1');
  const next = visit('specs.html', { local: p.store().local });
  next.advance(600);
  ok('never again after signup', !next.pop());
}
{
  const p = visit('index.html', { bbSubmitForm: () => Promise.resolve({ ok: true }) });
  p.advance(120);
  const form = p.pop().querySelector('form');
  const realTimeout = p.w.setTimeout;
  let closeFn = null, delay = 0;
  p.w.setTimeout = (fn, ms) => { closeFn = fn; delay = ms; return 1; };
  form.dispatchEvent(new p.w.Event('submit', { cancelable: true, bubbles: true }));
  await flush();
  p.w.setTimeout = realTimeout;
  ok('closes itself after a few seconds', delay >= 3000 && delay <= 6000 && typeof closeFn === 'function', delay);
  closeFn();
  ok('auto-close removes it', !p.pop());
}
for (const [label, fn] of [['rejected request', () => Promise.reject(new Error('net'))], ['ok:false', () => Promise.resolve({ ok: false })]]) {
  const p = visit('index.html', { bbSubmitForm: fn });
  p.advance(120);
  const form = p.pop().querySelector('form');
  form.dispatchEvent(new p.w.Event('submit', { cancelable: true, bubbles: true }));
  await flush();
  const err = form.querySelector('.form-error');
  ok(label + ': error message', err && err.textContent === 'That did not go through. Please try again, or email info@bbengineering.us or call 505-226-5944.');
  ok(label + ': error is an alert', err && err.getAttribute('role') === 'alert');
  ok(label + ': button usable again', !form.querySelector('button[type="submit"]').disabled && form.querySelector('button[type="submit"]').textContent === 'Get Updates');
  ok(label + ': not marked subscribed', !p.store().local['bb-nl-subscribed']);
  ok(label + ': popup stays open', !!p.pop());
}

console.log('\n15. Tabs share one visit');
{
  const shared = sharedStore();
  const a = visit('index.html', { shared });
  const b = visit('specs.html', { shared });
  b.setHidden(true);
  together([a, b], 70);
  a.setHidden(true);
  b.setHidden(false);
  together([a, b], 49);
  ok('time in one tab counts toward the other', !a.pop() && !b.pop() && a.visitTime() === 119000, a.visitTime());
  together([a, b], 1);
  ok('second tab shows at 120s combined', !!b.pop() && !a.pop());
  a.setHidden(false);
  together([a, b], 300);
  ok('first tab never shows once the second has', !a.pop());
  const c = visit('history.html', { shared });
  c.advance(300);
  ok('a new tab in the same visit never shows', !c.pop());
}
{
  const shared = sharedStore();
  const a = visit('index.html', { shared });
  const b = visit('specs.html', { shared });
  together([a, b], 60);
  ok('two visible tabs side by side do not count double', a.visitTime() === 60000, a.visitTime());
  together([a, b], 60);
  ok('...and one of them shows at 120s', !!a.pop() !== !!b.pop());
}
{
  const shared = sharedStore();
  const a = visit('index.html', { shared });
  a.advance(100);
  clock.t += 29 * MIN;
  const b = visit('specs.html', { shared });
  b.advance(19);
  ok('back within 30 minutes: same visit, nothing yet at 119s', !b.pop());
  b.advance(1);
  ok('back within 30 minutes: shows at 120s combined', !!b.pop());
}
{
  const shared = sharedStore();
  const a = visit('index.html', { shared });
  a.advance(100);
  clock.t += 31 * MIN;
  const b = visit('specs.html', { shared });
  b.advance(119);
  ok('away over 30 minutes: new visit, count restarts', !b.pop() && b.visitTime() === 119000, b.visitTime());
  b.advance(1);
  ok('away over 30 minutes: shows after a fresh 120s', !!b.pop());
}
{
  const shared = sharedStore();
  const a = visit('index.html', { shared });
  a.advance(120);
  ok('tab 1 shows', !!a.pop());
  clock.t += 31 * MIN;
  const b = visit('specs.html', { shared });
  b.advance(120);
  ok('a later visit in tab 2 shows while tab 1 still has its copy open', !!b.pop() && !!a.pop());
  const before = shared.writes.filter(k => k === 'bb-nl-dismissed').length;
  if (b.pop()) b.pop().querySelector('.nl-close').click();
  ok('closing it in tab 2 closes it in tab 1', !b.pop() && !a.pop() && !a.backdrop());
  ok('tab 1 does not write its own dismissal', shared.writes.filter(k => k === 'bb-nl-dismissed').length === before + 1);
}
{
  const shared = sharedStore();
  const a = visit('index.html', { shared });
  a.advance(120);
  clock.t += 31 * MIN;
  const b = visit('specs.html', { shared, bbSubmitForm: () => Promise.resolve({ ok: true }) });
  b.advance(120);
  const form = b.pop() ? b.pop().querySelector('form') : b.doc.createElement('form');
  form.dispatchEvent(new b.w.Event('submit', { cancelable: true, bubbles: true }));
  await flush();
  ok('signing up in tab 2 closes tab 1', !a.pop());
  ok('tab 2 keeps its thank-you message', !!b.pop() && b.pop().querySelector('.nl-success').classList.contains('show'));
}
{
  const shared = sharedStore();
  const a = visit('index.html', { shared });
  a.advance(60);
  shared.attach({ dispatchEvent() {} }).setItem('bb-nl-dismissed', String(clock.t));
  a.advance(300);
  ok('dismissed in another tab mid-count: this tab stops', !a.pop());
}

console.log('\n16. Wiring');
{
  const cfg = fs.readFileSync(path.join(__dirname, '_config.yml'), 'utf8');
  ok('_config.yml excludes this test', /^\s*-\s*newsletter-popup\.test\.js\s*$/m.test(cfg));
  const pages = fs.readdirSync(__dirname).filter(f => f.endsWith('.html'));
  pages.forEach(f => {
    const h = fs.readFileSync(path.join(__dirname, f), 'utf8');
    if (!/src="\/?nav\.js"/.test(h) || f === '404.html') return;
    ok(f + ' loads newsletter.js once', (h.match(/src="newsletter\.js"/g) || []).length === 1);
  });
  ok('no sessionStorage left in newsletter.js', !/sessionStorage/.test(src));
  ok('no comments in newsletter.js', !/\/\*|\/\/\s/.test(src.replace(/https?:\/\/|'[^']*'|"[^"]*"/g, '')));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
})();
