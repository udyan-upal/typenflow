import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface InstalledApp {
  bundleId: string;
  name: string;
  appPath: string;
}

const APP_DIRS = [
  '/Applications',
  '/System/Applications',
  '/System/Applications/Utilities',
  path.join(os.homedir(), 'Applications'),
];

const IGNORED_BUNDLE_IDS = new Set([
  'com.apple.archiveutility',
  'com.apple.loginwindow',
  'com.apple.Spotlight',
  'com.apple.controlcenter',
  'com.apple.notificationcenterui',
  'com.apple.SystemUIServer',
  'com.apple.dock',
  'com.apple.finder',
]);

let cachedApps: InstalledApp[] | null = null;
let cachedAt = 0;
const CACHE_TTL_MS = 60_000;

function readPlistMeta(appPath: string): { bundleId: string; name: string } | null {
  const plistPath = path.join(appPath, 'Contents', 'Info.plist');
  if (!fs.existsSync(plistPath)) return null;

  try {
    const raw = execFileSync('/usr/bin/plutil', ['-convert', 'json', '-o', '-', plistPath], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 1500,
    });
    const parsed = JSON.parse(raw) as {
      CFBundleIdentifier?: string;
      CFBundleDisplayName?: string;
      CFBundleName?: string;
      LSUIElement?: boolean | string;
    };
    const bundleId = parsed.CFBundleIdentifier?.trim();
    if (!bundleId || IGNORED_BUNDLE_IDS.has(bundleId)) return null;

    const fallbackName = path.basename(appPath, '.app');
    const name = (parsed.CFBundleDisplayName || parsed.CFBundleName || fallbackName).trim();
    return { bundleId, name };
  } catch {
    return null;
  }
}

export function scanInstalledApps(forceRefresh = false): InstalledApp[] {
  const now = Date.now();
  if (!forceRefresh && cachedApps && now - cachedAt < CACHE_TTL_MS) {
    return cachedApps;
  }

  const byBundleId = new Map<string, InstalledApp>();

  for (const dir of APP_DIRS) {
    if (!fs.existsSync(dir)) continue;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (!entry.name.endsWith('.app')) continue;
      // In /System/Applications/Utilities, only surface Terminal (avoid cluttering with Disk Utility, etc.)
      if (dir === '/System/Applications/Utilities' && entry.name !== 'Terminal.app') {
        continue;
      }

      const appPath = path.join(dir, entry.name);
      const meta = readPlistMeta(appPath);
      if (!meta) continue;
      if (!byBundleId.has(meta.bundleId)) {
        byBundleId.set(meta.bundleId, {
          bundleId: meta.bundleId,
          name: meta.name,
          appPath,
        });
      }
    }
  }

  const list = Array.from(byBundleId.values()).sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
  );

  cachedApps = list;
  cachedAt = now;
  return list;
}
