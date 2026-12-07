/* NOES — light/dark theme switch.
 * Loaded as a classic script in <head> (before the stylesheet) so the saved theme is applied before first paint.
 * Default is light; the choice is remembered per browser. Adds a toggle button to the top bar, the exam header
 * or the login card automatically (pages that render those later are handled by a MutationObserver). */
(function () {
  'use strict';
  var KEY = 'noes-theme';
  var root = document.documentElement;

  function read() { try { return localStorage.getItem(KEY) === 'dark' ? 'dark' : 'light'; } catch (e) { return 'light'; } }
  function save(t) { try { localStorage.setItem(KEY, t); } catch (e) { /* storage unavailable: theme lasts for this page only */ } }

  function apply(t) {
    root.setAttribute('data-theme', t);
    var btns = document.querySelectorAll('.theme-toggle');
    for (var i = 0; i < btns.length; i++) label(btns[i], t);
  }

  function label(btn, t) {
    var dark = t === 'dark';
    btn.setAttribute('aria-pressed', dark ? 'true' : 'false');
    btn.setAttribute('title', dark ? 'เปลี่ยนเป็นโหมดสว่าง' : 'เปลี่ยนเป็นโหมดมืด');
    btn.innerHTML = (dark
      ? '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="12" cy="12" r="4.5" fill="currentColor"/><g stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8"/></g></svg>'
      : '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M20.5 14.6A8.5 8.5 0 0 1 9.4 3.5a8.5 8.5 0 1 0 11.1 11.1z"/></svg>')
      + '<span class="theme-label">' + (dark ? 'โหมดสว่าง' : 'โหมดมืด') + '</span>';
  }

  function makeButton() {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn btn-ghost btn-sm theme-toggle';
    label(b, root.getAttribute('data-theme') || 'light');
    b.addEventListener('click', function () {
      var next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      save(next);
      apply(next);
    });
    return b;
  }

  function mount() {
    var hosts = document.querySelectorAll('.topbar-user, .exam-status, .login-card');
    for (var i = 0; i < hosts.length; i++) {
      var h = hosts[i];
      if (h.querySelector(':scope > .theme-toggle')) continue;
      var b = makeButton();
      if (h.classList.contains('login-card')) { b.classList.add('theme-toggle-corner'); h.prepend(b); }
      else h.prepend(b);
    }
  }

  apply(read());
  window.noesTheme = { apply: function (t) { save(t); apply(t); } };

  function start() {
    mount();
    new MutationObserver(mount).observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
