const versionsEl = document.getElementById('versions');

if (versionsEl && window.versions) {
  versionsEl.textContent = `Chromium v${window.versions.chrome()} • Node.js v${window.versions.node()} • Electron v${window.versions.electron()}`;
}
