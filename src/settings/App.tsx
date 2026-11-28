import React, { useEffect, useMemo, useState } from 'react';
import type {
  AppRule,
  AppRuleMode,
  AppSettings,
  CodeEditorMode,
  GhostColorPreset,
  HelperStatus,
  PersonalizationData,
  Snippet,
  StatsSummary,
  SuggestionLength,
  ThemeMode,
} from './types';

type Tab =
  | 'onboarding'
  | 'general'
  | 'apps'
  | 'personalization'
  | 'snippets'
  | 'battery'
  | 'shortcuts'
  | 'stats'
  | 'diagnostics';

const GHOST_COLORS: Array<{
  id: GhostColorPreset;
  label: string;
  swatch: string;
  previewLight: string;
  previewDark: string;
}> = [
  {
    id: 'auto',
    label: 'Auto',
    swatch: 'linear-gradient(135deg, #d4d0c8 50%, #57534e 50%)',
    previewLight: 'rgba(104, 98, 89, 0.45)',
    previewDark: 'rgba(200, 194, 184, 0.45)',
  },
  {
    id: 'mist',
    label: 'Mist',
    swatch: '#9CA3AF',
    previewLight: 'rgba(130, 138, 150, 0.72)',
    previewDark: 'rgba(156, 163, 175, 0.72)',
  },
  {
    id: 'sky',
    label: 'Sky',
    swatch: '#7DD3FC',
    previewLight: 'rgba(56, 165, 224, 0.76)',
    previewDark: 'rgba(125, 211, 252, 0.78)',
  },
  {
    id: 'lavender',
    label: 'Lavender',
    swatch: '#C4B5FD',
    previewLight: 'rgba(139, 114, 232, 0.74)',
    previewDark: 'rgba(196, 181, 253, 0.80)',
  },
  {
    id: 'bronze',
    label: 'Bronze',
    swatch: '#B8865B',
    previewLight: 'rgba(184, 134, 91, 0.82)',
    previewDark: 'rgba(207, 160, 114, 0.82)',
  },
];

const TABS: Array<{ id: Tab; label: string; icon: React.ReactNode }> = [
  {
    id: 'onboarding',
    label: 'Onboarding',
    icon: (
      <svg className="h-[15px] w-[15px] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 3l2.5 5.5L20 11l-5.5 2.5L12 19l-2.5-5.5L4 11l5.5-2.5z" />
      </svg>
    ),
  },
  {
    id: 'general',
    label: 'General',
    icon: (
      <svg className="h-[15px] w-[15px] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="3" />
        <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
      </svg>
    ),
  },
  {
    id: 'apps',
    label: 'Apps',
    icon: (
      <svg className="h-[15px] w-[15px] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="3" width="7" height="7" rx="1.5" />
        <rect x="14" y="3" width="7" height="7" rx="1.5" />
        <rect x="3" y="14" width="7" height="7" rx="1.5" />
        <rect x="14" y="14" width="7" height="7" rx="1.5" />
      </svg>
    ),
  },
  {
    id: 'personalization',
    label: 'Personalization',
    icon: (
      <svg className="h-[15px] w-[15px] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 20h9" />
        <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
      </svg>
    ),
  },
  {
    id: 'snippets',
    label: 'Snippets',
    icon: (
      <svg className="h-[15px] w-[15px] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="16 18 22 12 16 6" />
        <polyline points="8 6 2 12 8 18" />
      </svg>
    ),
  },
  {
    id: 'battery',
    label: 'Battery',
    icon: (
      <svg className="h-[15px] w-[15px] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <rect x="2" y="7" width="16" height="10" rx="2" />
        <line x1="22" y1="11" x2="22" y2="13" />
      </svg>
    ),
  },
  {
    id: 'shortcuts',
    label: 'Shortcuts',
    icon: (
      <svg className="h-[15px] w-[15px] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <rect x="2" y="5" width="20" height="14" rx="2.5" />
        <path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M8 14h8" />
      </svg>
    ),
  },
  {
    id: 'stats',
    label: 'Stats',
    icon: (
      <svg className="h-[15px] w-[15px] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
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
      <svg className="h-[15px] w-[15px] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 12h4l3-7 4 14 3-7h4" />
      </svg>
    ),
  },
];

