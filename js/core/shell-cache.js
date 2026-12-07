/* NOES — instant page frame.
 * Loaded as a classic script right after <div id="app"> so it runs before the first paint. It draws the top bar and
 * sidebar saved from the previous page of this tab (sessionStorage), so moving between menus does not flash a blank
 * page while the login is being checked. ui.js renderShell() then replaces it with the real, freshly built frame.
 * The copy is our own serialized DOM (text already escaped); it is wiped on sign-out with the rest of sessionStorage. */
(function () {
  'use strict';
  try {
    if (localStorage.getItem('noes-nav-collapsed') === 'true') document.documentElement.classList.add('nav-collapsed');
  } catch (e) { /* storage unavailable */ }
  var html = null;
  try { html = sessionStorage.getItem('noes-shell'); } catch (e) { return; }
  var app = document.getElementById('app');
  if (!html || !app) return;
  app.innerHTML = html;
  var main = app.querySelector('.content');
  if (main) main.innerHTML = '<div class="shell-wait" aria-label="กำลังโหลด"><div class="spinner"></div></div>';
  app.setAttribute('data-cached-shell', '');
})();
