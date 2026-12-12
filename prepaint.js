/* Applies the saved colours before the first paint, so nothing flashes. A plain script (not a module) so it can run at once. */
try {
  var raw = localStorage.getItem('expense-tracker.prefs');
  var s;
  if (raw) s = JSON.parse(raw) || {};
  else s = (JSON.parse(localStorage.getItem('expense-tracker.v1') || '{}').settings) || {};
  var r = document.documentElement;
  if (s.look === 'gold' || s.look === 'cobalt' || s.look === 'obsidian') r.dataset.look = s.look;
  if (s.look !== 'cobalt' && s.look !== 'obsidian' && (s.theme === 'light' || s.theme === 'dark')) r.dataset.theme = s.theme;
  // the browser bar takes the page colour; a dark page gets light clock and battery icons on an iPhone
  var dark = s.look === 'gold' || s.look === 'obsidian' || (s.look !== 'cobalt' && (s.theme === 'dark' || (s.theme !== 'light' && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches)));
  document.querySelector('meta[name="theme-color"]').content = s.look === 'gold' ? '#121110' : s.look === 'obsidian' ? '#0E1114' : dark ? '#14121B' : s.look === 'cobalt' ? '#F2F5FA' : '#F5F3FA';
  var sb = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]'); if (sb) sb.content = dark ? 'black-translucent' : 'default';
} catch (e) {}
