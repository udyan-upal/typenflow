import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

function runCmd(cmd, args, env = {}) {
  return spawn(cmd, args, {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, ...env },
  });
}

// 1. Build Swift helper & initial Electron bundle
const buildHelper = runCmd('bash', ['scripts/build-helper.sh']);
buildHelper.on('exit', (code) => {
  if (code !== 0) process.exit(code ?? 1);

  const buildOnce = runCmd('node', ['scripts/build.mjs']);
  buildOnce.on('exit', (bCode) => {
    if (bCode !== 0) process.exit(bCode ?? 1);

    // 2. Start Vite dev server for Settings UI
    const vite = runCmd('pnpm', ['exec', 'vite']);
    // 3. Watch Electron files
    const watcher = runCmd('node', ['scripts/build.mjs', '--watch']);
    // 4. Start Electron pointing Settings window to Vite dev server
    setTimeout(() => {
      const electron = runCmd('pnpm', ['exec', 'electron', '.'], {
        TYPENFLOW_DEV_URL: 'http://localhost:5173',
      });
      electron.on('exit', () => {
        vite.kill();
        watcher.kill();
        process.exit(0);
      });
    }, 1200);
  });
});
