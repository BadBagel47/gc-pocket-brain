// Apply the saved theme before first paint to avoid a flash. A classic script
// (not a module) so it runs before the page is drawn.
try {
  var saved = JSON.parse(localStorage.getItem('pb.settings') || '{}');
  if (['auto', 'light', 'dark'].indexOf(saved.theme) !== -1) document.documentElement.dataset.theme = saved.theme;
} catch (e) { /* storage unavailable: keep auto */ }
