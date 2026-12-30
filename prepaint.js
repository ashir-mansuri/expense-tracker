/* Applies the saved colour, light or dark, and glass before the first paint, so nothing flashes. A plain script (not a module) so it can run at once. */
try {
  var raw = localStorage.getItem('expense-tracker.prefs');
  var s;
  if (raw) s = JSON.parse(raw) || {};
  else s = (JSON.parse(localStorage.getItem('expense-tracker.v1') || '{}').settings) || {};
  var r = document.documentElement;
  // Month's field in each colour, light then dark; the browser and status bar start in it (app.js keeps them in step)
  var field = { indigo: ['#FFC21A', '#000000'], cobalt: ['#1A47E0', '#0A1C66'], ocean: ['#006B75', '#00343A'], obsidian: ['#0B653A', '#04331C'], gold: ['#CE3412', '#4C1204'], rose: ['#BB1C5E', '#4A0A28'] };
  var look = field[s.look] ? s.look : 'indigo';
  if (look !== 'indigo') r.dataset.look = look;
  var dark = matchMedia('(prefers-color-scheme: dark)').matches;
  if (s.theme === 'light' || s.theme === 'dark') { r.dataset.theme = s.theme; dark = s.theme === 'dark'; }
  var g = JSON.parse(localStorage.getItem('expense-tracker.glass') || '{}');
  if (g.on !== false) r.dataset.glass = '';
  if (typeof g.level === 'number') r.style.setProperty('--gl', String(g.level / 100));
  // and the iOS 27 wallpaper's own colour, when that theme is on
  var wall = { indigo: ['#FFC233', '#0B0600'], cobalt: ['#9CC0FF', '#040820'], ocean: ['#86DFE4', '#00121A'], obsidian: ['#A2E3AC', '#011108'], gold: ['#FFA98A', '#160400'], rose: ['#FFA9CB', '#14010D'] };
  document.querySelector('meta[name="theme-color"]').content = (g.on !== false ? wall : field)[look][dark ? 1 : 0];
} catch (e) {}