function BrandLogo({ size = 22 }: { size?: number }) {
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
  const [appQuery, setAppQuery] = useState('');
  const [stats, setStats] = useState<StatsSummary | null>(null);
  const [personal, setPersonal] = useState<PersonalizationData>({ sampleCount: 0, vocab: [] });
  const [snippets, setSnippets] = useState<Snippet[]>([]);
  const [newSnippetTrigger, setNewSnippetTrigger] = useState('');
  const [newSnippetBody, setNewSnippetBody] = useState('');
  const [newTerm, setNewTerm] = useState('');
  const [exportMsg, setExportMsg] = useState('');
  const [confirmWipe, setConfirmWipe] = useState(false);
  const [onBattery, setOnBattery] = useState(false);
  const [diagnostics, setDiagnostics] = useState<Record<string, unknown> | null>(null);
  const [copied, setCopied] = useState(false);
  const [effectiveTheme, setEffectiveTheme] = useState<'light' | 'dark'>('light');

  const loadAll = async () => {
    const [s, st, ap, stat, pers, snips, batt] = await Promise.all([
      window.typenflow.getSettings(),
      window.typenflow.getStatus(),
      window.typenflow.listApps(),
      window.typenflow.getStats(),
      window.typenflow.getPersonalization(),
      window.typenflow.listSnippets(),
      window.typenflow.getBatteryStatus(),
    ]);
    setSettings(s);
    setStatus(st);
    setApps(ap);
    setStats(stat);
    setPersonal(pers);
    setSnippets(snips);
    setOnBattery(batt.onBattery);
  };

  useEffect(() => {
    void loadAll();
    const offStatus = window.typenflow.onStatusChanged((next) => {
      setStatus((prev) => ({ ...(prev ?? next), ...next }));
      if (typeof next.onBattery === 'boolean') setOnBattery(next.onBattery);
    });
    const offBatt = window.typenflow.onBatteryChanged(({ onBattery: b }) => {
      setOnBattery(b);
    });
    const offNav = window.typenflow.onNavigate((nextView) => {
      setTab(nextView === 'onboarding' ? 'onboarding' : 'general');
      void loadAll();
    });
    return () => {
      offStatus();
      offBatt();
      offNav();
    };
  }, []);

  useEffect(() => {
    const mode = settings?.theme ?? 'system';
    const apply = () => {
      const resolved = resolveEffectiveTheme(mode);
      setEffectiveTheme(resolved);
      document.documentElement.setAttribute('data-theme', resolved);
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
    } else if (tab === 'personalization') {
      void window.typenflow.getPersonalization().then(setPersonal);
      setConfirmWipe(false);
    } else if (tab === 'snippets') {
      void window.typenflow.listSnippets().then(setSnippets);
    } else if (tab === 'battery') {
      void window.typenflow.getBatteryStatus().then((b) => setOnBattery(b.onBattery));
    }
  }, [tab]);

  const filteredApps = useMemo(() => {
    const q = appQuery.trim().toLowerCase();
    if (!q) return apps;
    return apps.filter(
      (a) => a.name.toLowerCase().includes(q) || a.bundleId.toLowerCase().includes(q)
    );
  }, [apps, appQuery]);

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

  const activeColorObj =
    GHOST_COLORS.find((c) => c.id === (settings.ghostColor ?? 'auto')) ?? GHOST_COLORS[0];
  const activeGhostPreview =
    effectiveTheme === 'dark' ? activeColorObj.previewDark : activeColorObj.previewLight;

  const maxDailyWords = Math.max(
    1,
    ...(stats?.last7Days.daily.map((d) => d.wordsSaved) ?? [1])
  );

  return (
    <div className="flex h-screen flex-col select-none">
      {/* Unified macOS Titlebar */}
      <header
        className="titlebar-drag flex h-12 shrink-0 items-center justify-between pl-20 pr-5"
        style={{
          background: 'var(--sidebar-bg)',
          borderBottom: '1px solid var(--border)',
        }}
      >
        <div className="flex items-center gap-2.5">
          <BrandLogo size={22} />
          <span className="text-[13.5px] font-semibold tracking-tight">Typenflow</span>
        </div>

        <div
          className="titlebar-no-drag inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-medium"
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
          className="flex w-52 shrink-0 flex-col justify-between px-3 py-3.5"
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
                      className="flex w-full items-center gap-2.5 rounded-[9px] px-3 py-2 text-left text-[13px] transition-all duration-150"
                      style={{
                        background: active ? 'var(--surface)' : 'transparent',
                        color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                        fontWeight: active ? 600 : 500,
                        boxShadow: active ? 'var(--pill-shadow)' : 'none',
                      }}
                    >
                      <span style={{ color: active ? 'var(--accent)' : 'var(--text-tertiary)' }}>
                        {t.icon}
                      </span>
                      {t.label}
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>

          {/* Compact Icon Theme Switcher */}
          <div className="pt-3" style={{ borderTop: '1px solid var(--border)' }}>
            <div
              className="mb-2 px-1 text-[10.5px] font-semibold uppercase tracking-wider"
              style={{ color: 'var(--text-tertiary)' }}
            >
              Appearance
            </div>
            <div
              className="grid grid-cols-3 gap-1 rounded-[10px] p-1"
              style={{
                background: 'var(--surface-subtle)',
                border: '1px solid var(--border)',
              }}
            >
              {(
                [
                  {
                    id: 'light',
                    label: 'Light',
                    icon: (
                      <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="12" cy="12" r="4" />
                        <path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32l1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32l1.41-1.41" />
                      </svg>
                    ),
                  },
                  {
                    id: 'dark',
                    label: 'Dark',
                    icon: (
                      <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
                      </svg>
                    ),
                  },
                  {
                    id: 'system',
                    label: 'Auto',
                    icon: (
                      <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <rect x="2" y="3" width="20" height="14" rx="2" />
                        <path d="M8 21h8M12 17v4" />
                      </svg>
                    ),
                  },
                ] as Array<{ id: ThemeMode; label: string; icon: React.ReactNode }>
              ).map((item) => {
                const active = (settings.theme ?? 'system') === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    title={item.label}
                    onClick={() => void patchSettings({ theme: item.id })}
                    className="flex items-center justify-center gap-1 rounded-[7px] py-1.5 text-[11px] font-medium transition-all duration-150"
                    style={{
                      background: active ? 'var(--surface)' : 'transparent',
                      color: active ? 'var(--accent-text)' : 'var(--text-secondary)',
                      boxShadow: active ? 'var(--pill-shadow)' : 'none',
                    }}
                  >
                    {item.icon}
                  </button>
                );
              })}
            </div>
          </div>
        </aside>

        {/* Main Content Pane */}
        <main className="flex-1 overflow-y-auto px-8 py-7">
          {tab === 'onboarding' && (
            <div key="onboarding" className="tf-animate-in mx-auto max-w-xl space-y-5">
              <PageHeader
                title="Welcome to Typenflow"
                subtitle="100% local, system-wide AI autocomplete for macOS. Nothing ever leaves your Mac."
              />

              <Card>
                <Row
                  title="Accessibility permission"
                  badge="1"
                  description="Reads the focused text field, aligns ghost text, and captures Tab."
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
                  title="Apple Intelligence"
                  badge="2"
                  description={
                    status.fm === 'available'
                      ? `On-device model ready on macOS ${status.macos}.`
                      : `Status: ${status.fm}. Enable Apple Intelligence in System Settings.`
                  }
                >
                  {status.fm === 'available' ? (
                    <StatusPill>Ready ✓</StatusPill>
                  ) : (
                    <SecondaryButton onClick={() => void window.typenflow.openAppleIntelligence()}>
                      Open Settings
                    </SecondaryButton>
                  )}
                </Row>

                <Row
                  title="Screen context (optional)"
                  badge="3"
                  description="Reads on-screen window text in RAM once per context (never saved)."
                >
                  {status.screenTrusted ? (
                    <StatusPill>Granted ✓</StatusPill>
                  ) : (
                    <SecondaryButton
                      onClick={async () => {
                        await window.typenflow.promptScreenRecording();
                        await patchSettings({ screenContext: true });
                      }}
                    >
                      Grant Permission
                    </SecondaryButton>
                  )}
                </Row>

                <div className="px-5 py-4">
                  <div className="flex items-center gap-2">
                    <StepBadge>4</StepBadge>
                    <div className="text-[13.5px] font-medium">Try it out</div>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    Type a sentence below and pause briefly. Press <kbd className="tf-kbd">Tab</kbd> for next
                    word, <kbd className="tf-kbd">`</kbd> or <kbd className="tf-kbd">⇧Tab</kbd> for the full
                    phrase, or <kbd className="tf-kbd">Esc</kbd> to dismiss.
                  </p>
                  <textarea
                    rows={3}
                    placeholder="Thanks for sending over the..."
                    className="mt-3 w-full select-text rounded-xl px-3.5 py-2.5 text-[13.5px] outline-none transition"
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
                  Google Docs: enable Tools → Accessibility → Screen reader support.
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
            <div key="general" className="tf-animate-in mx-auto max-w-xl pb-6">
              <PageHeader
                title="General"
                subtitle="Tune how typenflow suggests, accepts, and styles inline ghost text."
              />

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
                  description="Off: Tab accepts next word; ` or Shift+Tab accepts the full phrase."
                  checked={settings.tabAcceptsWholeLine}
                  onChange={(v) => void patchSettings({ tabAcceptsWholeLine: v })}
                />
              </Card>

              <SectionLabel>Writing Aids</SectionLabel>
              <Card>
                <ToggleRow
                  label="Inline typo correction"
                  description="Show a quick-fix pill (e.g. teh → the) and press Tab to replace."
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
                  description="Short (~3 words), Medium (~8 words), or full Sentence."
                >
                  <div
                    className="inline-flex gap-0.5 rounded-[10px] p-1"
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
                          className="rounded-[7px] px-3 py-1 text-xs font-medium capitalize transition-all duration-150"
                          style={{
                            background: active ? 'var(--surface)' : 'transparent',
                            color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                            boxShadow: active ? 'var(--pill-shadow)' : 'none',
                          }}
                        >
                          {len}
                        </button>
                      );
                    })}
                  </div>
                </Row>

                <Row
                  title="Typing pause delay"
                  description="Wait time after a keystroke before requesting a completion."
                >
                  <div className="flex items-center gap-3">
                    <input
                      type="range"
                      min={20}
                      max={300}
                      step={10}
                      value={settings.debounceMs}
                      onChange={(e) => void patchSettings({ debounceMs: Number(e.target.value) })}
                      className="tf-slider w-32"
                    />
                    <span
                      className="w-14 rounded-md py-0.5 text-center text-[11px] font-semibold tabular-nums"
                      style={{
                        background: 'var(--surface-subtle)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      {settings.debounceMs} ms
                    </span>
                  </div>
                </Row>

                <div className="space-y-3.5 px-5 py-4">
                  <div className="flex items-baseline justify-between">
                    <div>
                      <div className="text-[13.5px] font-medium">Ghost text color</div>
                      <div className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                        Select a soft tint for inline suggestions or match the active app.
                      </div>
                    </div>
                    <span
                      className="text-[11px] font-medium"
                      style={{ color: 'var(--accent-text)' }}
                    >
                      {activeColorObj.label}
                    </span>
                  </div>

                  <div className="grid grid-cols-5 gap-2">
                    {GHOST_COLORS.map((c) => {
                      const active = (settings.ghostColor ?? 'auto') === c.id;
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => void patchSettings({ ghostColor: c.id })}
                          className="group flex flex-col items-center gap-1.5 rounded-xl py-2.5 transition-all duration-150"
                          style={{
                            background: active ? 'var(--accent-soft)' : 'var(--surface-subtle)',
                            boxShadow: active
                              ? 'inset 0 0 0 1.5px var(--accent)'
                              : 'inset 0 0 0 1px var(--border)',
                          }}
                        >
                          <span
                            className="flex h-5 w-5 items-center justify-center rounded-full transition-transform duration-150 group-hover:scale-110"
                            style={{
                              background: c.swatch,
                              boxShadow: active
                                ? '0 0 0 2px var(--surface), 0 0 0 3.5px var(--accent)'
                                : 'inset 0 0 0 1px rgba(0,0,0,0.12)',
                            }}
                          />
                          <span
                            className="text-[11px] font-medium"
                            style={{
                              color: active ? 'var(--accent-text)' : 'var(--text-secondary)',
                            }}
                          >
                            {c.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div
                    className="flex items-center justify-between rounded-xl px-4 py-3 text-[13.5px]"
                    style={{
                      background: 'var(--surface-subtle)',
                      border: '1px solid var(--border)',
                    }}
                  >
                    <div className="truncate">
                      <span>Thanks for sending over the</span>
                      <span className="tf-caret" />
                      <span style={{ color: activeGhostPreview }}>
                        {' '}updated report today
                      </span>
                    </div>
                    <kbd className="tf-kbd ml-3 shrink-0 !px-1.5 !py-0.5 !text-[10px]">Tab</kbd>
                  </div>
                </div>
              </Card>
            </div>
          )}

          {tab === 'apps' && (
            <div key="apps" className="tf-animate-in mx-auto max-w-xl pb-6">
              <PageHeader
                title="Apps"
                subtitle="Control where typenflow runs. Password managers are always off."
              />

              <SectionLabel>Developer Tools</SectionLabel>
              <Card>
                <Row
                  title="Code editors (VS Code, Cursor, Zed, JetBrains)"
                  description="Off by default so typenflow doesn't collide with code autocomplete."
                >
                  <select
                    value={settings.codeEditors}
                    onChange={(e) =>
                      void patchSettings({ codeEditors: e.target.value as CodeEditorMode })
                    }
                    className="tf-select"
                  >
                    <option value="off">Off</option>
                    <option value="chat_only">AI Chat Only</option>
                    <option value="everywhere">Everywhere</option>
                  </select>
                </Row>

                <ToggleRow
                  label="Terminal AI agents"
                  description="Auto-enable in terminals only when Claude Code, Codex, OpenCode, or Copilot CLI is detected."
                  checked={settings.terminalAgents}
                  onChange={(v) => void patchSettings({ terminalAgents: v })}
                />
              </Card>

              <div className="mb-2 mt-6 flex items-end justify-between gap-4">
                <div
                  className="ml-1 text-[11px] font-semibold uppercase tracking-wider"
                  style={{ color: 'var(--text-tertiary)' }}
                >
                  Installed Apps ({filteredApps.length})
                </div>
                <input
                  type="search"
                  value={appQuery}
                  onChange={(e) => setAppQuery(e.target.value)}
                  placeholder="Filter apps…"
                  className="w-44 select-text rounded-lg px-3 py-1.5 text-xs outline-none"
                  style={{
                    background: 'var(--surface)',
                    border: '1px solid var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>

              <Card>
                {filteredApps.length === 0 ? (
                  <div className="px-5 py-8 text-center text-xs" style={{ color: 'var(--text-tertiary)' }}>
                    No matching installed apps.
                  </div>
                ) : (
                  filteredApps.map((rule) => (
                    <Row
                      key={rule.bundleId}
                      title={rule.name}
                      description={
                        rule.locked ? `${rule.bundleId} · Always off for security` : rule.bundleId
                      }
                    >
                      <select
                        value={rule.mode}
                        disabled={Boolean(rule.locked)}
                        onChange={async (e) => {
                          const next = await window.typenflow.setAppMode(
                            rule.bundleId,
                            e.target.value as AppRuleMode,
                            rule.name
                          );
                          setApps(next);
                        }}
                        className="tf-select disabled:cursor-not-allowed disabled:opacity-55"
                      >
                        <option value="auto">Auto</option>
                        <option value="on">Always On</option>
                        <option value="off">Off</option>
                        <option value="chat_only">Chat Only</option>
                        <option value="agent_only">Agent Only</option>
                      </select>
                    </Row>
                  ))
                )}
              </Card>
            </div>
          )}

          {tab === 'personalization' && (
            <div key="personalization" className="tf-animate-in mx-auto max-w-xl pb-6">
              <PageHeader
                title="Personalization"
                subtitle="Opt-in local learning. Secrets are stripped and samples are encrypted with AES-256-GCM."
              />

              <SectionLabel>Learning &amp; Privacy</SectionLabel>
              <Card>
                <ToggleRow
                  label="Learn from my writing"
                  description="Records sanitized writing diffs locally after 3s idle to learn names and vocabulary."
                  checked={settings.learn}
                  onChange={(v) => void patchSettings({ learn: v })}
                />

                <ToggleRow
                  label="Screen context awareness"
                  description="Captures the active window once per context in RAM only (never saved to disk) to ground suggestions and extract domain vocabulary."
                  checked={settings.screenContext}
                  onChange={async (v) => {
                    await patchSettings({ screenContext: v });
                    if (v && !status.screenTrusted) {
                      await window.typenflow.promptScreenRecording();
                    }
                  }}
                />

                {settings.screenContext && !status.screenTrusted && (
                  <Row
                    title="Screen Recording permission needed"
                    description="Grant Screen Recording access in System Settings so typenflow can read on-screen context."
                  >
                    <div className="flex items-center gap-2">
                      <SecondaryButton
                        onClick={() => void window.typenflow.openScreenRecording()}
                      >
                        Open Settings
                      </SecondaryButton>
                      <PrimaryButton
                        onClick={() => void window.typenflow.promptScreenRecording()}
                      >
                        Grant
                      </PrimaryButton>
                    </div>
                  </Row>
                )}

                <Row
                  title="Data retention"
                  description={`Currently storing ${personal.sampleCount} encrypted sample${personal.sampleCount === 1 ? '' : 's'}.`}
                >
                  <select
                    value={settings.retentionDays}
                    onChange={(e) => void patchSettings({ retentionDays: Number(e.target.value) })}
                    className="tf-select"
                  >
                    <option value={30}>30 days</option>
                    <option value={90}>90 days</option>
                    <option value={365}>1 year</option>
                    <option value={0}>Forever</option>
                  </select>
                </Row>

                <div className="px-5 py-4">
                  <label className="block text-[13.5px] font-medium">About me</label>
                  <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                    Optional role, name, or sign-off added to Apple Intelligence prompts.
                  </p>
                  <textarea
                    rows={2}
                    value={settings.aboutMe}
                    onChange={(e) => void patchSettings({ aboutMe: e.target.value })}
                    placeholder="e.g. Software engineer, concise and friendly tone."
                    className="mt-2.5 w-full select-text rounded-xl px-3.5 py-2.5 text-xs outline-none"
                    style={{
                      background: 'var(--surface-subtle)',
                      border: '1px solid var(--border-strong)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </div>
              </Card>

              <SectionLabel>Vocabulary ({personal.vocab.length})</SectionLabel>
              <Card>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const trimmed = newTerm.trim();
                    if (trimmed.length < 2) return;
                    const next = await window.typenflow.addVocab(trimmed, 'word');
                    setPersonal(next);
                    setNewTerm('');
                  }}
                  className="flex items-center gap-2 px-5 py-3.5"
                  style={{ borderBottom: '1px solid var(--border)' }}
                >
                  <input
                    type="text"
                    value={newTerm}
                    onChange={(e) => setNewTerm(e.target.value)}
                    placeholder="Add a name, product, or custom term…"
                    className="flex-1 select-text rounded-lg px-3 py-1.5 text-xs outline-none"
                    style={{
                      background: 'var(--surface-subtle)',
                      border: '1px solid var(--border-strong)',
                      color: 'var(--text-primary)',
                    }}
                  />
                  <PrimaryButton onClick={() => {}}>Add Term</PrimaryButton>
                </form>

                {personal.vocab.length === 0 ? (
                  <div className="px-5 py-7 text-center text-xs" style={{ color: 'var(--text-tertiary)' }}>
                    No vocabulary terms yet. Add terms manually or turn on &ldquo;Learn from my writing&rdquo;.
                  </div>
                ) : (
                  <div className="max-h-60 overflow-y-auto">
                    {personal.vocab.map((item) => (
                      <div
                        key={item.term}
                        className="tf-row flex items-center justify-between gap-3 px-5 py-2.5 last:border-b-0"
                        style={{ borderBottom: '1px solid var(--border)' }}
                      >
                        <div className="flex items-center gap-2">
                          <span
                            className={`text-[13px] font-medium ${item.blocked ? 'line-through opacity-50' : ''}`}
                          >
                            {item.term}
                          </span>
                          <span
                            className="rounded px-1.5 py-0.5 text-[10px] font-medium"
                            style={{
                              background: 'var(--surface-subtle)',
                              color: 'var(--text-tertiary)',
                            }}
                          >
                            {item.kind} · {item.count}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={async () => {
                              const next = await window.typenflow.pinVocab(item.term, !item.pinned);
                              setPersonal((p) => ({ ...p, vocab: next }));
                            }}
                            className="rounded-md px-2 py-1 text-[11px] font-medium transition"
                            style={{
                              background: item.pinned ? 'var(--accent-soft)' : 'var(--surface-subtle)',
                              color: item.pinned ? 'var(--accent-text)' : 'var(--text-secondary)',
                            }}
                          >
                            {item.pinned ? 'Pinned' : 'Pin'}
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              const next = await window.typenflow.blockVocab(
                                item.term,
                                !item.blocked
                              );
                              setPersonal((p) => ({ ...p, vocab: next }));
                            }}
                            className="rounded-md px-2 py-1 text-[11px] font-medium transition"
                            style={{
                              background: 'var(--surface-subtle)',
                              color: 'var(--text-secondary)',
                            }}
                          >
                            {item.blocked ? 'Unblock' : 'Block'}
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              const next = await window.typenflow.removeVocab(item.term);
                              setPersonal((p) => ({ ...p, vocab: next }));
                            }}
                            className="rounded-md px-2 py-1 text-[11px] font-medium transition"
                            style={{
                              background: 'var(--surface-subtle)',
                              color: 'var(--text-tertiary)',
                            }}
                          >
                            ×
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <SectionLabel>Data Management</SectionLabel>
              <Card>
                <Row
                  title="Export learned data"
                  description={exportMsg || 'Save your decrypted vocabulary and writing samples as JSON.'}
                >
                  <SecondaryButton
                    onClick={async () => {
                      const res = await window.typenflow.exportLearnedData();
                      if (res.saved) {
                        setExportMsg(`Exported to ${res.path}`);
                      }
                    }}
                  >
                    Export JSON
                  </SecondaryButton>
                </Row>

                <Row
                  title="Wipe all learned data"
                  description="Permanently deletes all encrypted samples and learned vocabulary."
                >
                  {confirmWipe ? (
                    <div className="flex items-center gap-2">
                      <SecondaryButton onClick={() => setConfirmWipe(false)}>Cancel</SecondaryButton>
                      <button
                        type="button"
                        onClick={async () => {
                          const cleared = await window.typenflow.wipeLearnedData();
                          setPersonal(cleared);
                          setConfirmWipe(false);
                        }}
                        className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-red-700"
                      >
                        Confirm Wipe
                      </button>
                    </div>
                  ) : (
                    <SecondaryButton onClick={() => setConfirmWipe(true)}>Wipe All</SecondaryButton>
                  )}
                </Row>
              </Card>
            </div>
          )}

          {tab === 'battery' && (
            <div key="battery" className="tf-animate-in mx-auto max-w-xl space-y-5">
              <div className="flex items-start justify-between gap-4">
                <PageHeader
                  title="Battery"
                  subtitle="Reduce background on-device inference when your MacBook is unplugged."
                  noMargin
                />
                <span
                  className="rounded-full px-3 py-1 text-[11px] font-semibold"
                  style={{
                    background: onBattery ? 'var(--accent-soft)' : 'var(--success-soft)',
                    color: onBattery ? 'var(--accent-text)' : 'var(--success)',
                  }}
                >
                  {onBattery ? 'On Battery' : 'Plugged In'}
                </span>
              </div>

              <Card>
                <ToggleRow
                  label="On-request only (⌥Tab)"
                  description="Pause automatic suggestions on battery and trigger completions manually with Option+Tab."
                  checked={settings.battery.onRequestOnly}
                  onChange={(v) =>
                    void patchSettings({
                      battery: { ...settings.battery, onRequestOnly: v },
                    })
                  }
                />
                <ToggleRow
                  label="Shorter suggestions on battery"
                  description="Automatically cap suggestion length to Short (~3 words) while unplugged."
                  checked={settings.battery.shorter}
                  onChange={(v) =>
                    void patchSettings({
                      battery: { ...settings.battery, shorter: v },
                    })
                  }
                />
              </Card>
            </div>
          )}

          {tab === 'snippets' && (
            <div key="snippets" className="tf-animate-in mx-auto max-w-xl space-y-5 pb-6">
              <PageHeader
                title="Snippets"
                subtitle="Type a short trigger (like ;sig or /email) anywhere and press Tab or Enter to expand."
              />

              <Card>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const trig = newSnippetTrigger.trim();
                    const body = newSnippetBody.trim();
                    if (trig.length < 2 || body.length === 0) return;
                    const updated = await window.typenflow.upsertSnippet(trig, body);
                    setSnippets(updated);
                    setNewSnippetTrigger('');
                    setNewSnippetBody('');
                  }}
                  className="space-y-3 p-5"
                >
                  <div className="grid grid-cols-3 gap-2.5">
                    <input
                      type="text"
                      value={newSnippetTrigger}
                      onChange={(e) => setNewSnippetTrigger(e.target.value)}
                      placeholder="Trigger (e.g. ;sig)"
                      className="col-span-1 select-text rounded-lg px-3 py-2 text-xs outline-none"
                      style={{
                        background: 'var(--surface-subtle)',
                        border: '1px solid var(--border-strong)',
                        color: 'var(--text-primary)',
                      }}
                    />
                    <input
                      type="text"
                      value={newSnippetBody}
                      onChange={(e) => setNewSnippetBody(e.target.value)}
                      placeholder="Expanded text (e.g. Best regards, Upal)"
                      className="col-span-2 select-text rounded-lg px-3 py-2 text-xs outline-none"
                      style={{
                        background: 'var(--surface-subtle)',
                        border: '1px solid var(--border-strong)',
                        color: 'var(--text-primary)',
                      }}
                    />
                  </div>
                  <div className="flex justify-end">
                    <PrimaryButton onClick={() => {}}>Save Snippet</PrimaryButton>
                  </div>
                </form>
              </Card>

              <SectionLabel>Saved Snippets ({snippets.length})</SectionLabel>
              <Card>
                {snippets.length === 0 ? (
                  <div className="px-5 py-8 text-center text-xs" style={{ color: 'var(--text-tertiary)' }}>
                    No snippets yet. Add a trigger like <kbd className="tf-kbd">;sig</kbd> or{' '}
                    <kbd className="tf-kbd">/cal</kbd> above.
                  </div>
                ) : (
                  snippets.map((snip) => (
                    <Row
                      key={snip.trigger}
                      title={snip.trigger}
                      description={snip.body}
                    >
                      <div className="flex items-center gap-2">
                        <SecondaryButton
                          onClick={() => {
                            setNewSnippetTrigger(snip.trigger);
                            setNewSnippetBody(snip.body);
                          }}
                        >
                          Edit
                        </SecondaryButton>
                        <button
                          type="button"
                          onClick={async () => {
                            const next = await window.typenflow.removeSnippet(snip.trigger);
                            setSnippets(next);
                          }}
                          className="rounded-lg px-2.5 py-1.5 text-xs font-medium transition"
                          style={{
                            background: 'var(--surface-subtle)',
                            color: 'var(--text-tertiary)',
                          }}
                        >
                          Delete
                        </button>
                      </div>
                    </Row>
                  ))
                )}
              </Card>
            </div>
          )}

          {tab === 'shortcuts' && (
            <div key="shortcuts" className="tf-animate-in mx-auto max-w-xl space-y-4">
              <PageHeader
                title="Shortcuts"
                subtitle="Keys are only intercepted while a suggestion, typo pill, or picker is visible."
              />

              <Card>
                {[
                  [
                    'Tab',
                    settings.tabAcceptsWholeLine
                      ? 'Accept whole suggestion or apply typo fix'
                      : 'Accept next word or apply typo fix',
                  ],
                  ['`', 'Accept whole suggestion'],
                  ['⇧ Tab', 'Accept whole suggestion'],
                  ['⌥ Tab', 'Request suggestion manually (Battery on-request mode)'],
                  ['1 – 5', 'Pick numbered word alternative or emoji'],
                  [':shortcode', 'Open emoji picker (e.g. :fire, :rocket)'],
                  ['↑ / ↓ / ↵', 'Navigate and insert emoji'],
                  ['Esc', 'Dismiss overlay'],
                ].map(([keys, desc]) => (
                  <Row key={keys} title={desc}>
                    <kbd className="tf-kbd">{keys}</kbd>
                  </Row>
                ))}
              </Card>
            </div>
          )}

          {tab === 'stats' && stats && (
            <div key="stats" className="tf-animate-in mx-auto max-w-xl space-y-5 pb-6">
              <PageHeader
                title="Stats"
                subtitle="Stored locally in SQLite. Only counts and latency—never your typed text."
              />

              <div className="grid grid-cols-2 gap-3.5">
                <StatCard label="Words saved today" value={String(stats.today.wordsSaved)} accent />
                <StatCard
                  label="Last 7 days"
                  value={String(stats.last7Days.wordsSaved)}
                  hint={`${stats.last7Days.acceptanceRate}% accept`}
                />
                <StatCard
                  label="All-time words saved"
                  value={String(stats.allTime.wordsSaved)}
                  hint={`${stats.allTime.acceptanceRate}% accept`}
                />
                <StatCard
                  label="Latency (p50 / p95)"
                  value={`${stats.latency.p50Ms} / ${stats.latency.p95Ms} ms`}
                  hint={`${stats.latency.sampleCount} samples`}
                />
              </div>

              {stats.last7Days.daily.length > 0 && (
                <>
                  <SectionLabel>7-Day Activity</SectionLabel>
                  <Card>
                    <div className="space-y-2.5 p-5">
                      {stats.last7Days.daily.map((d) => {
                        const pct = Math.max(4, Math.round((d.wordsSaved / maxDailyWords) * 100));
                        return (
                          <div key={d.day} className="flex items-center gap-3 text-xs">
                            <span
                              className="w-20 shrink-0 tabular-nums"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              {d.day.slice(5)}
                            </span>
                            <div
                              className="h-2 flex-1 overflow-hidden rounded-full"
                              style={{ background: 'var(--surface-subtle)' }}
                            >
                              <div
                                className="h-full rounded-full"
                                style={{ width: `${pct}%`, background: 'var(--accent)' }}
                              />
                            </div>
                            <span className="w-16 shrink-0 text-right font-medium tabular-nums">
                              {d.wordsSaved} w
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </Card>
                </>
              )}
            </div>
          )}

          {tab === 'diagnostics' && (
            <div key="diagnostics" className="tf-animate-in mx-auto max-w-xl space-y-4">
              <div className="flex items-end justify-between">
                <PageHeader
                  title="Diagnostics"
                  subtitle="Runtime health and environment snapshot."
                  noMargin
                />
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
                  className="select-text overflow-x-auto p-5 text-xs leading-relaxed"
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

function PageHeader({
  title,
  subtitle,
  noMargin = false,
}: {
  title: string;
  subtitle: string;
  noMargin?: boolean;
}) {
  return (
    <div className={noMargin ? '' : 'mb-5'}>
      <h1 className="text-[19px] font-semibold tracking-tight">{title}</h1>
      <p className="mt-1 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
        {subtitle}
      </p>
    </div>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div
      className="mb-2 ml-1 mt-6 text-[11px] font-semibold uppercase tracking-wider"
      style={{ color: 'var(--text-tertiary)' }}
    >
      {children}
    </div>
  );
}

function Card({ children }: { children: React.ReactNode }) {
  return <div className="tf-card">{children}</div>;
}

function StepBadge({ children }: { children: React.ReactNode }) {
  return (
    <span
      className="inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-semibold"
      style={{ background: 'var(--accent-soft)', color: 'var(--accent-text)' }}
    >
      {children}
    </span>
  );
}

function Row({
  title,
  description,
  badge,
  children,
}: {
  title: string;
  description?: string;
  badge?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className="tf-row flex items-center justify-between gap-4 px-5 py-3.5 last:border-b-0"
      style={{ borderBottom: '1px solid var(--border)' }}
    >
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          {badge && <StepBadge>{badge}</StepBadge>}
          <div className="truncate text-[13.5px] font-medium">{title}</div>
        </div>
        {description && (
          <div className="mt-0.5 truncate text-xs" style={{ color: 'var(--text-secondary)' }}>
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
      className="tf-row flex cursor-pointer items-center justify-between gap-4 px-5 py-3.5 last:border-b-0"
      style={{ borderBottom: '1px solid var(--border)' }}
    >
      <div>
        <div className="text-[13.5px] font-medium">{label}</div>
        <div className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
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
      className="rounded-full px-2.5 py-1 text-[11px] font-semibold"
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
      type="submit"
      onClick={onClick}
      className="rounded-lg px-3.5 py-1.5 text-xs font-medium text-white shadow-sm transition hover:opacity-90 active:scale-[0.98]"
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
      className="rounded-lg px-3 py-1.5 text-xs font-medium transition active:scale-[0.98]"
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

function StatCard({
  label,
  value,
  hint,
  accent = false,
}: {
  label: string;
  value: string;
  hint?: string;
  accent?: boolean;
}) {
  return (
    <div
      className="tf-card p-5"
      style={{
        borderTop: accent ? '2px solid var(--accent)' : undefined,
      }}
    >
      <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
        {label}
      </div>
      <div className="mt-2 flex items-baseline justify-between gap-2">
        <div className="text-2xl font-semibold tracking-tight tabular-nums">{value}</div>
        {hint && (
          <span
            className="rounded-full px-2 py-0.5 text-[10.5px] font-medium"
            style={{ background: 'var(--accent-soft)', color: 'var(--accent-text)' }}
          >
            {hint}
          </span>
        )}
      </div>
    </div>
  );
}
