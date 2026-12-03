(function () {
  var script = document.currentScript;
  var base = script && script.src ? script.src.replace(/[^\/]*$/, '') : '';

  var EXCLUDED = ['pre-order', 'schedule-conversation', 'contact', 'privacy-policy', 'terms-and-conditions', '404'];
  var K_VISIT = 'bb-nl-visit';
  var K_DISMISSED = 'bb-nl-dismissed';
  var K_SUBSCRIBED = 'bb-nl-subscribed';
  var K_TEST = 'bb-nl-test';
  var DISMISS_MS = 30 * 24 * 60 * 60 * 1000;
  var VISIT_GAP_MS = 30 * 60 * 1000;
  var ERROR_MSG = 'That did not go through. Please try again, or email info@bbengineering.us or call 505-226-5944.';
  var SUCCESS_MSG = 'Thanks. Updates are on the way.';

  function get(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
  function set(k, v) { try { window.localStorage.setItem(k, v); } catch (e) {} }
  function del(k) { try { window.localStorage.removeItem(k); } catch (e) {} }

  var testParam = /[?&]nl-test=([^&#]*)/.exec(location.search);
  if (testParam) {
    if (testParam[1] === '0') {
      del(K_TEST);
    } else {
      set(K_TEST, '1');
      del(K_DISMISSED);
      del(K_SUBSCRIBED);
      del(K_VISIT);
    }
  }

  var standalone = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
    window.navigator.standalone === true;
  if (standalone) return;

  function blocked() {
    if (get(K_SUBSCRIBED)) return true;
    var at = parseInt(get(K_DISMISSED), 10);
    return !!at && Date.now() - at < DISMISS_MS;
  }
  if (blocked()) return;

  var page = decodeURIComponent(location.pathname.split('/').pop() || '').replace(/\.html$/, '') || 'index';
  var excluded = EXCLUDED.indexOf(page) !== -1;
  var threshold = get(K_TEST) === '1' ? 5000 : 120000;

  function readVisit(now) {
    var v = null;
    try { v = JSON.parse(get(K_VISIT)); } catch (e) {}
    if (!v || typeof v.t !== 'number' || typeof v.last !== 'number' || now - v.last > VISIT_GAP_MS) {
      return { t: 0, last: 0, shown: false };
    }
    return v;
  }

  var tabLast = Date.now();
  var timer;

  function bannerUp() {
    var b = document.querySelector('.cookie-banner');
    return !!b && !b.hidden;
  }

  function typing() {
    var a = document.activeElement;
    return !!a && a !== document.body &&
      !!a.matches && a.matches('input, textarea, select, [contenteditable=""], [contenteditable="true"]');
  }

  function tick() {
    var now = Date.now();
    if (blocked()) {
      window.clearInterval(timer);
      timer = null;
      return;
    }
    var v = readVisit(now);
    if (document.visibilityState === 'visible' && !bannerUp()) {
      v.t += Math.max(0, Math.min(now - Math.max(v.last, tabLast), 2000));
      v.last = now;
      set(K_VISIT, JSON.stringify(v));
    }
    tabLast = now;
    if (!v.shown && v.t >= threshold && !excluded && !typing()) show(v);
  }

  document.addEventListener('visibilitychange', function () { tabLast = Date.now(); });
  window.addEventListener('pagehide', function () { if (timer) tick(); });
  timer = window.setInterval(tick, 1000);

  var formsReady;
  function loadForms() {
    if (window.bbSubmitForm) return Promise.resolve();
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = base + 'forms.js';
      s.onload = resolve;
      s.onerror = reject;
      document.head.appendChild(s);
    });
  }

  function show(visit) {
    window.clearInterval(timer);
    timer = null;
    visit.shown = true;
    set(K_VISIT, JSON.stringify(visit));
    formsReady = loadForms();
    formsReady.catch(function () {});

    var mq = window.matchMedia ? window.matchMedia('(min-width: 821px)') : { matches: true };
    var returnTo = document.activeElement;
    var closeTimer;

    var backdrop = document.createElement('div');
    backdrop.className = 'nl-backdrop';

    var pop = document.createElement('div');
    pop.className = 'nl-pop';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-labelledby', 'nl-title');
    pop.innerHTML =
      '<div class="nl-photo"><img src="' + base + 'images/enabler-2-0-farm-lane.jpg" alt=""></div>' +
      '<button type="button" class="nl-close" aria-label="Close"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6L6 18"/></svg></button>' +
      '<div class="nl-body">' +
        '<span class="nl-tag">Build Updates</span>' +
        '<h2 id="nl-title">Follow the Enabler</h2>' +
        '<p class="nl-sub">Sign up to receive occasional email updates with production news, shipping dates, and new implements and accessories.</p>' +
        '<div class="nl-main">' +
          '<form data-form="newsletter">' +
            '<div class="hp-field" aria-hidden="true"><label for="hp-newsletter">Company website</label><input type="text" id="hp-newsletter" name="company_website" tabindex="-1" autocomplete="off"></div>' +
            '<input type="hidden" name="source" value="popup">' +
            '<div class="field">' +
              '<label for="nl-email">Email</label>' +
              '<div class="nl-row">' +
                '<input type="email" id="nl-email" name="email" placeholder="name@example.com" autocomplete="email" required>' +
                '<button type="submit" class="btn btn-orange">Get Updates</button>' +
              '</div>' +
            '</div>' +
          '</form>' +
          '<div class="nl-foot">' +
            '<p>Unsubscribe anytime. <a href="/privacy-policy.html">Privacy Policy</a></p>' +
            '<button type="button" class="nl-nothanks">No thanks</button>' +
          '</div>' +
        '</div>' +
        '<p class="form-success nl-success" role="status" tabindex="-1"></p>' +
      '</div>';

    function syncModal() {
      if (mq.matches) pop.setAttribute('aria-modal', 'true');
      else pop.removeAttribute('aria-modal');
    }
    syncModal();
    if (mq.addEventListener) mq.addEventListener('change', syncModal);

    document.body.appendChild(backdrop);
    document.body.appendChild(pop);

    var form = pop.querySelector('form');
    var main = pop.querySelector('.nl-main');
    var success = pop.querySelector('.nl-success');
    var btn = form.querySelector('button[type="submit"]');

    function focusables() {
      return Array.prototype.filter.call(
        pop.querySelectorAll('a[href], button, input:not([type="hidden"]):not([tabindex="-1"]), [tabindex="0"]'),
        function (el) { return !el.disabled && el.getClientRects().length > 0; }
      );
    }

    function onKey(e) {
      if (e.key === 'Escape') { close(); return; }
      if (e.key !== 'Tab' || !mq.matches) return;
      var list = focusables();
      if (!list.length) return;
      var first = list[0], lastEl = list[list.length - 1];
      var inside = pop.contains(document.activeElement);
      if (e.shiftKey && (document.activeElement === first || !inside)) {
        e.preventDefault();
        lastEl.focus();
      } else if (!e.shiftKey && (document.activeElement === lastEl || !inside)) {
        e.preventDefault();
        first.focus();
      }
    }

    function close(fromOtherTab) {
      window.clearTimeout(closeTimer);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('storage', onStorage);
      if (mq.removeEventListener) mq.removeEventListener('change', syncModal);
      var hadFocus = pop.contains(document.activeElement);
      if (backdrop.parentNode) backdrop.parentNode.removeChild(backdrop);
      if (pop.parentNode) pop.parentNode.removeChild(pop);
      if (fromOtherTab !== true) set(K_DISMISSED, String(Date.now()));
      if (hadFocus && returnTo && returnTo !== document.body && document.contains(returnTo) && returnTo.focus) {
        returnTo.focus();
      }
    }

    function onStorage(e) {
      if ((e.key === K_DISMISSED || e.key === K_SUBSCRIBED) && e.newValue) close(true);
    }

    pop.querySelector('.nl-close').addEventListener('click', function () { close(); });
    pop.querySelector('.nl-nothanks').addEventListener('click', function () { close(); });
    backdrop.addEventListener('click', function () { close(); });
    document.addEventListener('keydown', onKey);
    window.addEventListener('storage', onStorage);

    function showError() {
      var box = form.querySelector('.form-error');
      if (!box) {
        box = document.createElement('p');
        box.className = 'form-error';
        box.setAttribute('role', 'alert');
        form.appendChild(box);
      }
      box.textContent = ERROR_MSG;
    }

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var label = btn.textContent;
      btn.disabled = true;
      btn.textContent = 'Sending…';
      formsReady
        .then(function () { return window.bbSubmitForm(form); })
        .then(function (data) {
          if (!data || !data.ok) throw new Error((data && data.error) || 'failed');
          set(K_SUBSCRIBED, '1');
          main.hidden = true;
          success.textContent = SUCCESS_MSG;
          success.classList.add('show');
          success.focus();
          closeTimer = window.setTimeout(close, 5000);
        })
        .catch(function () {
          btn.disabled = false;
          btn.textContent = label;
          showError();
        });
    });

    if (mq.matches) pop.querySelector('#nl-email').focus();
  }
})();
