import React, { useEffect, useState } from 'react';
import type {
  AppRule,
  AppRuleMode,
  AppSettings,
  GhostColorPreset,
  HelperStatus,
  StatsSummary,
  SuggestionLength,
  ThemeMode,
} from './types';

type Tab = 'onboarding' | 'general' | 'apps' | 'shortcuts' | 'stats' | 'diagnostics';

const GHOST_COLORS: Array<{
  id: GhostColorPreset;
  label: string;
  swatch: string;
  preview: string;
}> = [
  { id: 'auto', label: 'Auto', swatch: '#a1a1aa', preview: 'rgba(148, 142, 132, 0.72)' },
  { id: 'mist', label: 'Soft Mist', swatch: '#9CA3AF', preview: 'rgba(156, 163, 175, 0.75)' },
  { id: 'sky', label: 'Sky Whisper', swatch: '#7DD3FC', preview: 'rgba(125, 211, 252, 0.80)' },
  { id: 'lavender', label: 'Lavender Haze', swatch: '#C4B5FD', preview: 'rgba(196, 181, 253, 0.82)' },
  { id: 'bronze', label: 'Burnished Bronze', swatch: '#B8865B', preview: 'rgba(207, 160, 114, 0.80)' },
];

const TABS: Array<{ id: Tab; label: string; icon: React.ReactNode }> = [
  {
    id: 'onboarding',
    label: 'Onboarding',
    icon: (
      <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 3l2.5 5.5L20 11l-5.5 2.5L12 19l-2.5-5.5L4 11l5.5-2.5z" />
      </svg>
    ),
  },
  {
    id: 'general',
    label: 'General',
    icon: (
      <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="3" />
        <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
      </svg>
    ),
  },
  {
    id: 'apps',
    label: 'Apps',
    icon: (
      <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="3" width="7" height="7" rx="1.5" />
        <rect x="14" y="3" width="7" height="7" rx="1.5" />
        <rect x="3" y="14" width="7" height="7" rx="1.5" />
        <rect x="14" y="14" width="7" height="7" rx="1.5" />
      </svg>
    ),
  },
  {
    id: 'shortcuts',
    label: 'Shortcuts',
    icon: (
      <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <rect x="2" y="5" width="20" height="14" rx="2.5" />
        <path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M8 14h8" />
      </svg>
    ),
  },
  {
    id: 'stats',
    label: 'Stats',
    icon: (
      <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 20V10" />
        <path d="M10 20V4" />
        <path d="M16 20v-7" />
        <path d="M22 20v-4" />
      </svg>
    ),
  },
  {
    id: 'diagnostics',
    label: 'Diagnostics',
    icon: (
      <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 12h4l3-7 4 14 3-7h4" />
      </svg>
    ),
  },
];

function BrandLogo({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 38 38" fill="none" aria-hidden="true">
      <rect x="0.5" y="0.5" width="37" height="37" rx="9" fill="#FAF9F6" stroke="rgba(24,23,21,0.14)" strokeWidth="1" />
      <circle cx="6.2" cy="19" r="1.6" fill="#18181B" opacity="0.26" />
      <circle cx="11.2" cy="19" r="1.7" fill="#18181B" opacity="0.58" />
      <path d="M15.2 19H21.2" stroke="#18181B" strokeWidth="2.5" strokeLinecap="round" />
      <path d="M17.4 14.8L21.6 19L17.4 23.2" stroke="#18181B" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="26" y="10.8" width="4.8" height="10.6" rx="2.4" fill="#B8865B" />
      <path d="M24.2 19.3C24.2 21.8 26.1 23.6 28.4 23.6C30.7 23.6 32.6 21.8 32.6 19.3" stroke="#18181B" strokeWidth="1.7" strokeLinecap="round" opacity="0.85" />
      <path d="M28.4 23.6V27" stroke="#18181B" strokeWidth="1.7" strokeLinecap="round" opacity="0.85" />
    </svg>
  );
}

