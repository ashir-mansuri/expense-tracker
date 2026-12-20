/* Applies the saved theme and glass before the first paint, so nothing flashes. A plain script (not a module) so it can run at once. */
try {
  var raw = localStorage.getItem('expense-tracker.prefs');
  var s;
  if (raw) s = JSON.parse(raw) || {};
  else s = (JSON.parse(localStorage.getItem('expense-tracker.v1') || '{}').settings) || {};
  var r = document.documentElement;
  // page colour of each theme (Graphite, the default, is black); the browser bar takes it, and a dark page gets light clock and battery icons on an iPhone
  var paper = { cobalt: '#F7F7F7', ocean: '#010D16', obsidian: '#020F07', gold: '#150702', rose: '#15060C' };
  if (paper[s.look]) r.dataset.look = s.look;
  if (s.look === 'ocean' || s.look === 'obsidian' || s.look === 'gold' || s.look === 'rose') r.setAttribute('data-vivid', '');
  var g = JSON.parse(localStorage.getItem('expense-tracker.glass') || '{}');
  if (g.on) { r.setAttribute('data-glass', ''); r.style.setProperty('--gl', String((typeof g.level === 'number' ? g.level : 50) / 100)); }
  document.querySelector('meta[name="theme-color"]').content = paper[s.look] || '#000000';
  var sb = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]'); if (sb) sb.content = s.look === 'cobalt' ? 'default' : 'black-translucent';
} catch (e) {}
