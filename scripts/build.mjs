import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const dist = path.join(root, 'dist');

const watch = process.argv.includes('--watch');

function copyAssets() {
  // Overlay static files
  fs.mkdirSync(path.join(dist, 'overlay'), { recursive: true });
  fs.copyFileSync(
    path.join(root, 'src/overlay/index.html'),
    path.join(dist, 'overlay/index.html')
  );
  fs.copyFileSync(
    path.join(root, 'src/overlay/overlay.css'),
    path.join(dist, 'overlay/overlay.css')
  );

  // SQL migrations
  const migSrc = path.join(root, 'src/main/db/migrations');
  const migDst = path.join(dist, 'main/db/migrations');
  fs.mkdirSync(migDst, { recursive: true });
  for (const file of fs.readdirSync(migSrc)) {
    if (file.endsWith('.sql')) {
      fs.copyFileSync(path.join(migSrc, file), path.join(migDst, file));
    }
  }

  // Tray icon assets
  const assetsSrc = path.join(root, 'assets');
  const assetsDst = path.join(dist, 'assets');
  if (fs.existsSync(assetsSrc)) {
    fs.mkdirSync(assetsDst, { recursive: true });
    for (const file of fs.readdirSync(assetsSrc)) {
      if (file.startsWith('trayTemplate') && file.endsWith('.png')) {
        fs.copyFileSync(path.join(assetsSrc, file), path.join(assetsDst, file));
      }
    }
  }
}

const commonOptions = {
  bundle: true,
  sourcemap: true,
  logLevel: 'info',
};

const targets = [
  {
    ...commonOptions,
    entryPoints: [path.join(root, 'src/main/index.ts')],
    outfile: path.join(dist, 'main/index.js'),
    platform: 'node',
    format: 'cjs',
    external: ['electron', 'node:sqlite'],
  },
  {
    ...commonOptions,
    entryPoints: [path.join(root, 'src/preload/overlay.ts')],
    outfile: path.join(dist, 'preload/overlay.js'),
    platform: 'node',
    format: 'cjs',
    external: ['electron'],
  },
  {
    ...commonOptions,
    entryPoints: [path.join(root, 'src/preload/settings.ts')],
    outfile: path.join(dist, 'preload/settings.js'),
    platform: 'node',
    format: 'cjs',
    external: ['electron'],
  },
  {
    ...commonOptions,
    entryPoints: [path.join(root, 'src/overlay/overlay.ts')],
    outfile: path.join(dist, 'overlay/overlay.js'),
    platform: 'browser',
    format: 'iife',
  },
];

async function run() {
  copyAssets();
  if (watch) {
    const contexts = await Promise.all(targets.map((t) => esbuild.context(t)));
    await Promise.all(contexts.map((c) => c.watch()));
    console.log('[build] Watching Electron main/preload/overlay...');
  } else {
    await Promise.all(targets.map((t) => esbuild.build(t)));
    console.log('[build] Electron main/preload/overlay built.');
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