function resolveEffectiveTheme(mode: ThemeMode): 'light' | 'dark' {
  if (mode === 'light' || mode === 'dark') return mode;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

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

  // Sync Porcelain Light / Dark / System theme to <html data-theme>
  useEffect(() => {
    const mode = settings?.theme ?? 'system';
    const apply = () => {
      document.documentElement.setAttribute('data-theme', resolveEffectiveTheme(mode));
    };
    apply();

    if (mode !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [settings?.theme]);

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
      <div
        className="flex h-screen items-center justify-center text-sm"
        style={{ color: 'var(--text-secondary)' }}
      >
        Loading typenflow…
      </div>
    );
  }

  const activeGhostColor =
    GHOST_COLORS.find((c) => c.id === (settings.ghostColor ?? 'auto'))?.preview ??
    GHOST_COLORS[0].preview;

  return (
    <div className="flex h-screen flex-col">
      {/* Top macOS Titlebar */}
      <header
        className="titlebar-drag flex h-11 shrink-0 items-center justify-between pl-20 pr-4"
        style={{
          background: 'var(--sidebar-bg)',
          borderBottom: '1px solid var(--border)',
        }}
      >
        <div className="flex items-center gap-2">
          <BrandLogo size={20} />
          <span className="text-[13px] font-semibold tracking-tight">typenflow</span>
        </div>

        <div
          className="titlebar-no-drag inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium"
          style={{
            background: status.fm === 'available' ? 'var(--success-soft)' : 'var(--accent-soft)',
            color: status.fm === 'available' ? 'var(--success)' : 'var(--accent-text)',
          }}
        >
          <span
            className="h-1.5 w-1.5 rounded-full"
            style={{
              background: status.fm === 'available' ? 'var(--success)' : 'var(--accent)',
            }}
          />
          {status.fm === 'available' ? 'Apple Intelligence · Ready' : `Apple Model · ${status.fm}`}
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* Sidebar */}
        <aside
          className="flex w-48 shrink-0 flex-col justify-between p-2.5"
          style={{
            background: 'var(--sidebar-bg)',
            borderRight: '1px solid var(--border)',
          }}
        >
          <nav>
            <ul className="space-y-0.5">
              {TABS.map((t) => {
                const active = tab === t.id;
                return (
                  <li key={t.id}>
                    <button
                      onClick={() => setTab(t.id)}
                      className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] transition"
                      style={{
                        background: active ? 'var(--accent-soft)' : 'transparent',
                        color: active ? 'var(--accent-text)' : 'var(--text-secondary)',
                        fontWeight: active ? 600 : 500,
                      }}
                    >
                      {t.icon}
                      {t.label}
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>

          {/* Light / Dark / System Appearance Switcher */}
          <div
            className="pt-2.5"
            style={{ borderTop: '1px solid var(--border)' }}
          >
            <div
              className="mb-1.5 px-1 text-[11px] font-medium"
              style={{ color: 'var(--text-tertiary)' }}
            >
              Appearance
            </div>
            <div
              className="grid grid-cols-3 gap-0.5 rounded-lg p-0.5"
              style={{
                background: 'var(--surface-subtle)',
                border: '1px solid var(--border)',
              }}
            >
              {(['light', 'dark', 'system'] as ThemeMode[]).map((mode) => {
                const active = (settings.theme ?? 'system') === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => void patchSettings({ theme: mode })}
                    className="rounded-md py-1 text-[11px] font-medium capitalize transition"
                    style={{
                      background: active ? 'var(--surface)' : 'transparent',
                      color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                      boxShadow: active ? '0 1px 2px rgba(0,0,0,0.12)' : 'none',
                    }}
                  >
                    {mode}
                  </button>
                );
              })}
            </div>
          </div>
        </aside>

        {/* Main Content */}
        <main className="flex-1 overflow-y-auto px-7 py-6">
          {tab === 'onboarding' && (
            <div className="max-w-xl space-y-5">
              <div>
                <h1 className="text-lg font-semibold tracking-tight">Welcome to typenflow</h1>
                <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
                  100% local, system-wide AI autocomplete for macOS. No text leaves your Mac.
                </p>
              </div>

              <Card>
                <Row
                  title="1. Accessibility permission"
                  description="Required to read the focused text field, position ghost text, and capture Tab."
                >
                  {status.trusted ? (
                    <StatusPill>Granted ✓</StatusPill>
                  ) : (
                    <PrimaryButton onClick={() => void window.typenflow.promptAccessibility()}>
                      Grant Permission
                    </PrimaryButton>
                  )}
                </Row>

                <Row
                  title="2. Apple on-device model"
                  description={
                    status.fm === 'available'
                      ? `Apple Intelligence is ready on this Mac (macOS ${status.macos}).`
                      : `Status: ${status.fm}. Turn on Apple Intelligence in System Settings.`
                  }
                >
                  {status.fm === 'available' ? (
                    <StatusPill>Ready ✓</StatusPill>
                  ) : (
                    <SecondaryButton onClick={() => void window.typenflow.openAppleIntelligence()}>
                      Open System Settings
                    </SecondaryButton>
                  )}
                </Row>

                <div className="px-4 py-3.5">
                  <div className="text-[13px] font-medium">3. Try it out</div>
                  <p className="mt-0.5 text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                    Type a sentence below and pause briefly. Press <kbd className="tf-kbd">Tab</kbd> for next
                    word, <kbd className="tf-kbd">`</kbd> or <kbd className="tf-kbd">⇧Tab</kbd> for the whole
                    phrase, or <kbd className="tf-kbd">Esc</kbd> to dismiss.
                  </p>
                  <textarea
                    rows={3}
                    placeholder="Thanks for sending over the..."
                    className="mt-2.5 w-full rounded-lg px-3 py-2 text-sm outline-none"
                    style={{
                      background: 'var(--surface-subtle)',
                      border: '1px solid var(--border-strong)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </div>
              </Card>

              <div className="flex items-center justify-between pt-1">
                <span className="text-[11.5px]" style={{ color: 'var(--text-tertiary)' }}>
                  Tip: In Google Docs, enable Tools → Accessibility → Screen reader support.
                </span>
                {!settings.onboardingDone && (
                  <PrimaryButton
                    onClick={async () => {
                      await patchSettings({ onboardingDone: true });
                      setTab('general');
                    }}
                  >
                    Finish Setup
                  </PrimaryButton>
                )}
              </div>
            </div>
          )}

          {tab === 'general' && (
            <div className="max-w-xl">
              <div className="mb-4">
                <h1 className="text-lg font-semibold tracking-tight">General</h1>
                <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                  Tune how typenflow suggests, accepts, and styles inline ghost text.
                </p>
              </div>

              <SectionLabel>Core Behavior</SectionLabel>
              <Card>
                <ToggleRow
                  label="Enable autocomplete"
                  description="Show inline ghost-text suggestions across allowed apps."
                  checked={settings.enabled}
                  onChange={(v) => void patchSettings({ enabled: v })}
                />
                <ToggleRow
                  label="Launch at login"
                  description="Start typenflow quietly in your menu bar when you sign in."
                  checked={settings.launchAtLogin}
                  onChange={(v) => void patchSettings({ launchAtLogin: v })}
                />
                <ToggleRow
                  label="Tab accepts whole suggestion"
                  description="Off: Tab accepts next word, while ` or Shift+Tab accepts the whole phrase."
                  checked={settings.tabAcceptsWholeLine}
                  onChange={(v) => void patchSettings({ tabAcceptsWholeLine: v })}
                />
              </Card>

              <SectionLabel>Writing Aids</SectionLabel>
              <Card>
                <ToggleRow
                  label="Inline typo correction"
                  description="Show a quick fix pill (e.g. teh → the) and press Tab to replace."
                  checked={settings.typoFix}
                  onChange={(v) => void patchSettings({ typoFix: v })}
                />
                <ToggleRow
                  label="Word alternatives (1–5)"
                  description="Show numbered completions while typing mid-word."
                  checked={settings.alternatives}
                  onChange={(v) => void patchSettings({ alternatives: v })}
                />
                <ToggleRow
                  label="Emoji picker (:)"
                  description="Type :shortcode (e.g. :fire) to pick emojis with 1–5, Tab, or Enter."
                  checked={settings.emoji}
                  onChange={(v) => void patchSettings({ emoji: v })}
                />
              </Card>

              <SectionLabel>Appearance &amp; Timing</SectionLabel>
              <Card>
                <Row
                  title="Suggestion length"
                  description="Short (~3 words), Medium (~8 words), or Sentence."
                >
                  <div
                    className="inline-flex gap-0.5 rounded-lg p-0.5"
                    style={{
                      background: 'var(--surface-subtle)',
                      border: '1px solid var(--border)',
                    }}
                  >
                    {(['short', 'medium', 'sentence'] as SuggestionLength[]).map((len) => {
                      const active = settings.length === len;
                      return (
                        <button
                          key={len}
                          type="button"
                          onClick={() => void patchSettings({ length: len })}
                          className="rounded-md px-2.5 py-1 text-xs font-medium capitalize transition"
                          style={{
                            background: active ? 'var(--surface)' : 'transparent',
                            color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                            boxShadow: active ? '0 1px 2px rgba(0,0,0,0.12)' : 'none',
                          }}
                        >
                          {len}
                        </button>
                      );
                    })}
                  </div>
                </Row>

                <Row
                  title={`Typing pause delay (${settings.debounceMs} ms)`}
                  description="Wait time after a keystroke before requesting a completion."
                >
                  <input
                    type="range"
                    min={20}
                    max={300}
                    step={10}
                    value={settings.debounceMs}
                    onChange={(e) => void patchSettings({ debounceMs: Number(e.target.value) })}
                    className="w-36 cursor-pointer"
                    style={{ accentColor: 'var(--accent)' }}
                  />
                </Row>

                <div
                  className="space-y-2.5 px-4 py-3.5"
                  style={{ borderBottom: '1px solid var(--border)' }}
                >
                  <div>
                    <div className="text-[13px] font-medium">Ghost text color</div>
                    <div className="mt-0.5 text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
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
                          className="inline-flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium transition"
                          style={{
                            background: active ? 'var(--accent-soft)' : 'var(--surface-subtle)',
                            border: `1px solid ${active ? 'var(--accent)' : 'var(--border-strong)'}`,
                            color: active ? 'var(--accent-text)' : 'var(--text-primary)',
                          }}
                        >
                          <span
                            className="h-2.5 w-2.5 rounded-full border border-black/15"
                            style={{ backgroundColor: c.swatch }}
                          />
                          {c.label}
                        </button>
                      );
                    })}
                  </div>
                  <div
                    className="flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs"
                    style={{
                      background: 'var(--surface-subtle)',
                      border: '1px solid var(--border)',
                    }}
                  >
                    <span>
                      Thanks for sending over the
                      <span style={{ color: activeGhostColor }}> updated report today</span>
                    </span>
                    <kbd className="tf-kbd !px-1 !py-0 !text-[10px]">⇥</kbd>
                  </div>
                </div>

                <div className="px-4 py-3.5">
                  <label className="block text-[13px] font-medium">About me (optional context)</label>
                  <p className="mt-0.5 text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                    Name, role, or preferred sign-off to help tailor suggestions.
                  </p>
                  <textarea
                    rows={2}
                    value={settings.aboutMe}
                    onChange={(e) => void patchSettings({ aboutMe: e.target.value })}
                    placeholder="e.g. Software engineer, concise tone."
                    className="mt-2 w-full rounded-lg px-3 py-2 text-xs outline-none"
                    style={{
                      background: 'var(--surface-subtle)',
                      border: '1px solid var(--border-strong)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </div>
              </Card>
            </div>
          )}

          {tab === 'apps' && (
            <div className="max-w-xl space-y-4">
              <div>
                <h1 className="text-lg font-semibold tracking-tight">Apps</h1>
                <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                  Control where typenflow is active. Password managers and secure fields are always off.
                </p>
              </div>

              <Card>
                {apps.map((rule) => (
                  <Row key={rule.bundleId} title={rule.name} description={rule.bundleId}>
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
                      className="rounded-lg px-2.5 py-1 text-xs outline-none"
                      style={{
                        background: 'var(--surface-subtle)',
                        border: '1px solid var(--border-strong)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      <option value="auto">Auto</option>
                      <option value="on">Always On</option>
                      <option value="off">Off</option>
                      <option value="chat_only">Chat Only</option>
                      <option value="agent_only">Agent Only</option>
                    </select>
                  </Row>
                ))}
              </Card>
            </div>
          )}

          {tab === 'shortcuts' && (
            <div className="max-w-xl space-y-4">
              <div>
                <h1 className="text-lg font-semibold tracking-tight">Shortcuts</h1>
                <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                  Keys are only captured while a suggestion, typo pill, or picker is visible.
                </p>
              </div>

              <Card>
                {[
                  [
                    'Tab',
                    settings.tabAcceptsWholeLine
                      ? 'Accept whole suggestion / apply typo fix'
                      : 'Accept next word / apply typo fix',
                  ],
                  ['` (Backtick)', 'Accept whole suggestion'],
                  ['⇧ Tab', 'Accept whole suggestion'],
                  ['1 – 5', 'Pick word alternative or emoji'],
                  [':shortcode', 'Open emoji picker (e.g. :fire, :rocket)'],
                  ['↑ / ↓ / ↵', 'Navigate and insert emoji'],
                  ['Esc', 'Dismiss suggestion, typo pill, or picker'],
                ].map(([keys, desc]) => (
                  <Row key={keys} title={desc}>
                    <kbd className="tf-kbd">{keys}</kbd>
                  </Row>
                ))}
              </Card>
            </div>
          )}

          {tab === 'stats' && stats && (
            <div className="max-w-xl space-y-4">
              <div>
                <h1 className="text-lg font-semibold tracking-tight">Stats</h1>
                <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                  Stored locally in SQLite. Only counts and latency—never your typed text.
                </p>
              </div>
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
                <div>
                  <h1 className="text-lg font-semibold tracking-tight">Diagnostics</h1>
                  <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                    Runtime health for troubleshooting.
                  </p>
                </div>
                <SecondaryButton
                  onClick={() => {
                    void navigator.clipboard.writeText(JSON.stringify(diagnostics ?? {}, null, 2));
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1500);
                  }}
                >
                  {copied ? 'Copied ✓' : 'Copy JSON'}
                </SecondaryButton>
              </div>
              <Card>
                <pre
                  className="overflow-x-auto p-4 text-xs leading-relaxed"
                  style={{ fontFamily: 'var(--font-mono)', color: 'var(--text-secondary)' }}
                >
                  {JSON.stringify(diagnostics ?? status, null, 2)}
                </pre>
              </Card>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div
      className="mb-1.5 ml-1 mt-5 text-[11px] font-semibold uppercase tracking-wider"
      style={{ color: 'var(--text-tertiary)' }}
    >
      {children}
    </div>
  );
}

function Card({ children }: { children: React.ReactNode }) {
  return (
    <div
      className="overflow-hidden rounded-xl"
      style={{
        background: 'var(--surface)',
        border: '1px solid var(--border)',
      }}
    >
      {children}
    </div>
  );
}

function Row({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className="flex items-center justify-between gap-4 px-4 py-3 last:border-b-0"
      style={{ borderBottom: '1px solid var(--border)' }}
    >
      <div>
        <div className="text-[13px] font-medium">{title}</div>
        {description && (
          <div className="mt-0.5 text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
            {description}
          </div>
        )}
      </div>
      <div className="shrink-0">{children}</div>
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
    <label
      className="flex cursor-pointer items-center justify-between gap-4 px-4 py-3 last:border-b-0"
      style={{ borderBottom: '1px solid var(--border)' }}
    >
      <div>
        <div className="text-[13px] font-medium">{label}</div>
        <div className="mt-0.5 text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
          {description}
        </div>
      </div>
      <span className="tf-switch">
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span className="tf-switch-track" />
        <span className="tf-switch-knob" />
      </span>
    </label>
  );
}

function StatusPill({ children }: { children: React.ReactNode }) {
  return (
    <span
      className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
      style={{ background: 'var(--success-soft)', color: 'var(--success)' }}
    >
      {children}
    </span>
  );
}

function PrimaryButton({
  onClick,
  children,
}: {
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-lg px-3.5 py-1.5 text-xs font-medium text-white transition hover:opacity-90"
      style={{ background: 'var(--accent)' }}
    >
      {children}
    </button>
  );
}

function SecondaryButton({
  onClick,
  children,
}: {
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-lg px-3 py-1.5 text-xs font-medium transition"
      style={{
        background: 'var(--surface-subtle)',
        border: '1px solid var(--border-strong)',
        color: 'var(--text-primary)',
      }}
    >
      {children}
    </button>
  );
}

function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <div
      className="rounded-xl p-4"
      style={{
        background: 'var(--surface)',
        border: '1px solid var(--border)',
      }}
    >
      <div className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
        {label}
      </div>
      <div className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums">{value}</div>
    </div>
  );
}
