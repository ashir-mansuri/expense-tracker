/* Applies the saved colours before the first paint, so nothing flashes. A plain script (not a module) so it can run at once. */
try {
  var raw = localStorage.getItem('expense-tracker.prefs');
  var s;
  if (raw) s = JSON.parse(raw) || {};
  else s = (JSON.parse(localStorage.getItem('expense-tracker.v1') || '{}').settings) || {};
  var r = document.documentElement;
  if (s.look === 'gold' || s.look === 'cobalt' || s.look === 'obsidian') r.dataset.look = s.look;
  // every look is dark except Daylight; the browser bar takes the page colour, and a dark page gets light clock and battery icons on an iPhone
  var dark = s.look !== 'cobalt';
  document.querySelector('meta[name="theme-color"]').content = s.look === 'gold' ? '#0E0D0A' : s.look === 'obsidian' ? '#090D0C' : s.look === 'cobalt' ? '#F2F3F6' : '#0B0C0F';
  var sb = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]'); if (sb) sb.content = dark ? 'black-translucent' : 'default';
} catch (e) {}
