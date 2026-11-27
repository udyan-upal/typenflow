import React, { useEffect, useState } from 'react';
import type {
  AppRule,
  AppRuleMode,
  AppSettings,
  GhostColorPreset,
  HelperStatus,
  StatsSummary,
  SuggestionLength,
} from './types';

const GHOST_COLORS: Array<{
  id: GhostColorPreset;
  label: string;
  swatch: string;
  preview: string;
}> = [
  { id: 'auto', label: 'Auto', swatch: '#a1a1aa', preview: 'rgba(120, 120, 128, 0.55)' },
  { id: 'mist', label: 'Soft Mist', swatch: '#9CA3AF', preview: 'rgba(156, 163, 175, 0.72)' },
  { id: 'sky', label: 'Sky Whisper', swatch: '#7DD3FC', preview: 'rgba(125, 211, 252, 0.76)' },
  { id: 'lavender', label: 'Lavender Haze', swatch: '#C4B5FD', preview: 'rgba(196, 181, 253, 0.78)' },
];

type Tab = 'onboarding' | 'general' | 'apps' | 'shortcuts' | 'stats' | 'diagnostics';

const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'onboarding', label: 'Onboarding' },
  { id: 'general', label: 'General' },
  { id: 'apps', label: 'Apps' },
  { id: 'shortcuts', label: 'Shortcuts' },
  { id: 'stats', label: 'Stats' },
  { id: 'diagnostics', label: 'Diagnostics' },
];

export default function App() {
  const initialTab: Tab =
    new URLSearchParams(window.location.search).get('view') === 'onboarding'
      ? 'onboarding'
      : 'general';

  const [tab, setTab] = useState<Tab>(initialTab);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [status, setStatus] = useState<HelperStatus | null>(null);
  const [apps, setApps] = useState<AppRule[]>([]);
  const [stats, setStats] = useState<StatsSummary | null>(null);
  const [diagnostics, setDiagnostics] = useState<Record<string, unknown> | null>(null);
  const [copied, setCopied] = useState(false);

  const loadAll = async () => {
    const [s, st, ap, stat] = await Promise.all([
      window.typenflow.getSettings(),
      window.typenflow.getStatus(),
      window.typenflow.listApps(),
      window.typenflow.getStats(),
    ]);
    setSettings(s);
    setStatus(st);
    setApps(ap);
    setStats(stat);
  };

  useEffect(() => {
    void loadAll();
    const offStatus = window.typenflow.onStatusChanged((next) => {
      setStatus((prev) => ({ ...(prev ?? next), ...next }));
    });
    const offNav = window.typenflow.onNavigate((nextView) => {
      setTab(nextView === 'onboarding' ? 'onboarding' : 'general');
      void loadAll();
    });
    return () => {
      offStatus();
      offNav();
    };
  }, []);

  useEffect(() => {
    if (tab === 'diagnostics') {
      void window.typenflow.getDiagnostics().then(setDiagnostics);
    } else if (tab === 'stats') {
      void window.typenflow.getStats().then(setStats);
    } else if (tab === 'apps') {
      void window.typenflow.listApps().then(setApps);
    }
  }, [tab]);

  const patchSettings = async (patch: Partial<AppSettings>) => {
    const updated = await window.typenflow.updateSettings(patch);
    setSettings(updated);
  };

  if (!settings || !status) {
    return (
      <div className="flex h-screen items-center justify-center text-sm text-zinc-500">
        Loading typenflow…
      </div>
    );
  }

  return (
    <div className="flex h-screen flex-col">
      <header className="titlebar-drag flex h-11 shrink-0 items-center justify-between border-b border-zinc-200 bg-white/70 pl-20 pr-4 backdrop-blur dark:border-zinc-800 dark:bg-zinc-900/70">
        <span className="text-xs font-semibold tracking-wide text-zinc-600 dark:text-zinc-300">
          typenflow
        </span>
      </header>

      <div className="flex min-h-0 flex-1">
        <nav className="w-44 shrink-0 border-r border-zinc-200 bg-zinc-100/60 p-2 dark:border-zinc-800 dark:bg-zinc-900/40">
          <ul className="space-y-0.5">
            {TABS.map((t) => (
              <li key={t.id}>
                <button
                  onClick={() => setTab(t.id)}
                  className={`w-full rounded-md px-3 py-1.5 text-left text-xs font-medium transition ${
                    tab === t.id
                      ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                      : 'text-zinc-600 hover:bg-zinc-200/70 dark:text-zinc-400 dark:hover:bg-zinc-800'
                  }`}
                >
                  {t.label}
                </button>
              </li>
            ))}
          </ul>
        </nav>

        <main className="flex-1 overflow-y-auto p-6">
          {tab === 'onboarding' && (
            <div className="max-w-xl space-y-5">
              <div>
                <h1 className="text-base font-semibold tracking-tight">Welcome to typenflow</h1>
                <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                  100% local, system-wide AI autocomplete for macOS. No text leaves your Mac.
                </p>
              </div>

              <section className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <h2 className="text-sm font-medium">1. Accessibility permission</h2>
                    <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                      Required to read the focused text field, position ghost text, and capture Tab.
                    </p>
                  </div>
                  {status.trusted ? (
                    <span className="rounded-full bg-emerald-500/15 px-2.5 py-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                      Granted
                    </span>
                  ) : (
                    <button
                      onClick={() => void window.typenflow.promptAccessibility()}
                      className="rounded-md bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300"
                    >
                      Grant Permission
                    </button>
                  )}
                </div>
              </section>

              <section className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <h2 className="text-sm font-medium">2. Apple on-device model</h2>
                    <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                      {status.fm === 'available'
                        ? 'Apple Intelligence is ready on this Mac (macOS ' + status.macos + ').'
                        : `Status: ${status.fm}. Turn on Apple Intelligence in System Settings.`}
                    </p>
                  </div>
                  {status.fm === 'available' ? (
                    <span className="rounded-full bg-emerald-500/15 px-2.5 py-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                      Ready
                    </span>
                  ) : (
                    <button
                      onClick={() => void window.typenflow.openAppleIntelligence()}
                      className="rounded-md border border-zinc-300 px-3 py-1.5 text-xs font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
                    >
                      Open System Settings
                    </button>
                  )}
                </div>
              </section>

              <section className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
                <h2 className="text-sm font-medium">3. Try it out</h2>
                <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                  Type a sentence below and pause briefly. Press{' '}
                  <kbd className="rounded border px-1">Tab</kbd> for next word,{' '}
                  <kbd className="rounded border px-1">`</kbd> or{' '}
                  <kbd className="rounded border px-1">Shift+Tab</kbd> for the whole suggestion, or{' '}
                  <kbd className="rounded border px-1">Esc</kbd> to dismiss.
                </p>
                <textarea
                  rows={3}
                  placeholder="Thanks for sending over the..."
                  className="mt-2.5 w-full rounded-md border border-zinc-200 bg-zinc-50 p-2.5 text-sm outline-none focus:border-zinc-400 dark:border-zinc-700 dark:bg-zinc-950"
                />
              </section>

              <div className="flex items-center justify-between pt-1">
                <span className="text-xs text-zinc-500">
                  Tip: In Google Docs, enable Tools → Accessibility → Screen reader support.
                </span>
                {!settings.onboardingDone && (
                  <button
                    onClick={async () => {
                      await patchSettings({ onboardingDone: true });
                      setTab('general');
                    }}
                    className="rounded-md bg-zinc-900 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300"
                  >
                    Finish Setup
                  </button>
                )}
              </div>
            </div>
          )}

          {tab === 'general' && (
            <div className="max-w-lg space-y-5">
              <h1 className="text-base font-semibold">General</h1>

              <ToggleRow
                label="Enable autocomplete"
                description="Show inline ghost-text suggestions across allowed apps."
                checked={settings.enabled}
                onChange={(v) => void patchSettings({ enabled: v })}
              />

              <ToggleRow
                label="Launch at login"
                description="Start typenflow automatically when you log into macOS."
                checked={settings.launchAtLogin}
                onChange={(v) => void patchSettings({ launchAtLogin: v })}
              />

              <ToggleRow
                label="Tab accepts whole suggestion"
                description="Off by default: Tab accepts next word, while ` or Shift+Tab accepts the whole phrase."
                checked={settings.tabAcceptsWholeLine}
                onChange={(v) => void patchSettings({ tabAcceptsWholeLine: v })}
              />

              <ToggleRow
                label="Inline typo correction"
                description="Show a quick fix pill (e.g. teh → the) and press Tab to replace."
                checked={settings.typoFix}
                onChange={(v) => void patchSettings({ typoFix: v })}
              />

              <ToggleRow
                label="Word alternatives (1–5)"
                description="Show numbered word completions while typing mid-word."
                checked={settings.alternatives}
                onChange={(v) => void patchSettings({ alternatives: v })}
              />

              <ToggleRow
                label="Emoji picker (:)"
                description="Type :shortcode (e.g. :fire) to pick emojis with 1–5, Tab, or Enter."
                checked={settings.emoji}
                onChange={(v) => void patchSettings({ emoji: v })}
              />

              <div className="flex items-center justify-between gap-4 border-t border-zinc-200 pt-4 dark:border-zinc-800">
                <div>
                  <div className="text-sm font-medium">Suggestion length</div>
                  <div className="text-xs text-zinc-500">Short (~3 words), Medium (~8 words), Sentence.</div>
                </div>
                <select
                  value={settings.length}
                  onChange={(e) => void patchSettings({ length: e.target.value as SuggestionLength })}
                  className="rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                >
                  <option value="short">Short</option>
                  <option value="medium">Medium</option>
                  <option value="sentence">Sentence</option>
                </select>
              </div>

              <div className="space-y-2.5 border-t border-zinc-200 pt-4 dark:border-zinc-800">
                <div>
                  <div className="text-sm font-medium">Ghost text color</div>
                  <div className="text-xs text-zinc-500">
                    Pick a light tint for inline suggestions or match the active app automatically.
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {GHOST_COLORS.map((c) => {
                    const active = (settings.ghostColor ?? 'auto') === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => void patchSettings({ ghostColor: c.id })}
                        className={`inline-flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-xs font-medium transition ${
                          active
                            ? 'border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-900'
                            : 'border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800'
                        }`}
                      >
                        <span
                          className="h-3 w-3 rounded-full border border-black/15"
                          style={{ backgroundColor: c.swatch }}
                        />
                        {c.label}
                      </button>
                    );
                  })}
                </div>
                <div className="rounded-md border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-800 dark:bg-zinc-900">
                  <span>Thanks for sending over the</span>
                  <span
                    style={{
                      color:
                        GHOST_COLORS.find((c) => c.id === (settings.ghostColor ?? 'auto'))?.preview,
                    }}
                  >
                    {' '}updated report today
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between gap-4 border-t border-zinc-200 pt-4 dark:border-zinc-800">
                <div>
                  <div className="text-sm font-medium">Typing pause delay ({settings.debounceMs} ms)</div>
                  <div className="text-xs text-zinc-500">Wait time after a keystroke before requesting a completion.</div>
                </div>
                <input
                  type="range"
                  min={20}
                  max={300}
                  step={10}
                  value={settings.debounceMs}
                  onChange={(e) => void patchSettings({ debounceMs: Number(e.target.value) })}
                  className="w-36"
                />
              </div>

              <div className="border-t border-zinc-200 pt-4 dark:border-zinc-800">
                <label className="block text-sm font-medium">About me (optional prompt context)</label>
                <p className="mt-0.5 text-xs text-zinc-500">
                  Name, role, or preferred sign-off to help tailor suggestions.
                </p>
                <textarea
                  rows={2}
                  value={settings.aboutMe}
                  onChange={(e) => void patchSettings({ aboutMe: e.target.value })}
                  placeholder="e.g. Software engineer, concise tone."
                  className="mt-2 w-full rounded-md border border-zinc-300 bg-white p-2 text-xs outline-none focus:border-zinc-500 dark:border-zinc-700 dark:bg-zinc-900"
                />
              </div>
            </div>
          )}

          {tab === 'apps' && (
            <div className="max-w-xl space-y-4">
              <div>
                <h1 className="text-base font-semibold">Apps</h1>
                <p className="mt-0.5 text-xs text-zinc-500">
                  Control where typenflow is active. Password managers are always off.
                </p>
              </div>

              <div className="divide-y divide-zinc-200 rounded-lg border border-zinc-200 bg-white dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900">
                {apps.map((rule) => (
                  <div key={rule.bundleId} className="flex items-center justify-between px-3.5 py-2.5">
                    <div>
                      <div className="text-xs font-medium">{rule.name}</div>
                      <div className="text-[11px] text-zinc-500">{rule.bundleId}</div>
                    </div>
                    <select
                      value={rule.mode}
                      onChange={async (e) => {
                        const next = await window.typenflow.setAppMode(
                          rule.bundleId,
                          e.target.value as AppRuleMode,
                          rule.name
                        );
                        setApps(next);
                      }}
                      className="rounded border border-zinc-300 bg-white px-2 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                    >
                      <option value="auto">Auto</option>
                      <option value="on">Always On</option>
                      <option value="off">Off</option>
                      <option value="chat_only">Chat Only</option>
                      <option value="agent_only">Agent Only</option>
                    </select>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'shortcuts' && (
            <div className="max-w-lg space-y-4">
              <h1 className="text-base font-semibold">Shortcuts</h1>
              <div className="divide-y divide-zinc-200 rounded-lg border border-zinc-200 bg-white text-xs dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900">
                {[
                  ['Tab', settings.tabAcceptsWholeLine ? 'Accept whole suggestion / apply typo fix' : 'Accept next word / apply typo fix'],
                  ['` (Backtick)', 'Accept whole suggestion'],
                  ['Shift + Tab', 'Accept whole suggestion'],
                  ['1 – 5', 'Pick word alternative or emoji'],
                  [':shortcode', 'Open emoji picker (e.g. :fire, :rocket)'],
                  ['↑ / ↓ / Enter', 'Navigate and insert emoji'],
                  ['Esc', 'Dismiss suggestion, typo pill, or picker'],
                ].map(([keys, desc]) => (
                  <div key={keys} className="flex items-center justify-between px-4 py-3">
                    <span className="text-zinc-600 dark:text-zinc-300">{desc}</span>
                    <kbd className="rounded border border-zinc-300 bg-zinc-50 px-2 py-0.5 font-mono text-[11px] dark:border-zinc-700 dark:bg-zinc-800">
                      {keys}
                    </kbd>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'stats' && stats && (
            <div className="max-w-lg space-y-5">
              <h1 className="text-base font-semibold">Stats</h1>
              <div className="grid grid-cols-2 gap-3">
                <StatCard label="Words saved today" value={String(stats.today.wordsSaved)} />
                <StatCard label="Chars saved today" value={String(stats.today.charsSaved)} />
                <StatCard label="Avg latency today" value={`${stats.today.avgLatencyMs} ms`} />
                <StatCard label="All-time words saved" value={String(stats.allTime.wordsSaved)} />
              </div>
            </div>
          )}

          {tab === 'diagnostics' && (
            <div className="max-w-xl space-y-4">
              <div className="flex items-center justify-between">
                <h1 className="text-base font-semibold">Diagnostics</h1>
                <button
                  onClick={() => {
                    void navigator.clipboard.writeText(JSON.stringify(diagnostics ?? {}, null, 2));
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1500);
                  }}
                  className="rounded-md border border-zinc-300 px-3 py-1 text-xs font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
                >
                  {copied ? 'Copied' : 'Copy JSON'}
                </button>
              </div>
              <pre className="overflow-x-auto rounded-lg border border-zinc-200 bg-white p-4 text-xs dark:border-zinc-800 dark:bg-zinc-900">
                {JSON.stringify(diagnostics ?? status, null, 2)}
              </pre>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

function ToggleRow({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4">
      <div>
        <div className="text-sm font-medium">{label}</div>
        <div className="text-xs text-zinc-500">{description}</div>
      </div>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4 accent-zinc-900 dark:accent-zinc-100"
      />
    </label>
  );
}

function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
      <div className="text-xs text-zinc-500">{label}</div>
      <div className="mt-1 text-2xl font-semibold tracking-tight">{value}</div>
    </div>
  );
}
